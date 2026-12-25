/* Stable VFS entries. Only the owning task may rebind a mounted driver.
 * A reference outlives every call into it, including a failed close. */
#include "ts_storage.h"
#include "ts_vfs_role.h"
#include "ts_log.h"
#include "esp_vfs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <errno.h>
#include <string.h>

extern esp_err_t __real_esp_vfs_register_fs(const char *, const esp_vfs_fs_ops_t *, int, void *);
extern esp_err_t __real_esp_vfs_unregister(const char *);

typedef struct {
    const esp_vfs_fs_ops_t *ops;
    void *ctx;
    TaskHandle_t owner;
    unsigned refs;
} volume;

static volume sd, www;
static portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
static uint8_t fd_role[TS_SD_MAX_FILES];
static _Atomic bool maint_inhibit;
static ts_storage_stats_t capacity;

static volume *find_slot(const char *path) {
    if (path && !strcmp(path, "/sdcard")) return &sd;
    if (path && !strcmp(path, "/www")) return &www;
    return NULL;
}

static bool take_ref(volume *v, bool internal) {
    portENTER_CRITICAL(&mux);
    bool busy = v->owner && !(internal && v->owner == xTaskGetCurrentTaskHandle());
    int error = busy ? EBUSY : !v->ops ? ENODEV : 0;
    if (!error) v->refs++;
    portEXIT_CRITICAL(&mux);
    if (error) errno = error;
    return !error;
}

static void drop_ref(volume *v) {
    portENTER_CRITICAL(&mux);
    v->refs--;
    portEXIT_CRITICAL(&mux);
}

bool ts_storage_sd_pin(void) { return take_ref(&sd, false); }
void ts_storage_sd_unpin(void) { drop_ref(&sd); }

bool ts_storage_sd_inhibit(bool on) {
    portENTER_CRITICAL(&mux);
    bool ok = !on || (!maint_inhibit && !sd.owner);
    if (ok) maint_inhibit = on;
    portEXIT_CRITICAL(&mux);
    return ok;
}

bool ts_storage_sd_inhibited(void) { return maint_inhibit; }

static void finish(volume *v) {
    portENTER_CRITICAL(&mux);
    v->owner = NULL;
    portEXIT_CRITICAL(&mux);
}

static esp_err_t begin(volume *v, bool maintenance) {
    portENTER_CRITICAL(&mux);
    esp_err_t ret = ESP_OK;
    bool close_log = false;
    if (v->owner) ret = ESP_ERR_INVALID_STATE;
    else if (v == &sd && maint_inhibit && (maintenance || sd.ops)) ret = TS_SD_OTA_BUSY;
    else if (v->refs) {
        if (maintenance && memchr(fd_role, TS_FD_FONT, sizeof(fd_role))) ret = TS_SD_FONT_BUSY;
        else if (maintenance && v->refs == 1 && memchr(fd_role, TS_FD_LOG, sizeof(fd_role))) close_log = true;
        else ret = ESP_ERR_INVALID_STATE;
    }
    if (ret == ESP_OK) v->owner = xTaskGetCurrentTaskHandle();
    portEXIT_CRITICAL(&mux);
    if (close_log) {
        ret = ts_log_close_sd_file();
        portENTER_CRITICAL(&mux);
        if (ret == ESP_OK && v->refs) ret = ESP_ERR_INVALID_STATE;
        if (ret != ESP_OK) v->owner = NULL;
        portEXIT_CRITICAL(&mux);
    }
    return ret;
}

bool ts_www_begin_update(void) { return begin(&www, false) == ESP_OK; }
void ts_www_end_update(void) { finish(&www); }
esp_err_t ts_storage_sd_begin_maintenance(void) { return begin(&sd, true); }
bool ts_storage_sd_begin_check(void) { return begin(&sd, false) == ESP_OK; }
void ts_storage_sd_end_check(void) { finish(&sd); }

