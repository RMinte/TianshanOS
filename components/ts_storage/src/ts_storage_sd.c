/**
 * @file ts_storage_sd.c
 * @brief SD Card Storage Implementation
 *
 * @author TianShanOS Team
 * @version 1.0.0
 * @date 2026-01-15
 */

#include "ts_storage.h"
#include "ts_file_usage.h"
#include <stdatomic.h>
#include "ts_log.h"
#include "ts_event.h"
#include "esp_vfs_fat.h"
#include "esp_vfs.h"       /* for esp_vfs_dump_registered_paths() */
#include "sdmmc_cmd.h"
#include "esp_rom_crc.h"
#include "driver/sdmmc_host.h"
#include "driver/sdspi_host.h"
#include "driver/spi_common.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "esp_task_wdt.h"
#include "esp_heap_caps.h"
#include "diskio_sdmmc.h"  /* for ff_diskio_get_pdrv_card() */
#include "diskio_impl.h"   /* for ff_diskio_get_drive() */
#include "ffconf.h"        /* for FF_VOLUMES */
#include <string.h>
#include <strings.h>
#include <stdio.h>         /* for stdout */

#define TAG "storage_sd"

/**
 * @brief 安全喂看门狗 - 仅当任务已注册时才调用
 *
 * 在 ESP-IDF v5.x 中，如果任务未注册到 TWDT，调用 esp_task_wdt_reset() 会报错。
 * 使用 taskYIELD() 作为替代方案，让出 CPU 使 IDLE 任务有机会喂狗。
 */
static inline void sd_yield_to_wdt(void)
{
    taskYIELD();
}

/*===========================================================================*/
/*                          External Functions                                */
/*===========================================================================*/

extern void ts_storage_set_sd_mounted(bool mounted, const char *mount_point);

/*===========================================================================*/
/*                          Private Data                                      */
/*===========================================================================*/

static char s_mount_point[32] = "";
static sdmmc_card_t *s_card = NULL;
static StaticSemaphore_t s_gate_storage;
static SemaphoreHandle_t s_gate;
static _Atomic uint32_t s_generation;
static bool s_user_ejected;

/* Nonnegative counts admit ordinary files. -1 reserves the volume exclusively.
 * Writers and maintenance share one recursive gate. Reads never wait on it. */
static _Atomic int s_users, s_www_users;

static bool on_volume(const char *path, const char *root)
{
    size_t n = strlen(root);
    return path && !strncmp(path, root, n) && (!path[n] || path[n] == '/');
}

static bool reserve_volume(_Atomic int *users)
{
    int idle = 0;
    return atomic_compare_exchange_strong(users, &idle, -1);
}

bool ts_www_begin_update(void) { return reserve_volume(&s_www_users); }
void ts_www_end_update(void) { s_www_users = 0; }

bool ts_file_use_begin(const char *path, uint8_t *held)
{
    *held = TS_USE_NONE;
    bool sd = on_volume(path, "/sdcard");
    if (!sd && !on_volume(path, "/www")) return true;
    _Atomic int *users = sd ? &s_users : &s_www_users;
    int count = *users;
    do {
        if (count < 0) return false;
    } while (!atomic_compare_exchange_weak(users, &count, count + 1));
    if (sd && !ts_storage_sd_mounted()) {
        --s_users;
        return false;
    }
    *held = sd ? TS_USE_SD : TS_USE_WWW;
    return true;
}

void ts_file_use_end(uint8_t *held)
{
    if (*held == TS_USE_SD) --s_users;
    else if (*held == TS_USE_WWW) --s_www_users;
    else if (*held == TS_WRITE_SD) ts_storage_sd_unlock();
    *held = TS_USE_NONE;
}

bool ts_storage_sd_try_lock(void)
{
    if (!s_gate) s_gate = xSemaphoreCreateRecursiveMutexStatic(&s_gate_storage);
    const TickType_t wait = s_users < 0 ? 0 : pdMS_TO_TICKS(250);
    return s_gate && xSemaphoreTakeRecursive(s_gate, wait) == pdTRUE;
}

