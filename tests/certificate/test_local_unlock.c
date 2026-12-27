#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <stdint.h>
#include "mbedtls/platform_util.h"
#include "psa/crypto.h"
#include "mbedtls/constant_time.h"
#include "factory_verifier.h"
#define ESP_OK 0
#define TS_PERM_ROOT 4
#define TS_PERM_NONE 0
#define ts_console_printf(...) ((void)0)
#define ts_console_error(...) ((void)0)
#define pdMS_TO_TICKS(n) (n)
typedef int ts_perm_level_t;
static bool busy,locked=true;
static int calls,reads;
static int64_t now;
static const char *input;
static int64_t esp_timer_get_time(void){return now;}
static void vTaskDelay(int ms){now+=ms*1000;}
static bool ts_web_job_busy(void){return busy;}
static int ts_maintenance_set(bool value){locked=value;return ESP_OK;}
static bool ts_console_local_secret(char *out,size_t n){
    if(!input)return false;
    reads++;
    return snprintf(out,n,"%s",input)>0;
}
static int ts_auth_verify_password(const char *user,const char *pwd,int *level){
    calls++;
    assert(!strcmp(user,"root"));
    if(strcmp(pwd,"local"))return 1;
    *level=TS_PERM_ROOT;return 0;
}
#include "unlock.inc"
int main(void){ assert(psa_crypto_init() == PSA_SUCCESS);
    assert(unlock_local()!=0 && !calls && !reads && locked);
    input="local";busy=true;
    assert(unlock_local()!=0 && !reads && locked);
    busy=false;
    for(int i=0;i<5;i++){input="bad";assert(unlock_local()!=0 && locked);}
    assert(now>=5000000);
    input="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    assert(unlock_local()!=0 && reads==5 && locked);
    now+=300000000;
    assert(!unlock_local() && !locked && calls==5);
    locked=true;input="local";assert(!unlock_local() && !locked && calls==6);
    puts("PASS local maintenance prompt, failed attempts, timeout, verifier and local root");
}
