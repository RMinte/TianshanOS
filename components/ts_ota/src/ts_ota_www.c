/**
 * @file ts_ota_www.c
 * @brief TianShanOS WWW (WebUI) Partition OTA Implementation
 * 
 * Downloads and writes www.bin to the SPIFFS www partition.
 * This is the second step of two-step OTA upgrade.
 * Supports both HTTP download and SD card file sources.
 */

#include <string.h>
#include <stdio.h>
#include <sys/stat.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "esp_log.h"
#include "esp_http_client.h"
#include "esp_heap_caps.h"

#define WWW_FLASH_BUFFER_SIZE       4096
#define WWW_FLASH_ERASE_CHUNK_SIZE  (64 * 1024)
#include "esp_crt_bundle.h"
#include "esp_partition.h"
#include "esp_spiffs.h"
#include "ts_ota.h"
#include "ts_file_usage.h"
#include "ts_event.h"

static const char *TAG = "ts_ota_www";

static _Atomic bool s_www_ota_abort_requested;

// Configuration for current www OTA
typedef struct {
    char url[TS_OTA_WWW_URL_MAX_LEN + 1];  // URL or file path
    bool skip_cert_verify;
    bool from_sdcard;        // true = SD card file, false = HTTP URL
    ts_ota_progress_cb_t progress_cb;
    void *user_data;
} www_ota_config_t;

static www_ota_config_t s_www_config;

// WWW OTA progress tracking
static ts_ota_progress_t s_www_progress = {0};
static SemaphoreHandle_t s_www_progress_mutex = NULL;

// Forward declarations
static void www_ota_task(void *arg);

/**
 * @brief Initialize www OTA module
 */
esp_err_t ts_ota_www_init(void)
{
    if (!s_www_progress_mutex) {
        s_www_progress_mutex = xSemaphoreCreateMutex();
        if (!s_www_progress_mutex) {
            return ESP_ERR_NO_MEM;
        }
    }
    return ESP_OK;
}

/**
 * @brief Update www OTA progress
 */
static void www_ota_update_progress(ts_ota_state_t state, size_t received, size_t total, const char *msg)
{
    if (xSemaphoreTake(s_www_progress_mutex, portMAX_DELAY) == pdTRUE) {
        s_www_progress.state = state;
        s_www_progress.received_size = received;
        s_www_progress.total_size = total;
        if (total > 0) {
            s_www_progress.progress_percent = (received * 100) / total;
        } else {
            s_www_progress.progress_percent = 0;
        }
        snprintf(s_www_progress.status_msg, sizeof(s_www_progress.status_msg), "%s", msg ? msg : "");
        xSemaphoreGive(s_www_progress_mutex);
    }
    
    // Call user callback if set
    if (s_www_config.progress_cb) {
        ts_ota_progress_t progress = {
            .state = state,
            .received_size = received,
            .total_size = total,
            .progress_percent = (total > 0) ? (received * 100 / total) : 0,
        };
        snprintf(progress.status_msg, sizeof(progress.status_msg), "%s", msg ? msg : "");
        s_www_config.progress_cb(&progress, s_www_config.user_data);
    }
}

/**
 * @brief Get www OTA progress
 */
esp_err_t ts_ota_www_get_progress(ts_ota_progress_t *progress)
{
    if (!progress || !s_www_progress_mutex) {
        return ESP_ERR_INVALID_ARG;
    }
    
    if (xSemaphoreTake(s_www_progress_mutex, pdMS_TO_TICKS(100)) == pdTRUE) {
        memcpy(progress, &s_www_progress, sizeof(ts_ota_progress_t));
        xSemaphoreGive(s_www_progress_mutex);
        return ESP_OK;
    }
    return ESP_ERR_TIMEOUT;
}

bool ts_ota_www_is_running(void)
{
    return ts_ota_job() == TS_OTA_JOB_WWW;
}

esp_err_t ts_ota_www_abort(void)
{
    if (!s_www_progress_mutex) return ESP_ERR_INVALID_STATE;
    xSemaphoreTake(s_www_progress_mutex, portMAX_DELAY);
    bool allowed = ts_ota_job() == TS_OTA_JOB_WWW && s_www_progress.state == TS_OTA_STATE_DOWNLOADING;
    if (allowed) s_www_ota_abort_requested = true;
    xSemaphoreGive(s_www_progress_mutex);
    return allowed ? ESP_OK : ESP_ERR_INVALID_STATE;
}

