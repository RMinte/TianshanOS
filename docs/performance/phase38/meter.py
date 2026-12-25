"""Run only in an isolated source archive before a diagnostic build."""

from pathlib import Path

ws = Path("components/ts_webui/src/ts_ws_subscriptions.c")
api = Path("components/ts_api/src/ts_api_system.c")


def replace(path, key, value):
    s = path.read_text()
    assert s.count(key) == 1
    path.write_text(s.replace(key, value))


call = "esp_err_t ret = ts_api_call(metrics[i],NULL,&r);"
anchor = "static void collect_batch("
replace(
    ws,
    anchor,
    """static uint32_t calls38[7], elapsed38[7];
void stats38(uint32_t *v) {
    portENTER_CRITICAL(&s_lock);
    memcpy(v,calls38,sizeof calls38);
    memcpy(v+7,elapsed38,sizeof elapsed38);
    portEXIT_CRITICAL(&s_lock);
}
"""
    + anchor,
)
replace(
    ws,
    call,
    "int64_t start38=esp_timer_get_time();\n        "
    + call
    + """
        uint32_t dt38=esp_timer_get_time()-start38;
        portENTER_CRITICAL(&s_lock);
        calls38[i]++; elapsed38[i]+=dt38;
        portEXIT_CRITICAL(&s_lock);""",
)
key = 'cJSON_AddNumberToObject(data, "total_runtime", total_runtime);'
replace(
    api,
    key,
    key
    + """
    if(strcmp(pcTaskGetName(NULL),"httpd")==0){
        extern void stats38(uint32_t *);
        uint32_t v[14]; stats38(v);
        cJSON *m=cJSON_AddArrayToObject(data,"p38");
        for(int j=0;j<14;j++)cJSON_AddItemToArray(m,cJSON_CreateNumber(v[j]));
        cJSON_AddNumberToObject(data,"idle0",idle_runtime[0]);
        cJSON_AddNumberToObject(data,"idle1",idle_runtime[1]);
        cJSON *t=cJSON_AddObjectToObject(data,"tasks38");
        const char *names[]={"httpd","tiT","ws_telemetry","w5500_tsk","esp_timer"};
        for(int j=0;j<actual_count;j++)for(int k=0;k<5;k++)
            if(!strcmp(task_array[j].pcTaskName,names[k]))
                cJSON_AddNumberToObject(t,names[k],task_array[j].ulRunTimeCounter);
    }""",
)
