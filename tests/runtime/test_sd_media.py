"""Production SD format/probe/remount with IDF FatFs on sparse RAM sectors."""
from test_console_lifecycle import IDF, body, run_native
from pathlib import Path
driver = Path('components/ts_storage/src/ts_storage_sd.c')

fat = IDF / 'components/fatfs/src'
config = '''
#define CONFIG_FATFS_VOLUME_COUNT 4
#define CONFIG_FATFS_CODEPAGE 437
#define CONFIG_FATFS_LFN_HEAP 1
#define CONFIG_FATFS_MAX_LFN 255
#define CONFIG_FATFS_PER_FILE_CACHE 1
#define CONFIG_FATFS_DONT_TRUST_FREE_CLUSTER_CNT 0
#define CONFIG_FATFS_DONT_TRUST_LAST_ALLOC 0
#define CONFIG_FATFS_FS_LOCK 20
#define CONFIG_FATFS_API_ENCODING_UTF_8 1
#define CONFIG_WL_SECTOR_SIZE 4096
'''
code = r'''
#include "esp_err.h"
// Isolated, synthetic sectors. Does not open any OS drive, device or disk image.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#include "ff.h"
#include "diskio.h"
PARTITION VolToPart[FF_VOLUMES]={{0,0}};
DWORD get_fattime(void){return 0x5c990000;}
void* ff_memalloc(unsigned n){return malloc(n);}
void ff_memfree(void* a){free(a);}
int ff_mutex_create(int i){return 1;}
void ff_mutex_delete(int i){}
int ff_mutex_take(int i){return 1;}
void ff_mutex_give(int i){}
static DWORD sectors, writes;
static unsigned used;
static struct {DWORD n; BYTE data[512];} store[512];
static const BYTE zero[512];
static BYTE *get(DWORD n,int create){
 for(unsigned i=0;i<used;i++) if(store[i].n==n) return store[i].data;
 if(!create)return NULL;
 assert(used<512);store[used].n=n;return store[used++].data;
}
DSTATUS disk_initialize(BYTE id){return disk_status(id);}
static bool protected;
DSTATUS disk_status(BYTE id){return protected?STA_PROTECT:0;}
DRESULT disk_read(BYTE id,BYTE* out,LBA_t at,UINT n){
 assert(id==0 && at+n<=sectors);
 for (;n;--n,out+=512,++at){BYTE *b=get(at,0);memcpy(out,b?b:zero,512);}
 return RES_OK;
}
DRESULT disk_write(BYTE id,const BYTE* data,LBA_t at,UINT n){
 assert(id==0 && at+n<=sectors); writes+=n;
 for(;n;--n,data+=512,++at){
  BYTE *b=get(at,memcmp(data,zero,512)!=0);
  if (b) memcpy(b,data,512);
 }
 return RES_OK;
}
DRESULT disk_ioctl(BYTE id,BYTE cmd,void* out){
 switch(cmd){
 case CTRL_SYNC: return RES_OK;
 case GET_SECTOR_COUNT:*(DWORD*)out=sectors;return RES_OK;
 case GET_SECTOR_SIZE:*(WORD*)out=512;return RES_OK;
 case GET_BLOCK_SIZE:return RES_ERROR;
 default:return RES_PARERR;
 }
}

#define ESP_ERR_NOT_ALLOWED 0x10d
#define ESP_ERR_INVALID_RESPONSE 0x108
#define TS_SD_MODE_SPI 1
typedef struct {int mode;} ts_sd_config_t;
typedef struct {int slot;int (*init)(void),(*deinit)(void);} sdmmc_host_t;
typedef int sdmmc_slot_config_t;
typedef struct { unsigned cid; struct {DWORD capacity;unsigned sector_size;} csd; } sdmmc_card_t;
typedef struct {uint64_t total_bytes,used_bytes,free_bytes;bool cached;} ts_storage_stats_t;
typedef struct {char id[10];uint64_t bytes;const char *filesystem;bool mounted,can_format,full_partition;ts_storage_stats_t stats;} ts_sd_media_t;
static sdmmc_card_t physical,*s_card;
static bool s_user_ejected,registered;
static FATFS volume_fs;
static int ok(void){return ESP_OK;}
#define sd_config(p) ((ts_sd_config_t){0})
#define sd_bus(cfg,host,slot) (*(host)=(sdmmc_host_t){0,ok,ok})
#define sdmmc_host_init_slot(n,s) ESP_OK
#define sdmmc_card_init(host,card) (*(card)=physical, ESP_OK)
#define sdmmc_get_status(card) ESP_OK
#define esp_rom_crc32_le(seed,data,len) ((seed) ^ (data)[0])
#define sdmmc_read_sectors(c,d,n,s) disk_read(0,d,n,s)
#define sdmmc_write_sectors(c,d,n,s) disk_write(0,d,n,s)
#define ff_diskio_get_drive(p) (*(p)=0, ESP_OK)
#define ff_diskio_get_pdrv_card(c) 0
#define ff_diskio_register_sdmmc(n,c) (registered=true)
#define ff_diskio_unregister(n) (registered=false)
#define heap_caps_calloc(n,size,flags) calloc(n,size)
static ts_storage_stats_t snapshot;
static unsigned checks;
#define f_getfree(p,n,v) (++checks,f_getfree(p,n,v))
#define ts_storage_sd_cache(p,bytes) (assert((bytes)>0),snapshot=*(p))
static int mount_sd_locked(void *cfg){
    if(f_mount(&volume_fs,"0:",1)!=FR_OK)return ESP_FAIL;
    s_card=&physical;return ESP_OK;
}
static int unmount_sd_locked(void){
    s_card=NULL;return f_mount(NULL,"0:",0);
}
'''
for name in ('describe_card','fat_name','raw_card','ts_storage_sd_inspect',
             'ts_storage_sd_make_fat32','ts_storage_sd_remount_fat32'):
    code += body(driver,name)