static esp_err_t start_www(const char *source, bool from_sdcard, bool skip_cert_verify,
                           ts_ota_progress_cb_t cb, void *user)
{
    if (!source || !*source || strlen(source) > TS_OTA_WWW_URL_MAX_LEN) return ESP_ERR_INVALID_ARG;
    TS_FILE_GUARD(held);
    if (from_sdcard) {
        if (!strncmp(source, "/www/", 5)) return ESP_ERR_INVALID_ARG;
        if (!ts_file_use_begin(source, &held)) return ESP_ERR_INVALID_STATE;
        struct stat st;
        if (stat(source, &st) || !S_ISREG(st.st_mode)) return ESP_ERR_NOT_FOUND;
    }
    if (!ts_ota_claim(TS_OTA_JOB_WWW)) return ESP_ERR_INVALID_STATE;
    esp_err_t ret = ts_ota_www_init();
    if (ret != ESP_OK) {
        ts_ota_release(TS_OTA_JOB_WWW);
        return ret;
    }
    s_www_ota_abort_requested = false;
    strcpy(s_www_config.url, source);
    s_www_config.from_sdcard = from_sdcard;
    s_www_config.skip_cert_verify = skip_cert_verify;
    s_www_config.progress_cb = cb;
    s_www_config.user_data = user;
    /* The worker owns the job and card reference even if it finishes before
     * xTaskCreate returns. The default task stack stays in internal RAM. */
    if (xTaskCreate(www_ota_task, "ota_www", 8192, (void *)(uintptr_t)held, 5, NULL) != pdPASS) {
        ts_ota_release(TS_OTA_JOB_WWW);
        return ESP_ERR_NO_MEM;
    }
    held = false;
    return ESP_OK;
}

esp_err_t ts_ota_www_start(const char *url, bool skip_cert_verify, ts_ota_progress_cb_t cb, void *user)
{
    return start_www(url, false, skip_cert_verify, cb, user);
}

esp_err_t ts_ota_www_start_sdcard(const char *path, ts_ota_progress_cb_t cb, void *user)
{
    return start_www(path, true, false, cb, user);
}

static esp_err_t open_download(esp_http_client_handle_t *client, size_t *size)
{
    bool http = !strncmp(s_www_config.url, "http://", 7);
    esp_http_client_config_t cfg = {
        .url = s_www_config.url, .timeout_ms = 30000, .buffer_size = WWW_FLASH_BUFFER_SIZE,
        .skip_cert_common_name_check = http || s_www_config.skip_cert_verify,
    };
    if (http) cfg.transport_type = HTTP_TRANSPORT_OVER_TCP;
    else if (!s_www_config.skip_cert_verify) cfg.crt_bundle_attach = esp_crt_bundle_attach;

    *client = esp_http_client_init(&cfg);
    if (!*client) return ESP_ERR_NO_MEM;
    esp_err_t ret = esp_http_client_open(*client, 0);
    if (ret != ESP_OK) return ret;
    int64_t length = esp_http_client_fetch_headers(*client);
    if (length < 0 || esp_http_client_get_status_code(*client) != 200) return ESP_FAIL;
    if (!length && !esp_http_client_is_chunked_response(*client)) return ESP_ERR_INVALID_SIZE;
    if (length > SIZE_MAX) return ESP_ERR_INVALID_SIZE;
    *size = (size_t)length;
    return ESP_OK;
}

static esp_err_t remount_www(const char **stage)
{
    esp_vfs_spiffs_conf_t conf = {
        .base_path="/www", .partition_label="www", .max_files=5, .format_if_mount_failed=false
    };
    *stage = "webui_mount";
    esp_err_t ret = esp_vfs_spiffs_register(&conf);
    if (ret != ESP_OK) return ret;
    *stage = "webui_entry";
    struct stat entry;
    if ((stat("/www/index.html.gz", &entry) && stat("/www/index.html", &entry)) ||
        !S_ISREG(entry.st_mode) || entry.st_size == 0) return ESP_ERR_INVALID_RESPONSE;
    return ESP_OK;
}

