// Exercise the actual USB/maintenance/HTTP code, substituting the board and NVS.
#include <assert.h>
#include <stdio.h>
#include <stdatomic.h>
#include "freertos/semphr.h"
#include "ts_maintenance.h"
#include "ts_hal_gpio.h"
#include "ts_usb_mux.h"
#include "cJSON.h"
#define TS_LOGI(...) ((void)0)
#define TS_LOGE(...) ((void)0)
#define TS_LOGW(...) ((void)0)
#define NVS_READONLY 0
#define NVS_READWRITE 1
#define ESP_ERR_NVS_NOT_FOUND 0x1102
typedef int nvs_handle_t;
static uint8_t persisted[2], staged[2];
static int commits[2];
static bool storage_error;
static int nvs_open(const char *name,int mode,int *h) {
    *h=strcmp(name,"ops_lock")!=0; return ESP_OK;
}
static int nvs_get_u8(int h,const char *key,uint8_t *v){*v=persisted[h];return ESP_OK;}
static int nvs_set_u8(int h,const char *key,uint8_t v){staged[h]=v;return ESP_OK;}
static int nvs_commit(int h){
    commits[h]++;
    if(!h && storage_error)return ESP_FAIL;
    persisted[h]=staged[h];return ESP_OK;
}
static void nvs_close(int h){}
#include "ts_maintenance.inc"

struct ts_gpio_s { int pin, level; bool owned; };
static struct ts_gpio_s lines[]={{8,0,false},{48,0,false}};
static int mapping[]={8,48}, writes;
static bool read_error, write_error, trace;
static int intermediate=-1;
static int route(void) {
    static const int targets[2][2]={{TS_USB_MUX_ESP32,TS_USB_MUX_DISCONNECT},
                                    {TS_USB_MUX_AGX,TS_USB_MUX_LPMU}};
    return targets[lines[0].level][lines[1].level];
}
static ts_gpio_handle_t acquire(int pin) {
    struct ts_gpio_s *p=&lines[pin==48];assert(p->pin==pin && !p->owned);
    p->owned=true;return p;
}
ts_gpio_handle_t ts_gpio_create_raw(int pin,const char *name){return acquire(pin);}
int ts_pin_manager_get_gpio(ts_pin_function_t f){return mapping[f-TS_PIN_FUNC_USB_MUX_0];}
ts_pin_function_t ts_pin_manager_get_function(int pin){
    return pin==8 ? TS_PIN_FUNC_USB_MUX_0 : TS_PIN_FUNC_USB_MUX_1;
}
ts_gpio_handle_t ts_gpio_create(ts_pin_function_t f,const char *name){
    return acquire(ts_pin_manager_get_gpio(f));
}
int ts_gpio_get_num(ts_gpio_handle_t h){return h->pin;}
int ts_gpio_destroy(ts_gpio_handle_t h){assert(h->owned);h->owned=false;return ESP_OK;}
int ts_gpio_configure(ts_gpio_handle_t h,const ts_gpio_config_t *cfg){
    assert(cfg->direction==TS_GPIO_DIR_BIDIRECTIONAL);
    h->level=cfg->initial_level;return ESP_OK;
}
int ts_gpio_get_level(ts_gpio_handle_t h){return read_error ? -1 : h->level;}
int ts_gpio_set_level(ts_gpio_handle_t h,int v){
    if(write_error)return ESP_FAIL;
    h->level=v;writes++;
    if(intermediate>=0){assert(route()==intermediate);intermediate=-1;}
    if(trace && ts_maintenance_locked())assert(route()!=TS_USB_MUX_ESP32);
    return ESP_OK;
}
#include "ts_usb_mux.inc"

typedef struct {int method;char *body;size_t body_len;} ts_http_request_t;
typedef struct {int client_id;} ts_session_t;
typedef int ts_perm_level_t;
enum { TS_PERM_NONE,TS_PERM_ROOT,TS_HTTP_POST };
#define ts_http_get_header(...) ESP_OK
#define ts_auth_validate_request(a,b,c) (*(c)=TS_PERM_ROOT,ESP_OK)
#define ts_security_validate_session(...) ESP_OK
#define ts_auth_verify_password(...) ESP_OK
#define ts_web_job_busy() false
#define mbedtls_platform_zeroize(p,n) memset(p,0,n)
static cJSON *event_data,*response;
static int notifications;
static void ts_ws_broadcast_to_topic(const char *topic,cJSON *obj){
    notifications++;
    assert(!strcmp(topic,"security.lock"));cJSON_Delete(event_data);event_data=cJSON_Duplicate(obj,1);
}
static int ts_http_send_error(ts_http_request_t *r,int status,const char *why){return status;}
static int ts_http_send_json(ts_http_request_t *r,int status,const char *body){
    cJSON_Delete(response);response=cJSON_Parse(body);assert(response);return status;
}
#include "ts_web_security.inc"

