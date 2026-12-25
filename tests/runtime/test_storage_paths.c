/* Exercise production storage mutations and storage APIs against real temp files.
 * Only the mounted VFS, API result and driver boundaries are replaced. */
#include <assert.h>
#include <dirent.h>
#include <errno.h>
#include <stdio.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include "ts_storage.h"
#include "ts_api.h"
#include "ts_security.h"
#include "freertos/semphr.h"

static char root[] = "/tmp/tianshan-storage-paths-XXXXXX";
static unsigned mutations;
static bool fail_dir_read, upgrading, pinned, nested;
static unsigned dirs_closed;
static FILE *pending_write;
enum storage_fault { F_NONE, F_OPEN, F_WRITE, F_FLUSH, F_SYNC, F_CLOSE, F_UNLINK, F_RENAME };
static enum storage_fault storage_fault;
static void upload(const char *,int,const char *);
#define TMP "/sdcard/.upload.tmp"
static char removed[16][512];
static unsigned removed_count;
static const char *mapped(const char *path)
{
    static char paths[4][1024];
    static unsigned next;
    char *out = paths[next++ % 4];
    snprintf(out, 1024, "%s%s", root, path);
    return out;
}
static FILE *test_open(const char *path, const char *mode)
{
    bool pending=!strcmp(path,TMP);
    if (pending) {
        assert(pinned && !strcmp(mode,"wb"));
        if (nested) { nested=false; upload("/sdcard/other",409,"storage_busy"); }
        if (storage_fault==F_OPEN) { errno=EIO;return NULL; }
    }
    if (strchr(mode,'w') || strchr(mode,'a')) ++mutations;
    FILE *file=fopen(mapped(path),mode);
    if (pending) pending_write=file;
    return file;
}
static size_t test_write(const void *data,size_t size,size_t count,FILE *file)
{
    if (file==pending_write && storage_fault==F_WRITE && count) {
        errno=ENOSPC;return fwrite(data,size,count/2,file);
    }
    return fwrite(data,size,count,file);
}
static int test_flush(FILE *file)
{
    int rc=fflush(file);
    if (file==pending_write && storage_fault==F_FLUSH) {errno=EIO;return EOF;}
    return rc;
}
static int test_sync(int fd)
{
    if (pending_write && fd==fileno(pending_write) && storage_fault==F_SYNC) {errno=EIO;return -1;}
    return fsync(fd);
}
static int test_close(FILE *file)
{
    bool fail=file==pending_write && storage_fault==F_CLOSE;
    if (file==pending_write) pending_write=NULL;
    int rc=fclose(file);if(fail){errno=EIO;return EOF;}return rc;
}
static int test_stat(const char *path, struct stat *out)
{
    return stat(mapped(path),out);
}
static int test_mkdir(const char *path, mode_t mode) { ++mutations;return mkdir(mapped(path), mode); }
static int test_unlink(const char *path) { if(storage_fault==F_UNLINK && strcmp(path,TMP)){errno=EIO;return -1;}++mutations;if(removed_count<16)snprintf(removed[removed_count++],512,"%s",path);return unlink(mapped(path)); }
static int test_rmdir(const char *path) { ++mutations;return rmdir(mapped(path)); }
static int test_rename(const char *from, const char *to)
{
    ++mutations;
    if (!strcmp(from,TMP)) {
        assert(pinned && !pending_write);
        if (storage_fault==F_RENAME) {errno=EIO;return -1;}
    }
    struct stat st;
    /* Real FAT/SPIFFS rename refuses an existing destination. */
    if(!stat(mapped(to),&st)){errno=EEXIST;return -1;}
    return rename(mapped(from),mapped(to));
}
static DIR *test_opendir(const char *path) { return opendir(mapped(path)); }
static struct dirent *test_readdir(DIR *dir) { if(fail_dir_read){errno=EIO;return NULL;}return readdir(dir); }
static int test_closedir(DIR *dir) { ++dirs_closed;return closedir(dir); }