bool ts_file_write_begin(const char *path, uint8_t *held)
{
    if (!on_volume(path, "/sdcard")) return ts_file_use_begin(path, held);
    if (!ts_storage_sd_try_lock()) return false;
    *held = TS_WRITE_SD;
    return true;
}

esp_err_t ts_storage_sd_begin_maintenance(void)
{
    if (!s_gate || xSemaphoreTakeRecursive(s_gate, 0) != pdTRUE)
        return ESP_ERR_INVALID_STATE;
    esp_err_t ret = s_users > 0 ? ts_log_close_sd_file() : ESP_OK;
    if (ret == ESP_OK && reserve_volume(&s_users)) return ESP_OK;
    ts_storage_sd_unlock();
    return ret == ESP_OK ? ESP_ERR_INVALID_STATE : ret;
}

void ts_storage_sd_unlock(void) { xSemaphoreGiveRecursive(s_gate); }
uint64_t ts_storage_sd_generation(void)
{
    return s_generation;
}

/*===========================================================================*/
/*                          SD Card Operations                                */
/*===========================================================================*/

static ts_sd_config_t sd_config(const ts_sd_config_t *config)
{
    ts_sd_config_t cfg = TS_SD_DEFAULT_CONFIG();

    if (config) {
        cfg = *config;
    } else {
        /* Use defaults from Kconfig */
#ifdef CONFIG_TS_STORAGE_SD_MOUNT_POINT
        cfg.mount_point = CONFIG_TS_STORAGE_SD_MOUNT_POINT;
#else
        cfg.mount_point = "/sdcard";
#endif

#ifdef CONFIG_TS_STORAGE_SD_MAX_FREQ_KHZ
        cfg.max_freq_khz = CONFIG_TS_STORAGE_SD_MAX_FREQ_KHZ;
#else
        cfg.max_freq_khz = 20000;
#endif

#if defined(CONFIG_TS_STORAGE_SD_MODE_SPI)
        cfg.mode = TS_SD_MODE_SPI;
#elif defined(CONFIG_TS_STORAGE_SD_MODE_SDIO_1BIT)
        cfg.mode = TS_SD_MODE_SDIO_1BIT;
#else
        cfg.mode = TS_SD_MODE_SDIO_4BIT;
#endif
        cfg.format_if_mount_failed = false;

        /* SDIO GPIO configuration from Kconfig */
#ifdef CONFIG_TS_STORAGE_SD_CMD_GPIO
        cfg.pin_cmd = CONFIG_TS_STORAGE_SD_CMD_GPIO;
#else
        cfg.pin_cmd = -1;
#endif
#ifdef CONFIG_TS_STORAGE_SD_CLK_GPIO
        cfg.pin_clk = CONFIG_TS_STORAGE_SD_CLK_GPIO;
#else
        cfg.pin_clk = -1;
#endif
#ifdef CONFIG_TS_STORAGE_SD_D0_GPIO
        cfg.pin_d0 = CONFIG_TS_STORAGE_SD_D0_GPIO;
#else
        cfg.pin_d0 = -1;
#endif
#ifdef CONFIG_TS_STORAGE_SD_D1_GPIO
        cfg.pin_d1 = CONFIG_TS_STORAGE_SD_D1_GPIO;
#else
        cfg.pin_d1 = -1;
#endif
#ifdef CONFIG_TS_STORAGE_SD_D2_GPIO
        cfg.pin_d2 = CONFIG_TS_STORAGE_SD_D2_GPIO;
#else
        cfg.pin_d2 = -1;
#endif
#ifdef CONFIG_TS_STORAGE_SD_D3_GPIO
        cfg.pin_d3 = CONFIG_TS_STORAGE_SD_D3_GPIO;
#else
        cfg.pin_d3 = -1;
#endif
    }
    return cfg;
}

