#pragma once
#include "ts_http_server.h"

esp_err_t ts_web_lock_handler(ts_http_request_t *r, void *ctx);
const char *ts_web_lock_for_delivery(void);
void ts_web_notify_unlocked(void);
esp_err_t ts_web_vault_handler(ts_http_request_t *r, void *ctx);
