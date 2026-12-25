/**
 * @file ts_led_preset.c
 * @brief Preset LED Device Instances
 */

#include "ts_led_preset.h"
#include "esp_attr.h"
#include "ts_led_private.h"
#include "ts_core.h"
#include "ts_led_effect.h"
#include "ts_led_image.h"
#include "ts_led_qrcode.h"
#include "ts_pin_manager.h"
#include "ts_log.h"
#include "ts_event.h"
#include "ts_config.h"
#include "nvs_flash.h"
#include "nvs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/idf_additions.h"
#include <string.h>

#define TAG "led_preset"

// NVS 命名空间（专门用于 LED 配置，避免与 ts_config 冲突）
#define LED_NVS_NAMESPACE "led_boot"

static ts_led_device_t s_touch = NULL;
static ts_led_device_t s_board = NULL;
static ts_led_device_t s_matrix = NULL;
static ts_led_layer_t s_status_layer = NULL;

esp_err_t ts_led_touch_init(void)
{
    // 暂时硬编码 GPIO，绕过 pin_manager (NVS 中可能有错误配置)
    // TODO: 清除 NVS 后恢复使用 pin_manager
    int gpio = 45;  // RM01 Touch LED GPIO
    TS_LOGI(TAG, "Touch LED: using hardcoded GPIO %d", gpio);
    
    ts_led_config_t cfg = TS_LED_DEFAULT_CONFIG();
    cfg.name = TS_LED_TOUCH_NAME;
    cfg.gpio_pin = gpio;
#ifdef CONFIG_TS_LED_TOUCH_COUNT
    cfg.led_count = CONFIG_TS_LED_TOUCH_COUNT;
#else
    cfg.led_count = 1;  // RM01: Single WS2812 touch indicator
#endif
#ifdef CONFIG_TS_LED_TOUCH_DEFAULT_BRIGHTNESS
    cfg.brightness = CONFIG_TS_LED_TOUCH_DEFAULT_BRIGHTNESS;
#else
    cfg.brightness = 80;
#endif
    cfg.layout = TS_LED_LAYOUT_STRIP;
    
    esp_err_t ret = ts_led_device_create(&cfg, &s_touch);
    if (ret == ESP_OK) {
        TS_LOGI(TAG, "Touch LED initialized: %d LEDs on GPIO %d", cfg.led_count, gpio);
    }
    return ret;
}

esp_err_t ts_led_board_init(void)
{
    // 暂时硬编码 GPIO，绕过 pin_manager (NVS 中可能有错误配置)
    int gpio = 42;  // RM01 Board LED GPIO
    TS_LOGI(TAG, "Board LED: using hardcoded GPIO %d", gpio);
    
    ts_led_config_t cfg = TS_LED_DEFAULT_CONFIG();
    cfg.name = TS_LED_BOARD_NAME;
    cfg.gpio_pin = gpio;
#ifdef CONFIG_TS_LED_BOARD_COUNT
    cfg.led_count = CONFIG_TS_LED_BOARD_COUNT;
#else
    cfg.led_count = 28;  // RM01: 28 LED strip
#endif
#ifdef CONFIG_TS_LED_BOARD_DEFAULT_BRIGHTNESS
    cfg.brightness = CONFIG_TS_LED_BOARD_DEFAULT_BRIGHTNESS;
#else
    cfg.brightness = 60;
#endif
    cfg.layout = TS_LED_LAYOUT_RING;

    esp_err_t ret = ts_led_device_create(&cfg, &s_board);
    if (ret == ESP_OK) {
        TS_LOGI(TAG, "Board LED initialized: %d LEDs on GPIO %d", cfg.led_count, gpio);
    }
    return ret;
}

