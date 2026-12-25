#pragma once
#include "ts_http_server.h"

// One listener, one HTTPD route table. The owner stops the old listener
// before activating a staged credential slot.
esp_err_t ts_web_listener_start(httpd_handle_t *out, httpd_config_t *config);
bool ts_web_is_secure(httpd_handle_t handle);
esp_err_t ts_web_tls_status(ts_http_request_t *req, void *ctx);
esp_err_t ts_web_tls_configure(ts_http_request_t *req, void *restart_callback);
esp_err_t ts_web_tls_recover_self(const char *password);
bool ts_web_request_begin(void);
void ts_web_request_end(void);
bool ts_web_job_begin(void);
void ts_web_job_end(void);
bool ts_web_job_busy(void);
