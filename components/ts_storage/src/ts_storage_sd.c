/**
 * @file ts_storage_sd.c
 * @brief SD Card Storage Implementation
 *
 * @author TianShanOS Team
 * @version 1.0.0
 * @date 2026-01-15
 */

#include "ts_storage.h"
#include <stdatomic.h>
#include <errno.h>
#include "esp_log.h"
#include "ts_event.h"
#include "esp_vfs_fat.h"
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
static _Atomic uint32_t s_generation;
static bool s_user_ejected;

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
        ESP_LOGW(TAG, "SD card already mounted");
        return ESP_OK;
    }

    /* 确保之前的状态已清理干净 */
    ts_storage_set_sd_mounted(false, NULL);

    ts_sd_config_t cfg = sd_config(config);
    if (!cfg.mount_point || strcmp(cfg.mount_point, "/sdcard")) return ESP_ERR_INVALID_ARG;
    ESP_LOGI(TAG, "Mounting SD card at %s (mode: %d, freq: %d kHz)",
            cfg.mount_point, cfg.mode, cfg.max_freq_khz);
    ESP_LOGI(TAG, "SD GPIO: CMD=%d, CLK=%d, D0=%d, D1=%d, D2=%d, D3=%d",
            cfg.pin_cmd, cfg.pin_clk, cfg.pin_d0, cfg.pin_d1, cfg.pin_d2, cfg.pin_d3);

    // 让出 CPU，防止长时间操作阻塞其他任务
    sd_yield_to_wdt();

    esp_vfs_fat_sdmmc_mount_config_t mount_config = {
        .format_if_mount_failed = false,
        .max_files = TS_SD_MAX_FILES,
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
            ESP_LOGE(TAG, "Failed to initialize SPI bus: %s", esp_err_to_name(ret));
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
        ts_storage_sd_detach();
        ESP_LOGW(TAG, "SD mount failed: %s", esp_err_to_name(ret));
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
    ESP_LOGI(TAG, "SD card mounted:");
    ESP_LOGI(TAG, "  Name: %s", s_card->cid.name);
    ESP_LOGI(TAG, "  Type: %s", (s_card->ocr & (1 << 30)) ? "SDHC/SDXC" : "SDSC");
    ESP_LOGI(TAG, "  Speed: %s", (s_card->csd.tr_speed > 25000000) ? "high speed" : "default");
    ESP_LOGI(TAG, "  Size: %lluMB", ((uint64_t)s_card->csd.capacity) * s_card->csd.sector_size / (1024 * 1024));

    return ESP_OK;
}

static esp_err_t unmount_sd_locked(void)
{
    if (s_card == NULL) {
        return ESP_OK;
    }

    if (ff_diskio_get_pdrv_card(s_card) == 0xff) return ESP_ERR_INVALID_STATE;
    /* IDF releases the card before unregistering the path, even on a late error. */
    sdmmc_card_t *card = s_card;
    s_card = NULL;
    ++s_generation;
    ts_storage_set_sd_mounted(false, NULL);
    esp_err_t ret = esp_vfs_fat_sdcard_unmount(s_mount_point, card);
    ts_storage_sd_detach();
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
    ts_storage_sd_end_check();
    if (changed) ts_event_post(TS_EVENT_BASE_STORAGE,
        mounted ? TS_EVT_STORAGE_SD_MOUNTED : TS_EVT_STORAGE_SD_UNMOUNTED,
        path, strlen(path) + 1, 0);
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
                uint64_t cluster = (uint64_t)fs->csize * s_card->csd.sector_size;
                media->stats.total_bytes = (fs->n_fatent - 2) * cluster;
                media->stats.free_bytes = free_clusters * cluster;
                media->stats.used_bytes = media->stats.total_bytes - media->stats.free_bytes;
                ts_storage_sd_cache(&media->stats, media->bytes);
                media->filesystem = fat_name(fs->fs_type);
                uint64_t end = fs->database + (uint64_t)(fs->n_fatent - 2) * fs->csize;
                uint64_t sectors = media->bytes / 512;
                media->full_partition = fs->volbase && end <= sectors && sectors - end < fs->csize;
            }
        }
    } else if (probe) ret = raw_card(media, NULL, NULL, 0);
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
    if (!ts_storage_sd_begin_check()) return ESP_ERR_INVALID_STATE;
    uint64_t before = s_generation;
    esp_err_t ret = mount_sd_locked(config);
    if (ret == ESP_OK) {
        s_user_ejected = false;
        ts_sd_media_t media;
        ts_storage_sd_inspect(&media, false);
    }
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
    if (!stats) return ESP_ERR_INVALID_ARG;
    *stats = (ts_storage_stats_t){0};
    if (!ts_storage_sd_pin()) {
        if (errno == ENODEV) return ESP_ERR_NOT_FOUND;
        return errno == EBUSY && ts_storage_sd_cached_stats(stats) ? ESP_OK : ESP_ERR_INVALID_STATE;
    }
    ts_sd_media_t media;
    esp_err_t ret = ts_storage_sd_inspect(&media, false);
    if (ret == ESP_OK) *stats = media.stats;
    ts_storage_sd_unpin();
    return ret;
}

esp_err_t ts_storage_sd_info(uint64_t *capacity,size_t *sector_size)
{
    if (!ts_storage_sd_pin()) return ESP_ERR_INVALID_STATE;
    esp_err_t ret = sd_info_locked(capacity, sector_size);
    ts_storage_sd_unpin();
    return ret;
}
esp_err_t ts_storage_sd_refresh(void)
{
    /* Active handles preclude bus commands, but can share mounted FatFs. */
    bool exclusive = ts_storage_sd_begin_check();
    if (!exclusive && !ts_storage_sd_pin())
        return errno == EBUSY ? ESP_ERR_INVALID_STATE : ESP_ERR_NOT_FOUND;

    uint64_t before = s_generation;
    esp_err_t ret = ESP_OK;
    if (s_user_ejected && !s_card) ret = ESP_ERR_NOT_FOUND;
    else if (exclusive && (!s_card || sdmmc_get_status(s_card) != ESP_OK)) {
        if (s_card) ret = unmount_sd_locked();
        if (ret == ESP_OK) ret = mount_sd_locked(NULL);
    }
    ts_sd_media_t media;
    if (ret == ESP_OK) ret = ts_storage_sd_inspect(&media, false);
    if (exclusive) ts_storage_sd_finish_change(before);
    else ts_storage_sd_unpin();
    /* Only the gate can report busy. Driver errors mean the card is unavailable. */
    return ret == ESP_ERR_INVALID_STATE ? ESP_FAIL : ret;
}
