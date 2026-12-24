/**
 * @file ts_webui.c
 * @brief WebUI Main Implementation
 */

#include "ts_webui.h"
#include "ts_ota.h"
#include "ts_web_security.h"
#include "ts_maintenance.h"
#include "ts_http_server.h"
#include "ts_log.h"
#include "ts_security.h"
#include <stdio.h>
#include <string.h>

#define TAG "ts_webui"

extern esp_err_t ts_webui_api_init(void);
extern esp_err_t ts_webui_ws_init(void);

static bool s_initialized = false;
static bool s_running = false;

static esp_err_t serve_asset(ts_http_request_t *req)
{
    const char *uri = req->uri;
    size_t len = strcspn(uri, "?");
    char filepath[128];
#ifdef CONFIG_TS_WEBUI_STATIC_PATH
    const char *static_path = CONFIG_TS_WEBUI_STATIC_PATH;
#else
    const char *static_path = "/www";
#endif

    if (strlen(static_path) + len + sizeof(".html") > sizeof(filepath))
        return ts_http_send_error(req, 404, "Not Found");

    if (len > 1) {
        snprintf(filepath, sizeof(filepath), "%s%.*s", static_path, (int)len, uri);
        esp_err_t ret = ts_http_try_send_file(req, filepath);
        if (ret != ESP_ERR_NOT_FOUND) return ret;

        /* Missing assets must not silently load the SPA HTML as JS or CSS. */
        const char *name = strrchr(filepath, '/');
        if (name && strchr(name, '.')) return ts_http_send_error(req, 404, "Not Found");

        strcat(filepath, ".html");
        ret = ts_http_try_send_file(req, filepath);
        if (ret != ESP_ERR_NOT_FOUND) return ret;
    }

    snprintf(filepath, sizeof(filepath), "%s/index.html", static_path);
    return ts_http_send_file(req, filepath);
}

static esp_err_t static_file_handler(ts_http_request_t *req, void *user_data)
{
    if (!ts_ota_www_read_begin()) return ts_http_send_error(req, 503, "WebUI update in progress");
    esp_err_t ret = serve_asset(req);
    ts_ota_www_read_end();
    return ret;
}

esp_err_t ts_webui_init(void)
{
    if (s_initialized) return ESP_OK;
    
    TS_LOGI(TAG, "Initializing WebUI");
    
    // Initialize HTTP server
    esp_err_t ret = ts_http_server_init();
    if (ret != ESP_OK) {
        TS_LOGE(TAG, "HTTP server init failed");
        return ret;
    }
    
    ts_maintenance_on_unlock(ts_web_notify_unlocked);
    s_initialized = true;
    TS_LOGI(TAG, "WebUI initialized");
    return ESP_OK;
}

esp_err_t ts_webui_deinit(void)
{
    if (!s_initialized) return ESP_OK;
    
    esp_err_t ret = ts_webui_stop();
    if (ret != ESP_OK) return ret;
    ret = ts_http_server_deinit();
    if (ret != ESP_OK) return ret;
    
    ts_maintenance_on_unlock(NULL);
    s_initialized = false;
    return ESP_OK;
}

esp_err_t ts_webui_start(void)
{
    if (s_running && ts_http_server_get_handle() && !ts_http_server_is_stopping()) return ESP_OK;
    if (!s_initialized) {
        esp_err_t ret = ts_webui_init();
        if (ret != ESP_OK) return ret;
    }
    
    // Start HTTP server
    esp_err_t ret = ts_http_server_start();
    if (ret != ESP_OK) {
        TS_LOGE(TAG, "Failed to start HTTP server");
        return ret;
    }
    
    // Register API routes
    ret = ts_webui_api_init();
    if (ret != ESP_OK) {
        TS_LOGW(TAG, "API init failed");
        ts_http_server_stop();
        return ret;
    }
    
#ifdef CONFIG_TS_WEBUI_WS_ENABLE
    // Register WebSocket
    ret = ts_webui_ws_init();
    if (ret != ESP_OK) {
        TS_LOGW(TAG, "WebSocket init failed");
        esp_err_t stop_ret = ts_http_server_stop();
        return stop_ret != ESP_OK ? stop_ret : ret;
    }
#endif
    
    // Register static file handler (catch-all)
    ts_http_route_t static_route = {
        .uri = "/*",
        .method = TS_HTTP_GET,
        .handler = static_file_handler,
        .user_data = NULL,
        .requires_auth = false
    };
    ret = ts_http_server_register_route(&static_route);
    if (ret != ESP_OK) { ts_http_server_stop(); return ret; }
    
    s_running = true;
    TS_LOGI(TAG, "WebUI started");
    return ESP_OK;
}

esp_err_t ts_webui_stop(void)
{
    
    esp_err_t ret = ts_http_server_stop();
    if (ret != ESP_OK) return ret;
    s_running = false;
    
    TS_LOGI(TAG, "WebUI stopped");
    return ESP_OK;
}

bool ts_webui_is_running(void)
{
    return s_running && ts_http_server_get_handle() && !ts_http_server_is_stopping();
}
