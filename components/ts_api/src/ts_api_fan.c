/**
 * @file ts_api_fan.c
 * @brief Fan Control API Handlers
 * 
 * @author TianShanOS Team
 * @version 1.0.0
 * @date 2026-01-20
 */

#include "ts_api.h"
#include "ts_fan.h"
#include "ts_fan_overlay.h"
#include "ts_temp_source.h"
#include "ts_config_module.h"
#include "ts_log.h"
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <stdint.h>

#define TAG "api_fan"

/*===========================================================================*/
/*                          Helper Functions                                  */
/*===========================================================================*/

static const char *mode_to_string(ts_fan_mode_t mode)
{
    switch (mode) {
        case TS_FAN_MODE_OFF:    return "off";
        case TS_FAN_MODE_MANUAL: return "manual";
        case TS_FAN_MODE_AUTO:   return "auto";
        case TS_FAN_MODE_CURVE:  return "curve";
        default:                 return "unknown";
    }
}

static const char *auto_state_to_string(ts_fan_auto_state_t state)
{
    switch (state) {
        case TS_FAN_AUTO_STATE_IDLE:     return "idle";
        case TS_FAN_AUTO_STATE_BASELINE: return "baseline";
        case TS_FAN_AUTO_STATE_ACTIVE:   return "active";
        case TS_FAN_AUTO_STATE_GUARD:    return "guard";
        case TS_FAN_AUTO_STATE_STALE:    return "stale";
        default:                         return "unknown";
    }
}

static const char *tti_state_to_string(ts_fan_tti_state_t state)
{
    switch (state) {
        case TS_FAN_TTI_DISABLED:   return "disabled";
        case TS_FAN_TTI_UNLICENSED: return "unlicensed";
        case TS_FAN_TTI_NOT_READY:  return "not_ready";
        case TS_FAN_TTI_STANDBY:    return "standby";
        case TS_FAN_TTI_ACTIVE:     return "active";
        default:                    return "unknown";
    }
}

static bool parse_mode_string(const char *str, ts_fan_mode_t *out)
{
    if (!str || !out) return false;
    if (strcmp(str, "off") == 0)    { *out = TS_FAN_MODE_OFF; return true; }
    if (strcmp(str, "manual") == 0) { *out = TS_FAN_MODE_MANUAL; return true; }
    if (strcmp(str, "auto") == 0)   { *out = TS_FAN_MODE_AUTO; return true; }
    if (strcmp(str, "curve") == 0)  { *out = TS_FAN_MODE_CURVE; return true; }
    return false;
}