#define fopen(path, mode) test_open(path, mode)
#define fwrite(data,size,count,file) test_write(data,size,count,file)
#define fflush(file) test_flush(file)
#define fsync(fd) test_sync(fd)
#define fclose(file) test_close(file)
#define stat(path, out) test_stat(path, out)
#define mkdir(path, mode) test_mkdir(path, mode)
#define unlink(path) test_unlink(path)
#define rmdir(path) test_rmdir(path)
#define rename(from, to) test_rename(from, to)
#define opendir(path) test_opendir(path)
#define readdir(dir) test_readdir(dir)
#define closedir(dir) test_closedir(dir)
#undef TAG
#include "../../components/ts_storage/src/ts_storage.c"
#include "../../components/ts_storage/src/ts_storage_paths.c"
#undef TAG
#include "../../components/ts_api/src/ts_api_storage.c"
/* The SD preparation handlers are exercised separately with simulated media. */
esp_err_t ts_api_sd_no_session(const cJSON *p, ts_api_result_t *r){(void)p;(void)r;return ESP_FAIL;}
esp_err_t ts_api_sd_prepare(const cJSON *p,uint32_t sid,ts_api_result_t *r){(void)sid;return ts_api_sd_no_session(p,r);}
esp_err_t ts_api_sd_eject(const cJSON *p,uint32_t sid,ts_api_result_t *r){return ts_api_sd_prepare(p,sid,r);}
esp_err_t ts_api_sd_inspect(const cJSON *p,uint32_t sid,ts_api_result_t *r){return ts_api_sd_prepare(p,sid,r);}

static int pin_error;
bool ts_storage_sd_pin(void) {
    assert(!pinned);
    if (pin_error) { errno=pin_error; return false; }
    return pinned=true;
}
void ts_storage_sd_unpin(void) { assert(pinned);pinned=false; }
bool ts_storage_sd_inhibited(void) { return upgrading; }
esp_err_t ts_storage_vfs_init(void) {return ESP_OK;}
esp_err_t ts_storage_unmount_auto(void) { return ESP_OK; }
esp_err_t ts_storage_unmount_spiffs(void) { return ESP_OK; }
esp_err_t ts_storage_unmount_sd(void) { return ESP_OK; }
esp_err_t ts_storage_mount_sd(const ts_sd_config_t *config) { (void)config;return ESP_OK; }
bool ts_storage_spiffs_mounted(void) { return false; }

void ts_api_result_ok(ts_api_result_t *result, cJSON *data) { result->code=TS_API_OK;result->data=data; }
void ts_api_result_error(ts_api_result_t *result, ts_api_result_code_t code, const char *message)
{ result->code=code;result->message=(char *)message; }
esp_err_t ts_api_register_multiple(const ts_api_endpoint_t *endpoints, size_t count)
{ (void)endpoints;(void)count;return ESP_OK; }

typedef struct {const char *query;} httpd_req_t;
typedef struct {httpd_req_t *req;const void *body;size_t body_len;bool root,authenticated;} ts_http_request_t;
static const char *upload_path;
static int upload_status;
static char upload_reply[512];
static char downloaded_path[256],downloaded_body[256];
static ssize_t downloaded_size;
#define TS_MALLOC_PSRAM malloc
/* These requests have only path: the SDK boundary returns raw encoded bytes,
 * and the production query helper below decodes them. */
static size_t httpd_req_get_url_query_len(httpd_req_t *req) {return strlen(req->query);}
static esp_err_t httpd_req_get_url_query_str(httpd_req_t *req,char *out,size_t length)
{ assert(strlen(req->query)<length);strcpy(out,req->query);return ESP_OK; }
static esp_err_t httpd_query_key_value(const char *query,const char *key,char *out,size_t length)
{ assert(!strcmp(key,"path")&&!strncmp(query,"path=",5));assert(strlen(query+5)<length);strcpy(out,query+5);return ESP_OK; }
static esp_err_t ts_http_send_private_file(ts_http_request_t *req,const char *path)
{ (void)req;snprintf(downloaded_path,sizeof(downloaded_path),"%s",path);downloaded_size=ts_storage_read_file(path,downloaded_body,sizeof(downloaded_body));return downloaded_size<0?ESP_FAIL:ESP_OK; }
static esp_err_t ts_http_send_json(ts_http_request_t *req,int status,const char *body)
{ (void)req;upload_status=status;snprintf(upload_reply,sizeof(upload_reply),"%s",body);return ESP_OK; }
static esp_err_t ts_http_send_error(ts_http_request_t *req,int status,const char *reason)
{ return ts_http_send_json(req,status,reason); }
static esp_err_t ts_ws_broadcast_to_topic(const char *topic,const cJSON *data)
{ (void)topic;(void)data;assert(!"no pack notification for a rejected upload");return ESP_FAIL; }
#include "storage_upload.inc"
#undef fopen
#undef fwrite
#undef fflush
#undef fsync
#undef fclose
#undef stat
#undef mkdir
#undef unlink
#undef rmdir
#undef rename
#undef opendir
#undef readdir
#undef closedir