static void sd_bus(const ts_sd_config_t *cfg, sdmmc_host_t *host, sdmmc_slot_config_t *slot_config)
{
    *host = (sdmmc_host_t)SDMMC_HOST_DEFAULT();
    host->max_freq_khz = cfg->max_freq_khz;

    *slot_config = (sdmmc_slot_config_t)SDMMC_SLOT_CONFIG_DEFAULT();

    if (cfg->mode == TS_SD_MODE_SDIO_1BIT) {
        slot_config->width = 1;
    } else {
        slot_config->width = 4;
    }

    /* Set GPIO pins if specified */
    if (cfg->pin_cmd >= 0) slot_config->cmd = cfg->pin_cmd;
    if (cfg->pin_clk >= 0) slot_config->clk = cfg->pin_clk;
    if (cfg->pin_d0 >= 0) slot_config->d0 = cfg->pin_d0;
    if (cfg->pin_d1 >= 0) slot_config->d1 = cfg->pin_d1;
    if (cfg->pin_d2 >= 0) slot_config->d2 = cfg->pin_d2;
    if (cfg->pin_d3 >= 0) slot_config->d3 = cfg->pin_d3;

    slot_config->flags |= SDMMC_SLOT_FLAG_INTERNAL_PULLUP;
}

static esp_err_t mount_sd_locked(const ts_sd_config_t *config)
{
    if (s_card != NULL) {
        TS_LOGW(TAG, "SD card already mounted");
        return ESP_OK;
    }

    /* 确保之前的状态已清理干净 */
    ts_storage_set_sd_mounted(false, NULL);

    ts_sd_config_t cfg = sd_config(config);
    TS_LOGI(TAG, "Mounting SD card at %s (mode: %d, freq: %d kHz)",
            cfg.mount_point, cfg.mode, cfg.max_freq_khz);
    TS_LOGI(TAG, "SD GPIO: CMD=%d, CLK=%d, D0=%d, D1=%d, D2=%d, D3=%d",
            cfg.pin_cmd, cfg.pin_clk, cfg.pin_d0, cfg.pin_d1, cfg.pin_d2, cfg.pin_d3);

    // 让出 CPU，防止长时间操作阻塞其他任务
    sd_yield_to_wdt();

    esp_vfs_fat_sdmmc_mount_config_t mount_config = {
        .format_if_mount_failed = false,
        .max_files = 10,
        .allocation_unit_size = 8 * 1024,
        .disk_status_check_enable = true
    };

    esp_err_t ret;

    if (cfg.mode == TS_SD_MODE_SPI) {
        /* SPI mode */
        sdmmc_host_t host = SDSPI_HOST_DEFAULT();
        host.max_freq_khz = cfg.max_freq_khz;

        spi_bus_config_t bus_cfg = {
            .mosi_io_num = cfg.pin_mosi,
            .miso_io_num = cfg.pin_miso,
            .sclk_io_num = cfg.pin_clk,
            .quadwp_io_num = -1,
            .quadhd_io_num = -1,
            .max_transfer_sz = 4000,
        };

        ret = spi_bus_initialize(host.slot, &bus_cfg, SDSPI_DEFAULT_DMA);
        if (ret != ESP_OK) {
            TS_LOGE(TAG, "Failed to initialize SPI bus: %s", esp_err_to_name(ret));
            return ret;
        }

        sdspi_device_config_t slot_config = SDSPI_DEVICE_CONFIG_DEFAULT();
        slot_config.gpio_cs = cfg.pin_cs;
        slot_config.host_id = host.slot;

        ret = esp_vfs_fat_sdspi_mount(cfg.mount_point, &host, &slot_config,
                                       &mount_config, &s_card);
    } else {
        /* SDIO mode */
        sdmmc_host_t host;
        sdmmc_slot_config_t slot_config;
        sd_bus(&cfg, &host, &slot_config);
        // 让出 CPU
        sd_yield_to_wdt();

        ret = esp_vfs_fat_sdmmc_mount(cfg.mount_point, &host, &slot_config,
                                       &mount_config, &s_card);

        // 挂载后让出 CPU
        sd_yield_to_wdt();
    }

    if (ret != ESP_OK) {
        // 让出 CPU，确保错误处理期间不阻塞
        sd_yield_to_wdt();

        // 根据错误类型提供更友好的错误信息
        switch (ret) {
            case ESP_ERR_TIMEOUT:
                TS_LOGW(TAG, "No SD card detected - slot may be empty");
                break;
            case ESP_ERR_INVALID_STATE:
                TS_LOGW(TAG, "SD card slot already in use or hardware conflict");
                break;
            case ESP_ERR_NOT_FOUND:
                TS_LOGW(TAG, "SD card not responding or unsupported");
                break;
            case ESP_ERR_NOT_SUPPORTED:
                TS_LOGW(TAG, "SD card format not supported - may need formatting");
                break;
            case ESP_ERR_NO_MEM:
                TS_LOGE(TAG, "Memory allocation failed during mount");
                TS_LOGE(TAG, "This may be caused by:");
                TS_LOGE(TAG, "  - Insufficient heap memory");
                TS_LOGE(TAG, "  - VFS/FATFS resources not properly released from previous unmount");
                TS_LOGE(TAG, "  - Maximum number of FATFS volumes reached (FF_VOLUMES=%d)", FF_VOLUMES);
                /* 打印堆内存信息帮助诊断 */
                TS_LOGE(TAG, "Free heap: %lu bytes, min free: %lu bytes",
                        (unsigned long)esp_get_free_heap_size(),
                        (unsigned long)esp_get_minimum_free_heap_size());
                /* 尝试获取下一个可用的 pdrv */
                {
                    BYTE next_pdrv = 0xFF;
                    esp_err_t pdrv_err = ff_diskio_get_drive(&next_pdrv);
                    TS_LOGE(TAG, "ff_diskio_get_drive() returned %s, pdrv=%d",
                            esp_err_to_name(pdrv_err), (int)next_pdrv);
                }
                /* 转储当前所有注册的 VFS 路径，帮助诊断 VFS 泄漏 */
                TS_LOGE(TAG, "=== Registered VFS paths (check for /sdcard leak) ===");
                esp_vfs_dump_registered_paths(stdout);
                break;
            case ESP_FAIL:
                TS_LOGE(TAG, "Failed to mount filesystem");
                break;
            default:
                TS_LOGE(TAG, "Failed to initialize SD card: %s", esp_err_to_name(ret));
                break;
        }
        s_card = NULL;
        // 给 SDMMC 驱动时间完成清理
        vTaskDelay(pdMS_TO_TICKS(100));
        return ret;
    }

    /* Store mount info */
    strncpy(s_mount_point, cfg.mount_point, sizeof(s_mount_point) - 1);

    ts_storage_set_sd_mounted(true, s_mount_point);
    ++s_generation;

    /* Log card info */
    TS_LOGI(TAG, "SD card mounted:");
    TS_LOGI(TAG, "  Name: %s", s_card->cid.name);
    TS_LOGI(TAG, "  Type: %s", (s_card->ocr & (1 << 30)) ? "SDHC/SDXC" : "SDSC");
    TS_LOGI(TAG, "  Speed: %s", (s_card->csd.tr_speed > 25000000) ? "high speed" : "default");
    TS_LOGI(TAG, "  Size: %lluMB", ((uint64_t)s_card->csd.capacity) * s_card->csd.sector_size / (1024 * 1024));

    return ESP_OK;
}