static cJSON *status_to_json_with_horizon(ts_fan_id_t fan_id, const ts_fan_status_t *status,
                                          const ts_tti_horizon_pt_t *hpts, uint8_t hcnt, int hage)
{
    cJSON *obj = cJSON_CreateObject();
    cJSON_AddNumberToObject(obj, "id", fan_id);
    cJSON_AddStringToObject(obj, "mode", mode_to_string(status->mode));
    cJSON_AddBoolToObject(obj, "duty_valid", status->duty_valid);
    if (status->duty_valid) cJSON_AddNumberToObject(obj, "duty", status->duty_percent);
    else cJSON_AddNullToObject(obj, "duty");
    if (status->duty_valid && !status->fault)
        cJSON_AddNumberToObject(obj, "applied_duty_pp", status->applied_duty_pp);
    else
        cJSON_AddNullToObject(obj, "applied_duty_pp");
    cJSON_AddBoolToObject(obj, "ramp_active", status->ramp_active);
    cJSON_AddNumberToObject(obj, "target_duty", status->target_duty);
    cJSON_AddNumberToObject(obj, "requested_duty", status->requested_duty);
    cJSON_AddNumberToObject(obj, "rpm", status->rpm);
    cJSON_AddNumberToObject(obj, "temperature", status->temp / 10.0);
    cJSON_AddBoolToObject(obj, "enabled", status->enabled);
    if (status->duty_valid) cJSON_AddBoolToObject(obj, "running", status->is_running);
    else cJSON_AddNullToObject(obj, "running");
    cJSON_AddBoolToObject(obj, "fault", status->fault);
    cJSON_AddNumberToObject(obj, "control_temperature", status->control_temp / 10.0);
    cJSON_AddNumberToObject(obj, "guard_temperature", status->guard_temp / 10.0);
    cJSON_AddNumberToObject(obj, "predicted_temperature", status->predicted_temp / 10.0);
    cJSON_AddNumberToObject(obj, "slope_c_per_min", status->slope_c_per_min);
    cJSON_AddNumberToObject(obj, "controller_gain", status->controller_gain);
    cJSON_AddNumberToObject(obj, "cooling_response", status->cooling_response);
    cJSON_AddStringToObject(obj, "auto_state", auto_state_to_string(status->auto_state));
    cJSON_AddBoolToObject(obj, "guard_active", status->guard_active);
    cJSON_AddBoolToObject(obj, "temp_stale", status->temp_stale);
    cJSON_AddBoolToObject(obj, "power_forced_off", status->power_forced_off);
    /* Safe public TTI telemetry (no boot/owner/seq/config leaked) */
    cJSON_AddBoolToObject(obj, "tti_capable", true);
    cJSON_AddBoolToObject(obj, "tti_licensed", ts_fan_tti_is_licensed());
    cJSON_AddBoolToObject(obj, "tti_enabled", status->tti_enabled);
    cJSON_AddStringToObject(obj, "tti_state", tti_state_to_string(status->tti_state));
    if (status->tti_target_valid)
        cJSON_AddNumberToObject(obj, "tti_target_duty", status->tti_target_duty);
    else
        cJSON_AddNullToObject(obj, "tti_target_duty");
    if (status->tti_state == TS_FAN_TTI_ACTIVE && hpts && hcnt >= 2) {
        cJSON_AddNumberToObject(obj, "horizon_age_s", hage);
        cJSON *arr = cJSON_AddArrayToObject(obj, "tti_horizon");
        if (arr) {
            for (uint8_t i = 0; i < hcnt; ++i) {
                cJSON *row = cJSON_CreateArray();
                if (!row) break;
                cJSON_AddItemToArray(row, cJSON_CreateNumber(hpts[i].dt_s));
                cJSON_AddItemToArray(row, cJSON_CreateNumber(hpts[i].temp_deci_c / 10.0));
                cJSON_AddItemToArray(row, cJSON_CreateNumber(hpts[i].duty_pct));
                cJSON_AddItemToArray(arr, row);
            }
        }
    } else {
        cJSON_AddNullToObject(obj, "horizon_age_s");
        cJSON_AddNullToObject(obj, "tti_horizon");
    }
    return obj;
}

static cJSON *status_to_json(ts_fan_id_t fan_id, const ts_fan_status_t *status)
{
    return status_to_json_with_horizon(fan_id, status, NULL, 0, 0);
}

/*===========================================================================*/
/*                          API Handlers                                      */
/*===========================================================================*/

/**
 * @brief fan.status - Get fan status
 * 
 * Params: { "id": 0 } or {} for all fans
 * Returns: single fan status or array of all fans
 */
static esp_err_t api_fan_status(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *id_item = cJSON_GetObjectItem(params, "id");
    
    if (cJSON_IsNumber(id_item)) {
        /* Single fan */
        int fan_id = id_item->valueint;
        if (fan_id < 0 || fan_id >= TS_FAN_MAX) {
            ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan ID");
            return ESP_ERR_INVALID_ARG;
        }
        
        ts_fan_status_t status;
        ts_tti_horizon_pt_t hpts[TS_TTI_HORIZON_MAX_POINTS];
        uint8_t hcnt = 0;
        int hage = 0;
        bool has_horizon = false;
        esp_err_t ret = ts_fan_get_status_with_horizon(fan_id, &status, hpts, &hcnt, &hage, &has_horizon);
        if (ret != ESP_OK) {
            ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to get fan status");
            return ret;
        }
        
        ts_api_result_ok(result, status_to_json_with_horizon(fan_id, &status,
                                                             has_horizon ? hpts : NULL, hcnt, hage));
    } else {
        /* All fans */
        cJSON *arr = cJSON_CreateArray();
        for (int i = 0; i < TS_FAN_MAX; i++) {
            ts_fan_status_t status;
            ts_tti_horizon_pt_t hpts[TS_TTI_HORIZON_MAX_POINTS];
            uint8_t hcnt = 0;
            int hage = 0;
            bool has_horizon = false;
            if (ts_fan_get_status_with_horizon(i, &status, hpts, &hcnt, &hage, &has_horizon) == ESP_OK) {
                cJSON_AddItemToArray(arr, status_to_json_with_horizon(i, &status,
                                                                      has_horizon ? hpts : NULL, hcnt, hage));
            }
        }
        
        cJSON *data = cJSON_CreateObject();
        cJSON_AddItemToObject(data, "fans", arr);
        
        /* 添加全局温度信息（从绑定变量读取） */
        ts_temp_status_t temp_status;
        if (ts_temp_get_status(&temp_status) == ESP_OK) {
            cJSON_AddNumberToObject(data, "temperature", temp_status.current_temp / 10.0f);
            cJSON_AddBoolToObject(data, "temp_valid", temp_status.current_valid);
            if (temp_status.active_source == TS_TEMP_SOURCE_MANUAL) {
                cJSON_AddBoolToObject(data, "temp_manual", true);
            }
            if (temp_status.bound_variable[0] != '\0') {
                cJSON_AddStringToObject(data, "temp_source", temp_status.bound_variable);
            }
        }
        
        ts_api_result_ok(result, data);
    }
    
    return ESP_OK;
}

