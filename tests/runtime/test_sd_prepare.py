"""Real SD preparation and backup logic, on temporary host files only."""
from pathlib import Path
import hashlib
from host_paths import CJSON, sdk_library_dir
from test_console_lifecycle import IDF, run_native

root = Path(__file__).resolve().parents[2]
sd = (root / 'components/ts_api/src/ts_api_sd.c').read_text()
backup = (root / 'components/ts_ota/src/ts_ota_download.c').read_text()
mbed = IDF / 'components/mbedtls/mbedtls'
code = r'''
#include <stdio.h>
#include "ts_stdio.h"
#include <stdlib.h>
#include <unistd.h>
#include <stdbool.h>
#include <assert.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <errno.h>
#include <stdint.h>
#include <string.h>
#include "cJSON.h"
#include "psa/crypto.h"
#include "esp_err.h"
#define ESP_ERR_NOT_ALLOWED 0x10d
#define TS_API_ERR_BUSY 1
#define TS_API_ERR_NO_MEM 2
#define TS_API_ERR_INVALID_ARG 3
#define TS_API_ERR_NO_PERMISSION 4
#define MALLOC_CAP_INTERNAL 1
#define MALLOC_CAP_DMA 2
#define TS_PERM_ADMIN 3
#define TS_PERM_ROOT 4
#define portMUX_TYPE int
#define portMUX_INITIALIZER_UNLOCKED 0
#define portENTER_CRITICAL(l) ((void)0)
#define portEXIT_CRITICAL(l) ((void)0)
#define vTaskDelay(t) ((void)0)
#define vTaskDelete(t) ((void)0)
#define pdPASS 1
#define xTaskCreate(fn,name,stack,arg,priority,handle) (fn(arg),1)
#define heap_caps_malloc(n,flags) malloc(n)
#define ts_api_result_ok(r,d) (*(r)=(d))
static const char *reason_seen;
#define ts_api_result_error(r,c,m) (reason_seen=(m))
static bool automation_on_card, using_font, upgrading, write_protected;
enum { TS_SD_FONT_BUSY=301, TS_SD_OTA_BUSY };
static int ts_auto_config_eject_sd(bool root) {
    if (automation_on_card && !root) return ESP_ERR_NOT_ALLOWED;
    return upgrading?TS_SD_OTA_BUSY:using_font?TS_SD_FONT_BUSY:ESP_OK;
}
static bool ts_storage_sd_inhibited(void){return upgrading;}
typedef cJSON* ts_api_result_t;
typedef struct {unsigned level;} ts_session_t;
typedef struct {uint64_t total_bytes,used_bytes,free_bytes;bool cached;} ts_storage_stats_t;
typedef struct {char id[10]; uint64_t bytes; const char *filesystem; bool mounted,can_format;ts_storage_stats_t stats;} ts_sd_media_t;
static unsigned formats, random_id, probes;
static bool locked, in_use, missing, remount_failed, resident;
static unsigned esp_random(void){return ++random_id;}
static bool ts_maintenance_locked(void){return locked;}
static int ts_security_validate_session(uint32_t uid,ts_session_t *u){u->level=uid;return ESP_OK;}
static int ts_storage_sd_begin_maintenance(void){return in_use||resident?ESP_ERR_INVALID_STATE:ESP_OK;}
static bool pins;
static bool ts_storage_sd_pin(void){
    assert(!pins);
    if(in_use || missing){errno=in_use?EBUSY:ENODEV;return false;}
    return pins=true;
}
static void ts_storage_sd_unpin(void){assert(pins);pins=false;}
static bool ts_storage_sd_begin_check(void){return !in_use && !resident;}
static void ts_storage_sd_end_check(void){}
static bool ts_storage_sd_mounted(void){return !missing;}
static const char *ts_ota_recovery_notice(void){return NULL;}
static uint64_t ts_storage_sd_cached_stats(ts_storage_stats_t *s){assert(in_use);*s=(ts_storage_stats_t){1000001,1,1000000,true};return 32000000000ULL;}
static int ts_storage_sd_inspect(ts_sd_media_t *m,bool probe){
    if(probe){assert(missing);++probes;}
    if(resident)assert(pins);
    *m=(ts_sd_media_t){"ABCD-1234",32000000000ULL,"FAT32",!missing,true,{2000002,2,2000000,false}};
    return missing?ESP_FAIL:ESP_OK;
}
static int ts_storage_sd_make_fat32(const char *id,void *buf,size_t n){
    assert(buf && n>=4096);
    if (missing || strcmp(id,"ABCD-1234")) return ESP_ERR_NOT_FOUND;
    if (write_protected) return ESP_ERR_NOT_ALLOWED;
    formats++;return ESP_OK;
}
static uint64_t ts_storage_sd_generation(void){return 9;}
static void ts_storage_sd_finish_change(uint64_t before){assert(before==9);}
static int ts_storage_sd_remount_fat32(ts_sd_media_t *media){
    return remount_failed?ESP_FAIL:ts_storage_sd_inspect(media,false);
}
static int ts_storage_mkdir_p(const char *p){return mkdir(p,0700)==0||errno==EEXIST?ESP_OK:ESP_FAIL;}
static int ts_auto_prepare_sd_directory(void){return ts_storage_mkdir_p("card/config/automation");}
static int ts_storage_write_file(const char *p,const void *b,size_t n){
    FILE *f=fopen(p,"wb");if(!f)return ESP_FAIL;assert(fwrite(b,1,n,f)==n);return fclose(f);
}

'''
code += sd[sd.index('#define ROOT '):].replace('"/sdcard/"','"card/"')
code += r"""
#define fopen(p,m) (assert(pins),fopen(p,m))
#define rename(a,b) (assert(pins),rename(a,b))
#define unlink(p) (assert(pins),unlink(p))
#define mkdir(p,m) (assert(pins),mkdir(p,m))
"""
code += backup[backup.index('#define BACKUPS'):backup.index('static const char *TAG')].replace('"/sdcard/backups"', '"card/backups"')
code += r'''
#undef mkdir
#undef unlink
#undef rename
#undef fopen
static int submit(unsigned role,const char *mode,const char *card,bool confirmed){
 cJSON *params=cJSON_CreateObject(),*data=NULL;
 cJSON_AddStringToObject(params,"mode",mode);cJSON_AddStringToObject(params,"card_id",card);
 cJSON_AddBoolToObject(params,"confirm_erase",confirmed);
 int rc=ts_api_sd_prepare(params,role,&data);cJSON_Delete(data);cJSON_Delete(params);
 return rc;
}
static bool exact(const char *path,const char *expected){
 char buf[128]={0};FILE *f=fopen(path,"rb");if(!f)return false;
 size_t n=fread(buf,1,sizeof(buf),f);fclose(f);return n==strlen(expected)&&!memcmp(buf,expected,n);
}
int main(void){ assert(psa_crypto_init() == PSA_SUCCESS);
 cJSON *fake=cJSON_Parse("{\"root\":true}"),*out=NULL;
 assert(ts_api_sd_eject(fake,1,&out)!=ESP_OK && !strcmp(reason_seen,"permission_denied"));
 assert(!ts_api_sd_eject(NULL,3,&out));cJSON_Delete(out);out=NULL;
 automation_on_card=true;
 assert(ts_api_sd_eject(fake,0,&out)!=ESP_OK && !strcmp(reason_seen,"sd_automation_protected"));
 assert(ts_api_sd_eject(fake,3,&out)!=ESP_OK && !strcmp(reason_seen,"sd_automation_protected"));
 upgrading=true;
 assert(ts_api_sd_eject(NULL,4,&out)!=ESP_OK && !strcmp(reason_seen,"sd_ota_running"));
 upgrading=false;using_font=true;
 assert(ts_api_sd_eject(NULL,4,&out)!=ESP_OK && !strcmp(reason_seen,"sd_font_in_use"));
 using_font=false;
 assert(!ts_api_sd_eject(NULL,4,&out));cJSON_Delete(out);cJSON_Delete(fake);
 assert(mkdir("card",0700)==0);
 const char *id="ABCD-1234";
 cJSON *params=cJSON_Parse("{\"probe\":false,\"status\":0}"),*info=NULL;
 assert(!ts_api_sd_inspect(params,3,&info)&&!probes&&cJSON_HasObjectItem(info,"media_state"));
 cJSON_Delete(info);cJSON_Delete(params);
 params=cJSON_Parse("{\"probe\":1,\"status\":\"false\"}");
 assert(!ts_api_sd_inspect(params,3,&info)&&!probes);cJSON_Delete(info);
 missing=true;
 assert(!ts_api_sd_inspect(params,3,&info)&&probes==1);cJSON_Delete(info);
 missing=false;
 resident=true;
 assert(!ts_api_sd_inspect(params,3,&info)&&!strcmp(cJSON_GetObjectItem(info,"media_state")->valuestring,"mounted"));
 assert(cJSON_GetArraySize(cJSON_GetObjectItem(info,"manifest"))==7 && !pins);
 cJSON_Delete(info);
 upgrading=true;
 assert(!ts_api_sd_inspect(params,4,&info)&&!strcmp(cJSON_GetObjectItem(info,"media_state")->valuestring,"mounted"));
 cJSON *actions=cJSON_GetObjectItem(info,"actions");
 assert(cJSON_IsFalse(cJSON_GetObjectItem(actions,"fill")) && cJSON_IsFalse(cJSON_GetObjectItem(actions,"format")));
 assert(cJSON_IsFalse(cJSON_GetObjectItem(info,"cached")) && !pins);
 assert(cJSON_GetObjectItem(info,"free_bytes")->valuedouble==2000000);
 cJSON_Delete(info);
 assert(submit(3,"fill",id,false)==ESP_ERR_INVALID_STATE && submit(4,"format",id,true)==ESP_ERR_INVALID_STATE);
 upgrading=false;resident=false;in_use=true;
 assert(!ts_api_sd_inspect(params,3,&info)&&!strcmp(cJSON_GetObjectItem(info,"media_state")->valuestring,"busy"));
 assert(cJSON_IsTrue(cJSON_GetObjectItem(info,"mounted"))&&probes==1);
 assert(cJSON_IsTrue(cJSON_GetObjectItem(info,"cached")) && cJSON_GetObjectItem(info,"free_bytes")->valuedouble==1000000);
 assert(cJSON_GetObjectItem(info,"capacity_bytes")->valuedouble==32000000000ULL);
 cJSON_Delete(info);cJSON_Delete(params);in_use=false;
 assert(submit(1,"fill",id,true)!=ESP_OK);
 assert(submit(3,"format",id,true)!=ESP_OK);
 assert(submit(4,"format",id,false)!=ESP_OK);
 locked=true;assert(submit(4,"format",id,true)!=ESP_OK);locked=false;
 assert(submit(4,"format","FFFF-1234",true)==ESP_OK&&!strcmp(current.reason,"card_changed"));
 assert(!formats);
 write_protected=true;assert(!submit(4,"format",id,true)&&!strcmp(current.reason,"write_protected"));
 write_protected=false;in_use=true;
 assert(!submit(4,"format",id,true)&&!strcmp(current.reason,"busy"));
 assert(!submit(3,"fill",id,false)&&!strcmp(current.reason,"busy"));in_use=false;
 missing=true;assert(submit(4,"format",id,true)==ESP_OK&&current.reason);missing=false;
 assert(!formats);
 locked=true;resident=true;
 assert(submit(3,"fill",id,false)==ESP_OK&&!current.reason&&current.created==127 && !pins);
 resident=false;
 locked=false;
 assert(access("card/fonts/pixel9x9.fnt",F_OK)!=0);
 assert(access("card/recovery/README.txt",F_OK)!=0);
 assert(access("card/config/automation/state.json",F_OK)!=0);
 assert(access("card/recovery/RESULT.txt",F_OK)!=0);
 assert(access("card/backups/READY.txt",F_OK)!=0);
 assert(submit(3,"fill",id,false)==ESP_OK&&!current.reason&&!current.created&&current.kept==127);
 assert(!ts_storage_write_file("card/fonts/pixel9x9.fnt","custom",6));
 assert(!ts_storage_write_file("card/recovery/README.txt","mine",4));
 assert(!ts_storage_write_file("card/recovery/manifest.json","old",3));
 assert(!rmdir("card/logs"));assert(!ts_storage_write_file("card/logs","log",3));
 assert(!rmdir("card/images"));
 assert(submit(3,"fill",id,false)==ESP_OK&&!current.reason&&current.created==1&&current.conflicts==(1<<LOGS));
 assert(exact("card/fonts/pixel9x9.fnt","custom")&&exact("card/recovery/README.txt","mine"));
 assert(exact("card/recovery/manifest.json","old")&&exact("card/logs","log")&&!formats);
 cJSON *data=NULL;assert(!ts_api_sd_inspect(NULL,3,&data));
 assert(cJSON_GetArraySize(cJSON_GetObjectItem(data,"manifest"))==7);
 assert(cJSON_IsFalse(cJSON_GetObjectItem(cJSON_GetObjectItem(data,"actions"),"format")));cJSON_Delete(data);
 const char *pair="@app@",*web="@web@";
 in_use=true;
 assert(ts_ota_backup_image("APP",3,true,pair,pair)==ESP_ERR_INVALID_STATE && !pins);
 in_use=false;
 upgrading=true;
 assert(ts_ota_backup_image("APP",3,true,pair,pair)==ESP_OK && !pins);
 assert(access(READY,F_OK)!=0);
 assert(ts_ota_backup_image("WWW",3,false,pair,web)==ESP_OK);
 assert(!pins && !access(READY,F_OK)&&exact(BACKUPS "/www.bin","WWW"));
 assert(ts_ota_backup_image("bad",3,true,pair,pair)==ESP_OK);
 assert(ts_ota_backup_image("NEW",3,false,pair,web)!=ESP_OK);
 assert(!pins && !access(READY,F_OK)&&exact(BACKUPS "/TianShanOS.bin","APP")&&exact(BACKUPS "/www.bin","WWW"));
 assert(exact("card/recovery/manifest.json","old"));
 upgrading=false;remount_failed=true;assert(!submit(4,"format",id,true)&&formats==1&&!strcmp(current.reason,"mount_failed"));
 puts("PASS SD: roles, consent, card identity, directories only, occupancy, add-only, conflicts, pair integrity, remount");
}
'''
code = code.replace('@app@',hashlib.sha256(b'APP').hexdigest()).replace('@web@',hashlib.sha256(b'WWW').hexdigest())
assert '/sdcard/' not in code
run_native(code,[CJSON / 'cJSON.c',sdk_library_dir(IDF)/'library/libmbedcrypto.a'],extra_include_dirs=['components/ts_core/include',mbed/'tf-psa-crypto/include',mbed/'tf-psa-crypto/drivers/builtin/include'])
