"""Production help, SCP parser, credential selection and file-only checks with SDK argv."""
from pathlib import Path
import re
import unicodedata
from test_console_lifecycle import IDF, body, run_native

console = Path('components/ts_console')
builtin = console / 'src/ts_console_builtin.c'
src = builtin.read_text()
cli = console / 'commands/ts_cmd_sftp.c'
transfer = cli.read_text()
catalog = src[src.index('static const struct {'):src.index('int ts_console_print_help(')]
names = re.findall(r'\.command\s*=\s*"([\w-]+)"', src + '\n'.join(
    f.read_text() for f in (console/'commands').glob('*.c')))
help_names = re.findall(r'^\s*\{"([\w-]+)",', catalog, re.M)
assert len(names) == len(set(names)) == 50 and sorted(help_names) == sorted(names)
for en, zh in re.findall(r'\{(?:"[\w-]+"|NULL), "([^"]+)", "([^"]+)", (?:ts_cmd_\w+_print_help|NULL)\}',catalog):
    for label in (en, zh):
        assert 16 + sum(2 if unicodedata.east_asian_width(ch) in 'WF' else 1 for ch in label) <= 80, label

code = r'''
#include <assert.h>
#include <stddef.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdarg.h>
#include <sys/stat.h>
#include "ts_ssh_client.h"
#include "ts_ssh_probe.h"
#include "cJSON.h"
#include "ts_scp.h"
#include "ts_sftp.h"
#include "ts_api.h"
#include "argtable3/argtable3.h"
#define TS_LOGI(...) ((void)0)
#define TS_LOGE(...) ((void)0)
#ifndef ESP_ERR_NOT_ALLOWED
#define ESP_ERR_NOT_ALLOWED 0x10d
#endif
typedef struct {const char *command,*help,*hint;int (*func)(int,char**);void *argtable;} esp_console_cmd_t;
static int (*sftp_handler)(int,char**),(*key_handler)(int,char**);
static int esp_console_cmd_register(const esp_console_cmd_t *c){
    if(!strcmp(c->command,"sftp"))sftp_handler=c->func;
    else {assert(!strcmp(c->command,"key"));key_handler=c->func;}
    return 0;
}
#define mbedtls_platform_zeroize(p,n) memset(p,0,n)
#include "ts_console.h"
#include "ts_cmd_help.h"
static bool locked, uart, directory, protected_path;
static int zh, restarts, checks, connects, created, destroyed, mode, port, uploads, downloads;
static uint32_t expected_timeout_ms=10000;
static const char *expected;
static unsigned metadata;
static char output[8192];
int ts_console_printf(const char *fmt,...) {
    va_list ap;va_start(ap,fmt);
    size_t n=strlen(output);int rc=vsnprintf(output+n,sizeof(output)-n,fmt,ap);
    va_end(ap);return rc;
}
ts_language_t ts_i18n_get_language(void){return zh;}
const char *ts_i18n_get_lang(ts_language_t lang,ts_string_id_t id) {
    assert(id==TS_STR_HELP_USE_CMD);
    return lang==TS_LANG_ZH_CN ? "输入 help" : "Use help";
}
#define pdMS_TO_TICKS(n) (n)
static void vTaskDelay(int n){assert(n==100);}
static void esp_restart(void){++restarts;}
static bool ts_maintenance_locked(void){return locked;}
int ts_console_read_secret(const char *prompt,char *buf,size_t limit,uint32_t ms){
    if(!uart)return ESP_ERR_INVALID_STATE;
    strcpy(buf,"fake-password");return ESP_OK;
}
size_t esp_console_split_argv(char *,char **,size_t);
static int run(const char *line,int (*fn)(int,char**)) {
    char buf[256],*args[16];
    assert(strlen(line)<sizeof(buf));strcpy(buf,line);output[0]=0;
    int count=esp_console_split_argv(buf,args,16);
    return fn(count,args);
}
static int ts_keystore_load_private_key(const char *id,char **key,size_t *size) {
    assert(!strcmp(id,"unit-key"));*key=strdup("fake-private-material");*size=strlen(*key);return ESP_OK;
}
static ts_ssh_config_t cfg;
esp_err_t ts_ssh_session_create(const ts_ssh_config_t *c,ts_ssh_session_t *ssh) {
    ++created;cfg=*c;*ssh=(void*)1;
    assert(cfg.timeout_ms==expected_timeout_ms);
    assert(!strcmp(cfg.host,"device")&&!strcmp(cfg.username,"user")&&cfg.port==port);
    return ESP_OK;
}
esp_err_t ts_ssh_connect(ts_ssh_session_t ssh) {
    ++connects;
    if (mode==0)assert(cfg.auth_method==TS_SSH_AUTH_PASSWORD&&!strcmp(cfg.auth.password,"fake-password"));
    if (mode==1)assert(cfg.auth_method==TS_SSH_AUTH_PUBLICKEY&&cfg.auth.key.private_key_len==21&&
        !strcmp((const char*)cfg.auth.key.private_key,"fake-private-material"));
    if (mode==2)assert(cfg.auth_method==TS_SSH_AUTH_PUBLICKEY&&!strcmp(cfg.auth.key.private_key_path,"/sd/key"));
    return ESP_OK;
}
esp_err_t ts_ssh_session_destroy(ts_ssh_session_t ssh){++destroyed;return ESP_OK;}
esp_err_t ts_ssh_exec(ts_ssh_session_t ssh,const char *cmd,ts_ssh_exec_result_t *out){
    assert(!strcmp(cmd,"test -d '/dir/a b'"));
    out->exit_code=directory?0:1;return ESP_OK;
}
void ts_ssh_exec_result_free(ts_ssh_exec_result_t *r){}
'''
# Compile the read-only printers and real dispatch table. No command executor is linked.
code += '''static ts_console_exec_context_t *current;
const ts_console_exec_context_t *ts_console_current_context(void){return current;}
const char *ts_i18n_get_language_name(ts_language_t lang){return lang == TS_LANG_EN ? "English" : "简体中文";}
esp_err_t ts_i18n_set_language(ts_language_t lang){zh = lang;return ESP_OK;}
int ts_console_error(const char *fmt,...){return 0;}
int ts_console_success(const char *fmt,...){return 0;}
const char *ts_i18n_get(ts_string_id_t id){assert(id==TS_STR_WELCOME);return "Welcome";}
'''
code += src[src.index('static ts_language_t help_language('):src.index('/* Keep the bilingual')]
keystore = Path('components/ts_security/include/ts_keystore.h').read_text()
code += re.search(r'^#define TS_KEYSTORE_MAX_KEYS .*$',keystore,re.M).group()+'\n'
for command_file in (console/'commands').glob('ts_cmd_*.c'):
    text = command_file.read_text()
    if command_file.name == 'ts_cmd_gpio.c':
        start = text.index('static const controllable_pin_t s_controllable_pins')
        code += text[text.rindex('typedef struct {',0,start):text.index('\n\n',text.index('#define NUM_CONTROLLABLE_PINS'))] + '\n'
    for printer in re.findall(r'^void (ts_cmd_\w+_print_help)\(',text,re.M):
        code += body(command_file,printer)
