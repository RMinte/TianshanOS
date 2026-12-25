"""Production volume gate, real IDF driver signatures, no physical storage."""
from test_console_lifecycle import IDF, body, run_native

driver = "components/ts_storage/src/ts_storage_sd.c"

code = r'''
#include <assert.h>
#include <pthread.h>
#include <stdint.h>
#include <string.h>
#include <dirent.h>
#include <sys/select.h>
#ifndef _SYS_TYPES_FD_SET
#define _SYS_TYPES_FD_SET
#endif
struct _reent;
typedef int BaseType_t;
typedef void *TaskHandle_t;
static TaskHandle_t xTaskGetCurrentTaskHandle(void){return (void *)(uintptr_t)pthread_self();}
#define portMUX_TYPE pthread_mutex_t
#define portMUX_INITIALIZER_UNLOCKED PTHREAD_MUTEX_INITIALIZER
#define portENTER_CRITICAL pthread_mutex_lock
#define portEXIT_CRITICAL pthread_mutex_unlock
#include "ts_storage_vfs.c"

static int registrations, fail_close, log_busy, log_calls;
esp_err_t __real_esp_vfs_register_fs(const char *path,const esp_vfs_fs_ops_t *ops,int flags,void *ctx){
    assert((ctx==&sd && ops==&sd_ops)||(ctx==&www && ops==&www_ops));
    registrations++;
    return ESP_OK;
}
esp_err_t __real_esp_vfs_unregister(const char *p){assert(0);return ESP_FAIL;}
static int open_file(void *ctx,const char *path,int flags,int mode){
    assert(sd.refs);
    if(!strcmp(path,"/missing")){errno=ENOENT;return -1;}
    return !strcmp(path,"/second") ? 4 : 3;
}
static int close_file(void *ctx,int fd){
    assert((fd==3 || fd==4) && sd.refs && !fd_role[fd]);
    assert(ts_storage_sd_begin_maintenance()!=ESP_OK);
    if(fail_close){errno=EIO;return -1;}
    return 0;
}
static DIR *open_dir(void *p,const char *path){return (DIR *)p;}
static int close_dir(void *p,DIR *dir){assert((void *)dir==p);return 0;}
static const esp_vfs_dir_ops_t dirs={.opendir_p=open_dir,.closedir_p=close_dir};
static const esp_vfs_fs_ops_t ops={.dir=&dirs,.open_p=open_file,.close_p=close_file};
esp_err_t ts_log_close_sd_file(void){
    log_calls++;
    if(log_busy)return ESP_ERR_INVALID_STATE;
    return gate_close(&sd,3);
}
/* Mount and bus calls are synthetic. The VFS, refresh and stats logic are real. */
static bool s_user_ejected;
static unsigned s_generation, probes, reads;
static esp_err_t inspect_error, mount_error;
static void *s_card=&sd;
bool ts_storage_sd_mounted(void){return s_card!=NULL;}
static uint64_t available=1ULL<<33;
static int sdmmc_get_status(void *card){assert(!sd.refs && sd.owner);probes++;return ESP_FAIL;}
static int unmount_sd_locked(void){
    assert(!sd.refs && sd.owner && !__wrap_esp_vfs_unregister("/sdcard"));
    s_card=NULL;
    ts_storage_stats_t stats;
    assert(!ts_storage_sd_cached_stats(&stats));
    ts_storage_sd_detach();return ESP_OK;
}
static int mount_sd_locked(void *cfg){
    assert(!sd.refs && sd.owner && !s_card);
    if(mount_error)return mount_error;
    s_card=&sd;return __wrap_esp_vfs_register_fs("/sdcard",&ops,FLAGS,&sd);
}
void ts_storage_sd_finish_change(uint64_t gen){ts_storage_sd_end_check();}
esp_err_t ts_storage_sd_inspect(ts_sd_media_t *m,bool probe){
    assert(!probe && s_card && (sd.refs || sd.owner));reads++;
    if(inspect_error)return inspect_error;
    *m=(ts_sd_media_t){.mounted=true,.stats={.total_bytes=1ULL<<35,.free_bytes=available,
        .used_bytes=(1ULL<<35)-available}};
    ts_storage_sd_cache(&m->stats,1ULL<<36);
    return ESP_OK;
}
''' + body(driver,'ts_storage_sd_stats') + body(driver,'ts_storage_sd_refresh') + r'''
static void *client(void *p){
    assert(gate_open(&sd,"/a",O_RDONLY,0)<0 && errno==EBUSY);
    assert(!gate_opendir(&sd,"/") && errno==EBUSY);
    assert(!ts_storage_sd_pin() && !ts_storage_sd_inhibit(true));
    return NULL;
}
/* A temporarily inaccessible card must not disable subsequent file logging. */
#define TS_LOG_OUTPUT_FILE 2
#define TS_LOG_MAX 6
typedef struct {unsigned timestamp_ms,level;const char *tag,*message;} ts_log_entry_t;
static struct {FILE *log_file;const char *file_path;int file_index,output_mask;size_t file_size;} s_log_ctx;
static int open_error;
#define fopen(p,m) (errno=open_error,(FILE *)NULL)
''' + body('components/ts_core/ts_log/src/ts_log.c', 'log_output_file') + r'''
#undef fopen
int main(void){
    s_log_ctx.file_path="/sdcard/logs";
    s_log_ctx.output_mask=TS_LOG_OUTPUT_FILE;
    int errors[]={ENODEV,EBUSY,ENOENT};
    for(unsigned i=0;i<3;i++) {
        open_error=errors[i];
        log_output_file(NULL);
        assert(s_log_ctx.output_mask==TS_LOG_OUTPUT_FILE);
    }
    assert(!ts_storage_vfs_init() && !ts_storage_vfs_init() && registrations==2);
    assert(!ts_storage_sd_pin() && errno==ENODEV);
    assert(ts_storage_sd_inhibit(true) && !sd.refs);
    assert(ts_storage_sd_begin_maintenance()==TS_SD_OTA_BUSY);
    assert(ts_storage_sd_inhibit(false));
    assert(__wrap_esp_vfs_register_fs("/sdcard",&ops,FLAGS,&sd)==ESP_FAIL);
    assert(ts_storage_sd_begin_check());
    assert(!__wrap_esp_vfs_register_fs("/sdcard",&ops,FLAGS,&sd));
    ts_storage_sd_detach();
    assert(!sd.ops && !sd.ctx);
    assert(!__wrap_esp_vfs_register_fs("/sdcard",&ops,FLAGS,&sd));
    ts_storage_sd_end_check();
    assert(ts_storage_sd_inhibit(true) && !ts_storage_sd_begin_check());
    assert(ts_storage_sd_begin_maintenance()==TS_SD_OTA_BUSY);
    assert(ts_storage_sd_inhibit(false));
    assert(gate_open(&sd,"/missing",O_RDONLY,0)<0 && !sd.refs && errno==ENOENT);
    DIR *dir=gate_opendir(&sd,"/");
    assert(dir && ts_storage_sd_begin_maintenance()==ESP_ERR_INVALID_STATE);
    assert(ts_www_begin_update());
    assert(gate_open(&www,"/index.html",O_RDONLY,0)<0 && errno==EBUSY);
    ts_www_end_update();
    assert(!gate_closedir(&sd,dir));
    int fd=gate_open(&sd,"/font",O_RDONLY,0);
    assert(fd==3 && !gate_fcntl(&sd,fd,TS_F_SET_ROLE,TS_FD_FONT));
    assert(gate_fcntl(&sd,-1,TS_F_SET_ROLE,TS_FD_LOG)==-1 && errno==EBADF);
    assert(gate_fcntl(&sd,TS_SD_MAX_FILES,TS_F_SET_ROLE,TS_FD_LOG)==-1 && errno==EBADF);
    int logfd=gate_open(&sd,"/second",O_WRONLY,0);
    assert(logfd==4 && !gate_fcntl(&sd,logfd,TS_F_SET_ROLE,TS_FD_LOG));
    assert(ts_storage_sd_begin_maintenance()==TS_SD_FONT_BUSY);
    ts_storage_stats_t sample;
    assert(!ts_storage_sd_refresh() && !probes && sd.refs==2);
    available=1ULL<<34;
    assert(!ts_storage_sd_stats(&sample) && sample.free_bytes==available && !sample.cached && sd.refs==2);
    assert(ts_storage_sd_inhibit(true) && !ts_storage_sd_stats(&sample) && !sample.cached);
    assert(ts_storage_sd_inhibit(false));
    assert(!gate_close(&sd,logfd));
    inspect_error=ESP_FAIL;
    assert(ts_storage_sd_refresh()==ESP_FAIL && sd.refs==1 && s_card && !probes);
    inspect_error=ESP_ERR_INVALID_STATE;
    assert(ts_storage_sd_refresh()==ESP_FAIL && sd.refs==1 && s_card && !probes);
    inspect_error=ESP_OK;
    assert(!ts_storage_sd_refresh() && !probes && sd.refs==1);
    fail_close=true;
    assert(gate_close(&sd,fd)<0 && errno==EIO && !sd.refs);
    fail_close=false;
    fd=gate_open(&sd,"/log",O_WRONLY,0);
    assert(!gate_fcntl(&sd,fd,TS_F_SET_ROLE,TS_FD_LOG));
    assert(!ts_storage_sd_refresh() && !probes && sd.refs==1 && !log_calls);
    assert(ts_storage_sd_pin() && ts_storage_sd_begin_maintenance()!=ESP_OK && !log_calls);
    ts_storage_sd_unpin();
    log_busy=true;
    assert(ts_storage_sd_begin_maintenance()!=ESP_OK && !sd.owner && sd.refs==1);
    log_busy=false;
    assert(!ts_storage_sd_begin_maintenance() && !sd.refs && log_calls==2);
    pthread_t thread;
    assert(!pthread_create(&thread,NULL,client,NULL) && !pthread_join(thread,NULL));
    assert(gate_open(&sd,"/self",O_RDONLY,0)<0 && errno==EBUSY);
    unsigned before=reads;
    assert(ts_storage_sd_refresh()==ESP_ERR_INVALID_STATE && reads==before);
    assert(!ts_storage_sd_stats(&sample) && sample.cached && sample.free_bytes==available && reads==before);
    ts_storage_sd_end_check();
    mount_error=ESP_ERR_INVALID_STATE;
    assert(ts_storage_sd_refresh()==ESP_FAIL && !s_card && !sd.owner && !sd.refs);
    mount_error=ESP_OK;
    available=1ULL<<32;
    assert(!ts_storage_sd_refresh() && probes==1 && !sd.refs && !sd.owner);
    assert(!ts_storage_sd_begin_maintenance());
    assert(!ts_storage_sd_stats(&sample) && sample.cached && sample.free_bytes==available);
    available=42;
    ts_storage_sd_end_check();
    assert(!ts_storage_sd_stats(&sample) && !sample.cached && sample.free_bytes==42);
    assert(!ts_storage_sd_begin_maintenance());
    assert(!__wrap_esp_vfs_unregister("/sdcard"));
    ts_storage_sd_detach();
    ts_storage_sd_end_check();
    assert(ts_storage_sd_stats(&sample)==ESP_ERR_NOT_FOUND && !sample.total_bytes && !sample.cached);
    assert(!sd.refs && !sd.owner && !ts_storage_sd_pin() && errno==ENODEV);
    puts("PASS IDF VFS gate: resident font + log, shared refresh, idle remount, busy cache, FD bounds, OTA, EIO, independent volumes");
}
'''
headers = {p: '' for p in ('freertos/FreeRTOS.h','freertos/semphr.h','freertos/task.h','sys/reent.h')}
headers['ts_log.h'] = 'esp_err_t ts_log_close_sd_file(void);'
headers['sdkconfig.h'] = '#define CONFIG_VFS_SUPPORT_IO 1\n#define CONFIG_VFS_SUPPORT_DIR 1\n#define CONFIG_VFS_MAX_COUNT 16\n'
run_native(code, extra_headers=headers, extra_include_dirs=[
    'components/ts_core/include','components/ts_storage/src','components/ts_storage/include',IDF/'components/vfs/include'])
