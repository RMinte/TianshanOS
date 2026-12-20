#include "ts_web_security.h"
#include "ts_https_server.h"
#include "ts_maintenance.h"
#include "ts_security.h"
#include "ts_usb_mux.h"
#include "ts_ws_subscriptions.h"
#include "mbedtls/platform_util.h"
#include "cJSON.h"
#include <stdio.h>

typedef struct {
    bool locked;
    const char *reason;
} lock_status_t;

// Called with the maintenance transaction held. Never cache a failed USB check.
static lock_status_t lock_status(void)
{
    lock_status_t status = {.locked = ts_maintenance_locked()};
    if (!status.locked) return status;
    ts_usb_mux_target_t route = ts_usb_mux_get_target();
    if (!ts_maintenance_saved()) status.reason = "lock_save_failed";
    else if (route == TS_USB_MUX_UNKNOWN) status.reason = "usb_read_failed";
    else if (route == TS_USB_MUX_ESP32) status.reason = "usb_switch_failed";
    return status;
}

static void notify_lock(const lock_status_t *status)
{
    cJSON *event = cJSON_CreateObject();
    if (event) {
        cJSON_AddBoolToObject(event, "locked", status->locked);
        cJSON_AddBoolToObject(event, "complete", !status->reason);
        if (status->reason) cJSON_AddStringToObject(event, "reason", status->reason);
        ts_ws_broadcast_to_topic("security.lock", event);
        cJSON_Delete(event);
    }
}

void ts_web_notify_unlocked(void)
{
    notify_lock(&(lock_status_t){.locked=false});
}

static const char *update_lock(bool enable, lock_status_t *status)
{
    ts_maintenance_enter();
    esp_err_t saved = ts_maintenance_set(enable);
    // Keep the runtime restriction even if committing the preference failed.
    esp_err_t usb = enable ? ts_usb_mux_enforce_lock() : ESP_OK;
    *status = lock_status();
    if (usb != ESP_OK && !status->reason) status->reason = "usb_switch_failed";
    if (enable) notify_lock(status);
    ts_maintenance_leave();
    if (saved != ESP_OK && !enable) return "lock_update_failed";
    return status->reason;
}

const char *ts_web_lock_for_delivery(void)
{
    lock_status_t status;
    return update_lock(true, &status);
}

esp_err_t ts_web_lock_handler(ts_http_request_t *r, void *ctx)
{
    (void)ctx;
    lock_status_t status;
    if (r->method==TS_HTTP_POST) {
        char auth[128];
        uint32_t id=0;
        ts_perm_level_t level=TS_PERM_NONE;
        ts_session_t user={0};
        bool lock = r->body_len==4 && !memcmp(r->body,"lock",4);
        bool valid = ts_http_get_header(r,"Authorization",auth,sizeof(auth))==ESP_OK &&
            ts_auth_validate_request(auth,&id,&level)==ESP_OK && level>=TS_PERM_ROOT &&
            ts_security_validate_session(id,&user)==ESP_OK;
        mbedtls_platform_zeroize(auth,sizeof(auth));
        if (valid && !lock) {
            // Verify the signed-in administrator, never an identity from the body.
            valid = r->body_len>7 && !memcmp(r->body,"unlock:",7) &&
                    !memchr(r->body,0,r->body_len) &&
                    ts_auth_verify_password(user.client_id,r->body+7,&level)==ESP_OK &&
                    level>=TS_PERM_ROOT;
        }
        if (r->body) mbedtls_platform_zeroize(r->body,r->body_len);
        if (!valid) return ts_http_send_error(r,403,"no_permission");
        if (!lock && ts_web_job_busy()) return ts_http_send_error(r,409,"busy");
        const char *error = update_lock(lock, &status);
        if (error) return ts_http_send_error(r,500,error);
    } else {
        ts_maintenance_enter();
        status = lock_status();
        ts_maintenance_leave();
    }
    char body[144];
    if (status.reason) {
        snprintf(body, sizeof(body),
                 "{\"code\":0,\"data\":{\"locked\":true,\"complete\":false,\"reason\":\"%s\"}}",
                 status.reason);
    } else {
        snprintf(body, sizeof(body), "{\"code\":0,\"data\":{\"locked\":%s,\"complete\":true}}",
                 status.locked ? "true" : "false");
    }
    return ts_http_send_json(r,200,body);
}