static void upload(const char *path,int expected_status,const char *reason)
{
    upload_path=path;upload_status=0;upload_reply[0]=0;
    char query[1024];snprintf(query,sizeof(query),"path=%s",upload_path);httpd_req_t http={.query=query};
    ts_http_request_t req={.req=&http,.body="uploaded",.body_len=8};
    assert(file_upload_handler(&req,NULL)==ESP_OK);
    if (upload_status!=expected_status) fprintf(stderr,"%s expected %d got %d: %s\n",path,expected_status,upload_status,upload_reply);
    assert(upload_status==expected_status);
    assert(strstr(upload_reply,reason));
}

static void original_file(const char *path, const char *text)
{
    FILE *file=test_open(path,"wb");assert(file);
    assert(fwrite(text,1,strlen(text),file)==strlen(text));assert(!fclose(file));
}
static void has_text(const char *path,const char *expected)
{
    char text[64];ssize_t size=ts_storage_read_file(path,text,sizeof(text));
    assert(size==(ssize_t)strlen(expected)&&!memcmp(text,expected,(size_t)size));
}

static void ordinary_names(void)
{
    static const struct {const char *name,*query;} files[]={
        {"report.txt","report.txt"},
        {"report+v1.txt","report%2Bv1.txt"},
        {"report v1.txt","report%20v1.txt"},
        {"report%20v1.txt","report%2520v1.txt"},
        {"report%25v1.txt","report%2525v1.txt"},
        {"进度100%.txt","%E8%BF%9B%E5%BA%A6100%25.txt"},
        {"记录.txt","%E8%AE%B0%E5%BD%95.txt"}
    };
    for(size_t i=0;i<sizeof(files)/sizeof(files[0]);i++){
        char query[256],path[256],body[64];
        snprintf(query,sizeof(query),"path=%%2Fsdcard%%2Fb02%%2F%s",files[i].query);
        snprintf(path,sizeof(path),"/sdcard/b02/%s",files[i].name);
        snprintf(body,sizeof(body),"independent file contents %zu",i);
        httpd_req_t http={.query=query};ts_http_request_t req={.req=&http,.body=body,.body_len=strlen(body)};
        upload_status=0;assert(file_upload_handler(&req,NULL)==ESP_OK&&upload_status==200);
        cJSON *reply=cJSON_Parse(upload_reply);assert(reply&&!strcmp(cJSON_GetObjectItem(reply,"path")->valuestring,path));cJSON_Delete(reply);
        has_text(path,body);
    }
    /* Read every name only after all uploads: similar names must coexist. */
    for(size_t i=0;i<sizeof(files)/sizeof(files[0]);i++){
        char query[256],path[256],body[64];
        snprintf(query,sizeof(query),"path=%%2Fsdcard%%2Fb02%%2F%s",files[i].query);
        snprintf(path,sizeof(path),"/sdcard/b02/%s",files[i].name);
        snprintf(body,sizeof(body),"independent file contents %zu",i);
        httpd_req_t http={.query=query};ts_http_request_t req={.req=&http,.authenticated=true};
        assert(file_download_handler(&req,NULL)==ESP_OK);
        assert(!strcmp(downloaded_path,path)&&downloaded_size==(ssize_t)strlen(body)&&!memcmp(downloaded_body,body,strlen(body)));
    }
    assert(ts_storage_rmdir_r("/sdcard/b02")==ESP_OK);
    puts("PASS seven ordinary names: actual query decode, upload storage and download bytes remain independent");
}