code += catalog
code += src[src.rindex('static struct {',0,src.index('} s_lang_args;')):src.index('static int cmd_lang(')]
code += body(builtin,'cmd_lang')
for name in ['ts_console_print_help','cmd_help','cmd_reboot','cmd_clear','cmd_echo']:
    code += body(builtin,name)
code += (console/'commands/ts_cmd_remote.h').read_text().replace('#pragma once','')
end = transfer.index('} transfer_auth_t;')+len('} transfer_auth_t;')
code += transfer[transfer.rindex('typedef struct {',0,end):end]+'\n'
for name in ['transfer_credentials','connect_ssh','single_file_paths','scp_file_target']:
    code += body(cli,name)
code += r'''
static esp_err_t ts_storage_check_write_path(const char *local,bool directory){
    ++checks;assert(!directory);return protected_path?ESP_ERR_NOT_ALLOWED:ESP_OK;
}
esp_err_t ts_ssh_disconnect(ts_ssh_session_t s){return ESP_OK;}
esp_err_t ts_scp_send(ts_ssh_session_t s,const char *local,const char *remote,int perms,
                      ts_scp_progress_cb_t cb,void *arg){
    assert(!strcmp(local,"/sd/a")&&!strcmp(remote,"/dir/a b")&&perms==0644);++uploads;return ESP_OK;
}
esp_err_t ts_scp_recv(ts_ssh_session_t s,const char *remote,const char *local,
                      ts_scp_progress_cb_t cb,void *arg){
    assert(!strcmp(local,"/sd/a")&&!strcmp(remote,"/dir/a b"));++downloads;return ESP_OK;
}
esp_err_t ts_sftp_open(ts_ssh_session_t s,ts_sftp_session_t *out){*out=(void*)2;return ESP_OK;}
esp_err_t ts_sftp_close(ts_sftp_session_t s){return ESP_OK;}
esp_err_t ts_sftp_get(ts_sftp_session_t ftp,const char *r,const char *l,ts_sftp_progress_cb_t cb,void *a){
    assert(!strcmp(l,"/sd/a")&&!strcmp(r,"/f"));++downloads;return ESP_OK;
}
esp_err_t ts_sftp_put(ts_sftp_session_t ftp,const char *l,const char *r,ts_sftp_progress_cb_t cb,void *a){
    assert(!strcmp(l,"/sd/a")&&!strcmp(r,"/f"));++uploads;return ESP_OK;
}
void ts_api_result_init(ts_api_result_t *r){memset(r,0,sizeof(*r));}
void ts_api_result_free(ts_api_result_t *r){cJSON_Delete(r->data);}
esp_err_t ts_api_call(const char *name,const cJSON *p,ts_api_result_t *r){
    assert(expected&&!strcmp(name,expected));++metadata;
    assert(cJSON_GetNumberValue(cJSON_GetObjectItem(p,"timeout"))==25);
    const char *field=mode==0?"password":mode==1?"keyid":"keypath";
    const char *value=mode==0?"fake-password":mode==1?"unit-key":"/sd/key";
    assert(!strcmp(cJSON_GetStringValue(cJSON_GetObjectItem(p,field)),value));
    assert(cJSON_HasObjectItem(p,"password")==(!mode));
    r->data=cJSON_CreateObject();r->code=TS_API_OK;return ESP_OK;
}
typedef struct {uint64_t last_update_time,last_transferred;bool verbose;} progress_ctx_t;
static void progress_callback(uint64_t n,uint64_t total,void *arg){}
'''
start=transfer.index('static struct {')
code+=transfer[start:transfer.index('} s_sftp_args;',start)+len('} s_sftp_args;')]+'\n'
for name in ['do_sftp_ls_auth','do_sftp_ls','do_file_get','do_file_put','do_sftp_rm','do_sftp_mkdir',
             'do_sftp_stat','transfer_free_password','transfer_read_password','sftp_run','sftp_cmd_handler','ts_cmd_sftp_register']:
    code+=body(cli,name)
