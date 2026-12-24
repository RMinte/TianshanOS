#pragma once
#include "ts_api.h"

esp_err_t ts_api_sd_no_session(const cJSON *params, ts_api_result_t *result);
esp_err_t ts_api_sd_inspect(const cJSON *params, uint32_t session, ts_api_result_t *result);
esp_err_t ts_api_sd_prepare(const cJSON *params, uint32_t session, ts_api_result_t *result);
esp_err_t ts_api_sd_eject(const cJSON *params, uint32_t session, ts_api_result_t *result);