static esp_err_t unmount_sd_locked(void)
{
    if (s_card == NULL) {
        return ESP_OK;
    }

    if (s_users != -1) return ESP_ERR_INVALID_STATE;
    if (ff_diskio_get_pdrv_card(s_card) == 0xff) return ESP_ERR_INVALID_STATE;
    /* IDF releases the card before unregistering the path, even on a late error. */
    sdmmc_card_t *card = s_card;
    s_card = NULL;
    ++s_generation;
    ts_storage_set_sd_mounted(false, NULL);
    esp_err_t ret = esp_vfs_fat_sdcard_unmount(s_mount_point, card);
    return ret;
}

/* A format may unmount and mount again. Notify listeners just once, after
 * the last directory check, outside the gate and only on an actual change. */
void ts_storage_sd_finish_change(uint64_t before)
{
    bool changed = s_generation != before;
    bool mounted = s_card != NULL;
    char path[sizeof s_mount_point];
    if (changed) memcpy(path, s_mount_point, sizeof path);
    if (s_users == -1) s_users = 0;
    ts_storage_sd_unlock();
    if (changed) ts_event_post(TS_EVENT_BASE_STORAGE,
        mounted ? TS_EVT_STORAGE_SD_MOUNTED : TS_EVT_STORAGE_SD_UNMOUNTED,
        path, strlen(path) + 1, 0);
}

