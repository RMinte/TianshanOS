/** Board-local vault agent client. No recovery material enters the JSON API,
 * event queue, configuration, retries or persistent storage. */
#include "ts_web_security.h"
#include "ts_https_server.h"
#include "ts_license.h"
#include "ts_security.h"
#include "ts_keystore.h"
#include "ts_ssh_hosts_config.h"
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

typedef enum { V_STATUS, V_ENABLE, V_LOCKDOWN, V_ACK } operation_t;
typedef char hardware_id_t[128];
typedef struct {
    httpd_req_t *request;
    uint32_t caller;
    const host_t *host;
    operation_t op;
    hardware_id_t ack_id;
    char ca[4096], cert[4096], key[2048];
    const char *failure;
    const char *result;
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

static char *call_agent(vault_job_t *j, const host_t *host, operation_t op)
{
    j->failure="agent_unreachable";
    esp_tls_cfg_t cfg={
        .cacert_buf=(const unsigned char *)j->ca,.cacert_bytes=strlen(j->ca)+1,
        .clientcert_buf=(const unsigned char *)j->cert,.clientcert_bytes=strlen(j->cert)+1,
        .clientkey_buf=(const unsigned char *)j->key,.clientkey_bytes=strlen(j->key)+1,
        .common_name=host->name,.timeout_ms=op==V_STATUS ? 1500 : op==V_ENABLE ? 30000 : 8000,
    };
    esp_tls_t *tls=esp_tls_init();
    if (!tls) return NULL;
    char *body=NULL;
    if (esp_tls_conn_new_sync(host->ip,strlen(host->ip),443,&cfg,tls)!=1) goto done;
    j->failure="agent_invalid";
    if (!job_allowed(j) || !host->active()) goto done;
    const char *path=op==V_STATUS?"status":op==V_ENABLE?"enable":"lockdown";
    const char *payload=op==V_STATUS?"":op==V_ENABLE?"{}":
        "{\"ssh_restricted\":true,\"sshd_running\":true,\"password_login\":false,\"public_key_only\":true,\"allow_from\":\"10.10.99.97\"}";
    char request[512];
    int size=snprintf(request,sizeof(request),
        "%s /vault/%s HTTP/1.1\r\nHost: %s\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: %u\r\n\r\n%s",
        op==V_STATUS?"GET":"POST",path,host->name,(unsigned)strlen(payload),payload);
    if (size<=0 || size>=sizeof(request)) goto done;
    const int64_t deadline=esp_timer_get_time()+cfg.timeout_ms*1000LL;
    if (!write_request(tls, request, size, deadline)) goto done;
    body=read_entity(tls,j->response,sizeof(j->response),deadline);
    if (!body && esp_timer_get_time()>=deadline) j->failure="agent_timeout";
done:
    esp_tls_conn_destroy(tls);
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

typedef struct {
    hardware_id_t id;
    bool ready, encrypted, confirmed;
} host_status_t;

static bool public_status(char *body, operation_t op, host_status_t *state)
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
    if (ok && state) {
        const char *id=cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(doc,"hardware_id"));
        ok=id && *id && strlen(id)<sizeof(state->id);
        if (ok) strcpy(state->id,id);
        state->ready=cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(doc,"ready")) &&
                     cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(doc,"tpm_or_hw_available"));
        state->encrypted=cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(doc,"encrypted"));
    }
    cJSON_Delete(doc);
    return ok;
}

// Immediate confirmation belongs to the initiating session. Later confirmation
// names the hardware the operator reviewed. Both save only its current ID.
typedef struct { uint32_t caller; hardware_id_t id; } pending_t;
static pending_t pending[2];

static const char *receipt(const vault_job_t *j, const host_t *host, host_status_t *state)
{
    pending_t *p=&pending[host-hosts];
    if (!state->encrypted || strcmp(p->id,state->id)) *p=(pending_t){0};
    nvs_handle_t h;
    if (nvs_open("vault_ack",NVS_READWRITE,&h)!=ESP_OK) return "receipt_storage";
    char saved[sizeof(state->id)];
    size_t n=sizeof(saved);
    esp_err_t e=nvs_get_str(h,host->id,saved,&n);
    if (e==ESP_ERR_NVS_NOT_FOUND) e=ESP_OK;
    else if (!e) {
        if (!state->encrypted || strcmp(saved,state->id)) {
            e=nvs_erase_key(h,host->id);
            if (!e) e=nvs_commit(h);
        } else state->confirmed=true;
    }
    bool later=*j->ack_id!='\0';
    bool matches=later ? !strcmp(j->ack_id,state->id) : *p->id && p->caller==j->caller;
    if (!e && j->op==V_ACK && !state->confirmed && state->encrypted && matches) {
        e=nvs_set_str(h,host->id,state->id);
        if (!e) e=nvs_commit(h);
        if (!e) {
            state->confirmed=true;
            *p=(pending_t){0};
        }
    }
    nvs_close(h);
    if (e) return "receipt_storage";
    if (j->op==V_ACK && (!state->confirmed || (later && !matches))) return "receipt_mismatch";
    return NULL;
}

