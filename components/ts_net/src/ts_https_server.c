/** Single WebUI transport. The inactive slot is prepared and validated before
 * the current listener is stopped. Only a successful restart commits it. */
#include "ts_https_server.h"
#include "ts_firmware_day.h"
#include "esp_https_server.h"
#include "ts_security.h"
#include "ts_net_manager.h"
#include "mbedtls/oid.h"
#include <stddef.h>
#include "esp_heap_caps.h"
#include "esp_random.h"
#include "esp_log.h"
#include "lwip/inet.h"
#include "mbedtls/x509_crt.h"
#include "mbedtls/pk.h"
#include "mbedtls/platform_util.h"
#include "nvs.h"
#include <stdatomic.h>
#include <string.h>
#include <time.h>
#include <stdio.h>

#define CERT_LIMIT 8192
#define KEY_LIMIT 4096
#define STORE "web_tls"
typedef struct {
    uint8_t custom;
    unsigned char cert[CERT_LIMIT], key[KEY_LIMIT];
} material_t;

static atomic_bool switching;
static atomic_bool job_busy;
static atomic_uint active_requests;

bool ts_web_request_begin(void)
{
    atomic_fetch_add(&active_requests, 1);
    if (!switching && !job_busy && !ts_http_server_is_stopping()) return true;
    ts_web_request_end();
    return false;
}

void ts_web_request_end(void)
{
    atomic_fetch_sub(&active_requests, 1);
}

bool ts_web_job_begin(void)
{
    if (switching || atomic_exchange(&job_busy,true)) return false;
    if (!switching && !active_requests && !ts_http_server_is_stopping()) return true;
    job_busy=false;
    return false;
}
void ts_web_job_end(void) { job_busy=false; }
bool ts_web_job_busy(void) { return job_busy || active_requests; }
static int pending = -1; // 0 HTTP, 1 or 2 HTTPS
static uint8_t live;
static uint8_t saved;
#define HTTP_ONLY 0x80
static bool enterprise, recovered;
static uint8_t recovery_slot;
static char expiry[12];
static mbedtls_x509_time valid_until;

static const char *slot_key(unsigned slot) { return slot == 1 ? "pair_a" : "pair_b"; }
static void dispose(material_t *p)
{
    if (p) mbedtls_platform_zeroize(p, sizeof(*p));
    free(p);
}
static int rng(void *ctx, unsigned char *out, size_t n)
{
    (void)ctx;
    esp_fill_random(out, n);
    return 0;
}

static bool generate(material_t *p, const char *host)
{
    mbedtls_pk_context key;
    mbedtls_x509write_cert crt;
    mbedtls_pk_init(&key);
    mbedtls_x509write_crt_init(&crt);
    bool ok = false;
    unsigned char serial[16];
    esp_fill_random(serial, sizeof(serial));
    serial[0] = (serial[0] & 0x7f) | 1;
    char from[16], until[16];
    time_t start = time(NULL);
    if (start < TS_FIRMWARE_DAY) start = TS_FIRMWARE_DAY;
    time_t end = start + 800 * 86400;
    struct tm tm;
    if (!gmtime_r(&start,&tm) || !strftime(from,sizeof(from),"%Y%m%d%H%M%S",&tm) ||
        !gmtime_r(&end,&tm) || !strftime(until,sizeof(until),"%Y%m%d%H%M%S",&tm)) goto done;
    mbedtls_asn1_sequence usage = {.buf = {
        .tag = MBEDTLS_ASN1_OID, .len = MBEDTLS_OID_SIZE(MBEDTLS_OID_SERVER_AUTH),
        .p = (unsigned char *)MBEDTLS_OID_SERVER_AUTH
    }};
    if (mbedtls_pk_setup(&key,mbedtls_pk_info_from_type(MBEDTLS_PK_ECKEY)) ||
        mbedtls_ecp_gen_key(MBEDTLS_ECP_DP_SECP256R1,mbedtls_pk_ec(key),rng,NULL) ||
        mbedtls_pk_write_key_pem(&key,p->key,sizeof(p->key))) goto done;
    mbedtls_x509write_crt_set_md_alg(&crt,MBEDTLS_MD_SHA256);
    mbedtls_x509write_crt_set_subject_key(&crt,&key);
    mbedtls_x509write_crt_set_issuer_key(&crt,&key);
    mbedtls_x509write_crt_set_version(&crt,MBEDTLS_X509_CRT_VERSION_3);
    struct in_addr addr;
    bool ip = inet_aton(host,&addr)==1;
    mbedtls_x509_san_list san = {0};
    san.node.type = ip ? MBEDTLS_X509_SAN_IP_ADDRESS : MBEDTLS_X509_SAN_DNS_NAME;
    san.node.san.unstructured_name.p = ip ? (unsigned char *)&addr : (unsigned char *)host;
    san.node.san.unstructured_name.len = ip ? sizeof(addr) : strlen(host);
    if (mbedtls_x509write_crt_set_subject_name(&crt,"CN=TianshanOS") ||
        mbedtls_x509write_crt_set_issuer_name(&crt,"CN=TianshanOS") ||
        mbedtls_x509write_crt_set_serial_raw(&crt,serial,sizeof(serial)) ||
        mbedtls_x509write_crt_set_validity(&crt,from,until) ||
        mbedtls_x509write_crt_set_ext_key_usage(&crt,&usage) ||
        mbedtls_x509write_crt_set_basic_constraints(&crt,0,0) ||
        mbedtls_x509write_crt_set_key_usage(&crt,MBEDTLS_X509_KU_DIGITAL_SIGNATURE) ||
        mbedtls_x509write_crt_set_subject_alternative_name(&crt,&san) ||
        mbedtls_x509write_crt_pem(&crt,p->cert,sizeof(p->cert),rng,NULL)) goto done;
    ok = true;
done:
    mbedtls_x509write_crt_free(&crt);
    mbedtls_pk_free(&key);
    return ok;
}