esp_err_t ts_led_matrix_init(void)
{
    int gpio = ts_pin_manager_get_gpio(TS_PIN_FUNC_LED_MATRIX);
    TS_LOGI(TAG, "Matrix LED: pin_manager returned GPIO %d", gpio);
    if (gpio < 0 || gpio >= 46) {
        gpio = 9;  // Fallback to valid GPIO
        TS_LOGW(TAG, "Using fallback GPIO %d for Matrix LED", gpio);
    }
    
    ts_led_config_t cfg = TS_LED_DEFAULT_CONFIG();
    cfg.name = TS_LED_MATRIX_NAME;
    cfg.gpio_pin = gpio;
    cfg.layout = TS_LED_LAYOUT_MATRIX;
    
#ifdef CONFIG_TS_LED_MATRIX_WIDTH
    cfg.width = CONFIG_TS_LED_MATRIX_WIDTH;
#else
    cfg.width = 32;  // RM01: 32x32 matrix
#endif
#ifdef CONFIG_TS_LED_MATRIX_HEIGHT
    cfg.height = CONFIG_TS_LED_MATRIX_HEIGHT;
#else
    cfg.height = 32;  // RM01: 32x32 matrix
#endif
    cfg.led_count = cfg.width * cfg.height;
    cfg.scan = TS_LED_SCAN_ROWS;  // 非蛇形布线，所有行从左到右
    
#ifdef CONFIG_TS_LED_MATRIX_DEFAULT_BRIGHTNESS
    cfg.brightness = CONFIG_TS_LED_MATRIX_DEFAULT_BRIGHTNESS;
#else
    cfg.brightness = 50;
#endif
    
    esp_err_t ret = ts_led_device_create(&cfg, &s_matrix);
    if (ret == ESP_OK) {
        TS_LOGI(TAG, "Matrix LED initialized: %dx%d on GPIO %d", 
                cfg.width, cfg.height, gpio);
    }
    return ret;
}

esp_err_t ts_led_preset_init_all(void)
{
    esp_err_t ret;
    
    ret = ts_led_touch_init();
    if (ret != ESP_OK) TS_LOGW(TAG, "Touch LED init failed: %s", esp_err_to_name(ret));
    
    ret = ts_led_board_init();
    if (ret != ESP_OK) TS_LOGW(TAG, "Board LED init failed: %s", esp_err_to_name(ret));
    
    ret = ts_led_matrix_init();
    if (ret != ESP_OK) TS_LOGW(TAG, "Matrix LED init failed: %s", esp_err_to_name(ret));
    
    return ESP_OK;
}

ts_led_device_t ts_led_touch_get(void) { return s_touch; }
ts_led_device_t ts_led_board_get(void) { return s_board; }
ts_led_device_t ts_led_matrix_get(void) { return s_matrix; }

/* Status indicator colors */
static const ts_led_rgb_t s_status_colors[] = {
    [TS_LED_STATUS_IDLE]    = {0, 0, 64},
    [TS_LED_STATUS_BUSY]    = {64, 64, 0},
    [TS_LED_STATUS_SUCCESS] = {0, 64, 0},
    [TS_LED_STATUS_ERROR]   = {64, 0, 0},
    [TS_LED_STATUS_WARNING] = {64, 32, 0},
    [TS_LED_STATUS_NETWORK] = {0, 32, 64},
    [TS_LED_STATUS_USB]     = {32, 0, 64},
    [TS_LED_STATUS_BOOT]    = {64, 64, 64},
};

esp_err_t ts_led_set_status(ts_led_status_t status)
{
    if (status >= TS_LED_STATUS_MAX) return ESP_ERR_INVALID_ARG;
    
    ts_led_device_t dev = ts_led_touch_get();
    if (!dev) return ESP_ERR_INVALID_STATE;
    
    if (!s_status_layer) {
        ts_led_layer_config_t cfg = TS_LED_LAYER_DEFAULT_CONFIG();
        ts_led_layer_create(dev, &cfg, &s_status_layer);
    }
    
    if (s_status_layer) {
        ts_led_fill(s_status_layer, s_status_colors[status]);
    }
    
    return ESP_OK;
}

esp_err_t ts_led_clear_status(void)
{
    return ts_led_set_status(TS_LED_STATUS_IDLE);
}

esp_err_t ts_led_bind_event_status(uint32_t event_id, ts_led_status_t status,
                                    uint32_t duration_ms)
{
    return ESP_ERR_NOT_SUPPORTED;
}

/*===========================================================================*/
/*                          Boot Configuration                                */
/*===========================================================================*/

/* 当前运行的动画名称、速度和颜色（每设备一个） */
static char s_current_animation[3][32] = {{0}, {0}, {0}};
static char s_current_filter[3][32] = {{0}, {0}, {0}};
static uint8_t s_current_speed[3] = {0, 0, 0};
static uint8_t s_current_filter_speed[3] = {50, 50, 50};
static ts_led_rgb_t s_current_color[3] = {{0, 0, 0}, {0, 0, 0}, {0, 0, 0}};
static bool s_current_color_valid[3] = {false, false, false};
// Only the matrix accepts images and QR codes in LED presets.
enum { MATRIX = 2 };
static char s_current_image_path[128] EXT_RAM_BSS_ATTR;
static char s_current_qrcode[128] EXT_RAM_BSS_ATTR;
static char s_current_qrcode_bg[128] EXT_RAM_BSS_ATTR;
static char s_current_text[3][64] = {{0}, {0}, {0}};

/* 滤镜配置存储（每设备一个） */
static ts_led_effect_config_t s_current_filter_config[3] = {0};

