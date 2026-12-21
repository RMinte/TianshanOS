"""Exercise production reply parsing with fragmented local transport."""
import os
import subprocess
import tempfile
from pathlib import Path

src = Path('components/ts_webui/src/ts_vault.c').read_text()
assert 'http://' not in src and src.count('nvs_set_') == 1 and 'ESP_LOG' not in src
assert 'skip_common_name' not in src and 'sshd_running\\":true' in src
assert '10.10.99.97' in src and 'ts_license_is_vault_agx1_active' in src and 'ts_license_is_vault_lpmu1_active' in src
assert 'https_required' not in src
code = r'''
#include <stdbool.h>
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include "cJSON.h"
typedef int ts_perm_level_t;
typedef void httpd_req_t;
enum {TS_PERM_ADMIN=3,TS_PERM_ROOT=4,ESP_TLS_ERR_SSL_WANT_READ=-1,ESP_TLS_ERR_SSL_WANT_WRITE=-2};
static int level, agx, lpmu;
static bool ts_license_is_vault_agx1_active(void){return agx;}
static bool ts_license_is_vault_lpmu1_active(void){return lpmu;}
static bool ts_security_check_permission(uint32_t caller,int minimum){return level>=minimum;}
typedef const char *esp_tls_t;
static int64_t now;
static int read_wait, write_wait;
static int64_t esp_timer_get_time(void){return now;}
static void vTaskDelay(unsigned ticks){now+=ticks;}
static char sent[32];
static size_t written;
static ssize_t esp_tls_conn_write(esp_tls_t *s,const char *buf,size_t n){
    if(write_wait>0)return --write_wait%2?ESP_TLS_ERR_SSL_WANT_READ:ESP_TLS_ERR_SSL_WANT_WRITE;
    sent[written++]=*buf;
    return 1;
}
static ssize_t esp_tls_conn_read(esp_tls_t *s,char *buf,size_t n){
    if(read_wait>0)return --read_wait%2?ESP_TLS_ERR_SSL_WANT_WRITE:ESP_TLS_ERR_SSL_WANT_READ;
    if (!**s || !n) return 0;
    *buf=*(*s)++;return 1;
}
'''
code += src[src.index('typedef struct {'):src.index('static bool credentials')]
code += src[src.index('static bool tls_wait'):src.index('static char *call_agent')]
code += Path('tests/runtime/vault_stubs.inc').read_text()
code += src[src.index('static const char *space'):src.index('static void run_vault')]
code += r'''
int main(void) {
    for (int flags=0;flags<4;++flags) {
        agx=flags&1;lpmu=flags&2;
        for (level=TS_PERM_ADMIN;level<=TS_PERM_ROOT;++level) {
            for (int h=0;h<2;h++) for(int op=V_STATUS;op<=V_ACK;++op) {
                vault_job_t j={.caller=1,.host=&hosts[h],.op=op};
                assert(job_allowed(&j)==((h?lpmu:agx) && (level==TS_PERM_ROOT || op==V_STATUS)));
            }
        }
    }
    char buf[512];
    const char *body="{\"recovery_key\":\"TEST-ONLY-NOT-A-KEY\"}";
    char msg[256]; snprintf(msg,sizeof(msg),"HTTP/1.1 200 OK\r\nContent-Length: %zu\r\n\r\n%s",strlen(body),body);
    esp_tls_t wire=msg;
    write_wait=2;read_wait=2;
    assert(write_request(&wire,"one",3,5) && !strcmp(sent,"one"));
    assert(recovery_entity(read_entity(&wire,buf,sizeof(buf),5)) && now==4);
    write_wait=9;
    assert(!write_request(&wire,"more",4,6) && now==6 && written==3);
    wire=msg;read_wait=10;
    assert(!read_entity(&wire,buf,sizeof(buf),8) && now==8 && wire==msg);
    read_wait=0;now=0;
    assert(!recovery_entity("{\"recovery_key\":\"short\"}"));
    assert(!recovery_entity("{\"recovery_key\":\"TEST-ONLY-NOT-A-KEY\",\"other\":1}"));
    wire="HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nabc";
    assert(!read_entity(&wire,buf,sizeof(buf),1));
    wire="HTTP/1.1 302 Found\r\nContent-Length: 2\r\n\r\n{}";
    assert(!read_entity(&wire,buf,sizeof(buf),1));
    assert(!public_status((char*)body,V_STATUS,NULL));
    assert(!public_status("{\"ssh_restricted\":false}",V_LOCKDOWN,NULL));
    assert(public_status("{\"ssh_restricted\":true}",V_LOCKDOWN,NULL));
    assert(public_status("{\"ready\":true,\"encrypted\":false,\"ssh_restricted\":false,\"hardware_id\":\"test\",\"service_version\":\"1\",\"mount_state\":\"ok\",\"vault_size_gb\":50,\"tpm_or_hw_available\":true}",V_STATUS,NULL));
    level=TS_PERM_ROOT;agx=lpmu=true;
    vault_job_t job={.host=&hosts[0],.caller=1,.op=V_ENABLE};
    assert(!perform(&job) && !writes && enables==1);
    job.op=V_ACK;job.caller=2;
    assert(perform(&job) && !writes);
    job.caller=1;
    assert(!perform(&job) && writes==1 && !strcmp(saved[0],"A"));
    assert(!perform(&job) && writes==1); // reply lost, same receipt
    job.op=V_LOCKDOWN;
    assert(perform(&job) && !locks); // second computer not encrypted
    lpmu=false;paired=false;
    assert(perform(&job) && !locks);
    paired=true;
    assert(!perform(&job) && locks==1);
    lpmu=true;job.host=&hosts[1];job.op=V_ENABLE;
    assert(!perform(&job) && enables==2);
    job.op=V_LOCKDOWN;
    assert(perform(&job) && locks==1);
    job.op=V_ACK;
    assert(!perform(&job) && writes==2 && !strcmp(saved[1],"B"));
    job.op=V_LOCKDOWN;
    assert(!perform(&job) && locks==2);
    job.op=V_STATUS;
    assert(!perform(&job) && strstr(job.response,"\"recovery_confirmed\":true"));
    hardware[1]="C";assert(!perform(&job) && !*saved[1] && *saved[0]);
    assert(strstr(job.response,"\"recovery_confirmed\":false"));
    job.op=V_ACK;assert(perform(&job) && writes==2);
    job.host=&hosts[0];job.op=V_STATUS;encrypted[0]=false;
    assert(!perform(&job) && !*saved[0]);
    job.op=V_ENABLE;assert(!perform(&job));hardware[0]="D";
    job.op=V_ACK;assert(perform(&job) && !*saved[0]);
    // Reboot: the original session and in-memory pending receipt no longer exist.
    memset(pending,0,sizeof(pending)); job.caller=3;
    assert(perform(&job) && !*saved[0]);
    strcpy(job.ack_id,"A");
    assert(perform(&job) && !*saved[0]); // wrong hardware
    strcpy(job.ack_id,"D");
    encrypted[0]=false;
    assert(perform(&job) && !*saved[0]);
    encrypted[0]=true;
    level=TS_PERM_ADMIN;
    assert(perform(&job) && !*saved[0]);
    level=TS_PERM_ROOT;
    assert(!perform(&job) && !strcmp(saved[0],"D") && writes==3 && enables==3);
    assert(!perform(&job) && writes==3);
    job.op=V_LOCKDOWN;
    assert(perform(&job) && locks==2); // other computer still requires its own receipt
    puts("PASS explicit and later receipts, restart, hardware binding, single and dual delivery");
}
'''
json = Path(os.environ['IDF_PATH']) / 'components/json/cJSON'
with tempfile.TemporaryDirectory() as tmp:
    p = Path(tmp) / 'vault.c'
    p.write_text(code)
    subprocess.run(['cc', '-std=gnu11', '-Wno-deprecated-declarations', '-fsanitize=address,undefined', '-I'+str(json), str(json/'cJSON.c'), str(p), '-lm', '-o', str(p.with_suffix(''))], check=True)
    subprocess.run([str(p.with_suffix(''))], check=True)
