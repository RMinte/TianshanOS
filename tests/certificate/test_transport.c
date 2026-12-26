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
#include "psa/crypto.h"
#include "mbedtls/oid.h"
#include "mbedtls/platform_util.h"

typedef int esp_err_t, nvs_handle_t, ts_perm_level_t;
typedef void *httpd_handle_t;
typedef void *TaskHandle_t;
typedef struct { unsigned max_open_sockets,stack_size,server_port; } httpd_config_t;
typedef struct {
    httpd_config_t httpd;
    unsigned port_secure, tls_handshake_timeout_ms;
    unsigned char *servercert,*prvtkey_pem;
    size_t servercert_len,prvtkey_len;
} httpd_ssl_config_t;
typedef struct {httpd_handle_t handle;} request;
typedef struct {request *req;char *body;size_t body_len;} ts_http_request_t;
enum {ESP_OK,ESP_FAIL,ESP_ERR_INVALID_SIZE,ESP_ERR_INVALID_STATE,ESP_ERR_NVS_NOT_FOUND,
      ESP_ERR_NO_MEM,NVS_READONLY,NVS_READWRITE,TS_PERM_NONE,TS_PERM_ADMIN,TS_PERM_ROOT,ESP_ERR_NOT_FOUND,TS_NET_IF_ETH,pdPASS};
