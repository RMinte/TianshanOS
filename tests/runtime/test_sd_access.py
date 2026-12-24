"""SD contention, API errors and final event ordering. RAM-only host test."""
from test_console_lifecycle import IDF, body, run_native
from sd_access_fixture import admission, driver

api = 'components/ts_api/src/ts_api_storage.c'
# Exercise the real timeout selection. The host substitutes a pthread gate
# and records the requested tick budget instead of sleeping on a busy card.
gate = r"""
#include "esp_err.h"
typedef unsigned TickType_t;
static _Thread_local TickType_t wait_ticks;
static bool s_user_ejected;
#define pdMS_TO_TICKS(n) (n)
#define pdTRUE 1
#define xSemaphoreGiveRecursive(m) pthread_mutex_unlock(m)
static pthread_mutex_t *s_gate=&sd_gate_fixture;
#define xSemaphoreCreateRecursiveMutexStatic(dummy) (&sd_gate_fixture)
#define xSemaphoreTakeRecursive(g,t) (wait_ticks=(t), !pthread_mutex_trylock(g))
"""
code = admission.replace('static bool ts_storage_sd_try_lock(void) { return !pthread_mutex_trylock(&sd_gate_fixture); }',
                         gate + 'static bool ts_storage_sd_try_lock(void);\n') + body(driver, 'ts_storage_sd_try_lock') + r'''
#include "cJSON.h"
#include "esp_err.h"
#include <dirent.h>
#include <sys/stat.h>
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
typedef int ts_api_result_t;
typedef struct { size_t size; } ts_file_info_t;
enum { TS_API_ERR_NOT_FOUND=404, TS_API_ERR_BUSY=409 };
static const char *reason;
#define ts_api_result_error(r,c,m) (reason=(m),*(r)=(c))
#define ts_api_result_ok(r,d) abort()
#define ts_storage_exists(p) false
#define ts_storage_is_dir(p) false
#define ts_storage_stat(p,i) ESP_FAIL
#define TS_API_ERR_NO_MEM 501
#define TS_API_ERR_INVALID_ARG 400
#define TS_API_ERR_INTERNAL 500
#define heap_caps_malloc(n,c) (abort(),(void*)0)
#define opendir(p) (abort(),(DIR*)0)
#define fopen(p,m) (abort(),(FILE*)0)
static uint64_t s_generation;
typedef int ts_sd_config_t;
static int mounts, log_error;
static int mount_sd_locked(const ts_sd_config_t *config){mounts++;s_card=(void*)1;s_generation++;return ESP_OK;}
static int unmount_sd_locked(void){assert(s_users==-1);s_card=NULL;s_generation++;return ESP_OK;}
static int ts_log_close_sd_file(void){return log_error;}
#define sdmmc_get_status(card) ESP_OK
static char s_mount_point[32]="/sdcard";
enum { TS_EVENT_BASE_STORAGE,TS_EVT_STORAGE_SD_MOUNTED,TS_EVT_STORAGE_SD_UNMOUNTED };
static int events,last_event;
static void ts_event_post(int base,int id,const char *path,int len,int timeout){
    assert(ts_storage_sd_try_lock()); ts_storage_sd_unlock();
    assert(base==TS_EVENT_BASE_STORAGE && !strcmp(path,s_mount_point));
    last_event=id; events++;
}
'''
for fn in ('storage_access_error','api_storage_list','api_storage_read'):
    code += body(api,fn)
for fn in ('ts_storage_sd_begin_maintenance','ts_storage_sd_finish_change',
           'ts_storage_mount_sd','ts_storage_unmount_sd','ts_storage_sd_refresh'):
    code += body(driver,fn)