void ts_storage_sd_cache(const ts_storage_stats_t *stats) {
    portENTER_CRITICAL(&mux);
    capacity = *stats;
    portEXIT_CRITICAL(&mux);
}

esp_err_t ts_storage_sd_stats(ts_storage_stats_t *stats) {
    if (!stats) return ESP_ERR_INVALID_ARG;
    portENTER_CRITICAL(&mux);
    *stats = capacity;
    portEXIT_CRITICAL(&mux);
    return stats->total_bytes ? ESP_OK : ESP_ERR_INVALID_STATE;
}

void ts_storage_sd_detach(void) {
    portENTER_CRITICAL(&mux);
    sd.ops = NULL;
    sd.ctx = NULL;
    capacity = (ts_storage_stats_t){0};
    portEXIT_CRITICAL(&mux);
}

static int gate_fcntl(void *p, int fd, int cmd, int arg) {
    if (cmd != TS_F_SET_ROLE) return sd.ops->fcntl_p(sd.ctx, fd, cmd, arg);
    portENTER_CRITICAL(&mux);
    fd_role[fd] = arg;
    portEXIT_CRITICAL(&mux);
    return 0;
}

static int gate_open(void *p, const char *path, int flags, int mode) {
    volume *v = p;
    /* The SD inspector reads the recovery manifest. WWW verification only needs stat. */
    bool inspect = v == &sd && (flags & (O_ACCMODE | O_CREAT | O_TRUNC)) == O_RDONLY;
    if (!take_ref(v, inspect)) return -1;
    int fd = v->ops->open_p(v->ctx, path, flags, mode);
    if (fd < 0) drop_ref(v);
    return fd;
}
static int gate_close(void *p, int fd) {
    volume *v = p;
    /* The driver can reuse fd as soon as close returns. */
    if (v == &sd) gate_fcntl(p, fd, TS_F_SET_ROLE, 0);
    int rc = v->ops->close_p(v->ctx, fd);
    drop_ref(v);
    return rc;
}
static DIR *gate_opendir(void *p, const char *path) {
    volume *v = p;
    if (!take_ref(v, false)) return NULL;
    DIR *dir = v->ops->dir->opendir_p(v->ctx, path);
    if (!dir) drop_ref(v);
    return dir;
}
static int gate_closedir(void *p, DIR *d) {
    volume *v = p;
    int rc = v->ops->dir->closedir_p(v->ctx, d);
    drop_ref(v);
    return rc;
}
/* Per-descriptor paths use the reference from open. */
#define FORWARD(TYPE,NAME,TABLE,ARGS,...) \
static TYPE gate_##NAME ARGS { volume *v = p; return v->ops->TABLE NAME##_p(v->ctx,__VA_ARGS__); }
FORWARD(ssize_t,read,,(void*p,int f,void*b,size_t n),f,b,n)
FORWARD(ssize_t,write,,(void*p,int f,const void*b,size_t n),f,b,n)
FORWARD(ssize_t,pread,,(void*p,int f,void*b,size_t n,off_t off),f,b,n,off)
FORWARD(ssize_t,pwrite,,(void*p,int f,const void*b,size_t n,off_t off),f,b,n,off)
FORWARD(off_t,lseek,,(void*p,int f,off_t off,int how),f,off,how)
FORWARD(int,fsync,,(void*p,int f),f)
FORWARD(int,fstat,,(void*p,int f,struct stat*s),f,s)
FORWARD(struct dirent*,readdir,dir->,(void*p,DIR*d),d)
FORWARD(int,readdir_r,dir->,(void*p,DIR*d,struct dirent*e,struct dirent**out),d,e,out)
FORWARD(long,telldir,dir->,(void*p,DIR*d),d)
FORWARD(int,ftruncate,dir->,(void*p,int f,off_t n),f,n)
static void gate_seekdir(void *p,DIR*d,long n){volume *v = p;v->ops->dir->seekdir_p(v->ctx, d,n);}
#define PATH_CALL(NAME,INTERNAL,ARGS,...) \
static int gate_##NAME ARGS { \
    volume *v = p; if (!take_ref(v, INTERNAL)) return -1; \
    int rc = v->ops->dir->NAME##_p(v->ctx,__VA_ARGS__); \
    drop_ref(v); return rc; \
}
PATH_CALL(stat,true,(void*p,const char*a,struct stat*s),a,s)
PATH_CALL(mkdir,true,(void*p,const char*a,mode_t mode),a,mode)
PATH_CALL(link,false,(void*p,const char*a,const char*b),a,b)
PATH_CALL(rename,false,(void*p,const char*a,const char*b),a,b)
PATH_CALL(unlink,false,(void*p,const char*a),a)
PATH_CALL(rmdir,false,(void*p,const char*a),a)
PATH_CALL(access,false,(void*p,const char*a,int mode),a,mode)
PATH_CALL(truncate,false,(void*p,const char*a,off_t n),a,n)
PATH_CALL(utime,false,(void*p,const char*a,const struct utimbuf*t),a,t)
#define OP(n) .n##_p=gate_##n
#define DIR_COMMON OP(stat),OP(mkdir),OP(link),OP(rename),OP(unlink),OP(rmdir),OP(truncate),OP(ftruncate), \
    OP(opendir),OP(closedir),OP(telldir),OP(seekdir),OP(readdir),OP(readdir_r)