// Older presets can have a name without a filter parameter blob.
static ts_led_effect_config_t legacy_filter(const char *filter)
{
    ts_led_effect_config_t cfg = {0};
    if (strcmp(filter, "pulse") == 0) {
        cfg.type = TS_LED_EFFECT_PULSE;
        cfg.params.pulse.frequency = 0.5f;
        cfg.params.pulse.min_level = 20;
        cfg.params.pulse.max_level = 255;
    } else if (strcmp(filter, "blink") == 0) {
        cfg.type = TS_LED_EFFECT_BLINK;
        cfg.params.blink.on_time_ms = 500;
        cfg.params.blink.off_time_ms = 500;
    } else if (strcmp(filter, "breathing") == 0) {
        cfg.type = TS_LED_EFFECT_BREATHING;
        cfg.params.breathing.frequency = 0.3f;
        cfg.params.breathing.min_level = 10;
        cfg.params.breathing.max_level = 255;
    } else if (strcmp(filter, "color-shift") == 0) {
        cfg.type = TS_LED_EFFECT_COLOR_SHIFT;
        cfg.params.color_shift.speed = 90.0f;
    } else if (strcmp(filter, "scanline") == 0) {
        cfg.type = TS_LED_EFFECT_SCANLINE;
        cfg.params.scanline.speed = 50.0f;
        cfg.params.scanline.width = 3;
        cfg.params.scanline.intensity = 200;
    } else if (strcmp(filter, "wave") == 0) {
        cfg.type = TS_LED_EFFECT_WAVE;
        cfg.params.wave.speed = 50.0f;
        cfg.params.wave.wavelength = 8.0f;
        cfg.params.wave.amplitude = 128;
    } else if (strcmp(filter, "glitch") == 0) {
        cfg.type = TS_LED_EFFECT_GLITCH;
        cfg.params.glitch.intensity = 50;
        cfg.params.glitch.frequency = 10;
    } else if (strcmp(filter, "grayscale") == 0) {
        cfg.type = TS_LED_EFFECT_GRAYSCALE;
    } else if (strcmp(filter, "invert") == 0) {
        cfg.type = TS_LED_EFFECT_INVERT;
    } else if (strcmp(filter, "rainbow") == 0) {
        cfg.type = TS_LED_EFFECT_RAINBOW;
        cfg.params.rainbow.speed = 50.0f;
        cfg.params.rainbow.saturation = 255;
    } else if (strcmp(filter, "sparkle") == 0) {
        cfg.type = TS_LED_EFFECT_SPARKLE;
        cfg.params.sparkle.density = 50;
        cfg.params.sparkle.decay = 230;
    } else if (strcmp(filter, "plasma") == 0) {
        cfg.type = TS_LED_EFFECT_PLASMA;
        cfg.params.plasma.speed = 5.0f;
        cfg.params.plasma.scale = 20;
    } else if (strcmp(filter, "sepia") == 0) {
        cfg.type = TS_LED_EFFECT_SEPIA;
    } else if (strcmp(filter, "posterize") == 0) {
        cfg.type = TS_LED_EFFECT_POSTERIZE;
        cfg.params.posterize.levels = 4;
    } else if (strcmp(filter, "contrast") == 0) {
        cfg.type = TS_LED_EFFECT_CONTRAST;
        cfg.params.contrast.amount = 50;
    }
    
    return cfg;
}

/* 设备名称到索引的映射 */
static int get_device_index(const char *name)
{
    if (!name) return -1;
    if (strcmp(name, "touch") == 0 || strcmp(name, TS_LED_TOUCH_NAME) == 0) return 0;
    if (strcmp(name, "board") == 0 || strcmp(name, TS_LED_BOARD_NAME) == 0) return 1;
    if (strcmp(name, "matrix") == 0 || strcmp(name, TS_LED_MATRIX_NAME) == 0) return MATRIX;
    return -1;
}

/* NVS 键名缩写（最长15字符限制）*/
static const char *get_nvs_prefix(int idx)
{
    static const char *prefixes[] = {"led.tch", "led.brd", "led.mat"};
    if (idx >= 0 && idx < 3) return prefixes[idx];
    return "led.unk";
}

static ts_led_device_t get_device_by_index(int idx)
{
    switch (idx) {
        case 0: return s_touch;
        case 1: return s_board;
        case 2: return s_matrix;
        default: return NULL;
    }
}