static void recursive_names(void)
{
    assert(ts_storage_mkdir_p("/sdcard/long/sub/empty")==ESP_OK);
    char name[120],path[256];memset(name,'x',100);name[100]=0;
    snprintf(path,sizeof(path),"/sdcard/long/sub/%s",name);original_file(path,"long");
    name[63]=0;snprintf(path,sizeof(path),"/sdcard/long/sub/%s",name);original_file(path,"prefix");
    original_file("/sdcard/long/普通文件名超过六十三字节仍应完整删除而不是截短名字.json","chinese");
    original_file("/sdcard/long/short.json","short");
    assert(ts_storage_mkdir_p("/sdcard/keep")==ESP_OK);original_file("/sdcard/keep/a","keep");
    removed_count=0;assert(ts_storage_rmdir_r("/sdcard/long")==ESP_OK);
    bool full_name=false,short_name=false;
    for(unsigned i=0;i<removed_count;i++){
        const char *name=strrchr(removed[i],'/')+1;
        if(strlen(name)==100)full_name=true;if(strlen(name)==63)short_name=true;
    }
    assert(full_name&&short_name);
    assert(!ts_storage_exists("/sdcard/long"));has_text("/sdcard/keep/a","keep");
    assert(ts_storage_rmdir_r("/sdcard/keep")==ESP_OK);
    assert(ts_storage_mkdir_p("/sdcard/read-error")==ESP_OK);unsigned closed=dirs_closed;
    fail_dir_read=true;assert(ts_storage_rmdir_r("/sdcard/read-error")==ESP_FAIL);fail_dir_read=false;
    assert(dirs_closed==closed+1&&ts_storage_exists("/sdcard/read-error"));
    errno=EIO;assert(ts_storage_rmdir_r("/sdcard/read-error")==ESP_OK); /* stale errno is not a read error */
    char deep[256]="/sdcard/",child[512];memset(deep+8,'d',210);deep[218]=0;
    assert(ts_storage_mkdir_p(deep)==ESP_OK);memset(name,'f',100);name[100]=0;
    snprintf(child,sizeof(child),"%s/%s",deep,name);original_file(child,"too long as a full storage path");
    unsigned before=mutations;closed=dirs_closed;
    assert(ts_storage_rmdir_r(deep)==ESP_ERR_INVALID_ARG&&mutations==before&&dirs_closed==closed+1);
    assert(!test_unlink(child)&&!test_rmdir(deep));
    puts("PASS F06 complete long and Chinese names, same short prefix, nested/empty directories; unselected files retained");
}

static void api_denied(ts_api_handler_t handler,const char *json)
{
    cJSON *params=cJSON_Parse(json);assert(params);ts_api_result_t result={0};
    unsigned before=mutations;
    assert(handler(params,&result)==ESP_ERR_NOT_ALLOWED);
    assert(result.code==TS_API_ERR_NO_PERMISSION&&!strcmp(result.message,"automation_configuration_managed"));
    assert(mutations==before);cJSON_Delete(params);cJSON_Delete(result.data);
}
static void original_code_volume(void)
{
    assert(!test_mkdir("/www",0755));assert(!test_mkdir("/www/js",0755));assert(!test_mkdir("/spiffs",0755));
    assert(ts_storage_write_file("/www/js/app.js","original",8)==ESP_OK);
    assert(ts_storage_append("/www/js/app.js","+",1)==ESP_OK);has_text("/www/js/app.js","original+");
    assert(ts_storage_copy("/www/js/app.js","/sdcard/www-export.js")==ESP_OK);has_text("/sdcard/www-export.js","original+");
    assert(ts_storage_write_file("/spiffs/settings.json","settings",8)==ESP_OK);has_text("/spiffs/settings.json","settings");
    assert(ts_storage_check_external_write_path("/www/js/app.js",false)==ESP_OK);
    assert(ts_storage_check_external_write_path("/autocfg/state.json",false)==ESP_ERR_INVALID_ARG);
    assert(ts_storage_check_external_write_path(NULL,false)==ESP_ERR_INVALID_ARG);
    assert(ts_storage_delete("/spiffs/settings.json")==ESP_OK);assert(ts_storage_delete("/sdcard/www-export.js")==ESP_OK);
    assert(!test_unlink("/www/js/app.js"));assert(!test_rmdir("/www/js"));assert(!test_rmdir("/www"));assert(!test_rmdir("/spiffs"));
    puts("PASS original mounted WWW/SPIFFS read/write/export and direct SPIFFS replacement; managed automation paths remain protected");
}