/* Validate the first certificate (the server leaf). Missing KU/EKU means
 * unrestricted. New uploads must work with TLS 1.2 ECDHE signatures. */
static bool server_usage(const mbedtls_x509_crt *crt, bool installed)
{
    if (mbedtls_x509_crt_get_ca_istrue(crt) || mbedtls_x509_crt_check_extended_key_usage(
            crt, MBEDTLS_OID_SERVER_AUTH, MBEDTLS_OID_SIZE(MBEDTLS_OID_SERVER_AUTH))) return false;
    if (!mbedtls_x509_crt_check_key_usage(crt, MBEDTLS_X509_KU_DIGITAL_SIGNATURE)) return true;
#if defined(CONFIG_MBEDTLS_KEY_EXCHANGE_RSA) && defined(CONFIG_MBEDTLS_SSL_PROTO_TLS1_2)
    if (installed && mbedtls_pk_can_do(&crt->pk, MBEDTLS_PK_RSA))
        return !mbedtls_x509_crt_check_key_usage(crt, MBEDTLS_X509_KU_KEY_ENCIPHERMENT);
#endif
    return false;
}

static bool validate_pair(material_t *p, char *date, bool installed, const char **reason, mbedtls_x509_time *until)
{
    if (!memchr(p->cert,0,sizeof(p->cert)) || !memchr(p->key,0,sizeof(p->key))) return false;
    mbedtls_x509_crt crt;
    mbedtls_pk_context key;
    mbedtls_x509_crt_init(&crt);
    mbedtls_pk_init(&key);
    bool ok = !mbedtls_x509_crt_parse(&crt,p->cert,strlen((char *)p->cert)+1) &&
        !mbedtls_pk_parse_key(&key,p->key,strlen((char *)p->key)+1,NULL,0,rng,NULL) &&
        !mbedtls_pk_check_pair(&crt.pk,&key,rng,NULL);
    if (ok) {
        // The SDK enables several distinct 256-bit curves. WebUI uses P-256.
        if (mbedtls_pk_can_do(&key,MBEDTLS_PK_ECDSA))
            ok = mbedtls_ecp_keypair_get_group_id(mbedtls_pk_ec(key)) == MBEDTLS_ECP_DP_SECP256R1;
        else
            ok = p->custom && mbedtls_pk_can_do(&key,MBEDTLS_PK_RSA) && mbedtls_pk_get_bitlen(&key)>=2048;
        if (!ok && reason) *reason = "certificate_key_type";
    }
    if (ok && !server_usage(&crt, installed)) {
        if (reason) *reason = "certificate_usage";
        ok = false;
    }
    if (ok && date) snprintf(date,12,"%04u-%02u-%02u",(unsigned)crt.valid_to.year%10000,
                           (unsigned)crt.valid_to.mon%100,(unsigned)crt.valid_to.day%100);
    // Keep the installed enterprise identity available even before clock sync.
    if (ok && !(installed && p->custom)) {
        time_t now=time(NULL);
        mbedtls_x509_time today;
        if (!p->custom && now < TS_FIRMWARE_DAY) {
            ok = !mbedtls_x509_time_gmtime(TS_FIRMWARE_DAY, &today) &&
                 mbedtls_x509_time_cmp(&crt.valid_to, &today) >= 0;
        } else {
            ok = !mbedtls_x509_time_gmtime(now, &today) &&
                 mbedtls_x509_time_cmp(&today, &crt.valid_from) >= 0 &&
                 mbedtls_x509_time_cmp(&today, &crt.valid_to) <= 0;
            if (!ok && p->custom && reason) *reason="certificate_dates";
        }
    }
    if (ok && until) *until=crt.valid_to;
    mbedtls_pk_free(&key);
    mbedtls_x509_crt_free(&crt);
    return ok;
}