/**
 * @brief fan.set - Set fan speed (manual mode)
 * 
 * Params: { "id": 0, "duty": 50 }
 */
static esp_err_t api_fan_set(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *id_item = cJSON_GetObjectItem(params, "id");
    const cJSON *duty_item = cJSON_GetObjectItem(params, "duty");
    
    if (!cJSON_IsNumber(id_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: id");
        return ESP_ERR_INVALID_ARG;
    }
    if (!cJSON_IsNumber(duty_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: duty");
        return ESP_ERR_INVALID_ARG;
    }
    
    int fan_id = id_item->valueint;
    int duty = duty_item->valueint;
    
    if (fan_id < 0 || fan_id >= TS_FAN_MAX) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan ID");
        return ESP_ERR_INVALID_ARG;
    }
    if (duty < 0 || duty > 100) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Duty must be 0-100");
        return ESP_ERR_INVALID_ARG;
    }
    
    esp_err_t ret = ts_fan_set_duty(fan_id, duty);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to set fan duty");
        return ret;
    }
    
    ts_fan_status_t status;
    ret = ts_fan_get_status(fan_id, &status);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to get fan status after setting");
        return ret;
    }
    cJSON *data = status_to_json(fan_id, &status);
    
    ts_api_result_ok(result, data);
    return ESP_OK;
}

/**
 * @brief fan.mode - Set fan mode
 * 
 * Params: { "id": 0, "mode": "auto" }
 */
static esp_err_t api_fan_mode(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *id_item = cJSON_GetObjectItem(params, "id");
    const cJSON *mode_item = cJSON_GetObjectItem(params, "mode");
    
    if (!cJSON_IsNumber(id_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: id");
        return ESP_ERR_INVALID_ARG;
    }
    if (!cJSON_IsString(mode_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: mode");
        return ESP_ERR_INVALID_ARG;
    }
    
    int fan_id = id_item->valueint;
    ts_fan_mode_t mode;
    if (!parse_mode_string(mode_item->valuestring, &mode)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan mode");
        return ESP_ERR_INVALID_ARG;
    }
    
    if (fan_id < 0 || fan_id >= TS_FAN_MAX) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan ID");
        return ESP_ERR_INVALID_ARG;
    }

    const cJSON *tti_item = cJSON_GetObjectItem(params, "tti_enabled");
    if (tti_item && !cJSON_IsBool(tti_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid tti_enabled flag");
        return ESP_ERR_INVALID_ARG;
    }
    bool tti_enabled = (mode == TS_FAN_MODE_AUTO) && cJSON_IsTrue(tti_item);
    
    if (tti_enabled && !ts_fan_tti_is_licensed()) {
        ts_api_result_error(result, TS_API_ERR_NO_PERMISSION, "tti_license_required");
        return ESP_ERR_INVALID_STATE;
    }
    esp_err_t ret = ts_fan_set_mode_ex(fan_id, mode, tti_enabled);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to set fan mode");
        return ret;
    }
    
    // 自动保存模式变更到 NVS
    ret = ts_fan_save_full_config(fan_id);
    
    cJSON *data = cJSON_CreateObject();
    cJSON_AddNumberToObject(data, "id", fan_id);
    cJSON_AddStringToObject(data, "mode", mode_to_string(mode));
    cJSON_AddBoolToObject(data, "tti_enabled", tti_enabled);
    cJSON_AddBoolToObject(data, "applied", true);
    cJSON_AddBoolToObject(data, "persisted", ret == ESP_OK);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "fan_config_save_failed");
        result->data = data;
        return ret;
    }
    
    ts_api_result_ok(result, data);
    return ESP_OK;
}

/**
 * @brief fan.enable - Enable or disable a fan
 * 
 * Params: { "id": 0, "enable": true }
 */