static esp_err_t sd_stats_locked(ts_storage_stats_t *stats)
{
    if (stats == NULL) {
        return ESP_ERR_INVALID_ARG;
    }

    if (s_card == NULL) {
        return ESP_ERR_INVALID_STATE;
    }

    FATFS *fs;
    DWORD free_clusters;

    BYTE drive = ff_diskio_get_pdrv_card(s_card);
    if (drive >= FF_VOLUMES) return ESP_ERR_INVALID_STATE;
    const char volume[] = { '0' + drive, ':', 0 };
    FRESULT res = f_getfree(volume, &free_clusters, &fs);
    if (res != FR_OK) {
        return ESP_FAIL;
    }

    uint64_t total_sectors = (fs->n_fatent - 2) * fs->csize;
    uint64_t free_sectors = free_clusters * fs->csize;
    uint32_t sector_size = s_card->csd.sector_size;

    stats->total_bytes = total_sectors * sector_size;
    stats->free_bytes = free_sectors * sector_size;
    stats->used_bytes = stats->total_bytes - stats->free_bytes;

    return ESP_OK;
}

static esp_err_t describe_card(sdmmc_card_t *card, ts_sd_media_t *media)
{
    if (card->csd.capacity <= 0 || card->csd.sector_size != 512)
        return ESP_ERR_NOT_SUPPORTED;
    media->bytes = (uint64_t)card->csd.capacity * 512;
    /* Below this size FatFs' automatic cluster choice cannot always fit FAT32. */
    media->can_format = media->bytes >= 128ULL * 1024 * 1024;
    uint32_t tag = esp_rom_crc32_le(0, (const uint8_t *)&card->cid, sizeof(card->cid));
    tag = esp_rom_crc32_le(tag, (const uint8_t *)&media->bytes, sizeof(media->bytes));
    snprintf(media->id, sizeof(media->id), "%04X-%04X", (unsigned)(tag >> 16), (unsigned)(tag & 65535));
    return ESP_OK;
}

static const char *fat_name(BYTE type)
{
    return type == FS_FAT32 ? "FAT32" : type == FS_FAT16 ? "FAT16" : type == FS_FAT12 ? "FAT12" : NULL;
}

/* A raw card has no VFS handle yet. A transient logical drive lets FatFs
 * recognise it without publishing a mount or triggering configuration changes. */
static esp_err_t raw_card(ts_sd_media_t *media, const char *expected, void *work, size_t size)
{
    ts_sd_config_t cfg = sd_config(NULL);
    if (cfg.mode == TS_SD_MODE_SPI) return ESP_ERR_NOT_SUPPORTED;
    sdmmc_host_t host;
    sdmmc_slot_config_t slot;
    sd_bus(&cfg, &host, &slot);
    BYTE drive;
    esp_err_t ret = ff_diskio_get_drive(&drive);
    if (ret != ESP_OK) return ret;
    ret = host.init();
    if (ret != ESP_OK) return ret;
    sdmmc_card_t card = {0};
    ret = sdmmc_host_init_slot(host.slot, &slot);
    if (ret != ESP_OK) goto done;
    ret = sdmmc_card_init(&host, &card);
    if (ret != ESP_OK) goto done;
    ret = describe_card(&card, media);
    if (ret != ESP_OK) goto done;
    const char volume[] = { '0' + drive, ':', 0 };
    ff_diskio_register_sdmmc(drive, &card);
    if (!expected) {
        FATFS *fs = heap_caps_calloc(1, sizeof(*fs), MALLOC_CAP_INTERNAL | MALLOC_CAP_DMA);
        if (!fs) ret = ESP_ERR_NO_MEM;
        else {
            FRESULT fr = f_mount(fs, volume, 1);
            if (fr == FR_OK) media->filesystem = fat_name(fs->fs_type);
            else if (fr != FR_NO_FILESYSTEM) ret = ESP_FAIL;
            f_mount(NULL, volume, 0);
            free(fs);
        }
    } else if (strcmp(expected, media->id)) {
        ret = ESP_ERR_NOT_FOUND;
    } else if (!media->can_format) {
        ret = ESP_ERR_NOT_SUPPORTED;
    } else {
        /* Only invalidate an existing GPT signature, only after explicit erase. */
        uint32_t headers[] = {1, (uint32_t)card.csd.capacity - 1};
        for (unsigned i = 0; i < 2; i++) {
            ret = sdmmc_read_sectors(&card, work, headers[i], 1);
            if (ret != ESP_OK) break;
            if (memcmp(work, "EFI PART", 8) == 0) {
                memset(work, 0, 512);
                ret = sdmmc_write_sectors(&card, work, headers[i], 1);
                if (ret != ESP_OK) break;
            }
        }
        if (ret == ESP_OK) {
            const MKFS_PARM options = { .fmt = FM_FAT32, .n_fat = 2 };
            FRESULT fr = f_mkfs(volume, &options, work, size);
            if (fr != FR_OK) ret = fr == FR_WRITE_PROTECTED ? ESP_ERR_NOT_ALLOWED : ESP_FAIL;
            if (ret == ESP_OK) {
                ret = sdmmc_read_sectors(&card, work, 0, 1);
                const uint8_t *mbr = work;
                if (ret == ESP_OK && (mbr[510] != 0x55 || mbr[511] != 0xaa ||
                    (mbr[450] != 0x0b && mbr[450] != 0x0c) || mbr[466] || mbr[482] || mbr[498]))
                    ret = ESP_ERR_INVALID_RESPONSE;
            }
        }
    }
    ff_diskio_unregister(drive);
done:
    host.deinit();
    return ret;
}

