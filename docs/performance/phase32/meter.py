"""Apply once to a disposable git archive of P3.2 trees."""

from pathlib import Path

root = Path("components")
assert not Path(".git").exists()


def edit(part, file, marks, extra=""):
    p = root / ("ts_" + part) / "src" / ("ts_" + file + ".c")
    lines = p.read_text().splitlines(True)
    for i, v in marks.items():
        code = v if isinstance(v, str) else "p31(%d);" % v
        lines[i - 1] = "    " + code + "\n" + lines[i - 1]
    p.write_text("extern void p31(unsigned);\n" + extra + "".join(lines))


edit(
    "api",
    "api_system",
    {
        144: 'cJSON_AddNumberToObject(internal,"minimum",heap_info.minimum_free_bytes);',
        272: """cJSON_AddNumberToObject(data,"idle0",idle_runtime[0]);
    cJSON_AddNumberToObject(data,"idle1",idle_runtime[1]);
    for(unsigned j=0;j<actual_count;++j){
        const char *n=task_array[j].pcTaskName;
        if(!strcmp(n,"action_exec")||!strcmp(n,"ssh_log_watch"))
            cJSON_AddNumberToObject(data,n,task_array[j].ulRunTimeCounter);
    }
    cJSON_AddNumberToObject(data,"at_us",(double)esp_timer_get_time());
    cJSON_AddNumberToObject(data,"watch_cpu",atomic_load(&watch_cpu));
    cJSON *ev=cJSON_AddArrayToObject(data,"p31");
    for(int j=0;j<32;++j){
        unsigned t=atomic_load(&ticks[j]);
        if(t)cJSON_AddItemToArray(ev,cJSON_CreateNumber((double)t*100+atomic_load(&codes[j])));
    }""",
    },
    """#include <stdatomic.h>
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
static atomic_uint watch_cpu,seq,ticks[32],codes[32];
void p31(unsigned code){
    if(code==45||code==46||code==47||code==55){
        TaskStatus_t st;
        vTaskGetInfo(NULL,&st,pdFALSE,eRunning);
        atomic_store(&watch_cpu,st.ulRunTimeCounter);
    }
    unsigned i=atomic_fetch_add(&seq,1)%32;
    atomic_store(&codes[i],code);
    atomic_store(&ticks[i],(unsigned)esp_timer_get_time());
}
""",
)
edit(
    "webui",
    "webui_api",
    {
        301: """int mark31=!strcmp(api_name,"automation.rules.trigger")?1:!strcmp(api_name,"automation.services.list")?4:0;
    if(mark31)p31(mark31);""",
        346: "if(mark31)p31(mark31+1);",
        347: "if(mark31)p31(mark31+2);",
    },
)
edit(
    "api",
    "api_automation",
    {692: 7, 693: 8, 607: 'if(!strcmp(state.state,"ready"))p31(9);'},
)
edit("automation", "rule_engine", {875: 10, 876: 11})
edit(
    "automation",
    "action_manager",
    {
        297: 12,
        301: 13,
        532: "p31(service_check?14:15);",
        609: 16,
        2191: "p31(entry.service_check?17:18);",
        2165: 19,
        2166: 20,
        1739: 21,
        1740: 22,
        1757: 23,
        1758: 24,
        1779: 25,
        1780: 26,
        1784: 27,
        1846: 28,
        1847: 29,
        2249: 30,
    },
)
edit("security", "ssh_client", {352: 31, 359: 32, 375: 33, 406: 34})
if (
    "watch_connection_t"
    not in (root / "ts_security/src/ts_ssh_log_watch.c").read_text()
):
    edit(
        "security",
        "ssh_log_watch",
        {
            61: 40,
            62: 41,
            64: 42,
            66: 43,
            68: 44,
            107: 45,
            108: "p31(match>0?47:46);",
            122: 48,
            127: 55,
            187: 49,
        },
    )
p = root / "ts_security/src/ts_ssh_service.c"
s = (
    p.read_text()
    .replace(
        "    esp_err_t ret=ts_ssh_service_connect(&record.host,&session,&key,start_deadline_passed",
        "    p31(50); esp_err_t ret=ts_ssh_service_connect(&record.host,&session,&key,start_deadline_passed",
    )
    .replace(
        "        if(ret==ESP_OK){ret=probe(session,&record,false",
        "        p31(51); if(ret==ESP_OK){ret=probe(session,&record,false",
    )
    .replace(
        "        if(session)ts_ssh_session_destroy(session);",
        "        p31(52); if(session)ts_ssh_session_destroy(session);",
        1,
    )
)
p.write_text("extern void p31(unsigned);\n" + s)
if "watch_connection_t" in (root / "ts_security/src/ts_ssh_log_watch.c").read_text():
    edit(
        "security",
        "ssh_log_watch",
        {
            110: 53,
            112: 40,
            116: 41,
            118: 42,
            120: 43,
            122: 44,
            137: "if(ret!=ESP_OK)p31(54);",
            161: 45,
            162: "p31(match>0?47:46);",
            176: 48,
            182: 55,
        },
    )
