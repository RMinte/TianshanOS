"""Host ownership test for the actual dispatcher, including delayed workers."""
from pathlib import Path
import subprocess
import tempfile

web = Path('components/ts_webui/src/ts_webui_api.c').read_text()
net = Path('components/ts_net/src/ts_https_server.c').read_text()
code = r'''
#include <stdatomic.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#include <stdio.h>
typedef int esp_err_t;
typedef struct {const char *uri;} httpd_req_t;
typedef struct {httpd_req_t *req; const char *uri; int method; char *body;} ts_http_request_t;
#define API_PREFIX "/api/v1"
#define TS_HTTP_POST 2
#define ESP_OK 0
#define pdTRUE 1
#define pdPASS 1
#define portMAX_DELAY 0
#define TS_API_MALLOC malloc
static bool stopping;
static bool ts_http_server_is_stopping(void){return stopping;}
void ts_web_request_end(void);
'''
code += net[net.index('static atomic_bool switching;'):net.index('static int pending')]
code += r'''
typedef struct task {void (*run)(void*); void *arg; bool ready;} *TaskHandle_t;
static struct task jobs[12];
static int n,handled,completed;
static bool opt,fail_task,fail_begin;
static int api_handler(ts_http_request_t *req,void *ctx){
    assert(req->req && req->uri==req->req->uri && req->body);
    ++handled;return 0;
}
static int ts_http_get_header(ts_http_request_t *req,const char *k,char *v,size_t l){
    assert(!strcmp(k,"X-TS-Dispatch"));snprintf(v,l,"background");return opt?0:-1;
}
static int ts_http_send_error(ts_http_request_t *r,int code,const char *reason){return code;}
static int httpd_req_async_handler_begin(httpd_req_t *r,httpd_req_t **c){
    if(fail_begin)return -1;
    *c=malloc(sizeof(**c));(*c)->uri=strdup(r->uri);return 0;
}
static void httpd_req_async_handler_complete(httpd_req_t *c){++completed;free((void*)c->uri);free(c);}
static void ulTaskNotifyTake(int flag,int timeout){}
static void vTaskDelete(void *t){}
static int xTaskCreate(void (*f)(void*),const char *label,int stack,void *arg,int prio,TaskHandle_t *h){
    if(fail_task)return 0;
    *h=&jobs[n++];**h=(struct task){f,arg,false};return 1;
}
static void xTaskNotifyGive(TaskHandle_t h){h->ready=true;}
static void drain(int i){assert(jobs[i].ready);jobs[i].run(jobs[i].arg);}
'''
code += web[web.index('typedef struct {\n    ts_http_request_t request;'):web.index('static esp_err_t login_handler')]
code += r'''
static int send_req(const char *uri){
    httpd_req_t raw={uri};ts_http_request_t r={&raw,uri,2,strdup("body")};
    int count=n,ret=api_dispatch(&r,NULL);
    assert((r.body==NULL)==(ret==0 && n>count));free(r.body);return ret;
}
int main(void){
    const char *log=API_PREFIX "/ssh/exec", *start=API_PREFIX "/automation/rules/trigger";
    assert(!send_req(log)&&!send_req(start)&&handled==2);
    opt=true;assert(!send_req(API_PREFIX "/system/cpu")&&handled==3);
    assert(ts_web_job_begin()&&send_req(log)==409);ts_web_job_end();
    stopping=true;assert(send_req(start)==409);stopping=false;
    switching=true;assert(send_req(log)==409);switching=false;
    fail_task=true;assert(send_req(log)==503&&!ts_web_job_busy());fail_task=false;
    fail_begin=true;assert(send_req(log)==503);drain(0);fail_begin=false;
    assert(!ts_web_job_busy()&&completed==0&&handled==3);
    assert(!send_req(log)&&send_req(log)==409);
    assert(!send_req(start)&&!send_req(start)&&send_req(start)==409);
    assert(handled==3&&ts_web_job_busy()&&!ts_web_job_begin());
    drain(3);drain(1);assert(!send_req(log));drain(2);
    assert(ts_web_job_busy());drain(4);
    assert(completed==4&&handled==7&&!ts_web_job_busy());
    puts("PASS bounded HTTP background requests, ownership, failure and shutdown exclusion");
}
'''
with tempfile.TemporaryDirectory() as tmp:
    binary = Path(tmp)/'test'
    subprocess.run(['cc','-std=gnu11','-Wall','-Werror','-fsanitize=address,undefined',
                    '-x','c','-','-o',binary], input=code,text=True,check=True)
    subprocess.run([binary],check=True)
