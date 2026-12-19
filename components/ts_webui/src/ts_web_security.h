#pragma once
#include "ts_http_server.h"

esp_err_t ts_web_lock_handler(ts_http_request_t *r, void *ctx);
esp_err_t ts_web_set_lock(bool enable);
esp_err_t ts_web_vault_handler(ts_http_request_t *r, void *ctx);