static esp_err_t api_fan_enable(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *id_item = cJSON_GetObjectItem(params, "id");
    const cJSON *enable_item = cJSON_GetObjectItem(params, "enable");
    
    if (!cJSON_IsNumber(id_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: id");
        return ESP_ERR_INVALID_ARG;
    }
    if (!cJSON_IsBool(enable_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: enable");
        return ESP_ERR_INVALID_ARG;
    }
    
    int fan_id = id_item->valueint;
    bool enable = cJSON_IsTrue(enable_item);
    
    if (fan_id < 0 || fan_id >= TS_FAN_MAX) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan ID");
        return ESP_ERR_INVALID_ARG;
    }
    
    esp_err_t ret = ts_fan_enable(fan_id, enable);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to enable/disable fan");
        return ret;
    }
    
    cJSON *data = cJSON_CreateObject();
    cJSON_AddNumberToObject(data, "id", fan_id);
    cJSON_AddBoolToObject(data, "enabled", enable);
    
    ts_api_result_ok(result, data);
    return ESP_OK;
}

static bool fan_integer(const cJSON *item, int min, int max)
{
    return cJSON_IsNumber(item) && item->valuedouble >= min && item->valuedouble <= max &&
           floor(item->valuedouble) == item->valuedouble;
}

static bool fan_hysteresis_valid(const cJSON *item)
{
    return cJSON_IsNumber(item) && item->valuedouble >= 0 && item->valuedouble <= 20;
}

/**
 * @brief fan.limits - Set duty cycle limits
 * 
 * Params: { "id": 0, "min_duty": 10, "max_duty": 100 }
 */
static esp_err_t api_fan_limits(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *id_item = cJSON_GetObjectItem(params, "id");
    const cJSON *min_item = cJSON_GetObjectItem(params, "min_duty");
    const cJSON *max_item = cJSON_GetObjectItem(params, "max_duty");
    const cJSON *hyst_item = cJSON_GetObjectItem(params, "hysteresis");
    const cJSON *interval_item = cJSON_GetObjectItem(params, "min_interval");
    
    if (!cJSON_IsNumber(id_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: id");
        return ESP_ERR_INVALID_ARG;
    }
    
    double id = id_item->valuedouble;
    if (!isfinite(id) || id < 0 || id >= TS_FAN_MAX || floor(id) != id) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan ID");
        return ESP_ERR_INVALID_ARG;
    }
    int fan_id = (int)id;
    if ((min_item && !fan_integer(min_item, 0, 100)) || (max_item && !fan_integer(max_item, 0, 100))) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid duty limits (0-100, min <= max)");
        return ESP_ERR_INVALID_ARG;
    }
    if (hyst_item && !fan_hysteresis_valid(hyst_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan hysteresis");
        return ESP_ERR_INVALID_ARG;
    }
    if (interval_item && !fan_integer(interval_item, 100, 60000)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan min_interval");
        return ESP_ERR_INVALID_ARG;
    }

    ts_fan_config_t cfg;
    esp_err_t ret = ts_fan_get_config(fan_id, &cfg);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to get fan config");
        return ret;
    }

    uint8_t min_duty = cJSON_IsNumber(min_item) ? (uint8_t)min_item->valueint : cfg.min_duty;
    uint8_t max_duty = cJSON_IsNumber(max_item) ? (uint8_t)max_item->valueint : cfg.max_duty;
    int16_t hysteresis = cJSON_IsNumber(hyst_item) ? (int16_t)llround(hyst_item->valuedouble * 10.0) : cfg.hysteresis;
    uint32_t min_interval = cJSON_IsNumber(interval_item) ? (uint32_t)interval_item->valuedouble : cfg.min_interval;

    if (min_duty > 100 || max_duty > 100 || min_duty > max_duty ||
        (hyst_item && (hysteresis < 0 || hysteresis > 200)) ||
        (interval_item && (min_interval < 100 || min_interval > 60000))) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan parameters");
        return ESP_ERR_INVALID_ARG;
    }

    bool runtime_changed = false;
    ret = ts_fan_update_params(fan_id,
                               min_item != NULL, min_duty,
                               max_item != NULL, max_duty,
                               hyst_item != NULL, hysteresis,
                               interval_item != NULL, min_interval,
                               &runtime_changed);
    if (ret != ESP_OK) {
        cJSON *data = cJSON_CreateObject();
        if (data) {
            cJSON_AddNumberToObject(data, "id", fan_id);
            cJSON_AddBoolToObject(data, "applied", false);
            cJSON_AddBoolToObject(data, "persisted", false);
        }
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to update fan parameters");
        result->data = data;
        return ret;
    }

    /* No-op when runtime and persisted values both match; retry only the dirty persistence step */
    bool need_nvs = runtime_changed || ts_fan_has_unsaved_config(fan_id);
    bool need_module = runtime_changed || ts_fan_has_unsaved_module(fan_id);
    if (need_nvs) {
        ret = ts_fan_save_full_config(fan_id);
    }
    if (ret == ESP_OK && need_module) {
        uint32_t module_gen = ts_fan_get_config_gen(fan_id);
        if (ts_config_module_is_registered(TS_CONFIG_MODULE_FAN))
            ret = ts_config_module_persist(TS_CONFIG_MODULE_FAN);
        if (ret == ESP_OK)
            ts_fan_clear_module_dirty_if_gen(fan_id, module_gen);
    }

    cJSON *data = cJSON_CreateObject();
    cJSON_AddNumberToObject(data, "id", fan_id);
    cJSON_AddNumberToObject(data, "min_duty", min_duty);
    cJSON_AddNumberToObject(data, "max_duty", max_duty);
    cJSON_AddNumberToObject(data, "hysteresis", hysteresis / 10.0);
    cJSON_AddNumberToObject(data, "min_interval", min_interval);
    cJSON_AddBoolToObject(data, "applied", true);
    cJSON_AddBoolToObject(data, "persisted", ret == ESP_OK);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "fan_config_save_failed");
        result->data = data;
        return ret;
    }
    
    ts_api_result_ok(result, data);
    return ESP_OK;
}

