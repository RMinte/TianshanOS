/**
 * @file ts_usb_mux.c
 * @brief USB MUX Control Implementation
 * 
 * 3 目标切换：ESP32 / AGX / LPMU
 * 使用 2 个 GPIO 控制选择
 * 状态持久化到 NVS，重启后自动恢复
 * 
 * Truth Table:
 *   SEL0=0, SEL1=0 -> ESP32 (default)
 *   SEL0=1, SEL1=0 -> AGX
 *   SEL0=1, SEL1=1 -> LPMU
 */

#include "ts_maintenance.h"
#include "ts_usb_mux.h"
#include "ts_hal_gpio.h"
#include "ts_log.h"
#include "nvs_flash.h"
#include "nvs.h"
#include <string.h>

#define TAG "ts_usb_mux"

#define NVS_NAMESPACE   "usb_mux"
#define NVS_KEY_TARGET  "target"

static struct {
    bool configured;
    bool initialized;
    ts_gpio_handle_t line[2];
} s_mux = {0};

/*===========================================================================*/
/*                          NVS Persistence                                   */
/*===========================================================================*/

/**
 * @brief 从 NVS 加载保存的目标设置
 */
static ts_usb_mux_target_t load_target_from_nvs(void)
{
    nvs_handle_t handle;
    ts_usb_mux_target_t target = TS_USB_MUX_ESP32;  // 默认值
    
    esp_err_t ret = nvs_open(NVS_NAMESPACE, NVS_READONLY, &handle);
    if (ret == ESP_OK) {
        uint8_t value = 0;
        ret = nvs_get_u8(handle, NVS_KEY_TARGET, &value);
        if (ret == ESP_OK && value < 4) {
            target = (ts_usb_mux_target_t)value;
            TS_LOGI(TAG, "Loaded USB MUX target from NVS: %d", target);
        }
        nvs_close(handle);
    }
    
    return target;
}

/**
 * @brief 保存目标设置到 NVS
 */
static esp_err_t save_target_to_nvs(ts_usb_mux_target_t target)
{
    nvs_handle_t handle;
    esp_err_t ret = nvs_open(NVS_NAMESPACE, NVS_READWRITE, &handle);
    if (ret != ESP_OK) {
        TS_LOGW(TAG, "Failed to open NVS: %s", esp_err_to_name(ret));
        return ret;
    }
    
    ret = nvs_set_u8(handle, NVS_KEY_TARGET, (uint8_t)target);
    if (ret == ESP_OK) {
        ret = nvs_commit(handle);
        if (ret == ESP_OK) {
            TS_LOGI(TAG, "Saved USB MUX target to NVS: %d", target);
        }
    }
    
    nvs_close(handle);
    return ret;
}

// Index by the public route enum. The second selector is set first when
// asserting it, so two-pin transitions avoid ESP32 as an intermediate route.
static const int levels[][2] = {
    [TS_USB_MUX_ESP32]      = {0, 0},
    [TS_USB_MUX_AGX]        = {1, 0},
    [TS_USB_MUX_LPMU]       = {1, 1},
    [TS_USB_MUX_DISCONNECT] = {0, 1},
};

static ts_usb_mux_target_t read_route(void)
{
    if (!s_mux.configured) return TS_USB_MUX_UNKNOWN;
    int a = ts_gpio_get_level(s_mux.line[0]);
    int b = ts_gpio_get_level(s_mux.line[1]);
    for (int i = 0; i <= TS_USB_MUX_DISCONNECT; ++i) {
        if (levels[i][0] == a && levels[i][1] == b) return (ts_usb_mux_target_t)i;
    }
    return TS_USB_MUX_UNKNOWN;
}

static esp_err_t select_route(ts_usb_mux_target_t target)
{
    if (target < TS_USB_MUX_ESP32 || target > TS_USB_MUX_DISCONNECT) return ESP_ERR_INVALID_ARG;
    if (target == TS_USB_MUX_ESP32 && ts_maintenance_locked()) return ESP_ERR_NOT_ALLOWED;
    ts_usb_mux_target_t from = read_route();
    if (from == TS_USB_MUX_UNKNOWN) return ESP_ERR_INVALID_STATE;
    if (from == target) return ESP_OK;

    int first = levels[target][1];
    for (int i = 0; i < 2; ++i) {
        int line = first ^ i;
        if (levels[from][line] == levels[target][line]) continue;
        esp_err_t err = ts_gpio_set_level(s_mux.line[line], levels[target][line]);
        if (err != ESP_OK) return err;
    }
    return read_route() == target ? ESP_OK : ESP_FAIL;
}