/* 记录当前运行的动画（供保存用） */
void ts_led_preset_set_current_animation(const char *device_name, const char *animation, uint8_t speed)
{
    int idx = get_device_index(device_name);
    if (idx >= 0) {
        if (animation) {
            strncpy(s_current_animation[idx], animation, sizeof(s_current_animation[idx]) - 1);
            s_current_animation[idx][sizeof(s_current_animation[idx]) - 1] = '\0';
            if (idx == MATRIX && animation[0]) {
                s_current_image_path[0] = '\0';
                s_current_qrcode[0] = '\0';
                s_current_qrcode_bg[0] = '\0';
            }
        } else {
            s_current_animation[idx][0] = '\0';
        }
        s_current_speed[idx] = speed;
    }
}

/* 记录当前运行的后处理效果（供保存用） */
void ts_led_preset_set_current_filter(const char *device_name, const char *filter, uint8_t speed)
{
    int idx = get_device_index(device_name);
    if (idx >= 0) {
        if (filter) {
            strncpy(s_current_filter[idx], filter, sizeof(s_current_filter[idx]) - 1);
            s_current_filter_speed[idx] = speed > 0 ? speed : 50;
        } else {
            s_current_filter[idx][0] = '\0';
            s_current_filter_speed[idx] = 50;
            memset(&s_current_filter_config[idx], 0, sizeof(s_current_filter_config[idx]));
        }
    }
}

/* 设置当前滤镜的完整配置（供API调用） */
void ts_led_preset_set_current_filter_config(const char *device_name, const ts_led_effect_config_t *config)
{
    int idx = get_device_index(device_name);
    if (idx >= 0 && config) {
        s_current_filter_config[idx] = *config;
        TS_LOGI(TAG, "Updated filter config for %s: type=%d", device_name, config->type);
    }
}

/* 记录当前显示的 QR 码内容 */
void ts_led_preset_set_current_qrcode(const char *device_name, const char *text)
{
    if (get_device_index(device_name) != MATRIX) return;
    strncpy(s_current_qrcode, text ? text : "", sizeof(s_current_qrcode) - 1);
    s_current_qrcode[sizeof(s_current_qrcode) - 1] = '\0';
    if (text) {
        s_current_animation[MATRIX][0] = '\0';
        s_current_image_path[0] = '\0';
    } else {
        s_current_qrcode_bg[0] = '\0';
    }
}

void ts_led_preset_set_current_qrcode_bg(const char *device_name, const char *bg_path)
{
    if (get_device_index(device_name) == MATRIX) {
        strncpy(s_current_qrcode_bg, bg_path ? bg_path : "", sizeof(s_current_qrcode_bg) - 1);
        s_current_qrcode_bg[sizeof(s_current_qrcode_bg) - 1] = '\0';
    }
}

/* 记录当前显示的文本内容 */
void ts_led_preset_set_current_text(const char *device_name, const char *text)
{
    int idx = get_device_index(device_name);
    if (idx >= 0) {
        if (text) {
            strncpy(s_current_text[idx], text, sizeof(s_current_text[idx]) - 1);
        } else {
            s_current_text[idx][0] = '\0';
        }
    }
}

/* 兼容旧 API：set_current_effect 映射到 set_current_animation */
void ts_led_preset_set_current_effect(const char *device_name, const char *effect, uint8_t speed)
{
    ts_led_preset_set_current_animation(device_name, effect, speed);
}

/* 记录当前运行特效的颜色 */
void ts_led_preset_set_current_color(const char *device_name, ts_led_rgb_t color)
{
    int idx = get_device_index(device_name);
    if (idx >= 0) {
        s_current_color[idx] = color;
        s_current_color_valid[idx] = true;
    }
}

/* 清除当前特效颜色记录 */
void ts_led_preset_clear_current_color(const char *device_name)
{
    int idx = get_device_index(device_name);
    if (idx >= 0) {
        s_current_color_valid[idx] = false;
    }
}

/* 记录当前图像路径 */
void ts_led_preset_set_current_image(const char *device_name, const char *path)
{
    if (get_device_index(device_name) != MATRIX) return;
    strncpy(s_current_image_path, path ? path : "", sizeof(s_current_image_path) - 1);
    s_current_image_path[sizeof(s_current_image_path) - 1] = '\0';
    if (path) {
        s_current_animation[MATRIX][0] = '\0';
        s_current_qrcode[0] = '\0';
        s_current_qrcode_bg[0] = '\0';
    }
}

void ts_led_preset_clear_current_image(const char *device_name)
{
    if (get_device_index(device_name) == MATRIX) s_current_image_path[0] = '\0';
}