#define HTTPD_SSL_CONFIG_DEFAULT() ((httpd_ssl_config_t){0})
#define ESP_LOGE(tag,...) ((void)fprintf(stderr,__VA_ARGS__))
#define ESP_LOGW(...) ((void)0)
typedef struct {struct {char ip[16];} static_ip;} ts_net_if_config_t;
static int ts_net_manager_get_config(int iface,ts_net_if_config_t *cfg)
{strcpy(cfg->static_ip.ip,"127.0.0.1");return ESP_OK;}
static ts_perm_level_t role=TS_PERM_ROOT;
#define esp_fill_random arc4random_buf
#define heap_caps_calloc(n,s,flags) calloc(n,s)
#define ulTaskNotifyTake(...) ((void)0)
#define vTaskDelay(...) ((void)0)
#define vTaskDelete(...) ((void)0)
static esp_err_t ts_http_get_header(ts_http_request_t *r,const char *id,char *buf,size_t len)
{snprintf(buf,len,"%s","127.0.0.1");return ESP_OK;}
static esp_err_t ts_auth_validate_request(char *token,uint32_t *id,ts_perm_level_t *level)
{*level=role;return ESP_OK;}
static int ts_auth_verify_password(const char *name,const char *password,ts_perm_level_t *level){
    assert(!strcmp(name,"root"));*level=role;return strcmp(password,"fixture")?ESP_FAIL:ESP_OK;
}
static int status, writes, revocations;
static int ts_security_destroy_all_sessions(void){revocations++;return ESP_OK;}
static char response[160];
static int ts_http_send_error(ts_http_request_t *r,int code,const char *msg){status=code;snprintf(response,sizeof(response),"%s",msg);return 0;}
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
    writes++;
    memcpy(certs[i],p,n);sizes[i]=n;return ESP_OK;
}
static int nvs_get_blob(int h,const char *key,void *p,size_t *n){
    unsigned i=index_of(key);if(*n<sizes[i])return ESP_FAIL;
    *n=sizes[i];memcpy(p,certs[i],*n);return ESP_OK;
}
static int ts_security_store_key(const char *key,void *p,size_t n){
    unsigned i=index_of(key);assert(n<=sizeof(keys[i]));
    writes++;
    memcpy(keys[i],p,n);lengths[i]=n;return ESP_OK;
}
static int ts_security_load_key(const char *key,void *p,size_t *n){
    unsigned i=index_of(key);if(*n<lengths[i])return ESP_FAIL;
    *n=lengths[i];memcpy(p,keys[i],*n);return ESP_OK;
}
static int http,tls;
static unsigned listener_port_seen;
static httpd_handle_t current;
static void *httpd_get_global_transport_ctx(void *h){return h==&tls?h:NULL;}
static int httpd_start(void **h,httpd_config_t *cfg){
    assert(!current && cfg->server_port==CONFIG_TS_NET_HTTP_PORT);
    listener_port_seen=cfg->server_port;
    *h=&http;return ESP_OK;
}
static int httpd_ssl_start(void **h,httpd_ssl_config_t *cfg){
    assert(!current && cfg->port_secure==443 && cfg->httpd.max_open_sockets==4);
    if(fail_start){fail_start=false;return ESP_FAIL;}
    listener_port_seen=cfg->port_secure;
    *h=&tls;return ESP_OK;
}
static time_t device_time, firmware_day;
// The extracted listener omits ts_https_server.h and its forward declaration.
void ts_web_request_end(void);
#define TS_FIRMWARE_DAY firmware_day
#define time(unused) device_time
#include "transport.inc"
#undef time
static int restart(void){
    httpd_config_t config={.server_port=80}; // SDK default before applying the WebUI configuration.
    current=NULL;
    return ts_web_listener_start(&current,&config);
}
static int change(char *body,size_t n){
    request r={current};ts_http_request_t req={&r,body,n};
    bool off=n==3 && !memcmp(body,"off",3);
    bool rolls_back=fail_start;
    status=0;ts_web_tls_configure(&req,restart);
    if(status==200){
        char expected[128];
        unsigned target=off?CONFIG_TS_NET_HTTP_PORT:443;
        snprintf(expected,sizeof(expected),"{\"code\":0,\"data\":{\"switching\":true,\"target_scheme\":\"%s\",\"target_port\":%u}}",
                 off?"http":"https",target);
        assert(!strcmp(response,expected));
        if(!rolls_back)assert(target==listener_port_seen);
    }else assert(!strstr(response,"target_port"));
    return status;
}
static void check_validity(const material_t *pair, time_t expected){
    mbedtls_x509_crt cert;mbedtls_x509_crt_init(&cert);
    assert(!mbedtls_x509_crt_parse(&cert,pair->cert,strlen((const char *)pair->cert)+1));
    assert(cert.ext_key_usage.buf.len==MBEDTLS_OID_SIZE(MBEDTLS_OID_SERVER_AUTH));
    assert(!memcmp(cert.ext_key_usage.buf.p,MBEDTLS_OID_SERVER_AUTH,cert.ext_key_usage.buf.len));
    const mbedtls_x509_time *dates[]={&cert.valid_from,&cert.valid_to};
    time_t stamp[2];
    for(int i=0;i<2;i++){
        const mbedtls_x509_time *d=dates[i];
        struct tm t={.tm_year=d->year-1900,.tm_mon=d->mon-1,.tm_mday=d->day,.tm_hour=d->hour,.tm_min=d->min,.tm_sec=d->sec};
        stamp[i]=timegm(&t);
    }
    assert(stamp[0]==expected && stamp[1]-stamp[0]==800*86400);
    mbedtls_x509_crt_free(&cert);
}
static void usage_case(const material_t *device,unsigned curve,bool ca,const char *purpose,int usage,bool accepted)
{
    material_t sample={.custom=1};
    mbedtls_pk_context key;
    mbedtls_pk_init(&key);
    const bool rsa=curve==0;
    psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
    psa_ecc_family_t family = curve >= 256 ? PSA_ECC_FAMILY_SECP_R1 : curve;
    psa_set_key_type(&attr, rsa ? PSA_KEY_TYPE_RSA_KEY_PAIR : PSA_KEY_TYPE_ECC_KEY_PAIR(family));
    psa_set_key_bits(&attr, rsa ? 2048 : curve == 384 ? 384 : 256);
    psa_set_key_usage_flags(&attr, PSA_KEY_USAGE_SIGN_HASH | PSA_KEY_USAGE_EXPORT);
    psa_set_key_algorithm(&attr, rsa ? PSA_ALG_RSA_PKCS1V15_SIGN(PSA_ALG_SHA_256) : PSA_ALG_ECDSA(PSA_ALG_SHA_256));
    psa_key_id_t id;
    assert(!psa_generate_key(&attr, &id));
    assert(!mbedtls_pk_copy_from_psa(id, &key));
    assert(!psa_destroy_key(id));
    assert(!mbedtls_pk_write_key_pem(&key,sample.key,sizeof(sample.key)));
    mbedtls_x509write_cert crt;
    mbedtls_x509write_crt_init(&crt);
    mbedtls_x509write_crt_set_md_alg(&crt,MBEDTLS_MD_SHA256);
    mbedtls_x509write_crt_set_subject_key(&crt,&key);
    mbedtls_x509write_crt_set_issuer_key(&crt,&key);
    unsigned char serial=1;
    assert(!mbedtls_x509write_crt_set_serial_raw(&crt,&serial,1));
    assert(!mbedtls_x509write_crt_set_subject_name(&crt,"CN=test.invalid"));
    assert(!mbedtls_x509write_crt_set_issuer_name(&crt,"CN=test.invalid"));
    assert(!mbedtls_x509write_crt_set_validity(&crt,"20200101000000","20990101000000"));
    assert(!mbedtls_x509write_crt_set_basic_constraints(&crt,ca,0));
    if(usage)assert(!mbedtls_x509write_crt_set_key_usage(&crt,usage));
    mbedtls_asn1_sequence eku={.buf={.tag=MBEDTLS_ASN1_OID,.p=(unsigned char*)purpose,.len=purpose?strlen(purpose):0}};
    if(purpose)assert(!mbedtls_x509write_crt_set_ext_key_usage(&crt,&eku));
    assert(!mbedtls_x509write_crt_pem(&crt,sample.cert,sizeof(sample.cert)));
    mbedtls_x509write_crt_free(&crt);mbedtls_pk_free(&key);
    if(ca)strcat((char*)sample.cert,(char*)device->cert);
    if (rsa && usage==MBEDTLS_X509_KU_KEY_ENCIPHERMENT) assert(!validate(&sample,NULL));

    unsigned char body[sizeof(sample)];
    size_t n=strlen((char*)sample.cert)+1,m=strlen((char*)sample.key);
    memcpy(body,sample.cert,n);memcpy(body+n,sample.key,m);
    uint8_t original=mode;
    int prior_writes=writes;
    assert(change((char*)body,n+m)==(accepted?200:400));
    assert(current==&tls && (accepted ? mode!=original : mode==original));
    if(!accepted)assert(writes==prior_writes);
    if(!rsa && curve!=256){
        assert(!strcmp(response,"certificate_key_type"));
        // Simulate a certificate installed by an earlier build. Boot must not
        // rewrite it, select HTTP or silently replace the enterprise identity.
        uint8_t other=original==1?2:1;
        assert(store_pair(other,&sample)==ESP_OK && select_slot(other)==ESP_OK);
        int saved_writes=writes;
        assert(restart()!=ESP_OK && !current && recovery_slot==other);
        assert(mode==other && writes==saved_writes);
        assert(select_slot(original)==ESP_OK && restart()==ESP_OK && current==&tls);
    }
    for(size_t i=0;i<n+m;++i)assert(!body[i]);
}