static void state(bool restricted,const char *reason,bool broadcast){
    ts_http_request_t req={0};
    assert(ts_web_lock_handler(&req,NULL)==200);
    cJSON *data=cJSON_GetObjectItem(response,"data");
    assert(cJSON_IsBool(cJSON_GetObjectItem(data,"locked")));
    assert(cJSON_IsTrue(cJSON_GetObjectItem(data,"locked"))==restricted);
    assert(cJSON_IsBool(cJSON_GetObjectItem(data,"complete")));
    assert(cJSON_IsTrue(cJSON_GetObjectItem(data,"complete"))==!reason);
    const char *error=cJSON_GetStringValue(cJSON_GetObjectItem(data,"reason"));
    assert(reason ? (error && !strcmp(error,reason)) : !error);
    if(broadcast)assert(cJSON_Compare(data,event_data,true));
}
static void unlock(void){
    char body[]="unlock:test";ts_http_request_t req={TS_HTTP_POST,body,sizeof(body)-1};
    assert(ts_web_lock_handler(&req,NULL)==200);
}
static void lock_request(int expected){
    char body[]="lock";ts_http_request_t req={TS_HTTP_POST,body,4};
    assert(ts_web_lock_handler(&req,NULL)==expected);
}
static const ts_usb_mux_pins_t board={8,48};
static void boot(void){
    assert(ts_maintenance_init()==ESP_OK && ts_usb_mux_init()==ESP_OK);
    ts_maintenance_on_unlock(ts_web_notify_unlocked);
    assert(ts_usb_mux_configure(&board)==ESP_OK);
}
static void *concurrent_switch(void *ignored){
    int ret=ts_usb_mux_set_target(TS_USB_MUX_ESP32);
    assert(ret==ESP_OK || ret==ESP_ERR_NOT_ALLOWED);
    return NULL;
}
static void transitions(void){
    for(int a=0;a<4;a++)for(int b=0;b<4;b++){
        assert(ts_usb_mux_set_target(a)==ESP_OK);
        if((a==TS_USB_MUX_AGX && b==TS_USB_MUX_DISCONNECT) ||
           (a==TS_USB_MUX_DISCONNECT && b==TS_USB_MUX_AGX))intermediate=TS_USB_MUX_LPMU;
        if((a==TS_USB_MUX_ESP32 && b==TS_USB_MUX_LPMU) ||
           (a==TS_USB_MUX_LPMU && b==TS_USB_MUX_ESP32))intermediate=TS_USB_MUX_DISCONNECT;
        assert(ts_usb_mux_set_target(b)==ESP_OK && route()==b && intermediate==-1);
    }
    for(int i=0;i<24;i++){
        pthread_t writer;
        assert(ts_usb_mux_set_target(TS_USB_MUX_AGX)==ESP_OK);
        assert(!pthread_create(&writer,NULL,concurrent_switch,NULL));
        lock_request(200);
        assert(!pthread_join(writer,NULL));
        assert(route()!=TS_USB_MUX_ESP32);
        unlock();
    }
}
int main(void){
    persisted[1]=TS_USB_MUX_AGX;boot();
    // The last saved preference and the physical route can differ.
    lines[0].level=lines[1].level=0;
    lock_request(200);
    assert(route()==TS_USB_MUX_DISCONNECT && commits[1]==0);
    state(true,NULL,true);
    assert(ts_usb_mux_set_target(TS_USB_MUX_ESP32)==ESP_ERR_NOT_ALLOWED);
    trace=true;
    for(int target=TS_USB_MUX_AGX;target<=TS_USB_MUX_DISCONNECT;target++){
        assert(ts_usb_mux_set_target(target)==ESP_OK);
        int count=writes;
        lock_request(200);assert(writes==count && route()==target);
    }
    assert(ts_usb_mux_set_target(TS_USB_MUX_AGX)==ESP_OK);
    assert(ts_usb_mux_set_target(TS_USB_MUX_DISCONNECT)==ESP_OK);
    trace=false;
    unlock();
    assert(ts_usb_mux_set_target(TS_USB_MUX_ESP32)==ESP_OK);
    int saved=commits[1];
    write_error=true;lock_request(500);
    assert(!strcmp(ts_web_lock_for_delivery(),"usb_switch_failed"));
    assert(persisted[0] && ts_maintenance_locked());state(true,"usb_switch_failed",true);
    int attempts=commits[0];
    write_error=false;lock_request(200);state(true,NULL,true);
    assert(commits[0]==attempts);
    assert(commits[1]==saved && persisted[1]==TS_USB_MUX_ESP32);
    ts_usb_mux_deinit();boot();assert(route()==TS_USB_MUX_DISCONNECT);
    read_error=true;lock_request(500);state(true,"usb_read_failed",true);
    read_error=false;
    assert(ts_usb_mux_set_target(TS_USB_MUX_LPMU)==ESP_OK);state(true,NULL,false);
    unlock();
    assert(ts_usb_mux_set_target(TS_USB_MUX_ESP32)==ESP_OK);
    storage_error=true;lock_request(500);
    assert(!persisted[0] && route()==TS_USB_MUX_DISCONNECT);
    state(true,"lock_save_failed",true);
    storage_error=false;lock_request(200);assert(persisted[0]);state(true,NULL,true);
    int before_unlock=notifications;
    storage_error=true;
    assert(ts_maintenance_set(false)!=ESP_OK && ts_maintenance_locked() && notifications==before_unlock);
    storage_error=false;
    assert(ts_maintenance_set(false)==ESP_OK && notifications==before_unlock+1);
    state(false,NULL,true);
    lock_request(200);
    before_unlock=notifications;
    unlock();state(false,NULL,true);assert(notifications==before_unlock+1);
    ts_usb_mux_deinit();boot();assert(route()==TS_USB_MUX_ESP32);
    ts_usb_mux_deinit();
    boot();transitions();ts_usb_mux_deinit();
    mapping[1]=46;
    assert(ts_usb_mux_init()==ESP_OK && ts_usb_mux_configure(&board)!=ESP_OK);
    assert(!ts_usb_mux_is_configured() && !lines[0].owned && !lines[1].owned);
    lock_request(500);state(true,"usb_read_failed",true);
    ts_usb_mux_deinit();cJSON_Delete(response);cJSON_Delete(event_data);
    puts("PASS USB selection, retention, lock/readback, restart, retries and HTTP/WS agreement");
}