static esp_err_t parse_fan_curve(const cJSON *array, ts_fan_curve_point_t *curve,
                                 uint8_t *count, ts_api_result_t *result)
{
    int n = cJSON_GetArraySize(array);
    if (n > TS_FAN_MAX_CURVE_POINTS) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Too many curve points");
        return ESP_ERR_INVALID_ARG;
    }
    for (int i = 0; i < n; ++i) {
        const cJSON *point = cJSON_GetArrayItem(array, i);
        const cJSON *temp = cJSON_GetObjectItem(point, "temp");
        const cJSON *duty = cJSON_GetObjectItem(point, "duty");
        if (!cJSON_IsNumber(temp) || !isfinite(temp->valuedouble) ||
            temp->valuedouble < INT16_MIN / 10.0 || temp->valuedouble > INT16_MAX / 10.0 ||
            !fan_integer(duty, 0, 100)) {
            ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid curve point format");
            return ESP_ERR_INVALID_ARG;
        }
        curve[i].temp = (int16_t)(temp->valuedouble * 10);
        curve[i].duty = (uint8_t)duty->valueint;
    }
    *count = (uint8_t)n;
    return ESP_OK;
}

/**
 * @brief fan.curve - Set temperature curve
 * 
 * Params: { "id": 0, "curve": [{"temp": 30, "duty": 30}, ...], "hysteresis": 3.0, "min_interval": 2000 }
 * hysteresis (optional): Temperature dead zone in °C
 * min_interval (optional): Minimum interval between speed changes in ms
 */