static bool validate(material_t *p, char *date)
{
    return validate_pair(p, date, true, NULL, NULL);
}

static esp_err_t load_pair(unsigned slot, material_t *p)
{
    nvs_handle_t h;
    esp_err_t err = nvs_open(STORE,NVS_READONLY,&h);
    if (err != ESP_OK) return err;
    size_t n = offsetof(material_t,key);
    err = nvs_get_blob(h,slot_key(slot),p,&n);
    nvs_close(h);
    if (err) return err;
    if (n != offsetof(material_t,key)) return ESP_ERR_INVALID_SIZE;
    n = sizeof(p->key);
    return ts_security_load_key(slot_key(slot),p->key,&n);
}

static esp_err_t store_pair(uint8_t slot, material_t *p)
{
    nvs_handle_t h;
    esp_err_t e=nvs_open(STORE,NVS_READWRITE,&h);
    if (e) return e;
    e=ts_security_store_key(slot_key(slot),p->key,strlen((char *)p->key)+1);
    if (!e) e=nvs_set_blob(h,slot_key(slot),p,offsetof(material_t,key));
    if (!e) e=nvs_commit(h);
    nvs_close(h);
    return e;
}

static esp_err_t select_slot(uint8_t slot)
{
    nvs_handle_t h;
    esp_err_t e=nvs_open(STORE,NVS_READWRITE,&h);
    if (e) return e;
    e=nvs_set_u8(h,"active",slot);
    if (!e) e=nvs_commit(h);
    nvs_close(h);
    return e;
}

static esp_err_t generate_device_pair(material_t *p, uint8_t slot, char *date)
{
    ts_net_if_config_t eth;
    esp_err_t e=ts_net_manager_get_config(TS_NET_IF_ETH,&eth);
    if (e) return e;
    mbedtls_platform_zeroize(p,sizeof(*p));
    if (!generate(p,eth.static_ip.ip) || !validate(p,date)) return ESP_ERR_INVALID_STATE;
    return store_pair(slot,p);
}

/* Local root can replace a damaged or running enterprise identity.
 * Keep the original slot intact until a new device certificate is ready. */