static void api_scope_denied(ts_api_handler_t handler,const char *json)
{
    cJSON *params=cJSON_Parse(json);assert(params);ts_api_result_t result={0};
    unsigned before=mutations;
    assert(handler(params,&result)==ESP_ERR_INVALID_ARG);
    assert(result.code==TS_API_ERR_INVALID_ARG&&!strcmp(result.message,"storage_path_invalid"));
    assert(mutations==before);cJSON_Delete(params);cJSON_Delete(result.data);
}
static void upload_cases(void)
{
    const char *path="/sdcard/image.bin";
    original_file(path,"old");
    pin_error=ENODEV;
    upload(path,404,"SD card not mounted");
    pin_error=EBUSY;
    upload(path,409,"storage_busy");
    pin_error=0;
    has_text(path,"old");
    assert(!pinned && !ts_storage_exists(TMP));
    for (int fault=F_OPEN;fault<=F_UNLINK;fault++) {
        storage_fault=fault;
        upload(path,500,"Failed");
        assert(!pinned && !ts_storage_exists(TMP));
        has_text(path,"old");
    }
    storage_fault=F_RENAME;
    upload(path,500,"Failed");
    assert(!pinned && !ts_storage_exists(path) && ts_storage_exists(TMP));
    storage_fault=F_NONE;
    nested=true;
    upload(path,200,"uploaded");
    assert(!nested && !pinned && !ts_storage_exists(TMP) && !ts_storage_exists("/sdcard/other"));
    has_text(path,"uploaded");
    assert(!test_unlink(path));
    char longest[256]="/sdcard/";
    memset(longest+8,'a',247);
    original_file(longest,"old");
    upload(longest,200,"uploaded");
    has_text(longest,"uploaded");
    assert(!test_unlink(longest));
    upload(TMP,400,"storage_path_invalid");
    assert(!test_mkdir("/sdcard/existing",0755));
    upload("/sdcard/existing",400,"storage_path_invalid");
    assert(!test_rmdir("/sdcard/existing"));
    upload("/sdcard/backups/test",200,"uploaded");
    upgrading=true;
    upload("/sdcard/BACKUPS/test",409,"storage_busy");
    assert(ts_storage_rename("/sdcard/backups","/sdcard/old")==ESP_ERR_INVALID_STATE);
    assert(ts_storage_rename("/sdcard/other","/sdcard/backups/test")==ESP_ERR_INVALID_STATE);
    assert(ts_storage_rmdir_r("/sdcard/backups")==ESP_ERR_INVALID_STATE);
    assert(ts_storage_check_write_path("/sdcard/backups2/x",false)==ESP_OK);
    upgrading=false;
    assert(ts_storage_rmdir_r("/sdcard/backups")==ESP_OK);
}