esp_err_t ts_storage_sd_inspect(ts_sd_media_t *media, bool probe)
{
    *media = (ts_sd_media_t){0};
    if (!ts_storage_sd_try_lock()) return ESP_ERR_INVALID_STATE;
    esp_err_t ret = ESP_OK;
    if (s_card) {
        media->mounted = true;
        ret = describe_card(s_card, media);
        if (ret == ESP_OK) {
            BYTE drive = ff_diskio_get_pdrv_card(s_card);
            const char volume[] = { '0' + drive, ':', 0 };
            FATFS *fs;
            DWORD free_clusters;
            if (drive == 0xff || f_getfree(volume, &free_clusters, &fs) != FR_OK) ret = ESP_FAIL;
            else {
                media->filesystem = fat_name(fs->fs_type);
                uint64_t end = fs->database + (uint64_t)(fs->n_fatent - 2) * fs->csize;
                uint64_t sectors = media->bytes / 512;
                media->full_partition = fs->volbase && end <= sectors && sectors - end < fs->csize;
            }
        }
    } else if (probe) ret = raw_card(media, NULL, NULL, 0);
    ts_storage_sd_unlock();
    return ret;
}

/* The caller owns the SD gate through unmount, format, remount and verification. */
esp_err_t ts_storage_sd_make_fat32(const char *expected_id, void *work, size_t size)
{
    if (!expected_id || !*expected_id || !work || size < 512) return ESP_ERR_INVALID_ARG;
    if (s_card) {
        ts_sd_media_t current = {0};
        if (describe_card(s_card, &current) != ESP_OK || strcmp(current.id, expected_id))
            return ESP_ERR_NOT_FOUND;
        esp_err_t ret = unmount_sd_locked();
        if (ret != ESP_OK) return ret;
    }
    ts_sd_media_t media = {0};
    return raw_card(&media, expected_id, work, size);
}

/* Formatting owns the gate until the directory pass finishes. Check the
 * mounted volume against the MBR extent, not just the physical card size. */
esp_err_t ts_storage_sd_remount_fat32(ts_sd_media_t *media)
{
    esp_err_t ret = mount_sd_locked(NULL);
    if (ret != ESP_OK) return ret;
    s_user_ejected = false;
    ret = ts_storage_sd_inspect(media, false);
    if (ret != ESP_OK || !media->full_partition || !media->filesystem ||
        strcmp(media->filesystem, "FAT32")) {
        unmount_sd_locked();
        return ESP_ERR_INVALID_RESPONSE;
    }
    return ESP_OK;
}

