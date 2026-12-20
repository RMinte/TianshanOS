/** Board-local vault agent client. No recovery material enters the JSON API,
 * event queue, configuration, retries or persistent storage. */
#include "ts_web_security.h"
#include "ts_https_server.h"
#include "ts_license.h"
#include "ts_security.h"
#include "ts_maintenance.h"
#include "ts_config_partitions.h"
#include "esp_tls.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_heap_caps.h"
#include "mbedtls/platform_util.h"
#include "nvs.h"
#include "cJSON.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <stdatomic.h>

typedef struct {
    const char *id, *ip, *name;
    bool (*active)(void);
} host_t;
static const host_t hosts[] = {
    {"jetson","10.10.99.98","jetson.vault.internal",ts_license_is_vault_agx1_active},
    {"n305","10.10.99.99","n305.vault.internal",ts_license_is_vault_lpmu1_active}
};

typedef enum { V_STATUS, V_ENABLE, V_LOCKDOWN } operation_t;
typedef struct {
    httpd_req_t *request;
    uint32_t caller;
    const host_t *host;
    operation_t op;
    char ca[4096], cert[4096], key[2048];
    char response[4096];
} vault_job_t;

static ts_perm_level_t required_level(operation_t op)
{
    return op == V_STATUS ? TS_PERM_ADMIN : TS_PERM_ROOT;
}

static bool job_allowed(const vault_job_t *j)
{
    return ts_security_check_permission(j->caller, required_level(j->op)) && j->host->active();
}

static bool credentials(vault_job_t *j)
{
    nvs_handle_t h;
    if (nvs_open_from_partition(TS_CONFIG_KEYS_PARTITION,"vault_agent",NVS_READONLY,&h)!=ESP_OK)
        return false;
    size_t ca=sizeof(j->ca), cert=sizeof(j->cert), key=sizeof(j->key);
    bool ok = !nvs_get_str(h,"agent_ca",j->ca,&ca) &&
              !nvs_get_str(h,"client_crt",j->cert,&cert) &&
              !nvs_get_str(h,"client_key",j->key,&key) &&
              ca>1 && cert>1 && key>1;
    nvs_close(h);
    return ok;
}

// Resume only the current TLS operation. Never resend a vault request.
static bool tls_wait(ssize_t n)
{
    if (n != ESP_TLS_ERR_SSL_WANT_READ && n != ESP_TLS_ERR_SSL_WANT_WRITE) return false;
    vTaskDelay(1);
    return true;
}

static bool write_request(esp_tls_t *tls, const char *request, size_t size, int64_t deadline)
{
    for (size_t pos=0; pos<size;) {
        if (esp_timer_get_time() >= deadline) return false;
        ssize_t n=esp_tls_conn_write(tls,request+pos,size-pos);
        if (tls_wait(n)) continue;
        if (n<=0) return false;
        pos+=(size_t)n;
    }
    return true;
}

// Require a single bounded entity. No redirects, cookies or chunked replies.
static char *read_entity(esp_tls_t *tls, char *buf, size_t cap, int64_t deadline)
{
    size_t used=0, expected=0;
    char *body=NULL;
    while (used<cap-1 && esp_timer_get_time()<deadline) {
        ssize_t n=esp_tls_conn_read(tls,buf+used,cap-used-1);
        if (tls_wait(n)) continue;
        if (n<=0 || memchr(buf+used,0,n)) return NULL;
        used+=(size_t)n;
        buf[used]=0;
        if (!body) {
            char *end=strstr(buf,"\r\n\r\n");
            if (!end) continue;
            if (strncmp(buf,"HTTP/1.1 200 ",13) && strncmp(buf,"HTTP/1.0 200 ",13)) return NULL;
            body=end+4;
            char *line=strstr(buf,"\r\n");
            while (line && line<end) {
                char *field=line+2;
                line=strstr(field,"\r\n");
                if (!line || !strncasecmp(field,"Transfer-Encoding:",18)) return NULL;
                if (strncasecmp(field,"Content-Length:",15)) continue;
                char *tail;
                unsigned long len=strtoul(field+15,&tail,10);
                if (tail!=line || !len || len>=cap-(size_t)(body-buf) || expected) return NULL;
                expected=(size_t)(body-buf)+len;
            }
            if (!expected) return NULL;
        }
        if (body && used>=expected) return used==expected ? body : NULL;
    }
    return NULL;
}

static char *call_agent(vault_job_t *j)
{
    if (!credentials(j)) return NULL;
    esp_tls_cfg_t cfg={
        .cacert_buf=(const unsigned char *)j->ca,.cacert_bytes=strlen(j->ca)+1,
        .clientcert_buf=(const unsigned char *)j->cert,.clientcert_bytes=strlen(j->cert)+1,
        .clientkey_buf=(const unsigned char *)j->key,.clientkey_bytes=strlen(j->key)+1,
        .common_name=j->host->name,.timeout_ms=j->op==V_STATUS ? 1500 : 8000,
    };
    esp_tls_t *tls=esp_tls_init();
    if (!tls) return NULL;
    char *body=NULL;
    if (esp_tls_conn_new_sync(j->host->ip,strlen(j->host->ip),443,&cfg,tls)!=1) goto done;
    if (!job_allowed(j)) goto done;
    const char *path=j->op==V_STATUS?"status":j->op==V_ENABLE?"enable":"lockdown";
    const char *payload=j->op==V_STATUS?"":j->op==V_ENABLE?"{}":
        "{\"ssh_restricted\":true,\"sshd_running\":true,\"password_login\":false,\"public_key_only\":true,\"allow_from\":\"10.10.99.97\"}";
    char request[512];
    int size=snprintf(request,sizeof(request),
        "%s /vault/%s HTTP/1.1\r\nHost: %s\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: %u\r\n\r\n%s",
        j->op==V_STATUS?"GET":"POST",path,j->host->name,(unsigned)strlen(payload),payload);
    if (size<=0 || size>=sizeof(request)) goto done;
    const int64_t deadline=esp_timer_get_time()+cfg.timeout_ms*1000LL;
    if (!write_request(tls, request, size, deadline)) goto done;
    body=read_entity(tls,j->response,sizeof(j->response),deadline);
done:
    esp_tls_conn_destroy(tls);
    mbedtls_platform_zeroize(j->key,sizeof(j->key));
    return body;
}

