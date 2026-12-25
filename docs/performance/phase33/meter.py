"""Run from the root of a disposable A or B git archive."""
from pathlib import Path
import runpy

assert not Path('.git').exists()
runpy.run_path('docs/performance/phase32/meter.py')
def replace(file, old, new):
    p = Path('components/ts_' + file + '.c')
    src = p.read_text()
    assert src.count(old) == 1, old
    p.write_text(src.replace(old, new))

api = 'api/src/ts_api_system'
replace(api, 'static atomic_uint watch_cpu', '''static atomic_uint run_tag,run_gen;
static unsigned tag33(const char *id) {
    unsigned h=2166136261u;
    while (*id) h=(h^(unsigned char)*id++)*16777619u;
    return h;
}
extern void p31(unsigned);
void ready33(const char *id,unsigned generation) {
    atomic_store(&run_tag,tag33(id));
    atomic_store(&run_gen,generation);
    p31(56);
}
void list33(const char *id,unsigned generation) {
    if(generation==atomic_load(&run_gen)&&tag33(id)==atomic_load(&run_tag))p31(9);
}
static atomic_uint watch_cpu''')
replace(api, '    cJSON *ev=cJSON_AddArrayToObject(data,"p31");', '''    cJSON_AddNumberToObject(data,"run_tag",atomic_load(&run_tag));
    cJSON_AddNumberToObject(data,"run_gen",atomic_load(&run_gen));
    cJSON *ev=cJSON_AddArrayToObject(data,"p31");''')
replace('api/src/ts_api_automation','if(!strcmp(state.state,"ready"))p31(9);',
        'extern void list33(const char *,unsigned); if(!strcmp(state.state,"ready"))list33(record.run_id,state.generation);')
replace('security/src/ts_ssh_service','    xSemaphoreGive(mutex);if(valid)publish(id,generation);return valid;',
        '''    extern void ready33(const char *,unsigned);
    if(valid&&!strcmp(state,"ready"))ready33(id,generation);
    xSemaphoreGive(mutex);if(valid)publish(id,generation);return valid;''')
replace('webui/src/ts_ws_transport','            ret = httpd_ws_send_frame_async(d->peer.server, d->peer.fd, &frame);',
        r'''            extern void p31(unsigned);
            bool mark33=d->message->len<180 && strstr(d->message->text,"\"topic\":\"automation.services.changed\"");
            if(mark33)p31(57);
            ret = httpd_ws_send_frame_async(d->peer.server, d->peer.fd, &frame);
            if(mark33&&ret==ESP_OK)p31(58);''')