esp_err_t ts_led_save_boot_config(const char *device_name)
{
    int idx = get_device_index(device_name);
    if (idx < 0) {
        TS_LOGE(TAG, "Unknown device: %s", device_name ? device_name : "NULL");
        return ESP_ERR_INVALID_ARG;
    }
    
    ts_led_device_t dev = get_device_by_index(idx);
    if (!dev) {
        TS_LOGE(TAG, "Device %s not initialized", device_name);
        return ESP_ERR_INVALID_STATE;
    }
    
    const char *nvs_prefix = get_nvs_prefix(idx);
    char key[16];  // NVS 最大 15 字符 + null
    
    // 直接使用 NVS API 保存（绕过 ts_config，确保立即持久化）
    nvs_handle_t nvs;
    esp_err_t ret = nvs_open(LED_NVS_NAMESPACE, NVS_READWRITE, &nvs);
    if (ret != ESP_OK) {
        TS_LOGE(TAG, "Failed to open NVS: %s", esp_err_to_name(ret));
        return ret;
    }
    
    // 保存动画名称
    snprintf(key, sizeof(key), "%s.ef", nvs_prefix);
    nvs_set_str(nvs, key, s_current_animation[idx]);
    
    // 保存后处理效果（filter）名称
    snprintf(key, sizeof(key), "%s.flt", nvs_prefix);
    if (s_current_filter[idx][0]) {
        nvs_set_str(nvs, key, s_current_filter[idx]);
    } else {
        nvs_erase_key(nvs, key);  // 无 filter 时删除键
    }
    
    // 保存速度
    snprintf(key, sizeof(key), "%s.sp", nvs_prefix);
    nvs_set_u8(nvs, key, s_current_speed[idx]);
    
    // 保存亮度
    snprintf(key, sizeof(key), "%s.br", nvs_prefix);
    nvs_set_u8(nvs, key, ts_led_device_get_brightness(dev));
    
    // 保存启用标志
    snprintf(key, sizeof(key), "%s.en", nvs_prefix);
    nvs_set_u8(nvs, key, ts_led_device_is_enabled(dev));
    
    // 旧 QR 配置的 clr 可能是先前动画的颜色；QR 使用独立键，内存仍复用当前颜色。
    bool qrcode = idx == MATRIX && s_current_qrcode[0] != '\0';
    snprintf(key, sizeof(key), "%s.%s", nvs_prefix, qrcode ? "clr" : "qrclr");
    nvs_erase_key(nvs, key);
    snprintf(key, sizeof(key), "%s.%s", nvs_prefix, qrcode ? "qrclr" : "clr");
    if (s_current_color_valid[idx]) {
        uint32_t color_val = (s_current_color[idx].r << 16) | 
                             (s_current_color[idx].g << 8) | 
                             s_current_color[idx].b;
        nvs_set_u32(nvs, key, color_val);
    } else {
        nvs_erase_key(nvs, key);
    }
    
    // 保存图像路径（如果有）
    snprintf(key, sizeof(key), "%s.img", nvs_prefix);
    if (idx == MATRIX && s_current_image_path[0]) {
        nvs_set_str(nvs, key, s_current_image_path);
    } else {
        nvs_erase_key(nvs, key);  // 无图像时删除键
    }
    
    // 保存 QR Code 文本（如果有）
    snprintf(key, sizeof(key), "%s.qr", nvs_prefix);
    if (qrcode) {
        nvs_set_str(nvs, key, s_current_qrcode);
    } else {
        nvs_erase_key(nvs, key);  // 无 QR Code 时删除键
    }
    
    // 保存 QR Code 背景图路径（如果有）
    snprintf(key, sizeof(key), "%s.qrbg", nvs_prefix);
    if (qrcode && s_current_qrcode_bg[0]) {
        nvs_set_str(nvs, key, s_current_qrcode_bg);
    } else {
        nvs_erase_key(nvs, key);  // 无背景图时删除键
    }
    
    // 保存滤镜速度
    snprintf(key, sizeof(key), "%s.fsp", nvs_prefix);
    nvs_set_u8(nvs, key, s_current_filter_speed[idx]);
    
    // 保存滤镜配置（作为 blob）
    snprintf(key, sizeof(key), "%s.fpm", nvs_prefix);
    if (s_current_filter[idx][0]) {
        esp_err_t blob_ret = nvs_set_blob(nvs, key, &s_current_filter_config[idx], sizeof(ts_led_effect_config_t));
        TS_LOGI(TAG, "Saving filter config for %s: filter='%s', type=%d, ret=%s",
                device_name, s_current_filter[idx], s_current_filter_config[idx].type, esp_err_to_name(blob_ret));
    } else {
        nvs_erase_key(nvs, key);  // 无滤镜时删除参数
    }
    
    // 提交更改
    ret = nvs_commit(nvs);
    nvs_close(nvs);
    
    if (ret != ESP_OK) {
        TS_LOGE(TAG, "Failed to commit NVS: %s", esp_err_to_name(ret));
        return ret;
    }
    
    TS_LOGI(TAG, "Saved LED preset for %s", device_name);
    return ESP_OK;
}