static const char *space(const char *s) { return s+strspn(s," \r\n\t"); }

// Accept only {"recovery_key":"..."} for enable. Never duplicate the secret
// into the general-purpose cJSON allocator, including on malformed responses.
static bool recovery_entity(const char *s)
{
    s=space(s);
    if (*s!='{') return false;
    s=space(s+1);
    const char name[]="\"recovery_key\"";
    if (strncmp(s,name,sizeof(name)-1)) return false;
    s=space(s+sizeof(name)-1);
    if (*s!=':') return false;
    s=space(s+1);
    if (*s!='"') return false;
    const char *start=++s;
    while (*s && *s!='"') {
        if (*s<'!' || *s>'~' || *s=='\\') return false;
        ++s;
    }
    if (*s!='"' || s-start<16 || s-start>256) return false;
    s=space(s+1);
    return *s=='}' && !*space(s+1);
}

static bool public_status(char *body, operation_t op)
{
    if (strstr(body,"recovery_key")) return false;
    cJSON *doc=cJSON_ParseWithOpts(body,NULL,true);
    bool ok=cJSON_IsObject(doc);
    const char *fields[]={"ready","service_version","hardware_id","tpm_or_hw_available",
                           "encrypted","ssh_restricted","mount_state","vault_size_gb"};
    cJSON *item;
    cJSON_ArrayForEach(item,doc) {
        unsigned i=0;
        while (i<8 && item->string && strcmp(item->string,fields[i])) ++i;
        if (!item->string || i==8 || cJSON_GetObjectItemCaseSensitive(doc,item->string)!=item ||
            ((i==1 || i==2 || i==6) ? !cJSON_IsString(item) :
             i==7 ? !cJSON_IsNumber(item) : !cJSON_IsBool(item))) ok=false;
    }
    if (op==V_LOCKDOWN) ok=ok && cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(doc,"ssh_restricted"));
    else for (unsigned i=0;i<8;i++) if (!cJSON_HasObjectItem(doc,fields[i])) ok=false;
    cJSON_Delete(doc);
    return ok;
}

static void run_vault(void *arg)
{
    vault_job_t *j=arg;
    ts_http_request_t response={.req=j->request};
    char *body=call_agent(j);
    if (body && (j->op==V_ENABLE ? recovery_entity(body) : public_status(body,j->op)) &&
        job_allowed(j)) {
        ts_http_send_json(&response,200,body);
    } else {
        ts_http_send_error(&response,503,"agent_unavailable");
    }
    mbedtls_platform_zeroize(j->response,sizeof(j->response));
    httpd_req_async_handler_complete(j->request);
    mbedtls_platform_zeroize(j,sizeof(*j));
    free(j);
    ts_web_job_end();
    vTaskDelete(NULL);
}

esp_err_t ts_web_vault_handler(ts_http_request_t *r, void *ctx)
{
    operation_t op=(operation_t)(uintptr_t)ctx;
    if (op!=V_STATUS && !ts_web_is_secure(r->req->handle)) return ts_http_send_error(r,403,"https_required");
    char auth[128],host[16];
    uint32_t id=0;
    ts_perm_level_t level=TS_PERM_NONE;
    bool valid=!ts_http_get_header(r,"Authorization",auth,sizeof(auth)) &&
               !ts_auth_validate_request(auth,&id,&level) && level>=required_level(op);
    mbedtls_platform_zeroize(auth,sizeof(auth));
    if (!valid) return ts_http_send_error(r,403,"no_permission");
    if (ts_http_get_query_param(r,"host",host,sizeof(host))!=ESP_OK || r->body_len)
        return ts_http_send_error(r,400,"invalid_host");
    const host_t *target=NULL;
    for (unsigned i=0;i<2;i++) if (!strcmp(host,hosts[i].id)) target=&hosts[i];
    if (!target) return ts_http_send_error(r,400,"invalid_host");
    if (!target->active()) return ts_http_send_error(r,403,"license_required");
    if (!ts_web_job_begin()) return ts_http_send_error(r,409,"busy");
    if (op==V_LOCKDOWN) {
        const char *error=ts_web_lock_for_delivery();
        if (error) {
            ts_web_job_end();
            return ts_http_send_error(r,500,error);
        }
    }
    vault_job_t *job=heap_caps_calloc(1,sizeof(*job),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    if (job) {
        job->host=target;job->caller=id;job->op=op;
        if (httpd_req_async_handler_begin(r->req,&job->request)==ESP_OK) {
            if (xTaskCreate(run_vault,"vault",10240,job,4,NULL)==pdPASS) return ESP_OK;
            httpd_req_async_handler_complete(job->request);
        }
        free(job);
    }
    ts_web_job_end();
    return ts_http_send_error(r,503,"busy");
}