code += body(cli,'scp_cmd_handler')
key = console / 'commands/ts_cmd_key.c'
keytext = key.read_text()
code += keytext[keytext.index('static struct {'):keytext.index('} s_key_args;')+len('} s_key_args;')]+'\n'
code += r"""
#define do_key_list(...) (abort(),1)
#define do_key_info(...) (abort(),1)
#define do_key_import(...) (abort(),1)
#define do_key_generate(...) (abort(),1)
#define do_key_delete(...) (abort(),1)
#define do_key_export_private(...) (abort(),1)
#define do_key_export(...) (abort(),1)
static int space_calls;
static int do_storage_space(bool json){assert(!json);++space_calls;return 0;}
"""
for name in ['key_cmd_handler','ts_cmd_key_register']:
    code += body(key,name)
code += body(console / 'commands/ts_cmd_storage.c','cmd_df')
code += r'''
int main(void){
    ts_console_exec_context_t web={.remote=true};
    s_lang_args.lang=arg_str0(NULL,NULL,"<language>",NULL);
    s_lang_args.list=arg_lit0("l","list",NULL);
    s_lang_args.end=arg_end(2);
    locked=true;
    for(zh=0;zh<=1;++zh) {
        current=NULL;
        assert(!run("help",cmd_help));
        int lines=0,groups=0;
        for(char *line=strtok(output,"\n");line;line=strtok(NULL,"\n")){
            if(*line=='[')++groups;
            if(!strncmp(line,"  ",2))++lines;
        }
        assert(lines==50 && groups==4);
        current=&web;
        web.lang=TS_CONSOLE_LANG_DEFAULT;
        assert(!run("help reboot",cmd_help) && strstr(output,zh?"重启":"Restart"));
        web.lang=zh ? TS_CONSOLE_LANG_EN : TS_CONSOLE_LANG_ZH_CN;
        assert(!run("help",cmd_help) && strstr(output,zh?"Remote access":"远程与传输"));
        assert(!run("lang",cmd_lang));
        assert(strstr(output,zh?"WebUI language: English":"当前网页语言: 简体中文"));
        assert(strstr(output,zh?"Device default: 简体中文":"设备默认语言: English"));
        for(size_t i=0;i<sizeof(console_help)/sizeof(console_help[0]);++i) {
            const char *name=console_help[i].name;
            if (!name) continue;
            char line[64];snprintf(line,sizeof(line),"help %s",name);
            assert(!run(line,cmd_help) && strstr(output,zh?"Usage":"用法") && strstr(output,name));
            const char *details=strchr(output,'\n');
            assert(details && details[1] && strlen(output)<sizeof(output)-1);
            assert(!strstr(output,"\033[2J"));
        }
        assert(!run("help voltprot",cmd_help) && strstr(output,"--recovery") && strstr(output,"--hold"));
        assert(!run("clear --help",cmd_clear) && !strstr(output,"\033[2J"));
        assert(!run("reboot --help",cmd_reboot) && strstr(output,zh?"Restart":"重启"));
        assert(run("reboot -h",cmd_reboot) && run("reboot --help now",cmd_reboot));
        assert(!run("echo --help",cmd_echo) && !strcmp(output,"--help\n"));
        assert(run("help bad-name",cmd_help)==1 && run("help ssh --test",cmd_help)==1);
        assert(!restarts && !connects && !space_calls);
    }
    web.lang=TS_CONSOLE_LANG_ZH_CN;
    assert(!run("lang en",cmd_lang) && zh==0 && strstr(output,"设备默认语言: English"));
    assert(!run("help",cmd_help) && strstr(output,"远程与传输"));
    current=NULL;locked=false;
    assert(!run("lang",cmd_lang) && strstr(output,"Current language: English") && !strstr(output,"WebUI"));
    arg_freetable((void**)&s_lang_args,sizeof(s_lang_args)/sizeof(void*));
    assert(!run("reboot",cmd_reboot) && restarts==1);
    puts("PASS 50 registered commands, 4 groups, bilingual details, default fallback and safe help");
    assert(!run("df",cmd_df)&&!run("df -h",cmd_df)&&space_calls==2);
    assert(run("df -x",cmd_df)==1&&space_calls==2);
    mode=1;port=2222;
    assert(!run("scp -P 2222 -i unit-key /sd/a \"user@device:/dir/a b\"",scp_cmd_handler));
    mode=2;port=22;
    assert(!run("scp -i /sd/key -v \"user@device:/dir/a b\" /sd/a",scp_cmd_handler));
    mode=0;
    assert(!run("scp --password fake-password /sd/a \"user@device:/dir/a b\"",scp_cmd_handler));
    assert(run("scp /sd/a \"user@device:/dir/a b\"",scp_cmd_handler)==1);
    uart=true;
    assert(!run("scp /sd/a \"user@device:/dir/a b\"",scp_cmd_handler));
    directory=true;
    assert(run("scp /sd/a \"user@device:/dir/a b\"",scp_cmd_handler)==1 && strstr(output,"directory"));
    assert(run("scp \"user@device:/dir/a b\" /sd/a",scp_cmd_handler)==1);
    assert(run("scp -r /sd/a user@device:f",scp_cmd_handler)==1);
    assert(run("scp . user@device:f",scp_cmd_handler)==1);
    assert(run("scp user@device:f .",scp_cmd_handler)==1);
    assert(run("scp a user@device:x/",scp_cmd_handler)==1);
    assert(run("scp user@device:a user@device:b",scp_cmd_handler)==1);
    assert(run("scp a b",scp_cmd_handler)==1);
    assert(run("scp -P 65536 a user@device:b",scp_cmd_handler)==1);
    locked=true;assert(run("scp /sd/a \"user@device:/dir/a b\"",scp_cmd_handler)==1);
    assert(uploads==3 && downloads==1 && connects==6 && created==destroyed);
    locked=false;protected_path=true;
    int before=checks;
    assert(run("scp \"user@device:/dir/a b\" /sd/a",scp_cmd_handler)==1);
    assert(checks==before+1&&connects==6);
    protected_path=false;
    assert(ts_cmd_sftp_register()==ESP_OK && sftp_handler);
    assert(ts_cmd_key_register()==ESP_OK && key_handler);
    locked=true;
    assert(!run("key --help",key_handler)&&strstr(output,"Key Management"));
    assert(!run("key -h",key_handler)&&strstr(output,"Key Management"));
    assert(run("key -h --generate",key_handler)==1&&strstr(output,"Maintenance locked"));
    assert(run("key --delete --help",key_handler)==1&&strstr(output,"Maintenance locked"));
    assert(run("key",key_handler)==1&&strstr(output,"Maintenance locked"));
    assert(!run("sftp --help",sftp_handler)&&strstr(output,"--get"));
    assert(!run("sftp -h",sftp_handler)&&strstr(output,"--get"));
    assert(run("sftp --help --put",sftp_handler)==1&&strstr(output,"Maintenance locked"));
    assert(run("sftp --get -h",sftp_handler)==1&&strstr(output,"Maintenance locked"));
    assert(run("sftp --help=x",sftp_handler)==1&&strstr(output,"Maintenance locked"));
    locked=false;
    arg_freetable((void**)&s_key_args,sizeof(s_key_args)/sizeof(void*));
    puts("PASS key/sftp: locked help only, mixed input blocked, messages use console output");
    mode=1;
    assert(run("sftp --host device --user user",sftp_handler)==1 && strstr(output,"Specify --ls"));
    const char *bad_timeout[]={"0","-1","1.5","4294968","999999999999999999999"};
    for(size_t i=0;i<sizeof(bad_timeout)/sizeof(*bad_timeout);i++){
        char line[160];
        snprintf(line,sizeof(line),"sftp --ls --host device --user user --keyid unit-key --timeout %s",bad_timeout[i]);
        assert(run(line,sftp_handler)==1);
    }
    assert(!metadata);
    expected_timeout_ms=25000;
    assert(!run("sftp --get --host device --user user --keyid unit-key --remote /f --local /sd/a --timeout 25",sftp_handler));
    expected_timeout_ms=10000;
    mode=2;
    assert(!run("sftp --put --host device --user user --key /sd/key --remote /f --local /sd/a",sftp_handler));
    assert(downloads==2&&uploads==4&&created==destroyed);
    const char *actions[]={"sftp.ls","sftp.stat","sftp.rm","sftp.mkdir"};
    const char *credentials[]={"--password fake-password","-i unit-key","-i /sd/key"};
    for(unsigned i=0;i<4;i++) for(mode=0;mode<3;++mode){
        char cmd[200];expected=actions[i];
        snprintf(cmd,sizeof(cmd),"sftp --%s --host device --user user %s --remote /f --timeout 25",expected+5,credentials[mode]);
        assert(!run(cmd,sftp_handler));
    }
    assert(metadata==12);
    arg_freetable((void**)&s_sftp_args,sizeof(s_sftp_args)/sizeof(void*));
    puts("PASS real SFTP command table: all six operations, protected download and API credential fields");
    puts("PASS real SDK argv: SCP upload/download, key ID/path/password/UART, lock, directory and invalid endpoints");
}
'''
security=Path('components/ts_security')
argtable=IDF/'components/console/argtable3'
run_native(code,[*sorted(argtable.glob('*.c')),IDF/'components/console/split_argv.c',IDF/'components/json/cJSON/cJSON.c',
                 security/'src/ts_ssh_probe.c'],extra_include_dirs=[security/'include',console/'commands'],
           extra_headers={'esp_console.h':'typedef int (*esp_console_cmd_func_t)(int,char **);',
                          'argtable3/argtable3.h':(argtable/'argtable3.h').read_text()})