esp_err_t ts_led_get_current_state(const char *device_name, ts_led_boot_config_t *state)
{
    if (!state) return ESP_ERR_INVALID_ARG;
    
    int idx = get_device_index(device_name);
    if (idx < 0) {
        return ESP_ERR_INVALID_ARG;
    }
    
    ts_led_device_t dev = get_device_by_index(idx);
    if (!dev) {
        return ESP_ERR_INVALID_STATE;
    }
    
    memset(state, 0, sizeof(*state));
    
    // 复制当前动画名
    strncpy(state->animation, s_current_animation[idx], sizeof(state->animation) - 1);
    
    // 复制当前 filter
    strncpy(state->filter, s_current_filter[idx], sizeof(state->filter) - 1);
    
    if (idx == MATRIX) {
        memcpy(state->image_path, s_current_image_path, sizeof(state->image_path));
        memcpy(state->qrcode_text, s_current_qrcode, sizeof(state->qrcode_text));
        memcpy(state->qrcode_bg, s_current_qrcode_bg, sizeof(state->qrcode_bg));
    }

    // 速度
    state->speed = s_current_speed[idx];
    state->filter_speed = s_current_filter_speed[idx];
    
    // 亮度
    state->brightness = ts_led_device_get_brightness(dev);
    
    // 颜色
    if (s_current_color_valid[idx]) {
        state->color = s_current_color[idx];
    }
    
    state->enabled = ts_led_device_is_enabled(dev);
    
    return ESP_OK;
}

esp_err_t ts_led_save_all_boot_config(void)
{
    esp_err_t ret = ESP_OK;
    
    if (s_touch) {
        esp_err_t r = ts_led_save_boot_config("touch");
        if (r != ESP_OK) ret = r;
    }
    if (s_board) {
        esp_err_t r = ts_led_save_boot_config("board");
        if (r != ESP_OK) ret = r;
    }
    if (s_matrix) {
        esp_err_t r = ts_led_save_boot_config("matrix");
        if (r != ESP_OK) ret = r;
    }
    
    return ret;
}

typedef struct {
    char name[32];
    uint8_t speed;
    ts_led_effect_config_t config;
} boot_filter_t;

static esp_err_t read_boot_config(int idx, ts_led_boot_config_t *cfg, boot_filter_t *filter, bool *has_color)
{
    const char *prefix = get_nvs_prefix(idx);
    char key[16];
    nvs_handle_t nvs;
    memset(cfg, 0, sizeof(*cfg));
    if (nvs_open(LED_NVS_NAMESPACE, NVS_READONLY, &nvs) != ESP_OK) return ESP_ERR_NOT_FOUND;

    snprintf(key, sizeof(key), "%s.en", prefix);
    uint8_t enabled;
    if (nvs_get_u8(nvs, key, &enabled) != ESP_OK) {
        nvs_close(nvs);
        return ESP_ERR_NOT_FOUND;
    }
    cfg->enabled = enabled != 0;
    cfg->brightness = 128;
    snprintf(key, sizeof(key), "%s.br", prefix);
    nvs_get_u8(nvs, key, &cfg->brightness);
    snprintf(key, sizeof(key), "%s.sp", prefix);
    nvs_get_u8(nvs, key, &cfg->speed);
    cfg->filter_speed = 50;
    snprintf(key, sizeof(key), "%s.fsp", prefix);
    nvs_get_u8(nvs, key, &cfg->filter_speed);

    size_t len = sizeof(cfg->animation);
    snprintf(key, sizeof(key), "%s.ef", prefix);
    nvs_get_str(nvs, key, cfg->animation, &len);
    len = sizeof(cfg->filter);
    snprintf(key, sizeof(key), "%s.flt", prefix);
    nvs_get_str(nvs, key, cfg->filter, &len);
    if (idx == MATRIX) {
        len = sizeof(cfg->image_path);
        snprintf(key, sizeof(key), "%s.img", prefix);
        nvs_get_str(nvs, key, cfg->image_path, &len);
        len = sizeof(cfg->qrcode_text);
        snprintf(key, sizeof(key), "%s.qr", prefix);
        nvs_get_str(nvs, key, cfg->qrcode_text, &len);
        len = sizeof(cfg->qrcode_bg);
        snprintf(key, sizeof(key), "%s.qrbg", prefix);
        nvs_get_str(nvs, key, cfg->qrcode_bg, &len);
    }
    uint32_t rgb = cfg->qrcode_text[0] ? 0xffffff : 0;
    snprintf(key, sizeof(key), "%s.%s", prefix, cfg->qrcode_text[0] ? "qrclr" : "clr");
    *has_color = nvs_get_u32(nvs, key, &rgb) == ESP_OK;
    cfg->color = (ts_led_rgb_t){rgb >> 16, rgb >> 8, rgb};

    if (filter && cfg->filter[0]) {
        memcpy(filter->name, cfg->filter, sizeof(filter->name));
        filter->speed = cfg->filter_speed;
        len = sizeof(filter->config);
        snprintf(key, sizeof(key), "%s.fpm", prefix);
        if (nvs_get_blob(nvs, key, &filter->config, &len) != ESP_OK ||
            len != sizeof(filter->config) || filter->config.type == TS_LED_EFFECT_NONE)
            filter->config = legacy_filter(cfg->filter);
    }
    nvs_close(nvs);
    return ESP_OK;
}