code += r'''
int main(void){
    BYTE buf[16384];
    const unsigned sizes[]={128,4096,30517,65536,262144};
    for(unsigned i=0;i<sizeof(sizes)/sizeof(*sizes);i++){
        sectors=sizes[i]*2048;used=writes=0;memset(store,0,sizeof store);
        physical=(sdmmc_card_t){123,{sectors,512}};
        ts_sd_media_t media;
        assert(ts_storage_sd_inspect(&media,true)==ESP_OK && !media.mounted && !media.filesystem);
        assert(!writes && !registered && media.can_format);
        physical.cid++;
        assert(ts_storage_sd_make_fat32(media.id,buf,sizeof buf)==ESP_ERR_NOT_FOUND && !writes);
        physical.cid--;
        protected=true;
        assert(ts_storage_sd_make_fat32(media.id,buf,sizeof buf)==ESP_ERR_NOT_ALLOWED && !writes);
        protected=false;
        memcpy(get(1,1),"EFI PART",8);memcpy(get(sectors-1,1),"EFI PART",8);
        assert(ts_storage_sd_make_fat32(media.id,buf,sizeof buf)==ESP_OK && !registered);
        assert(memcmp(get(1,0),"EFI PART",8) && memcmp(get(sectors-1,0),"EFI PART",8));
        DWORD before=writes; checks=0;
        assert(ts_storage_sd_remount_fat32(&media)==ESP_OK && media.full_partition);
        assert(!strcmp(media.filesystem,"FAT32") && volume_fs.n_fats==2);
        assert(checks==1 && snapshot.total_bytes > (uint64_t)sizes[i]*1024*1024*9/10);
        assert(snapshot.total_bytes && snapshot.total_bytes==snapshot.free_bytes+snapshot.used_bytes);
        assert(!unmount_sd_locked() && writes==before);
        printf("PASS %u MiB FAT32, swapped card, write protection, GPT removal, remount\n",sizes[i]);
    }
}
'''
run_native(code, [fat/'ff.c',fat/'ffunicode.c'],
           {'sdkconfig.h':config,'freertos/FreeRTOS.h':'','freertos/semphr.h':''}, [fat])