static esp_err_t api_fan_curve(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *id_item = cJSON_GetObjectItem(params, "id");
    const cJSON *curve_item = cJSON_GetObjectItem(params, "curve");
    const cJSON *hysteresis_item = cJSON_GetObjectItem(params, "hysteresis");
    const cJSON *interval_item = cJSON_GetObjectItem(params, "min_interval");
    
    if (!cJSON_IsNumber(id_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: id");
        return ESP_ERR_INVALID_ARG;
    }
    if (!cJSON_IsArray(curve_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: curve (array)");
        return ESP_ERR_INVALID_ARG;
    }
    
    double id = id_item->valuedouble;
    if (!isfinite(id) || id < 0 || id >= TS_FAN_MAX || floor(id) != id) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan ID");
        return ESP_ERR_INVALID_ARG;
    }
    int fan_id = (int)id;
    
    ts_fan_curve_point_t curve[TS_FAN_MAX_CURVE_POINTS];
    uint8_t count;
    if (parse_fan_curve(curve_item, curve, &count, result) != ESP_OK) return ESP_ERR_INVALID_ARG;

    bool set_hysteresis = hysteresis_item || interval_item;
    int16_t hysteresis = 0;
    uint32_t min_interval = 0;
    if (set_hysteresis) {
        if ((hysteresis_item && !fan_hysteresis_valid(hysteresis_item)) ||
            (interval_item && !fan_integer(interval_item, 100, 60000))) {
            ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan hysteresis or interval");
            return ESP_ERR_INVALID_ARG;
        }
        ts_fan_config_t cfg;
        esp_err_t ret = ts_fan_get_config(fan_id, &cfg);
        if (ret != ESP_OK) {
            ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to get fan config");
            return ret;
        }
        hysteresis = hysteresis_item ? (int16_t)(hysteresis_item->valuedouble * 10) : cfg.hysteresis;
        min_interval = interval_item ? (uint32_t)interval_item->valuedouble : cfg.min_interval;
        if (hysteresis < 0 || hysteresis > 200 || min_interval < 100 || min_interval > 60000) {
            ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan hysteresis or interval");
            return ESP_ERR_INVALID_ARG;
        }
    }

    esp_err_t ret = ts_fan_set_curve(fan_id, curve, count);
    if (ret != ESP_OK) {
        cJSON *data = cJSON_CreateObject();
        if (data) {
            cJSON_AddNumberToObject(data, "id", fan_id);
            cJSON_AddBoolToObject(data, "applied", false);
            cJSON_AddBoolToObject(data, "persisted", false);
        }
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to set fan curve");
        result->data = data;
        return ret;
    }
    
    // 如果提供了 hysteresis 或 min_interval，也一并设置
    if (set_hysteresis) {
        ret = ts_fan_set_hysteresis(fan_id, hysteresis, min_interval);
        if (ret != ESP_OK) {
            ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to set fan hysteresis");
            return ret;
        }
    }
    
    // 保存风扇配置及已注册的模块配置
    ret = ts_fan_save_full_config(fan_id);
    uint32_t module_gen = ts_fan_get_config_gen(fan_id);
    if (ret == ESP_OK && ts_config_module_is_registered(TS_CONFIG_MODULE_FAN))
        ret = ts_config_module_persist(TS_CONFIG_MODULE_FAN);
    if (ret == ESP_OK)
        ts_fan_clear_module_dirty_if_gen(fan_id, module_gen);
    
    cJSON *data = cJSON_CreateObject();
    cJSON_AddNumberToObject(data, "id", fan_id);
    cJSON_AddNumberToObject(data, "points", count);
    cJSON_AddBoolToObject(data, "applied", true);
    cJSON_AddBoolToObject(data, "persisted", ret == ESP_OK);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "fan_config_save_failed");
        result->data = data;
        return ret;
    }
    
    ts_api_result_ok(result, data);
    return ESP_OK;
}

/* A complete v1 transfer always selects CURVE. The target comes from the
 * device picker. File metadata, bindings and hardware settings stay local. */
static esp_err_t api_fan_import_config(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *id = cJSON_GetObjectItem(params, "id");
    const cJSON *curve = cJSON_GetObjectItem(params, "curve");
    const cJSON *min = cJSON_GetObjectItem(params, "min_duty");
    const cJSON *max = cJSON_GetObjectItem(params, "max_duty");
    const cJSON *hyst = cJSON_GetObjectItem(params, "hysteresis");
    const cJSON *interval = cJSON_GetObjectItem(params, "min_interval");
    if (!fan_integer(id, 0, TS_FAN_MAX - 1) || !cJSON_IsArray(curve) || cJSON_GetArraySize(curve) < 2 ||
        !fan_integer(min, 0, 100) || !fan_integer(max, min->valueint, 100) ||
        !fan_hysteresis_valid(hyst) || !fan_integer(interval, 100, 60000)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan configuration");
        return ESP_ERR_INVALID_ARG;
    }
    ts_fan_config_t cfg = {
        .min_duty = min->valueint,
        .max_duty = max->valueint,
        .hysteresis = (int16_t)(hyst->valuedouble * 10), /* v1 fan.curve units */
        .min_interval = interval->valueint,
    };
    esp_err_t ret = parse_fan_curve(curve, cfg.curve, &cfg.curve_points, result);
    if (ret != ESP_OK) return ret;

    ts_fan_id_t fan = id->valueint;
    ts_fan_import_result_t state;
    ret = ts_fan_import_config(fan, &cfg, &state);
    if (!state.installed) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to configure fan");
        return ret;
    }
    if (ret == ESP_OK && ts_config_module_is_registered(TS_CONFIG_MODULE_FAN))
        ret = ts_config_module_persist(TS_CONFIG_MODULE_FAN);
    if (ret == ESP_OK) ts_fan_clear_module_dirty_if_gen(fan, state.generation);

    cJSON *data = cJSON_CreateObject();
    cJSON_AddNumberToObject(data, "id", fan);
    cJSON_AddStringToObject(data, "mode", "curve");
    cJSON_AddBoolToObject(data, "applied", state.applied);
    cJSON_AddBoolToObject(data, "persisted", ret == ESP_OK);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE,
                            state.applied ? "fan_config_save_failed" : "fan_import_output_failed");
        result->data = data;
        return ret;
    }
    ts_api_result_ok(result, data);
    return ESP_OK;
}