/* All sources use the same detach, erase, write, read-back and remount.
 * For chunked HTTP, only the partition bounds the stream until its final chunk. */
static esp_err_t install_www(const uint8_t *image, size_t size, const char **stage)
{
    esp_err_t ret = ESP_OK;
    FILE *file = NULL;
    esp_http_client_handle_t client = NULL;
    uint8_t *buffer = NULL;
    size_t written = 0;
    bool exclusive = false, detached = false;
    *stage = "webui_prepare";
    const esp_partition_t *part = esp_partition_find_first(
        ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_DATA_SPIFFS, "www");
    if (!part) { ret = ESP_ERR_NOT_FOUND; goto cleanup; }
    if (!image && s_www_config.from_sdcard) {
        *stage = "webui_file";
        struct stat st;
        if (stat(s_www_config.url, &st) || st.st_size <= 0 ||
            !(file = fopen(s_www_config.url, "rb"))) {
            ret = ESP_ERR_NOT_FOUND;
            goto cleanup;
        }
        size = (size_t)st.st_size;
    } else if (!image) {
        *stage = "webui_download";
        www_ota_update_progress(TS_OTA_STATE_DOWNLOADING, 0, 0, "正在连接服务器...");
        ret = open_download(&client, &size);
        if (ret != ESP_OK) goto cleanup;
    }
    *stage = "webui_prepare";
    if (size > part->size || (!client && !size)) {
        ret = ESP_ERR_INVALID_SIZE;
        goto cleanup;
    }
    buffer = heap_caps_malloc(WWW_FLASH_BUFFER_SIZE, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if (!buffer) { ret = ESP_ERR_NO_MEM; goto cleanup; }

    /* Stop accepting cancellation before touching the only WebUI partition. */
    www_ota_update_progress(TS_OTA_STATE_WRITING, 0, size, "正在准备 WebUI...");
    if (s_www_ota_abort_requested) { ret = ESP_ERR_INVALID_STATE; goto cleanup; }
    exclusive = ts_www_begin_update();
    if (!exclusive) { *stage = "webui_busy"; ret = ESP_ERR_INVALID_STATE; goto cleanup; }
    *stage = "webui_unmount";
    if (esp_spiffs_mounted("www")) {
        ret = esp_vfs_spiffs_unregister("www");
        if (ret != ESP_OK) goto cleanup;
    }
    detached = true;
    *stage = "webui_erase";
    www_ota_update_progress(TS_OTA_STATE_WRITING, 0, size, "正在擦除分区...");
    for (size_t offset = 0; offset < part->size; offset += WWW_FLASH_ERASE_CHUNK_SIZE) {
        size_t n = part->size - offset;
        if (n > WWW_FLASH_ERASE_CHUNK_SIZE) n = WWW_FLASH_ERASE_CHUNK_SIZE;
        ret = esp_partition_erase_range(part, offset, n);
        if (ret != ESP_OK) goto cleanup;
        vTaskDelay(1);
    }

    size_t reported = 0;
    while (!size || written < size) {
        *stage = "webui_write";
        size_t n = size ? size - written : WWW_FLASH_BUFFER_SIZE;
        if (n > WWW_FLASH_BUFFER_SIZE) n = WWW_FLASH_BUFFER_SIZE;
        if (image) memcpy(buffer, image + written, n);
        else if (file) {
            if (fread(buffer, 1, n, file) != n) { ret = ESP_FAIL; goto cleanup; }
        } else {
            int count = esp_http_client_read(client, (char *)buffer, n);
            if (!count && !size && written && esp_http_client_is_complete_data_received(client)) break;
            if (count <= 0) { *stage = "webui_transfer"; ret = ESP_FAIL; goto cleanup; }
            n = (size_t)count;
        }
        if (n > part->size - written) { ret = ESP_ERR_INVALID_SIZE; goto cleanup; }
        ret = esp_partition_write(part, written, buffer, n);
        if (ret != ESP_OK) goto cleanup;

        *stage = "webui_verify";
        uint8_t check[512];
        for (size_t offset = 0; offset < n; offset += sizeof(check)) {
            size_t len = n - offset;
            if (len > sizeof(check)) len = sizeof(check);
            ret = esp_partition_read(part, written + offset, check, len);
            if (ret != ESP_OK || memcmp(check, buffer + offset, len)) {
                ret = ESP_ERR_INVALID_RESPONSE;
                goto cleanup;
            }
        }
        written += n;
        if (written == size || written - reported >= WWW_FLASH_ERASE_CHUNK_SIZE) {
            www_ota_update_progress(TS_OTA_STATE_WRITING, written, size, "正在写入 WebUI...");
            reported = written;
        }
        vTaskDelay(1);
    }

cleanup:
    if (file) fclose(file);
    if (client) esp_http_client_cleanup(client);
    free(buffer);
    if (detached) {
        const char *mount_stage;
        esp_err_t mounted = remount_www(&mount_stage);
        if (ret == ESP_OK && mounted != ESP_OK) {
            ret = mounted;
            *stage = mount_stage;
        }
    }
    if (exclusive) ts_www_end_update();
    if (ret == ESP_OK) {
        www_ota_update_progress(TS_OTA_STATE_PENDING_REBOOT, written, written, "WebUI 升级完成");
        ts_event_post(TS_EVENT_BASE_OTA, TS_EVENT_OTA_COMPLETED, NULL, 0, 0);
    } else if (!detached && s_www_ota_abort_requested) {
        www_ota_update_progress(TS_OTA_STATE_IDLE, written, size, "已中止");
    } else {
        ESP_LOGE(TAG, "WebUI update failed at %s: %s", *stage, esp_err_to_name(ret));
        www_ota_update_progress(TS_OTA_STATE_ERROR, written, size, *stage);
    }
    return ret;
}

static void www_ota_task(void *arg)
{
    const char *stage;
    install_www(NULL, 0, &stage);
    uint8_t held = (uintptr_t)arg;
    ts_file_use_end(&held);
    ts_ota_release(TS_OTA_JOB_WWW);
    vTaskDelete(NULL);
}

static esp_err_t install_file(const char *path, ts_ota_progress_cb_t cb, void *user)
{
    if (!path || !*path || !strncmp(path, "/www/", 5) || strlen(path) > TS_OTA_WWW_URL_MAX_LEN) return ESP_ERR_INVALID_ARG;
    esp_err_t ret = ts_ota_www_init();
    if (ret == ESP_OK) {
        const char *stage;
        s_www_ota_abort_requested = false;
        strcpy(s_www_config.url, path);
        s_www_config.from_sdcard = true;
        s_www_config.progress_cb = cb;
        s_www_config.user_data = user;
        ret = install_www(NULL, 0, &stage);
    }
    return ret;
}

/* Boot recovery already owns the job and holds the card. */
esp_err_t ts_ota_www_restore_file(const char *path)
{
    if (ts_ota_job() != TS_OTA_JOB_RECOVERY) return ESP_ERR_INVALID_STATE;
    return install_file(path, NULL, NULL);
}

esp_err_t ts_ota_www_flash_file_sync(const char *path, ts_ota_progress_cb_t cb, void *user)
{
    TS_FILE_GUARD(held);
    if (!ts_file_use_begin(path, &held)) return ESP_ERR_INVALID_STATE;
    if (!ts_ota_claim(TS_OTA_JOB_WWW)) return ESP_ERR_INVALID_STATE;
    esp_err_t ret = install_file(path, cb, user);
    ts_ota_release(TS_OTA_JOB_WWW);
    return ret;
}

esp_err_t ts_ota_www_flash_image(const void *data, size_t size, const char **stage)
{
    if (!data || !stage || !size) return ESP_ERR_INVALID_ARG;
    if (ts_ota_job() != TS_OTA_JOB_WWW_UPLOAD) return ESP_ERR_INVALID_STATE;
    esp_err_t ret = ts_ota_www_init();
    if (ret != ESP_OK) return ret;
    s_www_ota_abort_requested = false;
    s_www_config.progress_cb = NULL;
    return install_www(data, size, stage);
}
