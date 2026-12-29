"""Actual LED composition/driver, explicit controls and NVS round trips; local HAL only."""
from pathlib import Path
import re
import os
from zipfile import ZipFile
from test_console_lifecycle import CJSON, RTOS, IDF, body, run_native

LED = Path('components/ts_led/src')
CLI = 'components/ts_console/commands/ts_cmd_led.c'
API = 'components/ts_api/src/ts_api_led.c'
_original_body = body
def body(path, name):
    if str(path) == CLI and os.environ.get('LED_PRIVACY_SOURCE_PACKAGE'):
        with ZipFile(os.environ['LED_PRIVACY_SOURCE_PACKAGE']) as package:
            text = package.read('current-source/'+CLI).decode() if 'current-source/'+CLI in package.namelist() else None
        if text is None:
            import subprocess
            text = subprocess.check_output(['git','show','35e081ac8:'+CLI],cwd=os.environ['SOURCE_REPOSITORY'],text=True)
        match = re.search(r'^(?:static )?[\w *]+\b'+name+r'\([^;]*?\)\s*\{',text,re.M)
        assert match,name
        return text[match.start():text.index('\n}',match.end())+2]+'\n'
    return _original_body(path,name)



def whole(path):
    source = Path(path).read_text()
    source = re.sub(r'^#include[^\n]*\n|^#define TAG[^\n]*\n|^static const char \*TAG[^\n]*\n', '', source, flags=re.M)
    return '\n#undef TAG\n#define TAG "fixture"\n' + source


code = '#define _DEFAULT_SOURCE\n' + RTOS + r'''
#define TAG "fixture"
#undef TS_LOGI
#undef TS_LOGD
#undef TS_LOGW
#undef TS_LOGE
static atomic_uint rounds;
static bool private_log_capture;
static char private_log[32768];static size_t private_log_used;static unsigned private_failures;
static void private_emit(const char *tag,const char *format,...){
 (void)tag;if(!private_log_capture)return;va_list a;va_start(a,format);int n=vsnprintf(private_log+private_log_used,sizeof(private_log)-private_log_used,format,a);va_end(a);assert(n>=0&&(size_t)n<sizeof(private_log)-private_log_used);private_log_used+=n;
}
#define TS_LOGI private_emit
#define TS_LOGD private_emit
#define TS_LOGW private_emit
#define TS_LOGE private_emit
static void private_check(bool ok,const char *label){if(!ok){++private_failures;fprintf(stderr,"FAIL LED diagnostic %s\n",label);}}
static void private_absent(const char *secret){
 private_check(!strstr(private_log,secret),"raw content absent");char hex[2048];size_t n=0;for(size_t i=0;i<strlen(secret);i++)n+=snprintf(hex+n,sizeof(hex)-n,"%02X ",(unsigned char)secret[i]);private_check(!strstr(private_log,hex),"hex content absent");
}
#include <math.h>
#include <ctype.h>
#include <strings.h>
#include <sys/stat.h>
#include "esp_attr.h"
#include "ts_led_private.h"
#include "ts_led_preset.h"
#include "ts_led_image.h"
#include "ts_led_qrcode.h"
#include "ts_led_color_correction.h"
#include "ts_api.h"
#include "ts_led_font.h"
#include "ts_vfs_role.h"

#include "ts_led_text.h"
#include "ts_automation_types.h"
#include "qrcodegen.h"
#define TS_LOGV(...) ((void)0)
#define MALLOC_CAP_DMA 4
#define portTICK_PERIOD_MS 1
#define CONFIG_TS_LED_TASK_PRIORITY 5
#define CONFIG_TS_STORAGE_SD_MOUNT_POINT "/sdcard"
#define TS_MALLOC_PSRAM malloc
#define TS_CALLOC_PSRAM calloc
#define LED_NVS_NAMESPACE "led_boot"
typedef struct {ts_led_rgb_t pixels[1024];unsigned frames,lit_frames;} fake_strip;
static int led_strip_set_pixel(void *p,unsigned i,unsigned r,unsigned g,unsigned b) {assert(i<1024);((fake_strip*)p)->pixels[i]=(ts_led_rgb_t){r,g,b};return ESP_OK;}
static int led_strip_refresh(void *p) {fake_strip *s=p;++s->frames;for(int i=0;i<1024;i++)if(s->pixels[i].r||s->pixels[i].g||s->pixels[i].b){++s->lit_frames;break;}return ESP_OK;}
esp_err_t ts_led_driver_init(ts_led_device_impl_t *dev) {dev->strip_handle=calloc(1,sizeof(fake_strip));return dev->strip_handle?ESP_OK:ESP_ERR_NO_MEM;}
static void led_strip_del(led_strip_handle_t strip) {free(strip);}
/* A queued transaction retains the pointer until get_result. Any early rewrite fails. */
#define SPI2_HOST 2
#define SPI_DMA_CH_AUTO 3
#define MALLOC_CAP_INTERNAL 8
typedef void *spi_device_handle_t;
typedef struct {size_t length;const void *tx_buffer;} spi_transaction_t;
typedef struct {int mosi_io_num,miso_io_num,sclk_io_num,quadwp_io_num,quadhd_io_num,max_transfer_sz;} spi_bus_config_t;
typedef struct {int clock_speed_hz,spics_io_num,queue_size;} spi_device_interface_config_t;
static uint8_t wire_copy[12448];
static spi_transaction_t *in_flight;
static bool bus_live,spi_fail;
static int spi_khz=3200;
static int spi_bus_initialize(int host,spi_bus_config_t *cfg,int dma) {
    assert(host==2 && dma==SPI_DMA_CH_AUTO && cfg->mosi_io_num==9 && cfg->max_transfer_sz==sizeof(wire_copy));
    assert(!bus_live);bus_live=true;return ESP_OK;
}
static int spi_bus_add_device(int host,spi_device_interface_config_t *cfg,void **out) {
    assert(bus_live && cfg->clock_speed_hz==3200000 && cfg->queue_size==1);*out=wire_copy;return ESP_OK;
}
static int spi_device_get_actual_freq(void *handle,int *out) {*out=spi_khz;return ESP_OK;}
static int spi_device_queue_trans(void *handle,spi_transaction_t *tx,unsigned wait) {
    assert(!in_flight&&tx->length==sizeof(wire_copy)*8&&!((uintptr_t)tx->tx_buffer%4));
    if(spi_fail)return ESP_FAIL;
    in_flight=tx;memcpy(wire_copy,tx->tx_buffer,sizeof(wire_copy));return ESP_OK;
}
static int spi_device_get_trans_result(void *handle,spi_transaction_t **out,unsigned wait) {
    assert(in_flight && !memcmp(wire_copy,in_flight->tx_buffer,sizeof(wire_copy)));
    *out=in_flight;in_flight=NULL;return ESP_OK;
}
static int spi_bus_remove_device(void *handle) {assert(!in_flight);return ESP_OK;}
static int spi_bus_free(int host) {assert(!in_flight && bus_live);bus_live=false;return ESP_OK;}
static int xTaskCreateWithCaps(void (*fn)(void *),const char *name,unsigned stack,void *arg,unsigned priority,TaskHandle_t *task,unsigned caps) {(void)caps;return xTaskCreate(fn,name,stack,arg,priority,task);}
static void vTaskDeleteWithCaps(TaskHandle_t task) {vTaskDelete(task);}
static uint32_t esp_log_timestamp(void) {return esp_timer_get_time()/1000;}
static unsigned hardware_reads;
static uint32_t esp_random(void) {++hardware_reads;return 12345;}
static ts_led_cc_config_t g_config;
static bool g_initialized=true;
static ts_led_cc_change_callback_t g_change_callback;
static uint16_t g_curve[3][256];
static bool g_live_enabled;
static unsigned g_live_saturation;
static pthread_mutex_t g_curve_lock=PTHREAD_MUTEX_INITIALIZER;
esp_err_t ts_led_cc_init(void) {return ESP_OK;}
typedef int nvs_handle_t;
#define NVS_READONLY 0
#define NVS_READWRITE 1
static struct {char key[16];uint8_t value[512];size_t size;} nvs_values[64];
static int nvs_find(const char *key) {for(int i=0;i<64;i++)if(!strcmp(nvs_values[i].key,key))return i;return -1;}
static int nvs_put(const char *key,const void *value,size_t n) {assert(strlen(key)<16&&n<=512);int i=nvs_find(key);if(i<0)for(i=0;i<64&&nvs_values[i].key[0];i++);assert(i<64);strcpy(nvs_values[i].key,key);memcpy(nvs_values[i].value,value,n);nvs_values[i].size=n;return ESP_OK;}
static int nvs_get(const char *key,void *value,size_t *n) {int i=nvs_find(key);if(i<0)return ESP_ERR_NVS_NOT_FOUND;size_t size=nvs_values[i].size;if(value){assert(*n>=size);memcpy(value,nvs_values[i].value,size);}*n=size;return ESP_OK;}
static int nvs_open(const char *name,int mode,nvs_handle_t *out) {assert(!strcmp(name,"led_boot"));(void)mode;*out=1;return ESP_OK;}
static void nvs_close(nvs_handle_t h) {(void)h;}
static int nvs_commit(nvs_handle_t h) {(void)h;return ESP_OK;}
static int nvs_erase_key(nvs_handle_t h,const char *key) {(void)h;int i=nvs_find(key);if(i>=0)memset(&nvs_values[i],0,sizeof(nvs_values[i]));return ESP_OK;}
static int nvs_set_blob(nvs_handle_t h,const char *key,const void *value,size_t n) {(void)h;return nvs_put(key,value,n);}
static int nvs_get_blob(nvs_handle_t h,const char *key,void *value,size_t *n) {(void)h;return nvs_get(key,value,n);}
static int nvs_set_str(nvs_handle_t h,const char *key,const char *value) {return nvs_set_blob(h,key,value,strlen(value)+1);}
static int nvs_get_str(nvs_handle_t h,const char *key,char *value,size_t *n) {return nvs_get_blob(h,key,value,n);}
static int nvs_set_u8(nvs_handle_t h,const char *key,uint8_t value) {return nvs_set_blob(h,key,&value,sizeof(value));}
static int nvs_get_u8(nvs_handle_t h,const char *key,uint8_t *value) {size_t n=sizeof(*value);return nvs_get_blob(h,key,value,&n);}
static int nvs_set_u32(nvs_handle_t h,const char *key,uint32_t value) {return nvs_set_blob(h,key,&value,sizeof(value));}
static int nvs_get_u32(nvs_handle_t h,const char *key,uint32_t *value) {size_t n=sizeof(*value);return nvs_get_blob(h,key,value,&n);}
static FILE *media_open(const char *path,const char *mode) {return fopen(!strncmp(path,"/sdcard/",8)?path+8:path,mode);}
#define fopen media_open
'''
for name in ['clamp_float','validate_config','publish_config','ts_led_cc_rgb_to_hsl','hue_to_rgb','ts_led_cc_hsl_to_rgb',
             'ts_led_cc_get_default_config','ts_led_cc_get_config','ts_led_cc_is_enabled','ts_led_cc_preview',
             'adjust_saturation','scaled_code','ts_led_cc_render','ts_led_cc_apply_pixel','ts_led_cc_apply_array','ts_led_cc_register_change_callback']:
    code += body(LED / 'ts_led_color_correction.c', name)