static esp_err_t sd_info_locked(uint64_t *capacity, size_t *sector_size)
{
    if (s_card == NULL) {
        return ESP_ERR_INVALID_STATE;
    }

    if (capacity) {
        *capacity = (uint64_t)s_card->csd.capacity * s_card->csd.sector_size;
    }

    if (sector_size) {
        *sector_size = s_card->csd.sector_size;
    }

    return ESP_OK;
}

esp_err_t ts_storage_mount_sd(const ts_sd_config_t *config)
{
    if (!ts_storage_sd_try_lock()) return ESP_ERR_INVALID_STATE;
    uint64_t before = s_generation;
    esp_err_t ret = mount_sd_locked(config);
    if (ret == ESP_OK) s_user_ejected = false;
    ts_storage_sd_finish_change(before);
    return ret;
}
esp_err_t ts_storage_unmount_sd(void)
{
    esp_err_t ret = ts_storage_sd_begin_maintenance();
    if (ret != ESP_OK) return ret;
    uint64_t before = s_generation;
    ret = s_card ? unmount_sd_locked() : ESP_ERR_NOT_FOUND;
    /* Even a late VFS error may already have released the driver. */
    if (s_generation != before) s_user_ejected = true;
    ts_storage_sd_finish_change(before);
    return ret;
}
esp_err_t ts_storage_sd_stats(ts_storage_stats_t *stats)
{
    if (!ts_storage_sd_try_lock()) return ESP_ERR_INVALID_STATE;
    esp_err_t ret = sd_stats_locked(stats);
    ts_storage_sd_unlock();
    return ret;
}
esp_err_t ts_storage_sd_info(uint64_t *capacity,size_t *sector_size)
{
    if (!ts_storage_sd_try_lock()) return ESP_ERR_INVALID_STATE;
    esp_err_t ret = sd_info_locked(capacity, sector_size);
    ts_storage_sd_unlock();
    return ret;
}
esp_err_t ts_storage_sd_refresh(void)
{
    /* Never issue a raw status command alongside active filesystem I/O. */
    esp_err_t ret = ts_storage_sd_begin_maintenance();
    if (ret != ESP_OK) return ts_storage_sd_mounted() ? ESP_OK : ret;
    uint64_t before = s_generation;
    if (s_user_ejected && !s_card) ret = ESP_ERR_NOT_FOUND;
    else if (!s_card || sdmmc_get_status(s_card) != ESP_OK) {
        if (s_card) ret = unmount_sd_locked();
        if (ret == ESP_OK) ret = mount_sd_locked(NULL);
    }
    ts_storage_sd_finish_change(before);
    return ret;
}

/* Resolve the actual FAT name; distinguish absence from I/O/driver failure. */
esp_err_t ts_storage_sd_resolve_name(const char *path, char *name, size_t capacity)
{
    if (!path || !name || !capacity) return ESP_ERR_INVALID_ARG;
    TS_FILE_GUARD(access);
    /* The directory pass during initialization already owns the SD gate. */
    if (!ts_file_use_begin(path, &access) && !ts_file_write_begin(path, &access))
        return ESP_ERR_INVALID_STATE;
    esp_err_t ret = ESP_FAIL;
    size_t mount_length = strlen(s_mount_point);
    if (s_card && mount_length && !strncmp(path, s_mount_point, mount_length) && path[mount_length] == '/') {
        BYTE drive = ff_diskio_get_pdrv_card(s_card);
        FILINFO info;
        char fat_path[TS_STORAGE_MAX_PATH];
        if (drive != 0xff) {
            int length = snprintf(fat_path, sizeof(fat_path), "%u:%s", drive, path + mount_length);
            if (length >= 0 && (size_t)length < sizeof(fat_path)) {
                FRESULT result = f_stat(fat_path, &info);
                if (result == FR_OK && strlen(info.fname) < capacity) {
                    strcpy(name, info.fname);
                    ret = ESP_OK;
                } else if (result == FR_NO_FILE || result == FR_NO_PATH) {
                    ret = ESP_ERR_NOT_FOUND;
                }
            }
        }
    }

    return ret;
}
