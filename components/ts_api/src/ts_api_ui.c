/**
 * @file ts_api_ui.c
 * @brief UI Configuration API Handlers
 * 
 * WebUI 配置持久化 API
 * - ui.widgets.get: 获取数据监控组件配置
 * - ui.widgets.set: 保存数据监控组件配置
 * 
 * - ui.quick_order.get/set: 设备级快捷卡片顺序
 * 组件与快捷卡片分别保存在系统 NVS 的 ts_ui/widgets 和 ts_ui/quick_order。
 * 升级时旧 SD 配置由系统迁移统一导入；此 API 不再同步 SD。
 *
 * @author TianShanOS Team
 * @version 1.0.0
 */

#include "ts_api.h"
#include "ts_automation_document.h"
#include "ts_rule_codec.h"
#include "ts_log.h"
#include "nvs.h"
#include "cJSON.h"
#include "esp_heap_caps.h"
#include <stdatomic.h>
#include <string.h>

#define TAG "api_ui"

#define UI_NVS_NS          "ts_ui"
#define UI_WIDGETS_NVS_KEY "widgets"
#define UI_ORDER_NVS_KEY   "quick_order"
#define UI_WIDGETS_MAX_SIZE 4000
/* Compact array: each ID byte needs at most two bytes after JSON escaping. */
#define UI_ORDER_MAX_SIZE (1u + ts_auto_config_limit(TS_AUTO_CONFIG_RULE) * (2u * (TS_AUTO_NAME_MAX_LEN - 1u) + 3u))

static _Atomic uint32_t s_order_revision;

uint32_t ts_api_quick_order_revision(void)
{
    return atomic_load_explicit(&s_order_revision, memory_order_acquire);
}

/*===========================================================================*/
/*                          Helper Functions                                  */
/*===========================================================================*/

/**
 * @brief 从 NVS 加载一份 UI 配置
 * @return ESP_ERR_NVS_NOT_FOUND only when the configuration does not exist.
 */
static esp_err_t load_ui_json(const char *key, size_t max_size, cJSON **out)
{
    *out = NULL;
    nvs_handle_t handle;
    esp_err_t ret = nvs_open(UI_NVS_NS, NVS_READONLY, &handle);
    if (ret != ESP_OK) {
        return ret;
    }
    
    /* 获取数据大小 */
    size_t size = 0;
    ret = nvs_get_blob(handle, key, NULL, &size);
    if (ret != ESP_OK || size == 0 || (max_size && size > max_size)) {
        nvs_close(handle);
        return ret == ESP_OK ? ESP_ERR_INVALID_RESPONSE : ret;
    }
    
    /* 读取数据 */
    char *content = heap_caps_malloc(size + 1, MALLOC_CAP_SPIRAM);
    if (!content) {
        content = malloc(size + 1);
    }
    if (!content) {
        nvs_close(handle);
        return ESP_ERR_NO_MEM;
    }
    
    ret = nvs_get_blob(handle, key, content, &size);
    nvs_close(handle);
    
    if (ret != ESP_OK) {
        free(content);
        return ret;
    }
    content[size] = '\0';
    
    /* 解析 JSON */
    *out = cJSON_Parse(content);
    free(content);
    return *out ? ESP_OK : ESP_ERR_INVALID_RESPONSE;
}

static esp_err_t save_ui_json(const char *key, size_t max_size, const cJSON *json)
{
    /* 生成 JSON 字符串 */
    char *content = cJSON_PrintUnformatted(json);
    if (!content) {
        return ESP_ERR_NO_MEM;
    }
    
    size_t len = strlen(content);
    if (len > max_size) {
        TS_LOGW(TAG, "Config too large for NVS: %zu > %zu", len, max_size);
        cJSON_free(content);
        return ESP_ERR_INVALID_SIZE;
    }
    
    /* 打开 NVS */
    nvs_handle_t handle;
    esp_err_t ret = nvs_open(UI_NVS_NS, NVS_READWRITE, &handle);
    if (ret != ESP_OK) {
        TS_LOGW(TAG, "Failed to open NVS: %s", esp_err_to_name(ret));
        cJSON_free(content);
        return ret;
    }
    
    /* 写入 blob */
    ret = nvs_set_blob(handle, key, content, len);
    if (ret == ESP_OK) {
        ret = nvs_commit(handle);
    }
    
    nvs_close(handle);
    cJSON_free(content);
    
    if (ret == ESP_OK) {
        TS_LOGI(TAG, "Saved %s to NVS (%zu bytes)", key, len);
    }
    
    return ret;
}

/*===========================================================================*/
/*                          API Handlers                                      */
/*===========================================================================*/

/**
 * @brief ui.widgets.get - 获取数据监控组件配置
 * 
 * 从系统 NVS 读取；首次使用返回空配置
 * 
 * @return JSON:
 * {
 *   "widgets": [...],
 *   "refresh_interval": 5000,
 *   "source": "nvs" | "default"
 * }
 */