int main(void){ assert(psa_crypto_init() == PSA_SUCCESS);
    firmware_day=time(NULL)/86400*86400;
    device_time=0;
    assert(!restart() && current==&http);
    char on[]="self",off[]="off",renew[]="renew";
    role=TS_PERM_ADMIN;
    char denied[]="self";
    assert(change(denied,4)==403 && current==&http && !mode);
    role=TS_PERM_ROOT;
    assert(change(on,4)==200 && mode==1 && current==&tls);
    assert(revocations==1);
    material_t pair={0},newpair={0};
    assert(!load_pair(1,&pair)&&validate(&pair,NULL));
    check_validity(&pair,firmware_day);
    device_time=firmware_day-1;
    assert(restart()==ESP_OK && current==&tls && !recovered);
    firmware_day+=801*86400;
    assert(!validate(&pair,NULL));
    firmware_day-=801*86400;
    device_time=time(NULL);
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
    check_validity(&newpair,device_time);
    device_time=0;
    assert(restart()==ESP_OK && current==&tls && !recovered && mode==2);
    device_time=time(NULL);
    puts("PASS offline build-date floor, 800-day expiry and stable certificate across offline restart");
    unsigned char body[sizeof(pair)];
    size_t n=strlen((char *)pair.cert)+1,m=strlen((char *)newpair.key);
    memcpy(body,pair.cert,n);memcpy(body+n,newpair.key,m);
    assert(change((char *)body,n+m)==400 && mode==2);
    for(size_t i=0;i<n+m;i++)assert(!body[i]);
    m=strlen((char *)pair.key);memcpy(body,pair.cert,n);memcpy(body+n,pair.key,m);
    assert(change((char *)body,n+m)==200 && mode==1 && enterprise);
    assert(revocations==3); // HTTP -> HTTPS -> HTTP -> HTTPS, same-protocol renewal keeps sessions.
    // A valid installed identity still starts when the offline clock lags behind issuance.
    device_time=firmware_day-86400;
    assert(restart()==ESP_OK && enterprise && current==&tls && mode==1 && !recovered);
    assert(ts_web_tls_recover_self("wrong")!=ESP_OK && mode==1);
    // The exact same identity is too early for an upload under the local clock.
    memcpy(body,pair.cert,n);memcpy(body+n,pair.key,m);
    assert(change((char *)body,n+m)==400 && !strcmp(response,"certificate_dates") && mode==1);
    device_time=0;
    assert(restart()==ESP_OK && enterprise && current==&tls && mode==1);
    memcpy(body,pair.cert,n);memcpy(body+n,pair.key,m);
    assert(change((char *)body,n+m)==400 && !strcmp(response,"certificate_dates") && mode==1);
    device_time=firmware_day+801LL*86400;
    assert(restart()==ESP_OK && current==&tls && enterprise && mode==1 && !recovered);
    request r_expired={current};ts_http_request_t expired_req={&r_expired,NULL,0};
    ts_web_tls_status(&expired_req,NULL);
    assert(strstr(response,"\"expired\":true"));
    role=TS_PERM_ADMIN;
    assert(ts_web_tls_recover_self("fixture")!=ESP_OK && mode==1);
    role=TS_PERM_ROOT;
    assert(ts_web_job_begin());
    assert(ts_web_tls_recover_self("fixture")!=ESP_OK && mode==1);
    ts_web_job_end();
    assert(ts_web_tls_recover_self("xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx")!=ESP_OK && mode==1);
    assert(ts_web_tls_recover_self("fixture")==ESP_OK && mode==2);
    assert(restart()==ESP_OK && current==&tls && !enterprise);
    assert(ts_web_tls_recover_self("fixture")!=ESP_OK && mode==2);
    assert(select_slot(1)==ESP_OK && restart()==ESP_OK && enterprise);
    memcpy(body,pair.cert,n);memcpy(body+n,pair.key,m);
    assert(change((char *)body,n+m)==400 && !strcmp(response,"certificate_dates") && mode==1);
    device_time=time(NULL);
    assert(ts_web_tls_recover_self("fixture")==ESP_OK && mode==2); // still-valid enterprise certificate
    assert(select_slot(1)==ESP_OK && restart()==ESP_OK && enterprise);
    assert(ts_web_request_begin());
    assert(change(off,3)==409 && current==&tls);
    ts_web_request_end();
    assert(ts_web_job_begin());
    assert(change(off,3)==409 && current==&tls);
    ts_web_job_end();
    usage_case(&pair,PSA_ECC_FAMILY_SECP_K1,false,NULL,0,false);
    usage_case(&pair,PSA_ECC_FAMILY_BRAINPOOL_P_R1,false,NULL,0,false);
    usage_case(&pair,384,false,NULL,0,false);
    puts("PASS unsupported k1, Brainpool and P-384: rejected before staging and on stored-pair validation");
    usage_case(&pair,256,false,MBEDTLS_OID_CLIENT_AUTH,MBEDTLS_X509_KU_DIGITAL_SIGNATURE,false);
    usage_case(&pair,256,true,MBEDTLS_OID_SERVER_AUTH,MBEDTLS_X509_KU_DIGITAL_SIGNATURE,false);
    usage_case(&pair,256,false,NULL,MBEDTLS_X509_KU_KEY_AGREEMENT,false);
    usage_case(&pair,0,false,MBEDTLS_OID_SERVER_AUTH,MBEDTLS_X509_KU_KEY_ENCIPHERMENT,false);
    usage_case(&pair,0,false,MBEDTLS_OID_SERVER_AUTH,MBEDTLS_X509_KU_DIGITAL_SIGNATURE,true);
    usage_case(&pair,256,false,NULL,0,true);
    keys[0][0]=0;
    assert(restart()!=ESP_OK && !current && mode==1);
    assert(restart()!=ESP_OK && !current && mode==1);
    role=TS_PERM_ADMIN;
    assert(ts_web_tls_recover_self("fixture")!=ESP_OK && mode==1);
    role=TS_PERM_ROOT;
    assert(ts_web_tls_recover_self("fixture")==ESP_OK && mode==2);
    assert(restart()==ESP_OK && current==&tls && mode==2 && !enterprise);
    keys[1][0]=0;
    assert(restart()==ESP_OK && current==&tls && recovered && mode==1);
    assert(change(renew,5)==200 && mode==2);
    assert(restart()==ESP_OK && current==&tls && !recovered && mode==2);
    fail_start=true;
    assert(restart()!=ESP_OK && !current && mode==2);
    assert(!restart() && current==&tls);
    memcpy(off,"off",3);
    assert(change(off,3)==200 && current==&http && !expiry[0]);
    keys[1][0]=0;
    assert(change(on,4)==200 && current==&tls && mode==1 && expiry[0]);
    printf("PASS matching listener and redirect ports HTTP %d / HTTPS 443\n",CONFIG_TS_NET_HTTP_PORT);
    puts("PASS single listener, P-256, re-enable, renewal, rollback, key mismatch, upload, busy and damaged storage");
}