/**
 * @brief fan.save - Save fan configuration to NVS
 * 
 * Params: { "id": 0 } or {} for all fans
 */
static esp_err_t api_fan_save(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *id_item = cJSON_GetObjectItem(params, "id");
    
    esp_err_t ret;
    if (cJSON_IsNumber(id_item)) {
        int fan_id = id_item->valueint;
        if (fan_id < 0 || fan_id >= TS_FAN_MAX) {
            ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan ID");
            return ESP_ERR_INVALID_ARG;
        }
        ret = ts_fan_save_full_config(fan_id);
    } else {
        ret = ts_fan_save_config();
    }
    
    // 保存已注册的模块配置
    uint32_t module_gens[TS_FAN_MAX] = {0};
    for (int i = 0; i < TS_FAN_MAX; ++i) module_gens[i] = ts_fan_get_config_gen(i);
    if (ret == ESP_OK && ts_config_module_is_registered(TS_CONFIG_MODULE_FAN))
        ret = ts_config_module_persist(TS_CONFIG_MODULE_FAN);
    if (ret == ESP_OK) {
        if (cJSON_IsNumber(id_item)) {
            ts_fan_clear_module_dirty_if_gen(id_item->valueint, module_gens[id_item->valueint]);
        } else {
            for (int i = 0; i < TS_FAN_MAX; ++i)
                ts_fan_clear_module_dirty_if_gen(i, module_gens[i]);
        }
    }
    
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to save fan config");
        return ret;
    }
    
    cJSON *data = cJSON_CreateObject();
    cJSON_AddStringToObject(data, "status", "saved");
    cJSON_AddBoolToObject(data, "persisted", true);
    ts_api_result_ok(result, data);
    return ESP_OK;
}

/**
 * @brief fan.config - Get fan configuration including curve
 * 
 * Params: { "id": 0 }
 * Returns: full configuration with curve points
 */
static esp_err_t api_fan_config(const cJSON *params, ts_api_result_t *result)
{
    const cJSON *id_item = cJSON_GetObjectItem(params, "id");
    
    if (!cJSON_IsNumber(id_item)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Missing required parameter: id");
        return ESP_ERR_INVALID_ARG;
    }
    
    int fan_id = id_item->valueint;
    if (fan_id < 0 || fan_id >= TS_FAN_MAX) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "Invalid fan ID");
        return ESP_ERR_INVALID_ARG;
    }
    
    ts_fan_config_t config;
    esp_err_t ret = ts_fan_get_config(fan_id, &config);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "Failed to get fan config");
        return ret;
    }
    
    // 获取当前模式
    ts_fan_status_t status;
    ts_fan_get_status(fan_id, &status);
    
    cJSON *data = cJSON_CreateObject();
    cJSON_AddNumberToObject(data, "id", fan_id);
    cJSON_AddStringToObject(data, "mode", mode_to_string(status.mode));
    cJSON_AddNumberToObject(data, "min_duty", config.min_duty);
    cJSON_AddNumberToObject(data, "max_duty", config.max_duty);
    cJSON_AddNumberToObject(data, "hysteresis", config.hysteresis / 10.0);
    cJSON_AddNumberToObject(data, "min_interval", config.min_interval);
    cJSON_AddBoolToObject(data, "invert_pwm", config.invert_pwm);
    
    // 曲线点
    cJSON *curve_arr = cJSON_CreateArray();
    for (int i = 0; i < config.curve_points; i++) {
        cJSON *point = cJSON_CreateObject();
        cJSON_AddNumberToObject(point, "temp", config.curve[i].temp / 10.0);
        cJSON_AddNumberToObject(point, "duty", config.curve[i].duty);
        cJSON_AddItemToArray(curve_arr, point);
    }
    cJSON_AddItemToObject(data, "curve", curve_arr);
    
    ts_api_result_ok(result, data);
    return ESP_OK;
}

/*===========================================================================*/
/*                          Registration                                      */
/*===========================================================================*/