static esp_err_t api_ui_widgets_get(const cJSON *params, ts_api_result_t *result)
{
    (void)params;
    
    cJSON *config = NULL;
    const char *source = "default";
    
    /* Legacy SD imports preserve the full file. Only compact writes are capped. */
    esp_err_t ret = load_ui_json(UI_WIDGETS_NVS_KEY, 0, &config);
    if (ret == ESP_OK) {
        source = "nvs";
        if (!cJSON_IsObject(config) || !cJSON_IsArray(cJSON_GetObjectItem(config, "widgets")))
            ret = ESP_ERR_INVALID_RESPONSE;
    }
    if (ret != ESP_OK && ret != ESP_ERR_NVS_NOT_FOUND) {
        cJSON_Delete(config);
        ts_api_result_error(result, ret == ESP_ERR_NO_MEM ? TS_API_ERR_NO_MEM : TS_API_ERR_INTERNAL,
                            "widgets_load_failed");
        return ret;
    }

    /* 构建响应 */
    cJSON *data = cJSON_CreateObject();
    if (!data) {
        cJSON_Delete(config);
        ts_api_result_error(result, TS_API_ERR_NO_MEM, "widgets_load_failed");
        return ESP_ERR_NO_MEM;
    }
    
    const cJSON *widgets = config ? cJSON_GetObjectItem(config, "widgets") : NULL;
    const cJSON *interval = config ? cJSON_GetObjectItem(config, "refresh_interval") : NULL;
    cJSON *copy = widgets ? cJSON_Duplicate(widgets, true) : cJSON_CreateArray();
    bool built = copy && cJSON_AddItemToObject(data, "widgets", copy);
    if (!built) cJSON_Delete(copy);
    built = built && cJSON_AddNumberToObject(data, "refresh_interval", cJSON_IsNumber(interval) ? interval->valueint : 5000);
    built = built && cJSON_AddStringToObject(data, "source", source);
    cJSON_Delete(config);
    if (!built) {
        cJSON_Delete(data);
        ts_api_result_error(result, TS_API_ERR_NO_MEM, "widgets_load_failed");
        return ESP_ERR_NO_MEM;
    }
    
    ts_api_result_ok(result, data);
    TS_LOGI(TAG, "Loaded UI widgets config (source: %s)", source);
    return ESP_OK;
}

/**
 * @brief ui.widgets.set - 保存数据监控组件配置
 * 
 * 保存到系统 NVS
 * 
 * @param params JSON:
 * {
 *   "widgets": [...],
 *   "refresh_interval": 5000
 * }
 */
static esp_err_t api_ui_widgets_set(const cJSON *params, ts_api_result_t *result)
{
    if (!params) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing parameters");
        return ESP_ERR_INVALID_ARG;
    }
    
    /* 构建配置对象 */
    cJSON *config = cJSON_CreateObject();
    
    /* 复制 widgets 数组 */
    cJSON *widgets = cJSON_GetObjectItem(params, "widgets");
    if (widgets && cJSON_IsArray(widgets)) {
        cJSON_AddItemToObject(config, "widgets", cJSON_Duplicate(widgets, true));
    } else {
        cJSON_AddArrayToObject(config, "widgets");
    }
    
    /* 复制刷新间隔 */
    cJSON *interval = cJSON_GetObjectItem(params, "refresh_interval");
    if (interval && cJSON_IsNumber(interval)) {
        cJSON_AddNumberToObject(config, "refresh_interval", interval->valueint);
    } else {
        cJSON_AddNumberToObject(config, "refresh_interval", 5000);
    }
    
    /* 系统设置只写系统配置区。 */
    esp_err_t nvs_ret = save_ui_json(UI_WIDGETS_NVS_KEY, UI_WIDGETS_MAX_SIZE, config);
    
    cJSON_Delete(config);
    
    /* 响应 */
    cJSON *data = cJSON_CreateObject();
    cJSON_AddBoolToObject(data, "nvs_saved", nvs_ret == ESP_OK);
    
    if (nvs_ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_INTERNAL, "Failed to save config");
        cJSON_Delete(data);
        return ESP_FAIL;
    }
    
    ts_api_result_ok(result, data);
    TS_LOGI(TAG, "Saved UI widgets config to system NVS");
    return ESP_OK;
}

static bool valid_quick_order(const cJSON *order)
{
    if (!cJSON_IsArray(order) || cJSON_GetArraySize(order) > ts_auto_config_limit(TS_AUTO_CONFIG_RULE))
        return false;

    const cJSON *item;
    cJSON_ArrayForEach(item, order) {
        const char *id = cJSON_GetStringValue(item);
        if (!ts_rule_id_valid(id)) return false;
        for (const cJSON *prev = order->child; prev != item; prev = prev->next) {
            if (!strcmp(prev->valuestring, id)) return false;
        }
    }
    return true;
}