esp_err_t ts_led_get_boot_config(const char *device_name, ts_led_boot_config_t *cfg)
{
    int idx = get_device_index(device_name);
    if (idx < 0 || !cfg) return ESP_ERR_INVALID_ARG;
    bool has_color;
    return read_boot_config(idx, cfg, NULL, &has_color);
}

static esp_err_t restore_filter(ts_led_layer_t layer, const boot_filter_t *filter)
{
    esp_err_t ret = ts_led_layer_set_effect(layer, &filter->config);
    if (ret == ESP_OK) {
        const char *name = layer->device->name;
        ts_led_preset_set_current_filter(name, filter->name[0] ? filter->name : NULL, filter->speed);
        ts_led_preset_set_current_filter_config(name, &filter->config);
    }
    return ret;
}

typedef struct {
    ts_led_layer_t layer;
    uint32_t request;
    boot_filter_t filter;
    char path[sizeof(s_current_image_path)];
} boot_image_t;

static void delayed_image_load(void *arg);

// Publish preset metadata only for the selection that won the SD read.
static esp_err_t restore_image(boot_image_t *image, bool allow_retry)
{
    ts_led_layer_t layer = image->layer;
    ts_led_device_t dev = layer->device;
    esp_err_t ret = ts_led_image_play_reserved(layer, image->path, TS_LED_IMG_CENTER_IMAGE,
                                               NULL, &image->request);
    if (ret == ESP_ERR_NOT_FOUND && allow_retry) {
        boot_image_t *job = TS_MALLOC_PSRAM(sizeof(*job));
        if (job) {
            *job = *image;
            if (xTaskCreateWithCaps(delayed_image_load, "led_img_delay", 6144, job, 3, NULL,
                                    MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT) == pdPASS) return ESP_OK;
            free(job);
        }
        ret = ESP_ERR_NO_MEM;
    }

    ts_led_lock(dev);
    if (ret == ESP_OK && layer->source_id == image->request) {
        ts_led_preset_set_current_image(dev->name, image->path);
        ret = restore_filter(layer, &image->filter);
    }
    --layer->image_readers;
    ts_led_unlock(dev);
    return ret;
}

static void delayed_image_load(void *arg)
{
    vTaskDelay(pdMS_TO_TICKS(1000));
    esp_err_t ret = restore_image(arg, false);
    if (ret != ESP_OK && ret != ESP_ERR_INVALID_STATE)
        TS_LOGW(TAG, "Delayed image load failed: %s", esp_err_to_name(ret));
    free(arg);
    vTaskDeleteWithCaps(NULL);
}