#include "ts_fan_overlay_api.inc"

static const ts_api_endpoint_t s_fan_endpoints[] = {
    {.name = "fan.target_lease.status", .external_access = TS_API_ACCESS_READ, .allowed_methods = TS_API_METHOD_READ,
     .description = "Get external fan target lease status", .category = TS_API_CAT_FAN,
     .handler = api_target_lease_status, .requires_auth = true},
    {.name = "fan.target_lease.set", .external_access = TS_API_ACCESS_ADMIN, .allowed_methods = TS_API_METHOD_WRITE,
     .description = "Set external fan target lease", .category = TS_API_CAT_FAN,
     .handler = api_target_lease_set, .requires_auth = true},
    {.name = "fan.target_lease.release", .external_access = TS_API_ACCESS_ADMIN, .allowed_methods = TS_API_METHOD_WRITE,
     .description = "Release external fan target lease", .category = TS_API_CAT_FAN,
     .handler = api_target_lease_release, .requires_auth = true},
    {.name = "fan.tti_horizon.set", .external_access = TS_API_ACCESS_ADMIN, .allowed_methods = TS_API_METHOD_POST,
     .description = "Set TTI display trajectory (Channel 2)", .category = TS_API_CAT_FAN,
     .handler = api_tti_horizon_set, .requires_auth = true},
    {
        .name = "fan.status",
        .external_access = TS_API_ACCESS_PUBLIC,
        .allowed_methods = TS_API_METHOD_READ,
        .description = "Get fan status",
        .category = TS_API_CAT_FAN,
        .handler = api_fan_status,
        .requires_auth = false,
    },
    {
        .name = "fan.set",
        .external_access = TS_API_ACCESS_ADMIN,
        .allowed_methods = TS_API_METHOD_WRITE,
        .description = "Set fan speed (manual mode)",
        .category = TS_API_CAT_FAN,
        .handler = api_fan_set,
        .requires_auth = true,
    },
    {
        .name = "fan.mode",
        .external_access = TS_API_ACCESS_ADMIN,
        .allowed_methods = TS_API_METHOD_WRITE,
        .description = "Set fan operating mode",
        .category = TS_API_CAT_FAN,
        .handler = api_fan_mode,
        .requires_auth = true,
    },
    {
        .name = "fan.enable",
        .external_access = TS_API_ACCESS_ADMIN,
        .allowed_methods = TS_API_METHOD_WRITE,
        .description = "Enable or disable a fan",
        .category = TS_API_CAT_FAN,
        .handler = api_fan_enable,
        .requires_auth = true,
    },
    {
        .name = "fan.limits",
        .external_access = TS_API_ACCESS_ADMIN,
        .allowed_methods = TS_API_METHOD_WRITE,
        .description = "Set duty cycle limits (min/max)",
        .category = TS_API_CAT_FAN,
        .handler = api_fan_limits,
        .requires_auth = true,
    },
    {
        .name = "fan.curve",
        .external_access = TS_API_ACCESS_ADMIN,
        .allowed_methods = TS_API_METHOD_WRITE,
        .description = "Set temperature curve for fan",
        .category = TS_API_CAT_FAN,
        .handler = api_fan_curve,
        .requires_auth = true,
    },
    {
        .name = "fan.import_config",
        .external_access = TS_API_ACCESS_ADMIN,
        .allowed_methods = TS_API_METHOD_POST,
        .description = "Apply a complete fan curve and its settings, select curve mode and save",
        .category = TS_API_CAT_FAN,
        .handler = api_fan_import_config,
        .requires_auth = true,
    },
    {
        .name = "fan.save",
        .external_access = TS_API_ACCESS_ADMIN,
        .allowed_methods = TS_API_METHOD_WRITE,
        .description = "Save fan configuration to NVS",
        .category = TS_API_CAT_FAN,
        .handler = api_fan_save,
        .requires_auth = true,
    },
    {
        .name = "fan.config",
        .external_access = TS_API_ACCESS_READ,
        .allowed_methods = TS_API_METHOD_READ,
        .description = "Get fan configuration including curve",
        .category = TS_API_CAT_FAN,
        .handler = api_fan_config,
        .requires_auth = true,
    },
};

esp_err_t ts_api_fan_register(void)
{
    TS_LOGI(TAG, "Registering fan APIs");
    return ts_api_register_multiple(s_fan_endpoints, 
                                    sizeof(s_fan_endpoints) / sizeof(s_fan_endpoints[0]));
}