int main(void)
{
    assert(mkdtemp(root));
    assert(!test_mkdir("/sdcard",0755));assert(!test_mkdir("/sdcard/config",0755));
    assert(!test_mkdir("/sdcard/config/automation",0755));assert(!test_mkdir("/autocfg",0755));
    original_file("/sdcard/config/automation/state.json","current");
    original_file("/sdcard/config/ordinary.json","ordinary");
    assert(!test_mkdir("/sdcard/ssh",0755));
    original_file("/sdcard/ssh/sentinel.txt","public test sentinel");
    has_text("/sdcard/ssh/sentinel.txt","public test sentinel");
    puts("PASS protected SSH sentinel: internal production reader retains original bytes");
    original_file("/autocfg/state.json","emergency");

    original_code_volume();
    const char *owned[]={
        "/autocfg", "/autocfg/state.pending", "/autocfg/../state.json",
        "/sdcard/config/automation", "/sdcard/config/automation/state.previous",
        "/sdcard/CONFIG/Automation/state.json", "/sdcard/config/automation. /state.json",
        "/sdcard/other/../config/./automation/state.json", "/sdcard/../config/automation/state.json",
        "/sdcard/config\\automation\\state.json",
    };
    for(size_t i=0;i<sizeof(owned)/sizeof(owned[0]);++i){
        assert(ts_storage_check_write_path(owned[i],false)==ESP_ERR_NOT_ALLOWED);
        unsigned before=mutations;
        assert(ts_storage_write_file(owned[i],"x",1)==ESP_ERR_NOT_ALLOWED);
        assert(ts_storage_append(owned[i],"x",1)==ESP_ERR_NOT_ALLOWED);
        assert(ts_storage_mkdir_p(owned[i])==ESP_ERR_NOT_ALLOWED);
        assert(ts_storage_copy("/sdcard/config/ordinary.json",owned[i])==ESP_ERR_NOT_ALLOWED);
        FILE *stream=(FILE *)1;
        assert(ts_storage_open_write(owned[i],&stream)==ESP_ERR_NOT_ALLOWED&&!stream);
        assert(mutations==before);
    }
    assert(ts_storage_check_write_path("/sdcard/config\t/not-config",true)==ESP_ERR_INVALID_ARG);
    assert(ts_storage_check_write_path("config/automation",true)==ESP_ERR_INVALID_ARG);
    assert(ts_storage_check_write_path("/spiffs/../config/automation/state.json",false)==ESP_OK);
    assert(ts_storage_check_write_path("/sdcard/config/AUTOMA~2/state.json",false)==ESP_OK);
    assert(ts_storage_check_write_path("/sdcard/config/automation-other/state.json",false)==ESP_OK);

    unsigned before=mutations;
    assert(ts_storage_delete("/sdcard/config/automation/state.json")==ESP_ERR_NOT_ALLOWED);
    assert(ts_storage_rmdir_r("/sdcard/config")==ESP_ERR_NOT_ALLOWED);
    assert(ts_storage_rmdir("/sdcard/config/automation")==ESP_ERR_NOT_ALLOWED);
    assert(ts_storage_rename("/sdcard/config","/sdcard/moved")==ESP_ERR_NOT_ALLOWED);
    assert(ts_storage_rename("/sdcard/config/ordinary.json","/sdcard/config/automation/state.json")==ESP_ERR_NOT_ALLOWED);
    assert(mutations==before);
    api_denied(api_storage_delete,"{\"path\":\"/sdcard/config\"}");
    api_denied(api_storage_rename,"{\"from\":\"/sdcard/config\",\"to\":\"/sdcard/moved\"}");
    api_scope_denied(api_storage_rename,"{\"from\":\"/sdcard/config/ordinary.json\",\"to\":\"/autocfg/state.json\"}");
    api_denied(api_storage_mkdir,"{\"path\":\"/sdcard/config/automation/new\"}");
    before=mutations;
    upload("%2Fsdcard%2Fconfig%2Fautomation%2Fstate.json",409,"automation_configuration_managed");
    upload("/sdcard/config/automation/new.json",409,"automation_configuration_managed");
    upload("/sdcard/config%09/other.txt",400,"storage_path_invalid");
    assert(mutations==before);
    has_text("/sdcard/config/automation/state.json","current");
    has_text("/sdcard/config/ordinary.json","ordinary");
    has_text("/autocfg/state.json","emergency");

    /* Reading/copying out stays available. Ordinary files keep normal operations. */
    assert(ts_storage_copy("/sdcard/config/automation/state.json","/sdcard/export.json")==ESP_OK);
    has_text("/sdcard/export.json","current");
    assert(ts_storage_mkdir_p("/sdcard/work/nested")==ESP_OK);
    FILE *stream=NULL;assert(ts_storage_open_write("/sdcard/work/nested/a",&stream)==ESP_OK&&stream);
    assert(fwrite("a",1,1,stream)==1&&!fclose(stream));
    assert(ts_storage_append("/sdcard/work/nested/a","b",1)==ESP_OK);
    assert(ts_storage_rename("/sdcard/work/nested/a","/sdcard/work/nested/b")==ESP_OK);
    has_text("/sdcard/work/nested/b","ab");
    cJSON *params=cJSON_Parse("{\"path\":\"/sdcard/export.json\"}");ts_api_result_t result={0};
    assert(api_storage_delete(params,&result)==ESP_OK&&result.code==TS_API_OK);
    cJSON_Delete(params);cJSON_Delete(result.data);
    assert(ts_storage_rmdir_r("/sdcard/work")==ESP_OK&&!ts_storage_exists("/sdcard/work"));

    upload("/sdcard/upload.txt",200,"uploaded");
    has_text("/sdcard/upload.txt","uploaded");
    assert(ts_storage_delete("/sdcard/upload.txt")==ESP_OK);

    httpd_req_t managed_http={.query="path=%2Fsdcard%2Fconfig%2Fautomation%2Fstate.json"};
    ts_http_request_t managed_read={.req=&managed_http};
    before=mutations;upload_status=0;
    assert(file_download_handler(&managed_read,NULL)==ESP_OK&&mutations==before);
    assert(!strcmp(downloaded_path,"/sdcard/config/automation/state.json")&&downloaded_size==7&&!memcmp(downloaded_body,"current",7));
    upload_cases();
    ordinary_names();
    recursive_names();

    /* Cleanup through the raw test VFS, since the configuration owner is private. */
    assert(!test_unlink("/sdcard/ssh/sentinel.txt"));assert(!test_rmdir("/sdcard/ssh"));
    assert(!test_unlink("/sdcard/config/ordinary.json"));assert(!test_unlink("/sdcard/config/automation/state.json"));
    assert(!test_rmdir("/sdcard/config/automation"));assert(!test_rmdir("/sdcard/config"));
    assert(!test_rmdir("/sdcard"));assert(!test_unlink("/autocfg/state.json"));
    assert(!test_rmdir("/autocfg"));assert(!rmdir(root));
    puts("PASS storage ownership: actual file/API/upload mutations, whole-parent rejection, single upload and interrupted retry, read/export and ordinary operations");
}
