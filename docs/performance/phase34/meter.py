"""Only for disposable P3.4 archives. Keep phase32 line probes pinned."""

from pathlib import Path
import runpy

assert not Path(".git").exists()
for path, anchors in {
    "webui/src/ts_webui_api": {
        301: "automation.proxy.fetch",
        346: "ts_http_send_json",
        347: "free(json)",
    },
    "automation/src/ts_rule_engine": {875: "ts_action_manager_check_start"},
    "automation/src/ts_action_manager": {
        532: "xQueueSend",
        2191: "idle_polls",
        2165: "ts_ssh_service_check_start",
    },
    "api/src/ts_api_automation": {692: "ts_rule_trigger_versioned"},
}.items():
    lines = Path("components/ts_" + path + ".c").read_text().splitlines()
    for n, anchor in anchors.items():
        assert anchor in lines[n - 1], (path, n, lines[n - 1])
replace = runpy.run_path("docs/performance/phase33/meter.py")["replace"]
replace(
    "webui/src/ts_webui_api",
    "    esp_err_t ret = !strcmp(api_name,",
    """    bool log34=!strcmp(api_name,"ssh.exec");
    if(log34)p31(60);
    esp_err_t ret = !strcmp(api_name,""",
)
replace(
    "webui/src/ts_webui_api",
    "    if (ret == ESP_ERR_NOT_ALLOWED && result.code == TS_API_ERR_AUTH) {",
    """    if(log34)p31(61);
    if (ret == ESP_ERR_NOT_ALLOWED && result.code == TS_API_ERR_AUTH) {""",
)
replace(
    "security/src/ts_ssh_service",
    "        if(matches){s->status.busy=true;record=s->record;}",
    """        extern void p31(unsigned);
        if(matches){p31(62);s->status.busy=true;record=s->record;}""",
)
replace(
    "automation/src/ts_action_manager",
    "    uint32_t timeout =\n        action->type",
    """    p31(service_check?63:64);
    uint32_t timeout =
        action->type""",
)