driver = (LED / 'ts_led_driver.c').read_text()
code += driver[driver.index('enum { PT18_PIXELS'):driver.index('esp_err_t ts_led_driver_init(')]
code += driver[driver.index('static inline uint8_t scale_channel'):driver.index('void ts_led_driver_deinit(')]
code += body(LED / 'ts_led_driver.c', 'ts_led_driver_deinit')
for name in ['ts_led.c','ts_led_layer.c','ts_led_color.c','ts_led_effect.c']:
    code += whole(LED / name).replace('vTaskDelayUntil(&wake, interval);', '++rounds; vTaskDelayUntil(&wake, interval);')
# Retain the real image representation, BMP/GIF decoder and render ownership.
# JPEG/PNG are unused format boundaries in this normal-content fixture.
image = (LED / 'ts_led_image.c').read_text()
code += image[image.index('struct ts_led_image {'):image.index('/* Forward declarations */')]
code += '\n'.join(line for line in image.splitlines() if line.startswith('#define GIF_') or line.startswith('#define TS_LED_IMAGE_')) + '\n'
for name in ['read_le16','read_le32','gif_skip_sub_blocks']:
    code += body(LED / 'ts_led_image.c',name)
code += image[image.index('typedef struct {',image.index('static esp_err_t load_jpg')):image.index('static int lzw_decode')]
code += r'''
static void gif_animation_effect(ts_led_layer_t,uint32_t,void *);
static ssize_t ts_storage_size(const char *path) {FILE *f=fopen(path,"rb");if(!f)return -1;fseek(f,0,SEEK_END);long n=ftell(f);fclose(f);return n;}
static ssize_t ts_storage_read_file(const char *path,void *out,size_t n) {FILE *f=fopen(path,"rb");if(!f)return -1;size_t got=fread(out,1,n,f);fclose(f);return got;}
static esp_err_t load_png(const uint8_t *d,size_t n,ts_led_image_t *o) {(void)d;(void)n;(void)o;return ESP_ERR_NOT_SUPPORTED;}
static esp_err_t load_jpg(const uint8_t *d,size_t n,ts_led_image_t *o) {(void)d;(void)n;(void)o;return ESP_ERR_NOT_SUPPORTED;}
'''
for name in ['detect_format','load_bmp','lzw_decode','get_scaled_pixel_area', 'load_gif','load_file','ts_led_image_load','ts_led_image_load_mem','ts_led_image_create','ts_led_image_free','ts_led_image_get_info','ts_led_image_get_pixel','get_content_bounds','get_scaled_pixel_bilinear','ts_led_image_display','ts_led_image_display_frame','gif_animation_effect','ts_led_image_animate_start','ts_led_image_play_file','ts_led_image_play_reserved','ts_led_image_release_animation','ts_led_image_animate_stop','ts_led_image_is_playing']:
    code += body(LED / 'ts_led_image.c',name)
code += whole(LED / 'ts_led_font.c')
code += whole(LED / 'ts_led_text.c')
code += whole(LED / 'ts_led_animation.c')
code += whole(LED / 'ts_led_qrcode.c')
preset = whole(LED / 'ts_led_preset.c')
# Hardware pin assignment and status events do not participate in boot content.
code += preset[preset.index('static ts_led_device_t s_touch'):preset.index('/* Status indicator colors */')].replace('ts_pin_manager_get_gpio(TS_PIN_FUNC_LED_MATRIX)','9')
code += preset[preset.index('/* 当前运行的动画'):]
code += r'''
static const char *private_raw_command;
static const char *ts_console_get_raw_cmdline(void) {return private_raw_command;}
static int ts_console_error(const char *format,...) {(void)format;return 0;}
static int ts_console_printf(const char *format,...) {(void)format;return 0;}
static int ts_console_success(const char *format,...) {(void)format;return 0;}
void ts_api_result_error(ts_api_result_t *r,ts_api_result_code_t code,const char *message) {r->code=code;r->message=(char*)message;}
void ts_api_result_ok(ts_api_result_t *r,cJSON *data) {r->code=TS_API_OK;r->data=data;}
'''
# Replay only the actual diagnostic prelude of cmd_led; full argtable dispatch
# is not exercised here. The normal draw/text/file business path below is real.
cmd = body(CLI,'cmd_led')
start = cmd.index('    const char *cmdline = ts_console_get_raw_cmdline();')
stop = cmd.index('    if (nerrors != 0 && cmdline)',start)
code += '\nstatic void private_command_diagnostic(int nerrors){\n'+cmd[start:stop]+'\n}\n'
for name in ['resolve_device_name','do_led_on','do_led_off','do_led_effect','do_led_test','do_led_image','do_led_qrcode','parse_text_align','extract_param_from_cmdline','extract_text_from_cmdline','parse_escape_sequences','build_font_path','do_led_draw_text','do_led_clear']:
    code += body(CLI,name)
for name in ['layout_to_str','api_led_list','parse_color_param','api_led_set','api_led_fill','api_led_clear','api_led_effect_start','api_led_qrcode','api_led_save']:
    code += body(API,name)
action_header = Path('components/ts_automation/include/ts_action_manager.h').read_text()
code += action_header[action_header.index('typedef enum {'):action_header.index('} ts_action_status_t;')+len('} ts_action_status_t;')]
result_start = action_header.index('typedef struct {',action_header.index('@brief Action execution result'))
code += action_header[result_start:action_header.index('} ts_action_result_t;',result_start)+len('} ts_action_result_t;')]
code += r'''
static struct {SemaphoreHandle_t stats_mutex;struct {unsigned led_actions;} stats;} action_context,*s_ctx=&action_context;
static int ts_action_expand_variables(const char *in,char *out,size_t n) {assert(strlen(in)<n);strcpy(out,in);return strlen(out);}
static bool ts_action_filter_api_params(const ts_auto_filter_params_t *p,cJSON *out) {(void)p;(void)out;assert(false);return false;}
esp_err_t ts_api_call(const char *method,const cJSON *params,ts_api_result_t *result) {(void)method;(void)params;(void)result;assert(false);return ESP_FAIL;}
void ts_api_result_free(ts_api_result_t *result) {cJSON_Delete(result->data);}
size_t esp_console_split_argv(char *,char **,size_t);
static bool b09_cli_cases;
static const char *cli_parameter(char **argv,size_t argc,const char *name) {for(size_t i=0;i+1<argc;i++)if(!strcmp(argv[i],name))return argv[i+1];return NULL;}
int ts_console_exec(const char *command,int *exit_code) {
    if(!b09_cli_cases) {
        (void)exit_code;assert(strstr(command,"led --qrcode --device matrix --text \"B07\""));return do_led_qrcode("matrix","B07",NULL,NULL,NULL);
    }
    char split[512];assert(strlen(command)<sizeof(split));strcpy(split,command);char *argv[32];size_t argc=esp_console_split_argv(split,argv,32);
    const char *text=cli_parameter(argv,argc,"--text"),*color=cli_parameter(argv,argc,"--color"),*device=cli_parameter(argv,argc,"--device");assert(text&&device&&!strcmp(device,"matrix"));
    if(argc>1&&!strcmp(argv[1],"--qrcode"))return do_led_qrcode(device,text,cli_parameter(argv,argc,"--ecc"),color,cli_parameter(argv,argc,"--bg"));
    assert(argc>1&&!strcmp(argv[1],"--draw-text"));const char *x=cli_parameter(argv,argc,"--x"),*y=cli_parameter(argv,argc,"--y"),*speed=cli_parameter(argv,argc,"--speed");bool loop=false;for(size_t i=0;i<argc;i++)if(!strcmp(argv[i],"--loop"))loop=true;
    return do_led_draw_text(device,text,cli_parameter(argv,argc,"--font"),color,cli_parameter(argv,argc,"--align"),NULL,cli_parameter(argv,argc,"--scroll"),x?atoi(x):0,y?atoi(y):0,false,loop,speed?atoi(speed):30);
}
'''
for name in ['action_resolve_led_device_name','require_action_resource','append_led_cli_argument','ts_action_exec_led']:
    code += body('components/ts_automation/src/ts_action_manager.c',name)
