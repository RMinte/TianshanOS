// The fixture accepts only public hardware identifiers in NVS.
typedef int nvs_handle_t;
typedef int esp_err_t;
enum { ESP_OK, ESP_ERR_NVS_NOT_FOUND, NVS_READWRITE, TS_SSH_HOST_AUTH_KEY };
static int writes,locks,enables;
static bool encrypted[2],paired=true;
static const char *hardware[]={"A","B"};
static char saved[2][128];
static int index_for(const char *id){return strcmp(id,"jetson")!=0;}
static int nvs_open(const char *ns,int mode,int *h){assert(!strcmp(ns,"vault_ack"));*h=1;return 0;}
static void nvs_close(int h){}
static int nvs_get_str(int h,const char *id,char *value,size_t *size){
    const char *s=saved[index_for(id)];if(!*s)return ESP_ERR_NVS_NOT_FOUND;
    assert(strlen(s)<*size);strcpy(value,s);return 0;
}
static int nvs_set_str(int h,const char *id,const char *value){
    int i=index_for(id);assert(!strcmp(value,hardware[i]));writes++;strcpy(saved[i],value);return 0;
}
static int nvs_erase_key(int h,const char *id){saved[index_for(id)][0]=0;return 0;}
static int nvs_commit(int h){return 0;}
static const char *ts_web_lock_for_delivery(void){locks++;return NULL;}
typedef struct {bool enabled;int auth_type;char keyid[8];} ts_ssh_host_config_t;
static int ts_ssh_hosts_config_find(const char *ip,int port,void *user,ts_ssh_host_config_t *config){
    config->enabled=paired;config->auth_type=TS_SSH_HOST_AUTH_KEY;strcpy(config->keyid,"key");return 0;
}
static bool ts_keystore_key_exists(const char *id){return paired;}
static char *call_agent(vault_job_t *j,const host_t *host,operation_t op){
    int i=host-hosts;assert(op!=V_ACK);
    if(op==V_STATUS) snprintf(j->response,sizeof(j->response),
        "{\"ready\":true,\"service_version\":\"1\",\"hardware_id\":\"%s\",\"tpm_or_hw_available\":true,\"encrypted\":%s,\"ssh_restricted\":false,\"mount_state\":\"ok\",\"vault_size_gb\":50}",
        hardware[i],encrypted[i]?"true":"false");
    if(op==V_ENABLE){enables++;encrypted[i]=true;strcpy(j->response,"{\"recovery_key\":\"TEST-ONLY-NOT-A-KEY\"}");}
    if(op==V_LOCKDOWN)strcpy(j->response,"{\"ssh_restricted\":true}");
    return j->response;
}
