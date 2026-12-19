"""Exercise production reply parsing with fragmented local transport."""
import os
import subprocess
import tempfile
from pathlib import Path

src = Path('components/ts_webui/src/ts_vault.c').read_text()
assert 'http://' not in src and 'nvs_set_' not in src and 'ESP_LOG' not in src
assert 'skip_common_name' not in src and 'sshd_running\\":true' in src
assert '10.10.99.97' in src and 'ts_license_is_vault1_active()' in src
assert 'ts_web_is_secure(r->req->handle)' in src
code = r'''
#include <stdbool.h>
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include "cJSON.h"
typedef enum { V_STATUS,V_ENABLE,V_LOCKDOWN } operation_t;
typedef const char *esp_tls_t;
static int64_t esp_timer_get_time(void){return 0;}
static ssize_t esp_tls_conn_read(esp_tls_t *s,char *buf,size_t n){
    if (!**s || !n) return 0;
    *buf=*(*s)++;return 1;
}
'''
code += src[src.index('static char *read_entity'):src.index('static char *call_agent')]
code += src[src.index('static const char *space'):src.index('static void run_vault')]
code += r'''
int main(void) {
    char buf[512];
    const char *body="{\"recovery_key\":\"TEST-ONLY-NOT-A-KEY\"}";
    char msg[256]; snprintf(msg,sizeof(msg),"HTTP/1.1 200 OK\r\nContent-Length: %zu\r\n\r\n%s",strlen(body),body);
    esp_tls_t wire=msg;
    assert(recovery_entity(read_entity(&wire,buf,sizeof(buf),1)));
    assert(!recovery_entity("{\"recovery_key\":\"short\"}"));
    assert(!recovery_entity("{\"recovery_key\":\"TEST-ONLY-NOT-A-KEY\",\"other\":1}"));
    wire="HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nabc";
    assert(!read_entity(&wire,buf,sizeof(buf),1));
    wire="HTTP/1.1 302 Found\r\nContent-Length: 2\r\n\r\n{}";
    assert(!read_entity(&wire,buf,sizeof(buf),1));
    assert(!public_status((char*)body,V_STATUS));
    assert(!public_status("{\"ssh_restricted\":false}",V_LOCKDOWN));
    assert(public_status("{\"ssh_restricted\":true}",V_LOCKDOWN));
    assert(public_status("{\"ready\":true,\"encrypted\":false,\"ssh_restricted\":false,\"hardware_id\":\"test\",\"service_version\":\"1\",\"mount_state\":\"ok\",\"vault_size_gb\":50,\"tpm_or_hw_available\":true}",V_STATUS));
    puts("PASS vault framing, status, lockdown and recovery isolation");
}
'''
json = Path(os.environ['IDF_PATH']) / 'components/json/cJSON'
with tempfile.TemporaryDirectory() as tmp:
    p = Path(tmp) / 'vault.c'
    p.write_text(code)
    subprocess.run(['cc', '-std=gnu11', '-Wno-deprecated-declarations', '-fsanitize=address,undefined', '-I'+str(json), str(json/'cJSON.c'), str(p), '-lm', '-o', str(p.with_suffix(''))], check=True)
    subprocess.run([str(p.with_suffix(''))], check=True)