code += r'''
static void frames(ts_led_device_t device,unsigned count,bool black) {
    ts_led_device_impl_t *dev=device;fake_strip *strip=dev->strip_handle;
    ts_led_lock(dev);
    unsigned start=rounds, sent=strip->frames, lit=strip->lit_frames;
    ts_led_unlock(dev);
    WAIT_UNTIL(rounds >= start + count);
    ts_led_lock(dev);
    if (black) assert(strip->lit_frames == lit);
    if (!dev->enabled) assert(strip->frames == sent);
    ts_led_unlock(dev);
}
static void stop_render(void) {s_led.render_running=false;join_tasks();}
static void start_render(void) {s_led.render_running=true;assert(xTaskCreate(render_task,"render",4096,NULL,1,&s_led.render_task)==pdPASS);}
static void teardown(void) {
    assert(ts_led_text_overlay_stop("matrix")==ESP_OK);stop_render();for(int i=0;i<CONFIG_TS_LED_MAX_DEVICES;i++){ts_led_device_impl_t *dev=&s_led.devices[i];if(!dev->used)continue;while(dev->layer_count){int j=dev->layer_count-1;ts_led_animation_stop(dev->layers[j]);assert(ts_led_layer_destroy(dev->layers[j])==ESP_OK);}assert(ts_led_device_destroy(dev)==ESP_OK);}
    vSemaphoreDelete(s_led.mutex);memset(&s_led,0,sizeof(s_led));memset(s_overlays,0,sizeof(s_overlays));s_touch=s_board=s_matrix=NULL;s_status_layer=NULL;
    memset(s_current_animation,0,sizeof(s_current_animation));memset(s_current_filter,0,sizeof(s_current_filter));memset(s_current_speed,0,sizeof(s_current_speed));memset(s_current_color,0,sizeof(s_current_color));memset(s_current_color_valid,0,sizeof(s_current_color_valid));memset(s_current_image_path,0,sizeof(s_current_image_path));memset(s_current_qrcode,0,sizeof(s_current_qrcode));memset(s_current_qrcode_bg,0,sizeof(s_current_qrcode_bg));memset(s_current_text,0,sizeof(s_current_text));memset(s_current_filter_config,0,sizeof(s_current_filter_config));memset(s_current_filter_speed,50,sizeof(s_current_filter_speed));
}
static void fresh(void) {assert(ts_led_init()==ESP_OK);assert(ts_led_preset_init_all()==ESP_OK);}
static void api(esp_err_t (*fn)(const cJSON*,ts_api_result_t*),const char *json) {cJSON *p=cJSON_Parse(json);assert(p);ts_api_result_t r={0};int ret=fn(p,&r);assert(ret==ESP_OK&&r.code==TS_API_OK);cJSON_Delete(r.data);cJSON_Delete(p);}
static void api_failure(esp_err_t (*fn)(const cJSON*,ts_api_result_t*),const char *json) {cJSON *p=cJSON_Parse(json);assert(p);ts_api_result_t r={0};assert(fn(p,&r)!=ESP_OK&&r.code!=TS_API_OK);cJSON_Delete(r.data);cJSON_Delete(p);}
static void assert_choice(const char *device,const char *animation,bool enabled) {ts_led_boot_config_t state;assert(ts_led_get_current_state(device,&state)==ESP_OK);assert(!strcmp(state.animation,animation)&&state.enabled==enabled);}
static const uint8_t gif_fixture[]={71,73,70,56,57,97,2,0,2,0,128,0,0,255,0,0,0,0,255,33,249,4,0,10,0,0,0,44,0,0,0,0,2,0,2,0,0,2,4,4,65,16,5,0,33,249,4,0,10,0,0,0,44,0,0,0,0,2,0,2,0,0,2,4,12,195,48,5,0,59};
static void make_font(void) {FILE *f=fopen("fonts/normal.fnt","wb");assert(f);ts_font_header_t h={.magic={'T','F','N','T'},.version=1,.width=3,.height=5,.glyph_count=1,.index_offset=sizeof(h)};ts_font_index_entry_t index={.codepoint='A',.offset=sizeof(h)+sizeof(index)};uint8_t pixels[2]={0xff,0xff};fwrite(&h,sizeof(h),1,f);fwrite(&index,sizeof(index),1,f);fwrite(pixels,sizeof(pixels),1,f);fclose(f);}
static void make_bmp(void) {uint8_t bmp[70]={0};bmp[0]='B';bmp[1]='M';bmp[2]=70;bmp[10]=54;bmp[14]=40;bmp[18]=2;bmp[22]=2;bmp[26]=1;bmp[28]=24;for(int i=54;i<70;i++)bmp[i]=i%3==0?255:0;FILE *f=fopen("/sdcard/images/normal.bmp","wb");assert(f);assert(fwrite(bmp,1,sizeof(bmp),f)==sizeof(bmp));fclose(f);}
static void custom_animation(ts_led_layer_t layer,uint32_t time,void *data) {(void)time;assert(data);ts_led_fill(layer,TS_LED_GREEN);}
static void check_b09_render(void) {
    b09_cli_cases=true;ts_led_layer_t layer=ts_led_layer_get(s_matrix,0);ts_auto_action_led_t action={.ctrl_type=TS_LED_CTRL_QRCODE};strcpy(action.device,"matrix");strcpy(action.qr_text,"B09");ts_action_result_t result={0};
    assert(ts_led_layer_clear_effect(layer)==ESP_OK);assert(ts_led_text_overlay_stop("matrix")==ESP_OK);
    for(int which=0;which<5;which++){action.qr_color_set=which>0&&which<4;action.r=which>=2?255:0;action.g=action.b=which==2?255:0;assert(ts_action_exec_led(&action,&result)==ESP_OK);ts_led_layer_impl_t *l=layer;int foreground=0;for(int i=0;i<1024;i++){ts_led_rgb_t p=l->buffer[i];if(which==1)assert(!p.r&&!p.g&&!p.b);else if(p.r||p.g||p.b){++foreground;assert(p.r==255&&p.g==(which>=3?0:255)&&p.b==(which>=3?0:255));}}assert(which==1||foreground>0);}
    const char *paths[]={"/sdcard/images/normal picture.bmp","/sdcard/images/quoted\" \\picture.bmp"};
    for(int i=0;i<2;i++){char local[128];snprintf(local,sizeof(local),"%s",paths[i]+8);assert(!rename("images/normal.bmp",local));strcpy(action.image_path,paths[i]);assert(ts_action_exec_led(&action,&result)==ESP_OK);ts_led_rgb_t actual[1024];memcpy(actual,((ts_led_layer_impl_t*)layer)->buffer,sizeof(actual));ts_led_image_t image=NULL;assert(ts_led_image_load(paths[i],TS_LED_IMG_FMT_AUTO,&image)==ESP_OK);ts_led_qr_config_t cfg=TS_LED_QR_DEFAULT_CONFIG();cfg.text="B09";cfg.bg_image=image;cfg.fg_color=TS_LED_RED;cfg.bg_color=TS_LED_BLACK;cfg.version_min=1;cfg.version_max=4;assert(ts_led_qrcode_show(layer,&cfg,NULL)==ESP_OK&&!memcmp(actual,((ts_led_layer_impl_t*)layer)->buffer,sizeof(actual)));assert(ts_led_image_free(image)==ESP_OK);assert(!rename(local,"images/normal.bmp"));}
    action.image_path[0]=0;assert(ts_action_exec_led(&action,&result)==ESP_OK);strcpy(action.image_path,"/sdcard/images/missing.bmp");assert(ts_action_exec_led(&action,&result)!=ESP_OK);action.image_path[0]=0;
    memset(&action,0,sizeof(action));action.ctrl_type=TS_LED_CTRL_TEXT;strcpy(action.device,"matrix");strcpy(action.text,"A");strcpy(action.font,"normal");strcpy(action.align,"left");action.x=5;action.y=7;
    for(int manual=0;manual<2;manual++)for(int xy=0;xy<2;xy++){action.manual_position=manual;action.x=xy?5:0;action.y=xy?7:0;assert(ts_action_exec_led(&action,&result)==ESP_OK);xSemaphoreTake(s_led.mutex,portMAX_DELAY);ts_text_overlay_state_t *text=&s_overlays[0];assert(text->active&&text->base_x==(manual?action.x:0)&&text->base_y==(manual?action.y:0));render_overlay_text(text);int expected_x=manual?action.x:0,expected_y=manual?action.y:0;ts_led_layer_impl_t *overlay=text->overlay_layer;assert(overlay->buffer[expected_y*32+expected_x].r==255);xSemaphoreGive(s_led.mutex);}
    action.manual_position=true;action.x=5;action.y=7;for(int right=0;right<2;right++){strcpy(action.align,right?"right":"center");assert(ts_action_exec_led(&action,&result)==ESP_OK);xSemaphoreTake(s_led.mutex,portMAX_DELAY);ts_text_overlay_state_t *text=&s_overlays[0];render_overlay_text(text);int x=right?32-text->text_width:(32-text->text_width)/2;assert(((ts_led_layer_impl_t*)text->overlay_layer)->buffer[7*32+x].r==255);xSemaphoreGive(s_led.mutex);}
    strcpy(action.scroll,"left");strcpy(action.align,"center");action.loop=true;assert(ts_action_exec_led(&action,&result)==ESP_OK);xSemaphoreTake(s_led.mutex,portMAX_DELAY);assert(s_overlays[0].base_x==5&&s_overlays[0].base_y==7&&s_overlays[0].scroll_dir==TS_TEXT_SCROLL_LEFT&&!s_overlays[0].invert_on_overlap&&s_overlays[0].loop_scroll);int start=s_overlays[0].scroll_x;update_scroll(&s_overlays[0],s_overlays[0].last_scroll_time+1000);assert(s_overlays[0].scroll_x<start);xSemaphoreGive(s_led.mutex);
    assert(ts_led_text_overlay_stop("matrix")==ESP_OK);b09_cli_cases=false;puts("PASS B09 actual action/SDK split/CLI/QR pixels and image foreground sampling; text auto/manual zero and 5/7, old center/right and scroll");
}
static void assert_qr_color(ts_led_rgb_t expected, bool enabled) {
    ts_led_boot_config_t state;
    assert(ts_led_get_current_state("matrix", &state) == ESP_OK);
    assert(!strcmp(state.qrcode_text, "Color") && !state.animation[0] && !state.image_path[0]);
    assert(state.enabled == enabled);
    assert(state.color.r == expected.r && state.color.g == expected.g && state.color.b == expected.b);
}
static void check_qr_color_restore(void) {
    const char *colors[] = {NULL, "#ff0000", "#ffffff", "#000000"};
    const ts_led_rgb_t expected[] = {TS_LED_WHITE, TS_LED_RED, TS_LED_WHITE, TS_LED_BLACK};
    for (int entry = 0; entry < 3; ++entry) {
        for (int color = 0; color < 4; ++color) {
            for (int off = 0; off < 2; ++off) {
                memset(nvs_values, 0, sizeof(nvs_values));
                fresh();
                assert(do_led_effect("matrix", "solid", 50, "blue") == 0);
                if (entry == 0) {
                    char json[160];
                    snprintf(json, sizeof(json), "{\"device\":\"matrix\",\"text\":\"Color\"%s%s%s}",
                             colors[color] ? ",\"color\":\"" : "",
                             colors[color] ? colors[color] : "", colors[color] ? "\"" : "");
                    api(api_led_qrcode, json);
                } else if (entry == 1) {
                    assert(do_led_qrcode("matrix", "Color", "M", colors[color], NULL) == 0);
                } else {
                    ts_auto_action_led_t action = {.ctrl_type = TS_LED_CTRL_QRCODE};
                    strcpy(action.device, "matrix");strcpy(action.qr_text, "Color");
                    action.qr_color_set = color != 0;
                    if (color) { action.r = expected[color].r;action.g = expected[color].g;action.b = expected[color].b; }
                    ts_action_result_t result = {0};
                    b09_cli_cases = true;
                    assert(ts_action_exec_led(&action, &result) == ESP_OK);
                    b09_cli_cases = false;
                }
                ts_led_rgb_t pixels[1024];
                memcpy(pixels, ((ts_led_layer_impl_t*)ts_led_layer_get(s_matrix, 0))->buffer, sizeof(pixels));
                int lit = 0;
                for (int i = 0; i < 1024; ++i) {
                    if (pixels[i].r || pixels[i].g || pixels[i].b) {
                        ++lit;
                        assert(pixels[i].r == expected[color].r && pixels[i].g == expected[color].g && pixels[i].b == expected[color].b);
                    }
                }
                assert(color == 3 ? lit == 0 : lit > 0);
                if (off) assert(do_led_off("matrix") == 0);
                assert(ts_led_device_set_brightness(s_matrix, 149) == ESP_OK);
                assert_qr_color(expected[color], !off);
                /* A second save after RAM loss must retain the restored color too. */
                for (int round = 0; round < 2; ++round) {
                    api(api_led_save, "{\"device\":\"matrix\"}");
                    teardown();fresh();
                    assert(ts_led_load_boot_config("matrix") == ESP_OK);
                    assert_qr_color(expected[color], !off);
                    assert(ts_led_device_get_brightness(s_matrix) == 149);
                    assert(!memcmp(pixels, ((ts_led_layer_impl_t*)ts_led_layer_get(s_matrix, 0))->buffer, sizeof(pixels)));
                    frames(s_matrix, 2, off || color == 3);
                }
                /* Returning to an animation keeps its own color, not the QR color. */
                assert(do_led_effect("matrix", "solid", 50, "blue") == 0);
                api(api_led_save, "{\"device\":\"matrix\"}");
                teardown();fresh();
                assert(ts_led_load_boot_config("matrix") == ESP_OK);
                assert_choice("matrix", "solid", true);
                ts_led_boot_config_t state;
                assert(ts_led_get_current_state("matrix", &state) == ESP_OK && state.color.b == 255 && !state.color.r && !state.color.g);
                teardown();
            }
        }
    }
    /* Legacy QR saves had no QR color; .clr could be an unrelated old animation. */
    for (int stale_color = 0; stale_color < 2; ++stale_color) {
        memset(nvs_values, 0, sizeof(nvs_values));
        assert(nvs_set_u8(1, "led.mat.en", 1) == ESP_OK);
        assert(nvs_set_u8(1, "led.mat.br", 149) == ESP_OK);
        assert(nvs_set_str(1, "led.mat.qr", "Color") == ESP_OK);
        if (stale_color) assert(nvs_set_u32(1, "led.mat.clr", 0x0000ff) == ESP_OK);
        fresh();
        assert(do_led_effect("matrix", "solid", 50, "red") == 0);
        assert(ts_led_load_boot_config("matrix") == ESP_OK);
        assert_qr_color(TS_LED_WHITE, true);
        api(api_led_save, "{\"device\":\"matrix\"}");
        teardown();fresh();
        assert(ts_led_load_boot_config("matrix") == ESP_OK);
        assert_qr_color(TS_LED_WHITE, true);
        teardown();
    }
    puts("PASS QR API/CLI/automation color save/reset/load/resave: default, red, white, black; on/off, brightness, animation switch, legacy absent/stale animation color");
}
static void check_fades(void) {
    stop_render();ts_led_layer_t layer=ts_led_layer_get(s_matrix,0);
    for(int out=0;out<2;out++)for(int remove=0;remove<2;remove++)for(int round=0;round<2;round++) {
        ts_led_effect_config_t effect={.type=out?TS_LED_EFFECT_FADE_OUT:TS_LED_EFFECT_FADE_IN,
            .params.fade={.duration_ms=1000,.auto_remove=remove}};
        assert(ts_led_layer_set_effect(layer,&effect)==ESP_OK);
        assert(layer->effect_start_time>0);
        uint32_t start=layer->effect_start_time;
        for(unsigned elapsed=0;elapsed<=1000;elapsed+=500) {
            ts_led_rgb_t pixel={255,255,255};
            ts_led_effect_process(layer,&pixel,1,1,1,(start+elapsed)-start);
            int expected=elapsed==0?(out?255:0):elapsed==500?(out?128:127):(out?0:255);
            assert(abs((int)pixel.r-expected)<=1 && pixel.r==pixel.g && pixel.g==pixel.b);
        }
        assert(layer->post_effect.type==(remove?TS_LED_EFFECT_NONE:effect.type));
        effect.params.fade.duration_ms=0;assert(ts_led_layer_set_effect(layer,&effect)==ESP_OK);
        ts_led_rgb_t pixel={255,255,255};ts_led_effect_process(layer,&pixel,1,1,1,0);
        assert(abs((int)pixel.r-(out?0:255))<=1);assert(ts_led_layer_clear_effect(layer)==ESP_OK);
    }
    puts("PASS F56 production set/process: nonzero uptime, fade in/out start/half/end, reapply, zero duration, auto_remove on/off");
}

static void check_matrix_color(bool black) {
    ts_api_result_t result={0};
    assert(api_led_list(NULL,&result)==ESP_OK);
    cJSON *matrix=cJSON_GetArrayItem(cJSON_GetObjectItem(result.data,"devices"),2);
    cJSON *color=cJSON_GetObjectItem(cJSON_GetObjectItem(matrix,"current"),"color");
    if(black) {
        assert(cJSON_GetNumberValue(cJSON_GetObjectItem(color,"r"))==0);
        assert(cJSON_GetNumberValue(cJSON_GetObjectItem(color,"g"))==0);
        assert(cJSON_GetNumberValue(cJSON_GetObjectItem(color,"b"))==0);
    } else assert(!color);
    cJSON_Delete(result.data);
}
static void check_single_led_api(void) {
    fresh();stop_render();
    api(api_led_effect_start,"{\"device\":\"matrix\",\"effect\":\"breathing\"}");
    check_matrix_color(false);
    api(api_led_fill,"{\"device\":\"matrix\",\"color\":\"#000000\"}");
    check_matrix_color(true);
    ts_led_preset_set_current_image("matrix","image.bmp");
    check_matrix_color(false);
    ts_led_layer_impl_t *base=ts_led_layer_get(s_matrix,0),*other=ts_led_layer_get(s_board,0);
    uint16_t n=ts_led_device_get_count(s_matrix);assert(n>10);
    api(api_led_fill,"{\"device\":\"matrix\",\"color\":\"blue\"}");
    assert(do_led_effect("board","breathing",50,"green")==0);
    ts_led_rgb_t other_pixels[1024];memcpy(other_pixels,other->buffer,ts_led_device_get_count(s_board)*sizeof(*other_pixels));
    ts_led_effect_config_t filter={.type=TS_LED_EFFECT_PULSE,.params.pulse={.frequency=0.7f,.min_level=20,.max_level=255}};
    assert(ts_led_layer_set_effect(base,&filter)==ESP_OK);
    assert(do_led_draw_text("matrix","A","normal","white","left",NULL,NULL,0,0,false,false,50)==0);
    assert(ts_led_text_overlay_is_active("matrix"));
    api(api_led_set,"{\"device\":\"matrix\",\"index\":9,\"color\":\"red\"}");
    for(int i=0;i<n;i++)assert(base->buffer[i].r==(i==9?255:0)&&base->buffer[i].b==(i==9?0:255));
    api(api_led_set,"{\"device\":\"led_matrix\",\"index\":0,\"color\":{\"r\":0,\"g\":255,\"b\":0}}");
    char json[200];snprintf(json,sizeof(json),"{\"device\":\"matrix\",\"index\":%u,\"color\":\"white\"}",n-1);api(api_led_set,json);
    api(api_led_set,"{\"device\":\"matrix\",\"index\":4,\"count\":3,\"color\":\"#ffffff\"}");
    for(int i=0;i<n;i++){
        ts_led_rgb_t expected=i==0?TS_LED_GREEN:i==9?TS_LED_RED:i==n-1||(i>=4&&i<7)?TS_LED_WHITE:TS_LED_BLUE;
        assert(!memcmp(&base->buffer[i],&expected,sizeof(expected)));
    }
    assert(!memcmp(other_pixels,other->buffer,ts_led_device_get_count(s_board)*sizeof(*other_pixels))&&ts_led_animation_is_running(other));
    assert(ts_led_text_overlay_is_active("matrix")&&!memcmp(&base->post_effect,&filter,sizeof(filter)));
    ts_led_boot_config_t choice;assert(ts_led_get_current_state("matrix",&choice)==ESP_OK&&choice.color.b==255&&choice.color.r==0);
    start_render();frames(s_matrix,3,false);assert(ts_led_text_overlay_is_active("matrix"));assert(ts_led_text_overlay_stop("matrix")==ESP_OK);stop_render();assert(base->buffer[9].r==255&&base->buffer[8].b==255);
    fake_strip *output=((ts_led_device_impl_t*)s_matrix)->strip_handle;
    assert(output->pixels[9].r>output->pixels[9].b&&output->pixels[8].b>output->pixels[8].r);
    api(api_led_effect_start,"{\"device\":\"matrix\",\"effect\":\"breathing\",\"color\":\"green\"}");
    assert(ts_led_animation_is_running(base));base->anim_fn(base,500,base->anim_data);
    ts_led_rgb_t before[1024];memcpy(before,base->buffer,n*sizeof(*before));
    const char *bad[]={"\"index\":-1","\"index\":1.5","\"index\":\"1\"","\"index\":65536","\"count\":0","\"count\":-1","\"count\":1.5","\"count\":\"1\"","\"count\":65536","\"index\":1023,\"count\":2","\"index\":1,\"count\":1024","\"index\":null","\"count\":null"};
    for(unsigned i=0;i<sizeof(bad)/sizeof(*bad);i++){
        snprintf(json,sizeof(json),"{\"device\":\"matrix\",%s,\"color\":\"red\"}",bad[i]);api_failure(api_led_set,json);
        assert(ts_led_animation_is_running(base)&&!memcmp(before,base->buffer,n*sizeof(*before)));
    }
    assert(do_led_off("matrix")==0);api(api_led_set,"{\"device\":\"matrix\",\"index\":9,\"color\":\"red\"}");
    assert(ts_led_device_is_enabled(s_matrix)&&!ts_led_animation_is_running(base)&&base->buffer[9].r==255);
    assert(ts_led_device_set_brightness(s_matrix,177)==ESP_OK);assert(do_led_off("matrix")==0);start_render();frames(s_matrix,3,true);stop_render();assert(do_led_on("matrix",NULL)==0);
    api(api_led_set,"{\"device\":\"matrix\",\"count\":2,\"color\":\"blue\"}");assert(base->buffer[0].b==255&&base->buffer[1].b==255&&base->buffer[9].r==255);
    api(api_led_set,"{\"device\":\"matrix\",\"color\":\"red\"}");
    for(int i=0;i<n;i++)assert(base->buffer[i].r==255&&base->buffer[i].b==0);
    assert_choice("matrix","solid",true);assert(ts_led_save_boot_config("matrix")==ESP_OK);
    teardown();fresh();assert(ts_led_load_boot_config("matrix")==ESP_OK);stop_render();base=ts_led_layer_get(s_matrix,0);assert_choice("matrix","solid",true);
    base->anim_fn(base,500,base->anim_data);for(int i=0;i<n;i++)assert(base->buffer[i].r==255&&base->buffer[i].b==0);
    api(api_led_fill,"{\"device\":\"matrix\",\"color\":\"blue\"}");assert(base->buffer[9].b==255);
    teardown();memset(nvs_values,0,sizeof(nvs_values));
    puts("PASS F25 actual led.set: range pixels, repeated edits, aliases/colors, animation handoff/restart, other device/text/filter preservation, invalid no mutation, off/brightness/fill and whole-group NVS round trip");
}

static void check_pt18_spi(void) {
    static ts_led_rgb_t frame[2048];
    ts_led_device_impl_t dev={.framebuffer=frame,.enabled=true,.brightness=50,
        .config={.gpio_pin=9,.width=32,.height=32,.led_count=1024},.mutex=xSemaphoreCreateRecursiveMutex()};
    spi_khz=2500;
    assert(init_matrix(&dev)==ESP_ERR_NOT_SUPPORTED&&!bus_live&&!dev.spi);
    spi_khz=3200;
    assert(init_matrix(&dev)==ESP_OK&&!in_flight);
    for(int i=0;i<sizeof(wire_copy);i++)
        assert(wire_copy[i]==((i<32||i>=sizeof(wire_copy)-128)?0:0x88));
    for(unsigned i=0;i<1024;++i)frame[i]=(ts_led_rgb_t){i,255-i,17*i};
    assert(send_matrix(&dev,frame,false)==ESP_OK&&in_flight);
    for(unsigned i=0;i<1024;++i) {
        uint8_t bytes[]={frame[i].g,frame[i].r,frame[i].b};
        for(int bit=0;bit<24;bit++){
            int nybble=(wire_copy[32+i*12+bit/2]>>(bit%2?0:4))&15;
            assert(nybble==((bytes[bit/8]&(128>>(bit%8)))?12:8));
        }
    }
    ts_led_device_fill(&dev,TS_LED_RED);
    assert(dev.dirty);render_device(&dev,0);
    assert(!dev.dirty && in_flight);
    assert(ts_led_device_set_enabled(&dev,false)==ESP_OK&&!in_flight);
    for(int i=32;i<sizeof(wire_copy)-128;++i)assert(wire_copy[i]==0x88);
    assert(ts_led_device_set_enabled(&dev,true)==ESP_OK);
    spi_fail=true;assert(ts_led_device_set_enabled(&dev,false)==ESP_FAIL&&dev.dirty);
    spi_fail=false;render_device(&dev,0);assert(!dev.dirty&&!in_flight);
    assert(ts_led_device_set_enabled(&dev,true)==ESP_OK);
    spi_fail=true;render_device(&dev,1);assert(dev.dirty&&!in_flight);
    spi_fail=false;render_device(&dev,34);assert(!dev.dirty&&in_flight);
    assert(ts_led_driver_send(&dev,false)==ESP_OK&&!in_flight);
    assert(ts_led_device_refresh(&dev)==ESP_OK&&!in_flight);
    ts_led_cc_config_t saved=g_config, config;
    ts_led_cc_get_default_config(&config);
    ts_led_cc_preview(&config);
    ts_led_device_set_brightness(&dev,255);
    memset(frame,0,sizeof(frame));frame[0]=TS_LED_WHITE;
    assert(ts_led_device_refresh(&dev)==ESP_OK&&frame[1024].r==254);
    ts_led_device_fill(&dev,TS_LED_WHITE);
    assert(ts_led_driver_send(&dev,false)==ESP_OK&&in_flight);
    unsigned sum=0;
    for(int i=1024;i<2048;i++){
        ts_led_rgb_t c=frame[i];assert(c.r==c.g&&c.g==c.b);
        sum+=c.r+c.g+c.b;
    }
    assert(sum==1024*3*49 && frame[1024].r==49);
    for (unsigned b=50;b<=255;b++) {
        ts_led_device_set_brightness(&dev,b);
        assert(ts_led_device_refresh(&dev)==ESP_OK);
        for (int i=1024;i<2048;i++)
            assert(frame[i].r==49 && frame[i].g==49 && frame[i].b==49);
    }
    // Yellow and cyan split the 147-code budget evenly, including across columns.
    const ts_led_rgb_t mixes[]={{255,255,0},{0,255,255}};
    for (int k=0;k<2;++k) {
        ts_led_device_fill(&dev,mixes[k]);
        assert(ts_led_device_refresh(&dev)==ESP_OK);
        for (unsigned y=0;y<32;++y) {
            unsigned row=0,col=0;
            for (unsigned x=0;x<32;++x) {
                ts_led_rgb_t p=frame[1024+y*32+x];
                assert(p.g==73 || p.g==74);
                assert(p.r==(mixes[k].r?p.g:0) && p.b==(mixes[k].b?p.g:0));
                row+=p.g;
                col+=frame[1024+x*32+y].g;
            }
            assert(row==16*147 && col==row);
        }
    }
    for (unsigned n=1;n<=1024;n+=7) {
        for (unsigned i=0;i<1024;++i)
            frame[i]=i<n ? (ts_led_rgb_t){254,i,i*31} : TS_LED_BLACK;
        assert(ts_led_device_refresh(&dev)==ESP_OK);
        unsigned duty=0;
        for (int i=1024;i<2048;i++) duty+=frame[i].r+frame[i].g+frame[i].b;
        assert(duty<=1024*3*49);
    }
    ts_led_cc_preview(&saved);
    printf("PASS PT18 budget: sparse=254, white sum=%u of 150528\n",sum);
    ts_led_driver_deinit(&dev);assert(!bus_live&&!in_flight);vSemaphoreDelete(dev.mutex);
    puts("PASS PT18 SPI: 3.2 MHz, all GRB symbols, padding, reset, ownership, off, retry, drain");
}
static void check_pt18_motion(ts_led_layer_t l, fake_strip *strip) {
    ts_led_device_t d=l->device;
    ts_led_device_set_brightness(d,50);
    ts_led_rgb_t source[1024]={0};
    struct ts_led_image img={.width=32,.height=32,.frame_count=2,.pixels=source};
    for(unsigned x=0;x<32;x++){
        source[x]=(ts_led_rgb_t){8,8,8};
        assert(ts_led_image_display(l,&img,NULL)==ESP_OK&&!l->smooth);
        render_device(d,100*x);
        assert(strip->pixels[x].r==2 && strip->pixels[x].g==2);
        source[x]=TS_LED_BLACK;
    }

    ts_led_animation_def_t a=*ts_led_animation_get_builtin("breathing");
    a.speed=50;
    assert(ts_led_animation_start(l,&a)==ESP_OK);
    l->anim_last_time=xTaskGetTickCount()-1500;
    render_device(d,xTaskGetTickCount());
    assert(l->anim_gain<500);
    a.speed=75;
    assert(ts_led_animation_start(l,&a)==ESP_OK);
    render_device(d,xTaskGetTickCount());
    assert(l->anim_gain<500); // no jump from the valley to half brightness
    // Accumulate across a 32-bit tick rollover, then change speed after 12 virtual hours.
    l->anim_last_time=UINT32_MAX-19;l->anim_time=0;l->anim_fraction=0;
    ts_led_advance_clock(l,20);assert(l->anim_time==60);
    l->anim_last_time=xTaskGetTickCount();
    a.speed=100;
    assert(ts_led_animation_start(l,&a)==ESP_OK);
    l->anim_last_time=xTaskGetTickCount()-43200000u;
    l->anim_time=0;
    render_device(d,xTaskGetTickCount());
    unsigned level=l->anim_gain;
    a.speed=1;
    assert(ts_led_animation_start(l,&a)==ESP_OK);
    render_device(d,xTaskGetTickCount());
    assert(abs((int)level-l->anim_gain)<500);
    uint32_t previous=l->anim_time, start=l->anim_last_time;
    for(unsigned i=1;i<=30;i++)render_device(d,start+i*1000/30);
    assert(l->anim_time-previous==20);
    ts_led_animation_stop(l);
    a.speed=50;
    assert(ts_led_animation_start(l,&a)==ESP_OK);
    render_device(d,l->anim_last_time+1500);assert(l->anim_gain==0);
    ts_led_image_t movie=NULL;
    uint8_t gif[sizeof(gif_fixture)];memcpy(gif,gif_fixture,sizeof(gif));
    assert(gif[23]==10);gif[23]=1;
    assert(ts_led_image_load_mem(gif,sizeof(gif),TS_LED_IMG_FMT_AUTO,&movie)==ESP_OK);
    assert(movie->frame_delays[0]==100);
    assert(ts_led_image_animate_start(l,movie,NULL)==ESP_OK);
    assert(l->buffer[0].r==255 && l->anim_gain==TS_LED_UNITY);
    render_device(d,l->anim_last_time+33);
    assert(strip->pixels[0].r==49);
    ts_led_animation_stop(l);ts_led_image_free(movie);

    ts_led_fill(l,(ts_led_rgb_t){1,1,1});
    ts_led_effect_config_t fade={.type=TS_LED_EFFECT_FADE_IN,.params.fade={.duration_ms=1000}};
    assert(ts_led_layer_set_effect(l,&fade)==ESP_OK);
    unsigned prior=0;
    for(unsigned step=0;step<=4;++step){
        render_device(d,l->effect_start_time+step*250);
        unsigned sum=0;
        for(unsigned i=0;i<1024;++i)sum+=strip->pixels[i].r;
        assert(!step ? !sum : sum>=prior);
        if(step==2)assert(sum>0 && sum<192);
        prior=sum;
    }
    assert(prior==192&&!l->dirty);
    ts_led_layer_clear_effect(l);

    ts_led_layer_t touch=ts_led_layer_get(s_touch,0);
    ts_led_effect_config_t sparkle={.type=TS_LED_EFFECT_SPARKLE};
    assert(ts_led_layer_set_effect(l,&sparkle)==ESP_OK&&ts_led_layer_set_effect(touch,&sparkle)==ESP_OK);
    assert(l->effect_state && touch->effect_state && l->effect_state!=touch->effect_state);
    assert(ts_led_layer_clear_effect(touch)==ESP_OK&&!touch->effect_state);
    ts_led_effect_config_t plasma={.type=TS_LED_EFFECT_PLASMA,.params.plasma={.scale=20,.speed=1.5f}};
    assert(ts_led_layer_set_effect(l,&plasma)==ESP_OK);
    ts_led_fill(l,TS_LED_WHITE);
    render_device(d,l->effect_start_time+500);
    for(int i=0;i<1024;i++){
        int x=i%32,y=i/32;
        float v=sinf((x+.75f)*20/10)+sinf((y+.75f)*20/8)+sinf((x+y+.75f)*20/6);
        assert(abs(d->framebuffer[i].r-(int)((v/3+1)*127.5f))<=1);
    }
    assert(l->dirty && ts_led_layer_clear_effect(l)==ESP_OK&&!l->effect_state);
    const char *effects[]={"rain","coderain","fire","plasma"};
    for(unsigned k=0;k<4;k++){
        a=*ts_led_animation_get_builtin(effects[k]);
        a.speed=90;
        assert(ts_led_animation_start(l,&a)==ESP_OK && l->anim_state);
        void *state=l->anim_state;
        render_device(d,l->anim_last_time+100);
        a.speed=100;
        assert(ts_led_animation_start(l,&a)==ESP_OK&&l->anim_state==state);
        if(k<3)assert(!l->smooth && l->anim_speed==100 && l->anim_interval==a.frame_interval_ms);
    }
    assert(ts_led_animation_stop(l)==ESP_OK&&!l->anim_state);
    unsigned rng=hardware_reads;
    api(api_led_effect_start,"{\"device\":\"matrix\",\"effect\":\"fire\"}");
    assert(l->anim_interval==30 && l->anim_speed==50);
    unsigned sent=strip->frames;
    start=l->anim_last_time;
    for(unsigned i=0;i<120;i++)render_device(d,start+i*1000/30);
    assert(strip->frames==sent+120 && hardware_reads==rng);
    ts_led_animation_stop(l);

    ts_led_effect_config_t shift={.type=TS_LED_EFFECT_COLOR_SHIFT,.params.color_shift={.static_shift=40}};
    assert(ts_led_layer_set_effect(l,&shift)==ESP_OK);
    sent=strip->frames;
    for(int i=0;i<120;i++)render_device(d,l->effect_start_time+i*33);
    assert(strip->frames==sent+1 && !l->dirty);
    ts_led_layer_clear_effect(l);
    ts_text_overlay_state_t text={.device=d,.overlay_layer=l,.scroll_dir=TS_TEXT_SCROLL_LEFT,
        .text_width=32,.scroll_speed=50,.scroll_x=32,.last_scroll_time=1000};
    ts_led_device_set_brightness(d,0);
    assert(!update_scroll(&text,6000) && text.scroll_x==32);
    ts_led_device_set_brightness(d,50);
    assert(!update_scroll(&text,6033) && text.scroll_x==32);
    assert(update_scroll(&text,6060) && text.scroll_x==31);
    assert(ts_led_device_get_layout(s_board)==TS_LED_LAYOUT_RING);
    ts_led_layer_t board=ts_led_layer_get(s_board,0);
    a=*ts_led_animation_get_builtin("comet");a.speed=50;
    assert(ts_led_animation_start(board,&a)==ESP_OK);
    render_device(s_board,board->anim_last_time+133);
    for(int i=0;i<=4;i++)assert(board->buffer[i].b);
    ts_led_animation_stop(board);
    assert(do_led_test("matrix",0)==0 && l->smooth && l->buffer[1023].r==255 && l->buffer[1023].b==255);
    assert(do_led_test("matrix",1)==0 && !l->smooth && l->buffer[0].r==255 && !l->buffer[96].r);
    assert(do_led_test("matrix",2)==0 && !l->smooth && l->buffer[33].g==255);
    assert(do_led_test("matrix",3)==0 && !l->smooth && l->buffer[99].r==255 && !l->buffer[100].r);
    puts("PASS PT18 phase, dark motion, GIF handoff, fire cadence, static hue, scroll pause and comet");
}

static void check_pt18_output(void) {
    fresh();stop_render();
    ts_led_cc_config_t saved=g_config, config;
    ts_led_cc_get_default_config(&config);
    assert(ts_led_cc_preview(&config)==ESP_OK);
    ts_led_device_t d=s_matrix;
    ts_led_layer_t l=ts_led_layer_get(d,0);
    fake_strip *strip=d->strip_handle;
    ts_led_device_set_brightness(d,50);
    ts_led_fill(l,(ts_led_rgb_t){128,128,128});
    render_device(d,1);
    assert(strip->pixels[0].r==24);
    unsigned start=strip->frames;
    for(int i=0;i<120;i++)render_device(d,34+i*33);
    assert(strip->frames==start);
    ts_led_fill_range(l,0,1024,(ts_led_rgb_t){128,128,128});
    ts_led_fill_range(l,1,1,TS_LED_WHITE);assert(l->smooth);
    ts_led_set_pixel_xy(l,1,0,TS_LED_WHITE);assert(l->smooth);
    config.enabled=config.gamma.enabled=true;config.gamma.gamma=2;
    assert(ts_led_cc_preview(&config)==ESP_OK);
    render_device(d,4050);render_device(d,4084);
    assert(strip->frames==start+1&&strip->pixels[0].r==12);
    config.enabled=false;
    assert(ts_led_cc_preview(&config)==ESP_OK);
    assert(ts_led_gradient(l,0,1,TS_LED_WHITE,TS_LED_RED)==ESP_OK && l->buffer[0].g==255);
    // A repeated tile and the same input through the general overlay path must agree.
    ts_led_rgb_t tile[1024], full[1024], mask[1024]={0};
    for(unsigned i=0;i<1024;++i)l->buffer[i]=(ts_led_rgb_t){i%128,i%32,i%64};
    unsigned duty=ts_led_cc_render(l->buffer,tile,1024,50,27345,true,NULL);
    assert(duty==ts_led_cc_render(l->buffer,full,1024,50,27345,true,mask));
    assert(!memcmp(tile,full,sizeof(tile)));
    l->buffer[1023]=TS_LED_WHITE;
    ts_led_cc_render(l->buffer,tile,1024,50,27345,true,NULL);
    assert(memcmp(tile,full,sizeof(tile)));
    double old=0,mean=0;
    for(int v=0;v<=255;v++){
        ts_led_fill(l,(ts_led_rgb_t){v,v,v});render_device(d,4100+v*33);
        unsigned total=0;
        for(int k=0;k<1024;k++){
            ts_led_rgb_t c=strip->pixels[k];assert(c.r==c.g&&c.g==c.b&&c.r<=49);
            total+=c.g;
        }
        double ideal=v*49.0/255;
        old+=fabs(ideal-((v*50)>>8));
        mean+=fabs(ideal-total/1024.0);
    }
    assert(mean/256<0.016);
    check_pt18_motion(l,strip);
    for(unsigned b=1;b<=5;b++) {
        ts_led_device_set_brightness(d,b);
        ts_led_fill_range(l,0,1024,(ts_led_rgb_t){255,128,0});
        render_device(d,13000+b*33);
        unsigned red=0,green=0;
        for(int i=0;i<1024;i++){red+=strip->pixels[i].r;green+=strip->pixels[i].g;}
        assert(red && abs((int)red-2*(int)green)<=128);
    }
    ts_led_device_set_brightness(d,0);
    render_device(d,14000);start=strip->frames;
    assert(!strip->pixels[0].r);
    for(unsigned i=1;i<=120;i++)render_device(d,14000+33*i);
    assert(strip->frames==start);
    ts_led_effect_config_t hue={.type=TS_LED_EFFECT_COLOR_SHIFT,.params.color_shift.speed=180};
    ts_led_rgb_t red=TS_LED_RED;
    process_color_shift(&red,1,&hue,200000);
    assert(red.r==255&&!red.g&&!red.b);
    ts_led_rgb_t yellow=ts_led_hsv_to_rgb((ts_led_hsv_t){.h=60,.s=255,.v=1});
    assert(yellow.r==1&&yellow.g==1&&!yellow.b);
    printf("PASS PT18: static idle 0/120, live gamma 1 update, gray MAE %.6f -> %.6f\n",old/256,mean/256);
    assert(ts_led_cc_preview(&saved)==ESP_OK);
    teardown();
}

int main(void) {
    mkdir("images",0700);mkdir("fonts",0700);make_bmp();make_font();FILE *gif_file=fopen("images/normal.gif","wb");assert(gif_file);fwrite(gif_fixture,sizeof(gif_fixture),1,gif_file);fclose(gif_file);action_context.stats_mutex=xSemaphoreCreateMutex();assert(ts_led_cc_get_default_config(&g_config)==ESP_OK);g_config.enabled=true;g_config.white_point.enabled=true;g_config.white_point.red_scale=0.75f;g_config.gamma.enabled=true;g_config.gamma.gamma=1.4f;g_config.saturation.enabled=true;g_config.saturation.factor=0.7f;publish_config(&g_config,true);
    check_pt18_spi();check_pt18_output();check_single_led_api();fresh();ts_led_layer_t layers[3]={ts_led_layer_get(s_touch,0),ts_led_layer_get(s_board,0),ts_led_layer_get(s_matrix,0)};
    stop_render();assert(do_led_effect("touch","breathing",50,"red")==0);assert(do_led_effect("board","breathing",50,"blue")==0);assert(do_led_effect("matrix","breathing",50,"green")==0);
    for(int i=0;i<3;i++){ts_led_layer_impl_t *l=layers[i];assert(l->anim_data==&l->anim_color);l->anim_fn(l,500,l->anim_data);assert((l->buffer[0].r>0)==(i==0)&&(l->buffer[0].b>0)==(i==1)&&(l->buffer[0].g>0)==(i==2));}
    assert(do_led_effect("board","solid",50,"white")==0);assert(((ts_led_layer_impl_t*)layers[0])->anim_color.r==255&&((ts_led_layer_impl_t*)layers[2])->anim_color.g==255);
    ts_led_animation_def_t def=*ts_led_animation_get_builtin("solid");assert(!def.user_data);assert(ts_led_animation_start(layers[0],&def)==ESP_OK);assert(!((ts_led_layer_impl_t*)layers[0])->anim_data);
    for(int i=0;i<3;i++){const char *names[]={"breathing","solid","rain"};def=*ts_led_animation_get_builtin(names[i]);assert(!def.user_data&&ts_led_animation_start(layers[2],&def)==ESP_OK&&!((ts_led_layer_impl_t*)layers[2])->anim_data);ts_led_rgb_t borrowed={19,37,59};def.user_data=&borrowed;assert(ts_led_animation_start(layers[2],&def)==ESP_OK);borrowed=(ts_led_rgb_t){0};assert(((ts_led_layer_impl_t*)layers[2])->anim_color.r==19&&((ts_led_layer_impl_t*)layers[2])->anim_color.g==37&&((ts_led_layer_impl_t*)layers[2])->anim_color.b==59);}
    api(api_led_effect_start,"{\"device\":\"touch\",\"effect\":\"solid\",\"color\":\"red\"}");api(api_led_effect_start,"{\"device\":\"board\",\"effect\":\"solid\",\"color\":\"blue\"}");api(api_led_effect_start,"{\"device\":\"matrix\",\"effect\":\"solid\",\"color\":\"green\"}");assert(((ts_led_layer_impl_t*)layers[0])->anim_color.r==255&&((ts_led_layer_impl_t*)layers[1])->anim_color.b==255&&((ts_led_layer_impl_t*)layers[2])->anim_color.g==255);
    for(int i=0;i<2;i++) {
        assert(ts_led_animation_start(layers[i],ts_led_animation_get_builtin("rain"))==ESP_ERR_INVALID_ARG);
        assert(ts_led_animation_start(layers[i],ts_led_animation_get_builtin("coderain"))==ESP_ERR_INVALID_ARG);
        assert(layers[i]->anim_fn==anim_solid);
    }
    ts_led_layer_t top;
    assert(ts_led_layer_create(s_matrix,NULL,&top)==ESP_OK);
    top->invert_on_overlap=true;
    assert(ts_led_set_pixel(top,1,TS_LED_WHITE)==ESP_OK);
    ts_led_rgb_t colors[]={TS_LED_RED,{0,255,255},TS_LED_WHITE};
    for (int i=0;i<3;i++) {
        assert(ts_led_fill(layers[2],colors[i])==ESP_OK);
        render_device(s_matrix,100+i*33);
        ts_led_rgb_t p=s_matrix->framebuffer[1];
        assert(p.r==255-colors[i].r&&p.g==255-colors[i].g&&p.b==255-colors[i].b);
    }
    assert(ts_led_layer_destroy(top)==ESP_OK);
    int custom=7;def.func=custom_animation;def.user_data=&custom;assert(ts_led_animation_start(layers[0],&def)==ESP_OK&&((ts_led_layer_impl_t*)layers[0])->anim_data==&custom);assert(ts_led_animation_stop(layers[0])==ESP_OK&&custom==7);
    assert(do_led_off("touch")==0&&do_led_on("touch","red")==0);start_render();frames(s_touch,3,false);assert(((fake_strip*)((ts_led_device_impl_t*)s_touch)->strip_handle)->pixels[0].r>0);
    /* Real raw-command extraction and rendering copy; diagnostics are observed
     * separately from the private console response. Renderer tasks are stopped. */
    stop_render();private_log_capture=true;private_raw_command="led --draw-text --device matrix --font normal --text \"private-LED-凭据\"";
    private_command_diagnostic(2);private_absent("private-LED-凭据");
    assert(do_led_draw_text("matrix",NULL,NULL,"green","left",NULL,NULL,0,0,false,false,30)==0);
    private_check(!strcmp(s_overlays[0].text,"private-LED-凭据"),"UTF-8 exact renderer input preserved");private_absent("private-LED-凭据");
    private_raw_command=NULL;private_log_used=0;private_log[0]=0;
    assert(do_led_draw_text("matrix","plain-private-text","normal","green","left",NULL,NULL,0,0,false,false,30)==0);private_check(!strcmp(s_overlays[0].text,"plain-private-text"),"direct text renderer input preserved");private_absent("plain-private-text");
    FILE *private_file=fopen("private-text-secret.txt","wb");assert(private_file);fputs("file-private-凭据\r\n",private_file);fclose(private_file);private_log_used=0;private_log[0]=0;
    assert(do_led_draw_text("matrix",NULL,"normal","green","left","private-text-secret.txt",NULL,0,0,false,false,30)==0);private_check(!strcmp(s_overlays[0].text,"file-private-凭据"),"file contents and newline trim preserved");private_absent("file-private-凭据");private_absent("private-text-secret.txt");assert(unlink("private-text-secret.txt")==0);
    private_check(private_log_used>0,"safe diagnostic metadata retained");private_log_capture=false;private_log_used=0;private_log[0]=0;start_render();
    assert(do_led_draw_text("matrix","A","normal","green","left",NULL,"left",1,2,true,false,50)==0);ts_led_layer_t overlay=s_overlays[0].overlay_layer;assert(ts_led_text_overlay_is_active("matrix"));
    ts_led_effect_config_t invert={.type=TS_LED_EFFECT_INVERT};assert(ts_led_layer_set_effect(layers[2],&invert)==ESP_OK);
    api(api_led_clear,"{\"device\":\"matrix\"}");assert(((ts_led_layer_impl_t*)overlay)->visible);frames(s_matrix,3,false);assert(((fake_strip*)((ts_led_device_impl_t*)s_matrix)->strip_handle)->lit_frames>0);
    api(api_led_clear,"{\"device\":\"matrix\",\"off\":true}");assert(ts_led_device_set_brightness(s_matrix,201)==ESP_OK);frames(s_matrix,4,true);api_failure(api_led_fill,"{\"device\":\"matrix\",\"color\":\"invalid\"}");api_failure(api_led_effect_start,"{\"device\":\"matrix\",\"effect\":\"missing\"}");api_failure(api_led_qrcode,"{\"device\":\"matrix\"}");assert(do_led_effect("matrix","missing",50,NULL)==1);frames(s_matrix,3,true);frames(s_touch,3,false);assert(ts_led_device_is_enabled(s_touch));assert(((ts_led_layer_impl_t*)overlay)->visible);
    api(api_led_fill,"{\"device\":\"matrix\",\"color\":\"red\"}");assert(ts_led_device_is_enabled(s_matrix));frames(s_matrix,3,false);
    api(api_led_effect_start,"{\"device\":\"matrix\",\"effect\":\"solid\",\"color\":\"blue\"}");
    api(api_led_qrcode,"{\"device\":\"matrix\",\"text\":\"B07\"}");assert(!ts_led_animation_is_running(layers[2])&&((ts_led_layer_impl_t*)overlay)->visible);frames(s_matrix,3,false);
    assert(do_led_effect("matrix","solid",50,"red")==0);assert(do_led_qrcode("matrix","B07","M","red",NULL)==0);assert(!ts_led_animation_is_running(layers[2]));
    ts_led_image_t movie=NULL;assert(ts_led_image_load("/sdcard/images/normal.gif",TS_LED_IMG_FMT_AUTO,&movie)==ESP_OK);assert(ts_led_image_animate_start(layers[2],movie,NULL)==ESP_OK&&ts_led_image_is_playing(layers[2]));ts_led_qr_config_t qr=TS_LED_QR_DEFAULT_CONFIG();qr.text="B07";assert(ts_led_qrcode_show(layers[2],&qr,NULL)==ESP_OK&&!ts_led_image_is_playing(layers[2])&&!ts_led_animation_is_running(layers[2]));assert(ts_led_image_free(movie)==ESP_OK);ts_led_rgb_t qr_pixels[1024];memcpy(qr_pixels,((ts_led_layer_impl_t*)layers[2])->buffer,sizeof(qr_pixels));frames(s_matrix,4,false);assert(!memcmp(qr_pixels,((ts_led_layer_impl_t*)layers[2])->buffer,sizeof(qr_pixels))&&ts_led_text_overlay_is_active("matrix"));
    assert(do_led_effect("matrix","solid",50,"red")==0);qr.text=NULL;assert(ts_led_qrcode_show(layers[2],&qr,NULL)==ESP_ERR_INVALID_ARG&&ts_led_animation_is_running(layers[2]));
    ts_auto_action_led_t action={.ctrl_type=TS_LED_CTRL_QRCODE};strcpy(action.device,"matrix");strcpy(action.qr_text,"B07");ts_action_result_t result={0};assert(do_led_effect("matrix","solid",50,"blue")==0);assert(ts_action_exec_led(&action,&result)==ESP_OK&&!ts_led_animation_is_running(layers[2])&&ts_led_text_overlay_is_active("matrix"));
    action.ctrl_type=TS_LED_CTRL_FILL;strcpy(action.device,"board");action.r=77;action.g=33;action.b=11;action.index=0xff;assert(ts_action_exec_led(&action,&result)==ESP_OK);action.index=3;action.r=9;action.g=88;action.b=5;assert(ts_action_exec_led(&action,&result)==ESP_OK);frames(s_board,3,false);assert(((ts_led_layer_impl_t*)layers[1])->buffer[3].g==88&&((ts_led_layer_impl_t*)layers[1])->buffer[2].r==77);assert(((fake_strip*)((ts_led_device_impl_t*)s_board)->strip_handle)->pixels[3].g>0);
    strcpy(action.effect,"breathing");assert(ts_action_exec_led(&action,&result)==ESP_OK&&ts_led_animation_is_running(layers[1]));action.ctrl_type=TS_LED_CTRL_OFF;assert(ts_action_exec_led(&action,&result)==ESP_OK);action.ctrl_type=TS_LED_CTRL_BRIGHTNESS;action.brightness=222;assert(ts_action_exec_led(&action,&result)==ESP_OK);frames(s_board,4,true);
    /* Old image/QR choice cannot reappear after an explicit solid save. */
    assert(do_led_image("matrix","/sdcard/images/normal.bmp",NULL)==0);api(api_led_fill,"{\"device\":\"matrix\",\"color\":\"red\"}");assert(ts_led_save_boot_config("matrix")==ESP_OK);assert(nvs_find("led.mat.img")<0&&nvs_find("led.mat.qr")<0);
    teardown();fresh();assert(ts_led_load_boot_config("matrix")==ESP_OK);assert_choice("matrix","solid",true);frames(s_matrix,3,false);
    assert(do_led_effect("matrix","breathing",73,"blue")==0);ts_led_effect_config_t filter={.type=TS_LED_EFFECT_PULSE,.params.pulse={.frequency=0.7f,.min_level=0,.max_level=111}};assert(ts_led_layer_set_effect(ts_led_layer_get(s_matrix,0),&filter)==ESP_OK);ts_led_preset_set_current_filter("matrix","pulse",29);ts_led_preset_set_current_filter_config("matrix",&filter);
    assert(do_led_off("matrix")==0);assert(ts_led_device_set_brightness(s_matrix,187)==ESP_OK);assert(ts_led_save_boot_config("matrix")==ESP_OK);
    assert(do_led_on("matrix","green")==0); /* unsaved changes must disappear */
    teardown();fresh();assert(ts_led_load_boot_config("matrix")==ESP_OK);assert_choice("matrix","breathing",false);assert(ts_led_device_get_brightness(s_matrix)==187);frames(s_matrix,5,true);ts_led_boot_config_t state;assert(ts_led_get_current_state("matrix",&state)==ESP_OK&&state.speed==73&&state.filter_speed==29&&state.color.b==255);ts_led_effect_config_t restored;restored=((ts_led_layer_impl_t*)ts_led_layer_get(s_matrix,0))->post_effect;assert(!memcmp(&restored,&filter,sizeof(filter)));assert(ts_led_get_boot_config("matrix",&state)==ESP_OK&&!state.enabled);assert(ts_led_load_boot_config("touch")==ESP_ERR_NOT_FOUND&&ts_led_device_is_enabled(s_touch));
    /* Image and QR selection survive saved off and brightness edits, from RAM loss. */
    assert(do_led_image("matrix","/sdcard/images/normal.bmp",NULL)==0);assert(do_led_off("matrix")==0);assert(ts_led_device_set_brightness(s_matrix,163)==ESP_OK);assert(ts_led_save_boot_config("matrix")==ESP_OK);
    teardown();fresh();assert(ts_led_load_boot_config("matrix")==ESP_OK);frames(s_matrix,4,true);assert(ts_led_get_current_state("matrix",&state)==ESP_OK&&!state.enabled&&!strcmp(state.image_path,"/sdcard/images/normal.bmp")&&!state.animation[0]&&!state.qrcode_text[0]&&state.brightness==163&&state.filter_speed==29);assert(!memcmp(&((ts_led_layer_impl_t*)ts_led_layer_get(s_matrix,0))->post_effect,&filter,sizeof(filter)));
    /* Pending or failed media never becomes current. A late file still restores with the saved output gate. */
    assert(rename("images/normal.bmp","images/not-ready.bmp")==0);
    teardown();fresh();stop_render();
    ts_led_layer_t pending=ts_led_layer_get(s_matrix,0);
    assert(ts_led_load_boot_config("matrix")==ESP_OK);
    assert(!s_current_image_path[0] && !s_current_filter[2][0]);
    join_tasks();
    assert(!s_current_image_path[0] && !pending->image_readers && !ts_led_layer_has_effect(pending));
    fail_next_create=true;
    assert(ts_led_load_boot_config("matrix")==ESP_ERR_NO_MEM && !pending->image_readers);
    assert(ts_led_load_boot_config("matrix")==ESP_OK);
    assert(ts_led_layer_destroy(pending)==ESP_OK); // no detached reader may outlive its layer
    join_tasks();pending=ts_led_layer_get(s_matrix,0);
    assert(ts_led_load_boot_config("matrix")==ESP_OK && !s_current_image_path[0]);
    assert(rename("images/not-ready.bmp","images/normal.bmp")==0);
    join_tasks();
    assert(pending->dirty && !pending->image_readers && !memcmp(&pending->post_effect,&filter,sizeof(filter)));
    // Missing files outside the SD mount must never reach the PSRAM retry task.
    const char *non_sd[]={"/spiffs/images/missing.bmp","/sdcard-old/images/missing.bmp"};
    for (int i=0;i<2;++i) {
        assert(nvs_set_str(1,"led.mat.img",non_sd[i])==ESP_OK);
        assert(ts_led_load_boot_config("matrix")==ESP_ERR_NOT_FOUND);
        assert(!task_count && !pending->image_readers);
    }
    ts_led_preset_set_current_animation("touch","pulse",50);
    ts_led_preset_set_current_animation("board","comet",50);
    assert(ts_led_get_current_state("touch",&state)==ESP_OK && !state.image_path[0] && !state.qrcode_text[0]);
    start_render();frames(s_matrix,4,true);
    assert(ts_led_get_current_state("matrix",&state)==ESP_OK&&!state.enabled&&!strcmp(state.image_path,"/sdcard/images/normal.bmp"));
    assert(do_led_qrcode("matrix","B07","M",NULL,NULL)==0);assert(do_led_off("matrix")==0);assert(ts_led_device_set_brightness(s_matrix,149)==ESP_OK);assert(ts_led_save_boot_config("matrix")==ESP_OK);
    teardown();fresh();assert(ts_led_load_boot_config("matrix")==ESP_OK);frames(s_matrix,4,true);assert(ts_led_get_current_state("matrix",&state)==ESP_OK&&!state.enabled&&!strcmp(state.qrcode_text,"B07")&&!state.image_path[0]&&!state.animation[0]&&state.brightness==149&&state.filter_speed==29);
    assert(do_led_effect("matrix","solid",50,"red")==0);assert(ts_led_save_boot_config("matrix")==ESP_OK&&nvs_find("led.mat.clr")>=0);assert(do_led_effect("matrix","solid",50,NULL)==0);assert(ts_led_save_boot_config("matrix")==ESP_OK&&nvs_find("led.mat.clr")<0);
    teardown();fresh();assert(ts_led_load_boot_config("matrix")==ESP_OK);assert(!((ts_led_layer_impl_t*)ts_led_layer_get(s_matrix,0))->anim_data);
    check_fades();start_render();check_b09_render();teardown();check_qr_color_restore();vSemaphoreDelete(action_context.stats_mutex);assert(private_failures==0);puts("PASS LED diagnostic privacy: raw UTF-8 command/direct/file render bytes preserved, raw and hex omitted");puts("PASS actual LED controls, independent RGB ownership, composition/CC/driver HAL output gate, QR layer handoff and NVS save/reset/rebuild/load");
}
'''
headers = {path.name: path.read_text() for path in Path('components/ts_led/include').glob('*.h')}
headers['ts_led_private.h'] = (LED / 'ts_led_private.h').read_text()
headers['ts_automation_types.h'] = Path('components/ts_automation/include/ts_automation_types.h').read_text()
headers['qrcodegen.h'] = (LED / 'qrcodegen/qrcodegen.h').read_text()
headers.update({'led_strip.h':'#pragma once\ntypedef void *led_strip_handle_t;\n','freertos/FreeRTOS.h':'#pragma once\n','freertos/semphr.h':'#pragma once\n'})
run_native(code,[CJSON / 'cJSON.c',LED/'qrcodegen/qrcodegen.c',IDF/'components/console/split_argv.c'],headers,['components/ts_core/include'])