static esp_err_t api_quick_order_get(const cJSON *params, ts_api_result_t *result)
{
    (void)params;
    uint32_t revision = ts_api_quick_order_revision();
    cJSON *order = NULL;
    esp_err_t ret = load_ui_json(UI_ORDER_NVS_KEY, UI_ORDER_MAX_SIZE, &order);
    if (ret == ESP_ERR_NVS_NOT_FOUND) {
        order = cJSON_CreateArray();
    } else if (ret != ESP_OK || !valid_quick_order(order)) {
        cJSON_Delete(order);
        ts_api_result_error(result, ret == ESP_ERR_NO_MEM ? TS_API_ERR_NO_MEM : TS_API_ERR_INTERNAL,
                            "quick_order_load_failed");
        return ret == ESP_OK ? ESP_ERR_INVALID_RESPONSE : ret;
    }
    cJSON *data = cJSON_CreateObject();
    if (!data || !cJSON_AddNumberToObject(data, "revision", revision) ||
        !cJSON_AddItemToObject(data, "order", order)) {
        cJSON_Delete(order);
        cJSON_Delete(data);
        ts_api_result_error(result, TS_API_ERR_NO_MEM, "quick_order_load_failed");
        return ESP_ERR_NO_MEM;
    }
    ts_api_result_ok(result, data);
    return ESP_OK;
}

static esp_err_t api_quick_order_set(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *order = cJSON_GetObjectItemCaseSensitive(params, "order");
    if (!valid_quick_order(order)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_quick_order");
        return ESP_ERR_INVALID_ARG;
    }

    /* Allocate the acknowledgement before committing a new order. */
    cJSON *data = cJSON_CreateObject();
    cJSON *revision = data ? cJSON_AddNumberToObject(data, "revision", 0) : NULL;
    if (!revision || !cJSON_AddBoolToObject(data, "nvs_saved", true)) {
        cJSON_Delete(data);
        ts_api_result_error(result, TS_API_ERR_NO_MEM, "quick_order_save_failed");
        return ESP_ERR_NO_MEM;
    }
    esp_err_t ret = save_ui_json(UI_ORDER_NVS_KEY, UI_ORDER_MAX_SIZE, order);
    if (ret != ESP_OK) {
        cJSON_Delete(data);
        ts_api_result_error(result, ret == ESP_ERR_NO_MEM ? TS_API_ERR_NO_MEM : TS_API_ERR_INTERNAL,
                            "quick_order_save_failed");
        return ret;
    }
    uint32_t committed = atomic_fetch_add_explicit(&s_order_revision, 1, memory_order_release) + 1;
    cJSON_SetNumberValue(revision, committed);
    ts_api_result_ok(result, data);
    return ESP_OK;
}

/*===========================================================================*/
/*                          Registration                                      */
/*===========================================================================*/

static const ts_api_endpoint_t ui_endpoints[] = {
    {
        .name = "ui.quick_order.get", .external_access=TS_API_ACCESS_ADMIN, .allowed_methods=TS_API_METHOD_READ,
        .description = "Get dashboard quick action order",
        .category = TS_API_CAT_SYSTEM,
        .handler = api_quick_order_get,
        .requires_auth = true,
    },
    {
        .name = "ui.quick_order.set", .external_access=TS_API_ACCESS_ADMIN, .allowed_methods=TS_API_METHOD_WRITE,
        .description = "Save dashboard quick action order",
        .category = TS_API_CAT_SYSTEM,
        .handler = api_quick_order_set,
        .requires_auth = true,
    },
    {
        .name = "ui.widgets.get", .external_access=TS_API_ACCESS_READ, .allowed_methods=TS_API_METHOD_READ,
        .description = "Get data widgets configuration",
        .category = TS_API_CAT_SYSTEM,
        .handler = api_ui_widgets_get,
        .requires_auth=true,
    },
    {
        .name = "ui.widgets.set", .external_access=TS_API_ACCESS_ADMIN, .allowed_methods=TS_API_METHOD_WRITE,
        .description = "Save data widgets configuration",
        .category = TS_API_CAT_SYSTEM,
        .handler = api_ui_widgets_set,
        .requires_auth=true,
    },
};

esp_err_t ts_api_ui_register(void)
{
    TS_LOGI(TAG, "Registering UI APIs");
    
    for (size_t i = 0; i < sizeof(ui_endpoints) / sizeof(ui_endpoints[0]); i++) {
        esp_err_t ret = ts_api_register(&ui_endpoints[i]);
        if (ret != ESP_OK) {
            TS_LOGE(TAG, "Failed to register %s", ui_endpoints[i].name);
            return ret;
        }
    }
    
    return ESP_OK;
}