#define IO_COMMON OP(open),OP(close),OP(read),OP(write),OP(fstat),OP(fsync),OP(lseek)
static const esp_vfs_dir_ops_t sd_dir = {DIR_COMMON, OP(access), OP(utime)};
static const esp_vfs_dir_ops_t www_dir={DIR_COMMON,
#ifdef CONFIG_SPIFFS_USE_MTIME
    OP(utime),
#endif
};
static const esp_vfs_fs_ops_t sd_ops={IO_COMMON,.dir=&sd_dir,OP(pread),OP(pwrite),OP(fcntl)};
static const esp_vfs_fs_ops_t www_ops={IO_COMMON,.dir=&www_dir};
#define FLAGS (ESP_VFS_FLAG_STATIC|ESP_VFS_FLAG_CONTEXT_PTR)
esp_err_t ts_storage_vfs_init(void) {
    static bool registered;
    if (registered) return ESP_OK;
    esp_err_t rc = __real_esp_vfs_register_fs("/sdcard", &sd_ops, FLAGS, &sd);
    if (rc != ESP_OK) return rc;
    rc = __real_esp_vfs_register_fs("/www", &www_ops, FLAGS, &www);
    if (rc != ESP_OK) __real_esp_vfs_unregister("/sdcard");
    registered = rc == ESP_OK;
    return rc;
}

/* IDF treats INVALID_STATE as already registered. A rejected bind must fail. */
static esp_err_t bind_driver(volume *v, const esp_vfs_fs_ops_t *ops, void *ctx) {
    portENTER_CRITICAL(&mux);
    bool ok = v->owner == xTaskGetCurrentTaskHandle() && !v->refs && (ops ? !v->ops : v->ops != NULL);
    if (ok) {
        v->ops = ops;
        v->ctx = ctx;
    }
    portEXIT_CRITICAL(&mux);
    return ok ? ESP_OK : ESP_FAIL;
}

esp_err_t __wrap_esp_vfs_register_fs(const char *path, const esp_vfs_fs_ops_t *ops, int flags, void *ctx) {
    volume *v = find_slot(path);
    if (!v) return __real_esp_vfs_register_fs(path, ops, flags, ctx);
    if (flags != FLAGS || !ops || !ctx || !ops->dir) return ESP_FAIL;
    return bind_driver(v, ops, ctx);
}

esp_err_t __wrap_esp_vfs_unregister(const char *path) {
    volume *v = find_slot(path);
    return v ? bind_driver(v, NULL, NULL) : __real_esp_vfs_unregister(path);
}
