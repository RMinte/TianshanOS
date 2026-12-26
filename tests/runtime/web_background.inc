/* Included by test_api_prebody.py. Hold each worker until the HTTP wrapper returns. */
#define pdPASS 1
#define pdTRUE 1
#define portMAX_DELAY 0
typedef struct task {void (*run)(void*); void *arg; bool ready;} *TaskHandle_t;
static struct task jobs[6];
static int n,completed;
static bool fail_task,fail_begin;
static int httpd_req_async_handler_begin(httpd_req_t *r,httpd_req_t **c){
    if(fail_begin)return -1;
    *c=malloc(sizeof(**c));**c=*r;(*c)->uri=strdup(r->uri);return ESP_OK;
}
static void httpd_req_async_handler_complete(httpd_req_t *c){++completed;free((void*)c->uri);free(c);}
static void ulTaskNotifyTake(int flag,int timeout){}
static void vTaskDelete(void *t){}
static int xTaskCreate(void (*f)(void*),const char *label,int stack,void *arg,int prio,TaskHandle_t *h){
    if(fail_task)return 0;
    assert(n<6);*h=&jobs[n++];**h=(struct task){f,arg,false};return pdPASS;
}
static void xTaskNotifyGive(TaskHandle_t h){h->ready=true;}
static void drain(int i){assert(jobs[i].ready);jobs[i].run(jobs[i].arg);}
static int send_req(const char *uri,bool background){
    body_wire="{\"id\":\"fixture\"}";body_wire_len=strlen(body_wire);body_position=status=0;
    httpd_req_t r={.user_ctx=generic_route(TS_HTTP_POST),.uri=strdup(uri),.method=TS_HTTP_POST,.auth="root",
                   .content_len=body_wire_len,.background=background};
    assert(http_handler_wrapper(&r)==ESP_OK);
    free((void*)r.uri);
    return status;
}
static void background_checks(void){
    const char *log=API_PREFIX "/ssh/exec", *start=API_PREFIX "/automation/rules/trigger";
    assert(send_req(log,false)==200 && send_req(start,false)==200 && calls==2);
    assert(send_req(API_PREFIX "/ui/widgets/set",true)==200 && calls==3);
    assert(ts_web_job_begin() && send_req(log,true)==409);ts_web_job_end();
    s_stopping=true;assert(!ts_web_request_begin() && !ts_web_job_busy());s_stopping=false;
    switching=true;assert(send_req(log,true)==409);switching=false;
    fail_task=true;assert(send_req(log,true)==503 && !ts_web_job_busy());fail_task=false;
    fail_begin=true;assert(send_req(log,true)==503);drain(0);fail_begin=false;
    assert(!ts_web_job_busy() && !completed && calls==3);
    assert(!send_req(log,true) && send_req(log,true)==409);
    assert(!send_req(start,true) && !send_req(start,true) && send_req(start,true)==409);
    assert(calls==3 && ts_web_job_busy() && !ts_web_job_begin());
    drain(3);drain(1);assert(!send_req(log,true));drain(2);
    assert(ts_web_job_busy());drain(4);
    assert(completed==4 && calls==7 && !ts_web_job_busy());
    assert(!strcmp(received_name,"ssh.exec") && !strcmp(cJSON_GetStringValue(cJSON_GetObjectItem(received_params,"id")),"fixture"));
    assert(!send_req(log,true));session_live=false;drain(5);
    assert(status==401 && calls==7 && completed==5 && !ts_web_job_busy());
    puts("PASS real HTTP wrapper, two trigger slots and one log slot, delayed worker, failures and access recheck");
}
