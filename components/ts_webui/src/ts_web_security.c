#include "ts_web_security.h"
#include "ts_https_server.h"
#include "ts_maintenance.h"
#include "ts_security.h"
#include "ts_usb_mux.h"
#include "ts_ws_subscriptions.h"
#include "mbedtls/platform_util.h"
#include "cJSON.h"

esp_err_t ts_web_set_lock(bool enable)
{
    esp_err_t ret=ts_maintenance_set(enable);
    if (enable && ts_usb_mux_is_configured() && ts_usb_mux_get_target()==TS_USB_MUX_ESP32) {
        esp_err_t route=ts_usb_mux_set_target(TS_USB_MUX_DISCONNECT);
        if (!ret) ret=route;
    }
    cJSON *event=cJSON_CreateObject();
    if (event) {
        cJSON_AddBoolToObject(event,"locked",ts_maintenance_locked());
        ts_ws_broadcast_to_topic("security.lock",event);
        cJSON_Delete(event);
    }
    return ret;
}

esp_err_t ts_web_lock_handler(ts_http_request_t *r, void *ctx)
{
    (void)ctx;
    if (r->method==TS_HTTP_POST) {
        char auth[128];
        uint32_t id=0;
        ts_perm_level_t level=TS_PERM_NONE;
        ts_session_t user={0};
        bool lock = r->body_len==4 && !memcmp(r->body,"lock",4);
        bool valid = ts_http_get_header(r,"Authorization",auth,sizeof(auth))==ESP_OK &&
            ts_auth_validate_request(auth,&id,&level)==ESP_OK && level>=TS_PERM_ADMIN &&
            ts_security_validate_session(id,&user)==ESP_OK;
        mbedtls_platform_zeroize(auth,sizeof(auth));
        if (valid && !lock) {
            // Verify the signed-in administrator, never an identity from the body.
            valid = r->body_len>7 && !memcmp(r->body,"unlock:",7) &&
                    !memchr(r->body,0,r->body_len) &&
                    ts_auth_verify_password(user.client_id,r->body+7,&level)==ESP_OK &&
                    level>=TS_PERM_ADMIN;
        }
        if (r->body) mbedtls_platform_zeroize(r->body,r->body_len);
        if (!valid) return ts_http_send_error(r,403,"no_permission");
        if (!lock && ts_web_job_busy()) return ts_http_send_error(r,409,"busy");
        if (ts_web_set_lock(lock)!=ESP_OK) return ts_http_send_error(r,500,"lock_update_failed");
    }
    return ts_http_send_json(r,200,ts_maintenance_locked()?
        "{\"code\":0,\"data\":{\"locked\":true}}":"{\"code\":0,\"data\":{\"locked\":false}}");
}