static const char *check_host(vault_job_t *j, const host_t *host, host_status_t *state)
{
    char *body=call_agent(j,host,V_STATUS);
    if (!body) return j->failure;
    if (!public_status(body,V_STATUS,state)) return "agent_invalid";
    if (!job_allowed(j)) return "no_permission";
    const char *error=receipt(j,host,state);
    if (error) return error;
    if (j->op==V_STATUS) {
        // Preserve the validated host fields. The receipt belongs to this board.
        char *end=strrchr(body,'}');
        size_t room=sizeof(j->response)-(end-j->response);
        int n=snprintf(end,room,",\"recovery_confirmed\":%s}",state->confirmed?"true":"false");
        if (n<0 || (size_t)n>=room) return "agent_invalid";
        j->result=body;
    }
    return NULL;
}

static const char *perform(vault_job_t *j)
{
    if (j->op==V_LOCKDOWN) {
        for (unsigned i=0;i<2;i++) {
            const host_t *h=&hosts[i];
            if (!h->active()) continue;
            host_status_t state={0};
            const char *error=check_host(j,h,&state);
            if (error) return error;
            if (!state.ready || !state.encrypted || !state.confirmed) return "delivery_pending";
            ts_ssh_host_config_t config;
            if (ts_ssh_hosts_config_find(h->ip,22,NULL,&config)!=ESP_OK || !config.enabled ||
                config.auth_type!=TS_SSH_HOST_AUTH_KEY || !ts_keystore_key_exists(config.keyid))
                return "ssh_not_configured";
        }
        const char *error=ts_web_lock_for_delivery();
        if (error) return error;
    } else {
        host_status_t state={0};
        const char *error=check_host(j,j->host,&state);
        if (error || j->op==V_STATUS) return error;
        if (j->op==V_ACK) {
            j->result="{\"recovery_confirmed\":true}";
            return NULL;
        }
        if (!state.ready || state.encrypted) return "not_ready";
        pending_t *p=&pending[j->host-hosts];
        strcpy(p->id,state.id);
    }
    char *body=call_agent(j,j->host,j->op);
    if (!body) return j->failure;
    if (!job_allowed(j)) return "no_permission";
    if (j->op==V_ENABLE) {
        if (!recovery_entity(body)) return "agent_invalid";
        pending[j->host-hosts].caller=j->caller;
    } else if (!public_status(body,V_LOCKDOWN,NULL)) return "agent_invalid";
    j->result=body;
    return NULL;
}

static void run_vault(void *arg)
{
    vault_job_t *j=arg;
    ts_http_request_t response={.req=j->request};
    const char *error=credentials(j) ? perform(j) : "unprovisioned";
    mbedtls_platform_zeroize(j->key,sizeof(j->key));
    if (error) ts_http_send_error(&response,!strcmp(error,"receipt_mismatch") ? 409 : 503,error);
    else ts_http_send_json(&response,200,j->result);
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
    char auth[128],host[16];
    uint32_t id=0;
    ts_perm_level_t level=TS_PERM_NONE;
    bool valid=!ts_http_get_header(r,"Authorization",auth,sizeof(auth)) &&
               !ts_auth_validate_request(auth,&id,&level) && level>=required_level(op);
    mbedtls_platform_zeroize(auth,sizeof(auth));
    if (!valid) return ts_http_send_error(r,403,"no_permission");
    if (r->body_len && (op!=V_ACK || r->body_len>=sizeof(hardware_id_t) ||
                        memchr(r->body,0,r->body_len))) return ts_http_send_error(r,400,"receipt_mismatch");
    if (ts_http_get_query_param(r,"host",host,sizeof(host))!=ESP_OK)
        return ts_http_send_error(r,400,"invalid_host");
    const host_t *target=NULL;
    for (unsigned i=0;i<2;i++) if (!strcmp(host,hosts[i].id)) target=&hosts[i];
    if (!target) return ts_http_send_error(r,400,"invalid_host");
    if (!target->active()) return ts_http_send_error(r,403,"license_required");
    if (!ts_web_job_begin()) return ts_http_send_error(r,409,"busy");
    vault_job_t *job=heap_caps_calloc(1,sizeof(*job),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    if (job) {
        job->host=target;job->caller=id;job->op=op;
        if (r->body_len) memcpy(job->ack_id,r->body,r->body_len);
        if (httpd_req_async_handler_begin(r->req,&job->request)==ESP_OK) {
            if (xTaskCreate(run_vault,"vault",10240,job,4,NULL)==pdPASS) return ESP_OK;
            httpd_req_async_handler_complete(job->request);
        }
        free(job);
    }
    ts_web_job_end();
    return ts_http_send_error(r,503,"busy");
}
