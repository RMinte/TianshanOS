"""Actual original-format APP/WWW HTTP handlers; real cJSON, synthetic SD/SDK flash.
Checks admission, direct no-card writes, optional paired backups and precise failures.
Never opens a device or a real /sdcard path.
"""
from pathlib import Path
from test_console_lifecycle import RTOS, IDF, body, run_native
root=Path(__file__).resolve().parents[2]
code=RTOS+r"""
#include "cJSON.h"
#include "ts_ota.h"
#include "esp_partition.h"
#include "ts_security.h"
#include "esp_app_format.h"
#include "esp_app_desc.h"
#include <stdatomic.h>
#include <errno.h>
#define OTA_UPLOAD_REBOOT_DELAY_MS 2000
#define ESP_ERR_OTA_VALIDATE_FAILED 0x1503
#define ESP_ERR_NOT_ALLOWED 0x10d
#define ESP_PARTITION_TYPE_DATA 1
#define ESP_PARTITION_SUBTYPE_DATA_SPIFFS 0x82
#define TS_OTA_RECOVERY_FIRMWARE_PATH "/sdcard/recovery/TianShanOS.bin"
#define TS_OTA_RECOVERY_WWW_PATH "/sdcard/recovery/www.bin"
static bool locked;
#define ts_maintenance_locked() locked
static bool busy,no_reboot,send_failure,deny_auth,cache_failure,backup,card,conflict,hash_valid;
static ts_ota_job_t job;
bool ts_ota_reboot_pending(void){return false;}
static unsigned installs,reboots,status,checks,backups;
static esp_err_t install_result;
static char response[512];
static const esp_partition_t target={.size=1024};
typedef struct {int content_len;} raw_request_t;
typedef struct {raw_request_t *req;void *body;size_t body_len;} ts_http_request_t;
static esp_err_t check_auth(ts_http_request_t *r,uint32_t *sid,ts_perm_level_t level){(void)r;assert(level==TS_PERM_ADMIN);*sid=11;return deny_auth?ESP_ERR_NOT_ALLOWED:ESP_OK;}
static const esp_partition_t *esp_ota_get_next_update_partition(const esp_partition_t *p){assert(!p);return &target;}
static const esp_partition_t *esp_partition_find_first(int type,int subtype,const char *label){assert(type==1&&subtype==0x82&&!strcmp(label,"www"));return &target;}
bool ts_ota_claim(ts_ota_job_t mode){if(busy||job)return false;job=mode;return true;}
void ts_ota_release(ts_ota_job_t owner){assert(job==owner);job=TS_OTA_JOB_NONE;}
static esp_err_t ts_http_get_query_param(ts_http_request_t *r,const char *key,char *out,size_t n){
 (void)r;
 if(!strcmp(key,"auto_reboot"))snprintf(out,n,"%s",no_reboot?"false":"true");
 else if(backup){assert(n==65);memset(out,'a',64);out[64]=0;}
 else return ESP_ERR_NOT_FOUND;
 return ESP_OK;
}
static bool upload_matches(const void *data,size_t len,const char *hash){assert(data && len==1024 && *hash);return hash_valid;}
static bool ts_storage_sd_try_lock(void){return true;}
static void ts_storage_sd_unlock(void){}
static bool ts_storage_sd_mounted(void){return card;}
const char *ts_ota_recovery_notice(void){return conflict?"armed_or_bare":NULL;}
static esp_err_t ts_http_send_error(ts_http_request_t *r,int code,const char *why){(void)r;status=code;snprintf(response,sizeof(response),"%s",why);return ESP_OK;}
static esp_err_t ts_http_send_json(ts_http_request_t *r,int code,const char *json){(void)r;status=code;snprintf(response,sizeof(response),"%s",json);return send_failure?ESP_FAIL:ESP_OK;}
static void schedule_reboot_after_response(uint32_t delay){assert(delay==2000);reboots++;}
esp_err_t ts_ota_flash_image(const void *bytes,size_t n,const char **stage){
 assert(bytes&&n==1024);*stage="firmware_write";installs++;return install_result;
}
esp_err_t ts_ota_www_flash_image(const void *bytes,size_t n,const char **stage){
 assert(bytes&&n==1024);*stage="webui_write";installs++;return install_result;
}
esp_err_t ts_ota_backup_image(const void *bytes,size_t n,bool firmware,const char *pair,const char *sha){
 assert(job==(firmware?TS_OTA_JOB_BROWSER:TS_OTA_JOB_WWW_UPLOAD));assert(bytes&&n==1024&&strlen(pair)==64&&!strcmp(pair,sha));backups++;
 return !card||cache_failure?ESP_FAIL:ESP_OK;
}
"""
source=root/'components/ts_webui/src/ts_webui_api.c'
for name in ['is_binary_upload_complete','ota_upload_reply','ota_firmware_upload_handler','ota_www_upload_handler']:code+=body(source,name)
code+=r"""
static void check(bool ok,const char *why){checks++;if(!ok){fprintf(stderr,"FAIL %s HTTP %u\n",why,status);abort();}}
static void reset(void){
 busy=no_reboot=send_failure=deny_auth=cache_failure=backup=card=conflict=locked=false;
 hash_valid=true;installs=reboots=status=backups=0;install_result=ESP_OK;response[0]=0;
 check(!job,"gate released on every exit");
}
int main(void){
 uint8_t bytes[1024]={ESP_IMAGE_HEADER_MAGIC};esp_app_desc_t app={.magic_word=ESP_APP_DESC_MAGIC_WORD};memcpy(bytes+sizeof(esp_image_header_t)+sizeof(esp_image_segment_header_t),&app,sizeof(app));
 raw_request_t raw={sizeof(bytes)};ts_http_request_t req={&raw,bytes,sizeof(bytes)};
 esp_err_t (*handlers[])(ts_http_request_t*,void*)={ota_firmware_upload_handler,ota_www_upload_handler};
 for(unsigned k=0;k<2;k++){
  reset();handlers[k](&req,NULL);check(status==200&&installs==1&&!backups&&reboots==(k==0)&&strstr(response,"skipped"),"no card required");
  reset();locked=true;handlers[k](&req,NULL);check(status==403&&!installs,"lock");
  reset();deny_auth=true;handlers[k](&req,NULL);check(status==403&&!installs,"admin identity");
  reset();raw.content_len++;handlers[k](&req,NULL);check(status==400&&!installs,"truncated");raw.content_len--;
  reset();req.body_len=raw.content_len=5000;handlers[k](&req,NULL);check(status==400&&!installs,"capacity");req.body_len=raw.content_len=sizeof(bytes);
  reset();busy=true;handlers[k](&req,NULL);check(status==409&&!installs,"other OTA");
  reset();backup=true;hash_valid=false;handlers[k](&req,NULL);check(status==400&&!installs,"hash mismatch");
  reset();card=conflict=true;handlers[k](&req,NULL);check(status==409&&!installs&&!backups,"pending recovery");
  const esp_err_t faults[]={ESP_ERR_OTA_VALIDATE_FAILED,ESP_ERR_INVALID_SIZE,ESP_ERR_INVALID_STATE,ESP_FAIL};
  for(unsigned i=0;i<4;i++){reset();backup=card=true;install_result=faults[i];handlers[k](&req,NULL);check(status==(i<2?400:i==2?409:500)&&installs==1&&!backups&&!reboots&&strstr(response,k?"webui_write":"firmware_write"),"SDK fault with real stage");}
  reset();card=backup=no_reboot=true;handlers[k](&req,NULL);check(status==200&&installs==1&&backups==1&&!reboots&&strstr(response,k?"saved":"staged"),"pair backup");
  reset();backup=cache_failure=true;handlers[k](&req,NULL);check(status==409&&installs==1&&!reboots&&strstr(response,"partial")&&strstr(response,"\"flash_written\":true"),"lost card after flash");
  reset();send_failure=true;check(handlers[k](&req,NULL)==ESP_FAIL&&installs==1&&!reboots,"lost HTTP acknowledgement cannot auto-reboot");
 }
 reset();bytes[0]=0;handlers[0](&req,NULL);check(status==400&&!installs,"invalid app");
 reset();raw.content_len=req.body_len=512;handlers[1](&req,NULL);check(status==400&&!installs,"incomplete WWW");
 printf("%u checks: real upload handlers, simulated SD/flash\n",checks);return 0;
}
"""
headers={'esp_partition.h':'#pragma once\n#include <stdint.h>\ntypedef struct {char label[17];uint32_t address,size;} esp_partition_t;\n','esp_app_format.h':(IDF/'components/bootloader_support/include/esp_app_format.h').read_text(),'esp_app_desc.h':(IDF/'components/esp_app_format/include/esp_app_desc.h').read_text(),'esp_assert.h':'#pragma once\n#define ESP_STATIC_ASSERT _Static_assert\n','esp_attr.h':'#pragma once\n#define FORCE_INLINE_ATTR static inline\n'}
run_native(code,[IDF/'components/json/cJSON/cJSON.c'],headers,[root/'components/ts_ota/include',root/'components/ts_security/include',root/'components/ts_core/ts_event/include'])