esp_err_t ts_usb_mux_init(void)
{
    s_mux.initialized = true;
    return ESP_OK;
}

static void release_lines(void)
{
    s_mux.configured = false;
    for (int i = 0; i < 2; ++i) {
        if (s_mux.line[i]) ts_gpio_destroy(s_mux.line[i]);
        s_mux.line[i] = NULL;
    }
}

esp_err_t ts_usb_mux_deinit(void)
{
    ts_maintenance_enter();
    release_lines();
    s_mux.initialized = false;
    ts_maintenance_leave();
    return ESP_OK;
}

static esp_err_t configure_lines(const ts_usb_mux_pins_t *pins)
{
    const int gpio[] = {pins->gpio_sel0, pins->gpio_sel1};
    const ts_pin_function_t function[] = {TS_PIN_FUNC_USB_MUX_0, TS_PIN_FUNC_USB_MUX_1};
    for (int i = 0; i < 2; ++i) {
        if (ts_pin_manager_get_gpio(function[i]) != gpio[i] ||
            ts_pin_manager_get_function(gpio[i]) != function[i]) {
            TS_LOGE(TAG, "USB selector %d does not map to GPIO%d", i, gpio[i]);
            return ESP_ERR_INVALID_STATE;
        }
    }
    for (int i = 0; i < 2; ++i) {
        s_mux.line[i] = ts_gpio_create(function[i], "usb_mux");
        if (!s_mux.line[i] || ts_gpio_get_num(s_mux.line[i]) != gpio[i])
            return ESP_ERR_INVALID_STATE;
    }

    ts_usb_mux_target_t target = load_target_from_nvs();
    if (ts_maintenance_locked() && target == TS_USB_MUX_ESP32) target = TS_USB_MUX_DISCONNECT;
    for (int i = 0; i < 2; ++i) {
        int line = levels[target][1] ^ i;
        ts_gpio_config_t cfg = {
            .direction = TS_GPIO_DIR_BIDIRECTIONAL,
            .pull_mode = TS_GPIO_PULL_NONE,
            .intr_type = TS_GPIO_INTR_DISABLE,
            .drive = TS_GPIO_DRIVE_2,
            .initial_level = levels[target][line],
        };
        esp_err_t err = ts_gpio_configure(s_mux.line[line], &cfg);
        if (err != ESP_OK) return err;
    }
    s_mux.configured = true;
    return read_route() == target ? ESP_OK : ESP_FAIL;
}

esp_err_t ts_usb_mux_configure(const ts_usb_mux_pins_t *pins)
{
    if (!pins) return ESP_ERR_INVALID_ARG;
    ts_maintenance_enter();
    esp_err_t err = ESP_ERR_INVALID_STATE;
    if (s_mux.initialized && !s_mux.configured) {
        err = configure_lines(pins);
        if (err != ESP_OK) release_lines();
    }
    ts_maintenance_leave();
    return err;
}

esp_err_t ts_usb_mux_set_target(ts_usb_mux_target_t target)
{
    ts_maintenance_enter();
    esp_err_t err = select_route(target);
    if (err == ESP_OK) err = save_target_to_nvs(target);
    ts_maintenance_leave();
    return err;
}

esp_err_t ts_usb_mux_enforce_lock(void)
{
    ts_maintenance_enter();
    ts_usb_mux_target_t route = read_route();
    esp_err_t err = route == TS_USB_MUX_UNKNOWN ? ESP_ERR_INVALID_STATE : ESP_OK;
    if (route == TS_USB_MUX_ESP32) err = select_route(TS_USB_MUX_DISCONNECT);
    ts_maintenance_leave();
    return err;
}

ts_usb_mux_target_t ts_usb_mux_get_target(void)
{
    ts_maintenance_enter();
    ts_usb_mux_target_t route = read_route();
    ts_maintenance_leave();
    return route;
}

bool ts_usb_mux_is_configured(void)
{
    ts_maintenance_enter();
    bool configured = s_mux.configured;
    ts_maintenance_leave();
    return configured;
}