code += r'''
static void *concurrent_read(void *arg){
    int result=0;
    cJSON *params=cJSON_CreateObject();
    cJSON_AddStringToObject(params,"path","/sdcard/test");
    for(int i=0;i<100;i++){
        assert(api_storage_read(params,&result)==ESP_ERR_INVALID_STATE && result==409);
        assert(api_storage_list(NULL,&result)==ESP_ERR_INVALID_STATE && result==409);
    }
    cJSON_Delete(params); return NULL;
}
static void *other_client(void *arg){
    for (int i=0;i<100;i++){
        TS_FILE_GUARD(reader);
        TS_FILE_GUARD(writer);
        assert(ts_file_use_begin("/sdcard/read",&reader));
        assert(!ts_file_write_begin("/sdcard/conflict",&writer));
        assert(ts_storage_unmount_sd()==ESP_ERR_INVALID_STATE && !wait_ticks);
        assert(ts_file_write_begin("/spiffs/config",&writer) && writer==TS_USE_NONE);
    }
    return NULL;
}
int main(void){
    pthread_mutexattr_t attr;assert(!pthread_mutexattr_init(&attr));
    assert(!pthread_mutexattr_settype(&attr,PTHREAD_MUTEX_RECURSIVE));
    assert(!pthread_mutex_destroy(s_gate));
    assert(!pthread_mutex_init(s_gate,&attr));
    pthread_mutexattr_destroy(&attr);
    int result=0;
    s_card=NULL;
    assert(api_storage_list(NULL,&result)==ESP_ERR_NOT_FOUND && result==404 && s_users==0);
    s_card=(void*)1;
    cJSON *params=cJSON_CreateObject();
    cJSON_AddStringToObject(params,"path","/sdcard/test");
    assert(api_storage_read(params,&result)==ESP_ERR_NOT_FOUND && result==404 && s_users==0);
    cJSON_Delete(params);
    uint8_t held, nested;
    assert(ts_file_write_begin("/sdcard/backups",&held) && wait_ticks>0);
    pthread_t other;
    assert(!pthread_create(&other,NULL,other_client,NULL));
    assert(!pthread_join(other,NULL));
    assert(ts_file_write_begin("/sdcard/backups/READY.txt",&nested));
    ts_file_use_end(&nested);ts_file_use_end(&held);
    assert(!s_users && !events);
    assert(ts_file_use_begin("/www/index.html",&held) && !ts_www_begin_update());
    ts_file_use_end(&held);
    assert(ts_www_begin_update());
    assert(!ts_file_use_begin("/www",&held) && !ts_file_write_begin("/www/app.js",&held));
    assert(ts_file_write_begin("/spiffs/file",&held) && held==TS_USE_NONE);
    params=cJSON_CreateObject();
    cJSON_AddStringToObject(params,"path","/www/index.html");
    for(int card=0;card<=1;card++){
        s_card=card?(void*)1:NULL;
        assert(api_storage_read(params,&result)==ESP_ERR_INVALID_STATE && result==409 && !strcmp(reason,"webui_updating"));
        assert(api_storage_list(params,&result)==ESP_ERR_INVALID_STATE && result==409 && !strcmp(reason,"webui_updating"));
    }
    cJSON_Delete(params);
    ts_www_end_update();
    assert(ts_file_use_begin("/sdcard/a",&held) && held && s_users==1);
    assert(ts_storage_unmount_sd()==ESP_ERR_INVALID_STATE && !wait_ticks && s_users==1 && s_card);
    log_error=ESP_FAIL;
    assert(ts_storage_unmount_sd()==ESP_FAIL && s_users==1 && s_card);
    log_error=ESP_OK;
    ts_file_use_end(&held);
    assert(ts_storage_sd_begin_maintenance()==ESP_OK && !wait_ticks && s_users==-1);
    assert(!held && s_users==-1);
    /* A blocked request would deadlock this join. The gate remains held until
       the simulated format, remount and directory checks are all finished. */
    pthread_t reader;
    assert(!pthread_create(&reader,NULL,concurrent_read,NULL));
    assert(!pthread_join(reader,NULL));
    assert(s_users==-1 && !events);
    s_generation+=2;ts_storage_sd_finish_change(0);
    assert(events==1 && last_event==TS_EVT_STORAGE_SD_MOUNTED);
    assert(ts_storage_sd_try_lock());ts_storage_sd_finish_change(s_generation);assert(events==1);
    assert(ts_storage_unmount_sd()==ESP_OK && !s_card && s_user_ejected);
    assert(events==2 && last_event==TS_EVT_STORAGE_SD_UNMOUNTED);
    assert(ts_storage_sd_refresh()==ESP_ERR_NOT_FOUND && !mounts && events==2);
    assert(ts_storage_mount_sd(NULL)==ESP_OK && mounts==1 && !s_user_ejected);
    assert(ts_storage_sd_refresh()==ESP_OK && mounts==1 && events==3);
    pthread_mutex_destroy(s_gate);
    puts("PASS SD access: no allocations on refused reads, not mounted vs busy, no wait, cleanup, one final event");
}
'''
run_native(code,[IDF/'components/json/cJSON/cJSON.c'])
