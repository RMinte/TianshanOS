// Production listener and switching state machine. Replace only the SDK,
// scheduling and persistence boundaries. No test material leaves this process.
#include <assert.h>
#include <arpa/inet.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "mbedtls/x509_crt.h"
#include "mbedtls/pk.h"
#include "mbedtls/platform_util.h"

typedef int esp_err_t, nvs_handle_t, ts_perm_level_t;
typedef void *httpd_handle_t;
typedef void *TaskHandle_t;
typedef struct { unsigned max_open_sockets,stack_size; } httpd_config_t;
typedef struct {
    httpd_config_t httpd;
    unsigned port_secure, tls_handshake_timeout_ms;
    unsigned char *servercert,*prvtkey_pem;
    size_t servercert_len,prvtkey_len;
} httpd_ssl_config_t;
typedef struct {httpd_handle_t handle;} request;
typedef struct {request *req;char *body;size_t body_len;} ts_http_request_t;
enum {ESP_OK,ESP_FAIL,ESP_ERR_INVALID_SIZE,ESP_ERR_INVALID_STATE,ESP_ERR_NVS_NOT_FOUND,
      ESP_ERR_NO_MEM,NVS_READONLY,NVS_READWRITE,TS_PERM_NONE,TS_PERM_ADMIN,pdPASS};
#define HTTPD_SSL_CONFIG_DEFAULT() ((httpd_ssl_config_t){0})
#define ESP_LOGE(...) ((void)rollback)
#define esp_fill_random arc4random_buf
#define heap_caps_calloc(n,s,flags) calloc(n,s)
#define ulTaskNotifyTake(...) ((void)0)
#define vTaskDelay(...) ((void)0)
#define vTaskDelete(...) ((void)0)
static esp_err_t ts_http_get_header(ts_http_request_t *r,const char *id,char *buf,size_t len)
{snprintf(buf,len,"%s","127.0.0.1");return ESP_OK;}
static esp_err_t ts_auth_validate_request(char *token,uint32_t *id,ts_perm_level_t *level)
{*level=TS_PERM_ADMIN;return ESP_OK;}
static int status;
static int ts_http_send_error(ts_http_request_t *r,int code,const char *msg){status=code;return 0;}
#define ts_http_send_json ts_http_send_error
static bool ts_http_server_is_stopping(void){return false;}
static void (*fn)(void *);
static void *param;
static int xTaskCreate(void (*f)(void *),const char *s,int n,void *p,int priority,void **t)
{fn=f;param=p;*t=p;return pdPASS;}
static void xTaskNotifyGive(TaskHandle_t task){assert(task==param);fn(param);}
static uint8_t mode;
static unsigned char certs[2][9000],keys[2][4096];
static size_t sizes[2],lengths[2];
static bool fail_start, fail_store;
static int nvs_open(const char *ns,int flags,int *h){*h=1;return ESP_OK;}
static void nvs_close(int h){}
static int nvs_commit(int h){return ESP_OK;}
static int nvs_get_u8(int h,const char *key,uint8_t *value){*value=mode;return ESP_OK;}
static int nvs_set_u8(int h,const char *key,uint8_t value){mode=value;return ESP_OK;}
static unsigned index_of(const char *key){return !strcmp(key,"pair_a")?0:1;}
static int nvs_set_blob(int h,const char *key,void *p,size_t n){
    unsigned i=index_of(key);
    assert(n<=sizeof(certs[i]));
    if(fail_store)return ESP_FAIL;
    memcpy(certs[i],p,n);sizes[i]=n;return ESP_OK;
}
static int nvs_get_blob(int h,const char *key,void *p,size_t *n){
    unsigned i=index_of(key);if(*n<sizes[i])return ESP_FAIL;
    *n=sizes[i];memcpy(p,certs[i],*n);return ESP_OK;
}
static int ts_security_store_key(const char *key,void *p,size_t n){
    unsigned i=index_of(key);assert(n<=sizeof(keys[i]));
    memcpy(keys[i],p,n);lengths[i]=n;return ESP_OK;
}
static int ts_security_load_key(const char *key,void *p,size_t *n){
    unsigned i=index_of(key);if(*n<lengths[i])return ESP_FAIL;
    *n=lengths[i];memcpy(p,keys[i],*n);return ESP_OK;
}
static int http,tls;
static httpd_handle_t current;
static void *httpd_get_global_transport_ctx(void *h){return h==&tls?h:NULL;}
static int httpd_start(void **h,httpd_config_t *cfg){assert(!current);*h=&http;return ESP_OK;}
static int httpd_ssl_start(void **h,httpd_ssl_config_t *cfg){
    assert(!current && cfg->port_secure==443 && cfg->httpd.max_open_sockets==4);
    if(fail_start){fail_start=false;return ESP_FAIL;}
    *h=&tls;return ESP_OK;
}
#include "transport.inc"
static int restart(void){
    httpd_config_t config={0};
    current=NULL;
    return ts_web_listener_start(&current,&config);
}
static int change(char *body,size_t n){
    request r={current};ts_http_request_t req={&r,body,n};
    status=0;ts_web_tls_configure(&req,restart);return status;
}
int main(void){
    assert(!restart() && current==&http);
    char on[]="self",off[]="off",renew[]="renew";
    assert(change(on,4)==200 && mode==1 && current==&tls);
    material_t pair={0},newpair={0};
    assert(!load_pair(1,&pair)&&validate(&pair,NULL));
    assert(change(off,3)==200 && current==&http);
    saved=0;assert(!restart() && current==&http);
    assert(change(on,4)==200 && current==&tls && mode==1);
    assert(!load_pair(1,&newpair)&&!memcmp(&pair,&newpair,sizeof(pair)));
    fail_store=true;
    assert(change(renew,5)==500 && current==&tls && mode==1);
    fail_store=false;memcpy(renew,"renew",5);fail_start=true;
    assert(change(renew,5)==200 && current==&tls && mode==1);
    assert(change(renew,5)==200 && current==&tls && mode==2);
    assert(!load_pair(2,&newpair)&&memcmp(&pair,&newpair,sizeof(pair)));
    unsigned char body[sizeof(pair)];
    size_t n=strlen((char *)pair.cert)+1,m=strlen((char *)newpair.key);
    memcpy(body,pair.cert,n);memcpy(body+n,newpair.key,m);
    assert(change((char *)body,n+m)==400 && mode==2);
    for(size_t i=0;i<n+m;i++)assert(!body[i]);
    m=strlen((char *)pair.key);memcpy(body,pair.cert,n);memcpy(body+n,pair.key,m);
    assert(change((char *)body,n+m)==200 && mode==1 && enterprise);
    assert(ts_web_job_begin());
    assert(change(off,3)==409 && current==&tls);
    ts_web_job_end();
    keys[0][0]=0;
    assert(restart()!=ESP_OK && !current);
    puts("PASS single listener, P-256, re-enable, renewal, rollback, key mismatch, upload, busy and damaged storage");
}