esp_err_t ts_web_tls_recover_self(const char *password)
{
    ts_perm_level_t level=TS_PERM_NONE;
    if (ts_auth_verify_password("root",password,&level)!=ESP_OK ||
        level!=TS_PERM_ROOT || !ts_web_job_begin()) return ESP_ERR_INVALID_STATE;
    uint8_t original=recovery_slot ? recovery_slot : (enterprise ? live : 0);
    esp_err_t e=ESP_ERR_INVALID_STATE;
    if (original) {
        uint8_t slot=original==1?2:1;
        material_t *p=heap_caps_calloc(1,sizeof(*p),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
        e=p ? generate_device_pair(p,slot,NULL) : ESP_ERR_NO_MEM;
        dispose(p);
        if (!e) e=select_slot(slot);
        if (!e) recovery_slot=0;
    }
    ts_web_job_end();
    return e;
}

bool ts_web_is_secure(httpd_handle_t handle)
{
    return handle && httpd_get_global_transport_ctx(handle) != NULL;
}

// The listener and the browser must use the same destination.
static unsigned web_port(bool secure)
{
    if (secure) return 443;
#ifdef CONFIG_TS_NET_HTTP_PORT
    return CONFIG_TS_NET_HTTP_PORT;
#else
    const httpd_config_t defaults = HTTPD_DEFAULT_CONFIG();
    return defaults.server_port;
#endif
}

esp_err_t ts_web_listener_start(httpd_handle_t *out, httpd_config_t *config)
{
    uint8_t slot = 0;
    if (pending >= 0) slot = pending;
    else {
        nvs_handle_t h;
        esp_err_t e = nvs_open(STORE,NVS_READONLY,&h);
        if (e == ESP_OK) {
            e = nvs_get_u8(h,"active",&slot);
            nvs_close(h);
        }
        if (e != ESP_OK && e != ESP_ERR_NVS_NOT_FOUND) return e;
    }
    if (slot & HTTP_ONLY) {
        saved=slot & ~HTTP_ONLY;
        if (!saved || saved>2) return ESP_ERR_INVALID_STATE;
        slot=0;
    }
    if (slot > 2) return ESP_ERR_INVALID_STATE;
    // The old listener has stopped. Revoke its sessions before accepting requests.
    if (pending >= 0 && (!!live != !!slot) && ts_security_destroy_all_sessions() != ESP_OK)
        return ESP_ERR_INVALID_STATE;
    config->server_port = web_port(slot != 0);
    esp_err_t e;
    if (!slot) {
        e = httpd_start(out,config);
        if (!e) { live=0; enterprise=false; recovered=false; expiry[0]=0; }
        return e;
    }
    material_t *p = heap_caps_calloc(1,sizeof(*p),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    if (!p) return ESP_ERR_NO_MEM;
    char date[sizeof(expiry)]={0};
    /* Without readable metadata we cannot infer that this was self-signed. */
    p->custom=1;
    e=load_pair(slot,p);
    mbedtls_x509_time until;
    if (!e && !validate_pair(p,date,true,NULL,&until)) e=ESP_ERR_INVALID_STATE;
    const bool unusable=pending<0 && (e==ESP_ERR_INVALID_STATE || e==ESP_ERR_INVALID_SIZE ||
                                     e==ESP_ERR_NVS_NOT_FOUND || e==ESP_ERR_NOT_FOUND);
    const bool repair=unusable && !p->custom;
    if (repair) {
        ESP_LOGW("web_tls","Device certificate unusable; generating a new device certificate");
        slot=slot==1?2:1;
        e=generate_device_pair(p,slot,date);
    } else if (unusable) {
        recovery_slot=slot;
        ESP_LOGE("web_tls","Cannot load server identity. Local root recovery: service --recover-https");
    }
    if (!e) {
        httpd_ssl_config_t tls = HTTPD_SSL_CONFIG_DEFAULT();
        tls.httpd = *config;
        tls.httpd.max_open_sockets = 4;
        tls.httpd.stack_size = 10240;
        tls.port_secure = config->server_port;
        tls.tls_handshake_timeout_ms = 5000;
        tls.servercert = p->cert;
        tls.servercert_len = strlen((char *)p->cert)+1;
        tls.prvtkey_pem = p->key;
        tls.prvtkey_len = strlen((char *)p->key)+1;
        e = httpd_ssl_start(out,&tls);
        if (!e) {
            recovery_slot=0;
            live=slot;
            enterprise=p->custom;
            if (enterprise) valid_until=until;
            memcpy(expiry,date,sizeof(expiry));
            recovered=repair;
            if (pending<0) saved=slot;
            if (repair && select_slot(slot)!=ESP_OK)
                ESP_LOGE("web_tls","Could not save the replacement certificate selection");
        }
    }
    if (e && pending<0) ESP_LOGE("web_tls","HTTPS startup failed (%d); retry the WebUI service locally",e);
    dispose(p);
    return e;
}

esp_err_t ts_web_tls_status(ts_http_request_t *r, void *ctx)
{
    char status[180];
    mbedtls_x509_time today;
    bool expired=enterprise && !mbedtls_x509_time_gmtime(time(NULL), &today) &&
                 mbedtls_x509_time_cmp(&today, &valid_until)>0;
    snprintf(status,sizeof(status),"{\"code\":0,\"data\":{\"enabled\":%s,\"source\":\"%s\",\"expiry\":\"%s\",\"busy\":%s,\"recovered\":%s,\"expired\":%s}}",
             ts_web_is_secure(r->req->handle)?"true":"false",enterprise?"custom":"self",expiry,switching?"true":"false",recovered?"true":"false",expired?"true":"false");
    return ts_http_send_json(r,200,status);
}

typedef esp_err_t (*restart_fn)(void);
typedef struct { restart_fn restart; uint8_t slot; } change_t;
static void switch_listener(void *arg)
{
    change_t change=*(change_t *)arg;
    free(arg);
    ulTaskNotifyTake(pdTRUE,portMAX_DELAY);
    vTaskDelay(pdMS_TO_TICKS(250));
    uint8_t prior=live;
    pending=change.slot;
    esp_err_t err=change.restart();
    if (!err) err=select_slot(change.slot ? change.slot : (saved ? saved|HTTP_ONLY : 0));
    if (err) {
        pending=prior;
        esp_err_t rollback=change.restart();
        ESP_LOGE("web_tls","Transport change failed (%d); rollback %d",err,rollback);
    }
    if (!err && change.slot) saved=change.slot;
    pending=-1;
    switching=false;
    vTaskDelete(NULL);
}

// Upload is a bounded pair of PEM documents separated by one NUL. Keep private
// material out of generic JSON handlers, operation history and log events.
esp_err_t ts_web_tls_configure(ts_http_request_t *r, void *ctx)
{
    char auth[128];
    uint32_t id=0;
    ts_perm_level_t level=TS_PERM_NONE;
    bool authorized=!ts_http_get_header(r,"Authorization",auth,sizeof(auth)) &&
                    !ts_auth_validate_request(auth,&id,&level) && level>=TS_PERM_ROOT;
    mbedtls_platform_zeroize(auth,sizeof(auth));
    if (!authorized) {
        if (r->body) mbedtls_platform_zeroize(r->body,r->body_len);
        return ts_http_send_error(r,403,"no_permission");
    }
    bool occupied=atomic_exchange(&switching,true);
    if (occupied || ts_web_job_busy()) {
        if (!occupied) switching=false;
        if (r->body) mbedtls_platform_zeroize(r->body,r->body_len);
        return ts_http_send_error(r,409,"busy");
    }
    material_t *p=NULL;
    int code=400;
    const char *reason="invalid_certificate";
    bool off=r->body && r->body_len==3 && !memcmp(r->body,"off",3);
    bool self=r->body && r->body_len==4 && !memcmp(r->body,"self",4);
    bool regen=r->body && r->body_len==5 && !memcmp(r->body,"renew",5);
    uint8_t slot=0;
    if (!off) {
        p=heap_caps_calloc(1,sizeof(*p),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
        if (!p) {code=500;reason="no_memory";goto fail;}
        slot=saved==1?2:1;
        bool reuse=false;
        if (self || regen) {
            char host[128];
            if (ts_http_get_header(r,"Host",host,sizeof(host))) goto fail;
            host[strcspn(host,":")]=0;
            if (!*host || strspn(host,"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.")!=strlen(host)) goto fail;
            if (self && saved) {
                if (load_pair(saved,p)==ESP_OK && !p->custom && validate(p,NULL)) {slot=saved;reuse=true;}
                else mbedtls_platform_zeroize(p,sizeof(*p));
            }
            if (!reuse && !generate(p,host)) goto fail;
        } else {
            if (!ts_web_is_secure(r->req->handle)) {code=403;reason="https_required";goto fail;}
            if (!r->body) goto fail;
            char *split=memchr(r->body,0,r->body_len);
            if (!split) goto fail;
            size_t n=split-r->body,m=r->body_len-n-1;
            if (!n || n>=CERT_LIMIT || !m || m>=KEY_LIMIT || memchr(split+1,0,m)) goto fail;
            p->custom=1;
            memcpy(p->cert,r->body,n);
            memcpy(p->key,split+1,m);
            mbedtls_platform_zeroize(r->body,r->body_len);
        }
        if (!reuse) {
            if (!validate_pair(p,NULL,false,&reason,NULL)) goto fail;
            esp_err_t e=store_pair(slot,p);
            if (e) {code=500;reason="storage_failed";goto fail;}
        }
    }
    dispose(p);p=NULL;
    change_t *change=malloc(sizeof(*change));
    TaskHandle_t task=NULL;
    if (change) {
        *change=(change_t){(restart_fn)ctx,slot};
        if (xTaskCreate(switch_listener,"web_change",10240,change,4,&task)==pdPASS) {
            char response[112];
            snprintf(response,sizeof(response),
                "{\"code\":0,\"data\":{\"switching\":true,\"target_scheme\":\"%s\",\"target_port\":%u}}",
                slot ? "https" : "http",web_port(slot != 0));
            esp_err_t sent=ts_http_send_json(r,200,response);
            xTaskNotifyGive(task);
            return sent;
        }
        free(change);
    }
    code=500;reason="no_memory";
fail:
    if (r->body) mbedtls_platform_zeroize(r->body,r->body_len);
    dispose(p);
    switching=false;
    return ts_http_send_error(r,code,reason);
}
