#include "ts_api.h"
#include "ts_license.h"

static esp_err_t reply(ts_api_result_t *result, cJSON *data)
{
    if (!data) {
        ts_api_result_error(result, TS_API_ERR_NO_MEM, "License response allocation failed");
        return ESP_ERR_NO_MEM;
    }
    ts_api_result_ok(result, data);
    return ESP_OK;
}

static esp_err_t api_license_status(const cJSON *params, ts_api_result_t *result)
{
    return reply(result, ts_license_status());
}

static esp_err_t api_license_preview(const cJSON *params, ts_api_result_t *result)
{
    const char *file = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(params, "file"));
    return reply(result, ts_license_apply(file, false));
}

static esp_err_t api_license_import(const cJSON *params, ts_api_result_t *result)
{
    const char *file = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(params, "file"));
    return reply(result, ts_license_apply(file, true));
}

esp_err_t ts_api_license_register(void)
{
    static const ts_api_endpoint_t endpoints[] = {
        {.name = "license.status", .category = TS_API_CAT_SECURITY, .handler = api_license_status,
         .requires_auth = true, .external_access = TS_API_ACCESS_ADMIN, .allowed_methods = TS_API_METHOD_READ},
        {.name = "license.preview", .category = TS_API_CAT_SECURITY, .handler = api_license_preview,
         .requires_auth = true, .external_access = TS_API_ACCESS_ADMIN, .allowed_methods = TS_API_METHOD_POST},
        {.name = "license.import", .category = TS_API_CAT_SECURITY, .handler = api_license_import,
         .requires_auth = true, .external_access = TS_API_ACCESS_ADMIN, .allowed_methods = TS_API_METHOD_POST},
    };
    return ts_api_register_multiple(endpoints, sizeof(endpoints) / sizeof(endpoints[0]));
}