esp_err_t ts_led_load_boot_config(const char *device_name)
{
    int idx = get_device_index(device_name);
    if (idx < 0) return ESP_ERR_INVALID_ARG;
    ts_led_device_t dev = get_device_by_index(idx);
    if (!dev) return ESP_ERR_INVALID_STATE;

    ts_led_boot_config_t cfg;
    boot_filter_t filter = {0};
    bool has_color;
    esp_err_t ret = read_boot_config(idx, &cfg, &filter, &has_color);
    if (ret != ESP_OK) return ret;

    ts_led_device_set_enabled(dev, cfg.enabled);
    ts_led_device_set_brightness(dev, cfg.brightness);
    if (!cfg.qrcode_text[0] && !cfg.image_path[0] && !cfg.animation[0] && !filter.name[0]) return ESP_OK;
    ts_led_layer_t layer = ts_led_layer_get(dev, 0);
    if (!layer) return ESP_ERR_NO_MEM;
    if (cfg.qrcode_text[0]) {
        ts_led_qr_config_t qr = TS_LED_QR_DEFAULT_CONFIG();
        qr.text = cfg.qrcode_text;
        qr.fg_color = cfg.color;
        qr.version_min = 1;
        qr.version_max = 4;
        qr.center = true;
        if (cfg.qrcode_bg[0])
            ts_led_image_load(cfg.qrcode_bg, TS_LED_IMG_FMT_AUTO, &qr.bg_image);
        ts_led_qr_result_t result;
        ret = ts_led_qrcode_show_on_device(TS_LED_MATRIX_NAME, &qr, &result);
        if (qr.bg_image) ts_led_image_free(qr.bg_image);
        if (ret != ESP_OK) return ret;
        ts_led_preset_set_current_qrcode(device_name, cfg.qrcode_text);
        ts_led_preset_set_current_qrcode_bg(device_name, cfg.qrcode_bg);
        ts_led_preset_set_current_color(device_name, cfg.color);
    } else if (cfg.image_path[0]) {
        boot_image_t image = {.layer = layer, .filter = filter};
        memcpy(image.path, cfg.image_path, sizeof(image.path));
        ts_led_lock(dev);
        image.request = ++layer->source_id;
        ++layer->image_readers;
        ts_led_unlock(dev);
        // Only SD can mount late. The retry task's PSRAM stack cannot access internal flash.
        bool retry_sd = false;
#ifdef CONFIG_TS_STORAGE_SD_MOUNT_POINT
        static const char sd_root[] = CONFIG_TS_STORAGE_SD_MOUNT_POINT "/";
        retry_sd = strncmp(image.path, sd_root, sizeof(sd_root) - 1) == 0;
#endif
        return restore_image(&image, retry_sd);
    } else if (cfg.animation[0]) {
        const ts_led_animation_def_t *effect = ts_led_animation_get_builtin(cfg.animation);
        if (!effect) return ESP_ERR_NOT_FOUND;
        ts_led_animation_def_t anim = *effect;
        anim.speed = cfg.speed;
        if (has_color) anim.user_data = &cfg.color;
        ret = ts_led_animation_start(layer, &anim);
        if (ret != ESP_OK) return ret;
        ts_led_preset_set_current_animation(device_name, cfg.animation, cfg.speed);
        if (has_color) ts_led_preset_set_current_color(device_name, cfg.color);
        else ts_led_preset_clear_current_color(device_name);
    }
    return restore_filter(layer, &filter);
}

esp_err_t ts_led_load_all_boot_config(void)
{
    TS_LOGI(TAG, "Loading LED boot configurations...");
    
    ts_led_load_boot_config("touch");
    ts_led_load_boot_config("board");
    ts_led_load_boot_config("matrix");
    
    return ESP_OK;
}

esp_err_t ts_led_clear_boot_config(const char *device_name)
{
    if (device_name) {
        int idx = get_device_index(device_name);
        if (idx < 0) return ESP_ERR_INVALID_ARG;
        
        const char *nvs_prefix = get_nvs_prefix(idx);
        char key[16];  // NVS 最大 15 字符 + null
        
        nvs_handle_t nvs;
        esp_err_t ret = nvs_open(LED_NVS_NAMESPACE, NVS_READWRITE, &nvs);
        if (ret != ESP_OK) {
            return ret;
        }
        
        snprintf(key, sizeof(key), "%s.en", nvs_prefix);
        nvs_erase_key(nvs, key);
        snprintf(key, sizeof(key), "%s.ef", nvs_prefix);
        nvs_erase_key(nvs, key);
        snprintf(key, sizeof(key), "%s.flt", nvs_prefix);
        nvs_erase_key(nvs, key);
        snprintf(key, sizeof(key), "%s.sp", nvs_prefix);
        nvs_erase_key(nvs, key);
        snprintf(key, sizeof(key), "%s.br", nvs_prefix);
        nvs_erase_key(nvs, key);
        snprintf(key, sizeof(key), "%s.img", nvs_prefix);
        nvs_erase_key(nvs, key);
        snprintf(key, sizeof(key), "%s.clr", nvs_prefix);
        nvs_erase_key(nvs, key);
        snprintf(key, sizeof(key), "%s.qrclr", nvs_prefix);
        nvs_erase_key(nvs, key);
        
        nvs_commit(nvs);
        nvs_close(nvs);
        TS_LOGI(TAG, "Cleared boot config for %s", device_name);
    } else {
        // 清除所有
        ts_led_clear_boot_config("touch");
        ts_led_clear_boot_config("board");
        ts_led_clear_boot_config("matrix");
    }
    
    return ESP_OK;
}
