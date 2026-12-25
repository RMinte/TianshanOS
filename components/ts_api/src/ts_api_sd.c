/* SD maintenance is explicit. A failed mount never authorizes an erase. */
#include "ts_api_sd.h"
#include "ts_automation_config.h"
#include "ts_maintenance.h"
#include "ts_security.h"
#include "ts_storage.h"
#include "ts_ota.h"
#include "esp_heap_caps.h"
#include "esp_random.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>

#define ROOT "/sdcard/"
enum { IMAGES, FONTS, CONFIG, AUTOMATION, LOGS, BACKUPS, RECOVERY, COUNT };
static const char *const paths[COUNT] = {
    "images", "fonts", "config", "config/automation", "logs", "backups", "recovery"
};
enum { PREPARE, FORMAT, MOUNT, FILL, VERIFY, DONE };
static const char *const phases[] = { "prepare", "format", "mount", "fill", "verify", "done" };
typedef struct {
    uint32_t seq;
    char card[10];
    bool format, running;
    uint8_t phase, failed;
    uint16_t created, kept, conflicts;
    const char *reason;
} sd_job_t;

static portMUX_TYPE job_lock = portMUX_INITIALIZER_UNLOCKED;
static sd_job_t current;

static sd_job_t snapshot(void)
{
    portENTER_CRITICAL(&job_lock);
    sd_job_t job = current;
    portEXIT_CRITICAL(&job_lock);
    return job;
}

static void publish(sd_job_t *job, unsigned phase)
{
    job->phase = phase;
    portENTER_CRITICAL(&job_lock);
    current = *job;
    portEXIT_CRITICAL(&job_lock);
}

static bool permitted(uint32_t session, bool format)
{
    ts_session_t user;
    return session && ts_security_validate_session(session, &user) == ESP_OK &&
        user.level >= (format ? TS_PERM_ROOT : TS_PERM_ADMIN) && (!format || !ts_maintenance_locked());
}

/* The same short directory list drives inspection, add-only fill and verification. */
static const char *check_entries(sd_job_t *job, cJSON *data)
{
    cJSON *list = data ? cJSON_AddArrayToObject(data, "manifest") : NULL;
    unsigned missing = 0;
    uint16_t conflicts = 0;
    for (unsigned i = 0; i < COUNT; i++) {
        char path[64];
        snprintf(path, sizeof(path), ROOT "%s", paths[i]);
        struct stat st = {0};
        const unsigned bit = 1U << i;
        const char *status;
        if (job) job->failed = i;
        bool blocked = i == AUTOMATION && (conflicts & (1U << CONFIG));
        int rc = blocked ? -1 : stat(path, &st);
        if (blocked || (!rc && !S_ISDIR(st.st_mode))) {
            conflicts |= bit;
            status = "conflict";
            if (job) job->conflicts |= bit;
        } else if (rc == 0) {
            status = "kept";
            if (job && !(job->created & bit)) job->kept |= bit;
        } else if (errno != ENOENT) {
            return "io_error";
        } else {
            status = "missing";
            missing++;
            if (job) {
                if (job->phase == VERIFY) return "verification_failed";
                esp_err_t ret = i == AUTOMATION ? ts_auto_prepare_sd_directory() : ts_storage_mkdir_p(path);
                if (ret != ESP_OK) return "sd_write_interrupted";
                job->created |= bit;
            }
        }
        if (list) {
            cJSON *entry = cJSON_CreateObject();
            cJSON_AddItemToArray(list, entry);
            cJSON_AddStringToObject(entry, "path", paths[i]);
            cJSON_AddStringToObject(entry, "type", "dir");
            cJSON_AddStringToObject(entry, "status", status);
        }
    }
    if (data) {
        cJSON_AddNumberToObject(data, "missing_count", missing);
        cJSON_AddNumberToObject(data, "conflict_count", __builtin_popcount(conflicts));
    }
    if (job) job->failed = COUNT;
    return NULL;
}

static const char *prepare_card(sd_job_t *job, uint32_t session, void *buf)
{
    ts_sd_media_t media;
    if (!permitted(session, job->format)) return "permission_denied";
    if (job->format) {
        /* The driver re-reads the physical card ID immediately before writing. */
        publish(job, FORMAT);
        esp_err_t ret = ts_storage_sd_make_fat32(job->card, buf, 16384);
        if (ret == ESP_ERR_NOT_FOUND) return "card_changed";
        if (ret == ESP_ERR_NOT_ALLOWED) return "write_protected";
        if (ret == ESP_ERR_INVALID_STATE) return "busy";
        if (ret == ESP_ERR_NOT_SUPPORTED) return "unsupported_card";
        if (ret != ESP_OK) return "format_failed";
        publish(job, MOUNT);
        if (ts_storage_sd_remount_fat32(&media) != ESP_OK) return "mount_failed";
    } else if (ts_storage_sd_inspect(&media, false) != ESP_OK) {
        return "io_error";
    }
    if (strcmp(media.id, job->card)) return "card_changed";
    if (!media.mounted) return "not_mounted";
    publish(job, FILL);
    const char *reason = check_entries(job, NULL);
    if (reason) return reason;
    publish(job, VERIFY);
    return check_entries(job, NULL);
}

static void run_prepare(sd_job_t *job, uint32_t session)
{
    if (!job->format) {
        if (!ts_storage_sd_pin()) job->reason = errno == ENODEV ? "not_mounted" : "busy";
        else {
            job->reason = ts_storage_sd_inhibited() ? "busy" : prepare_card(job, session, NULL);
            ts_storage_sd_unpin();
        }
    } else {
        void *buf = heap_caps_malloc(16384, MALLOC_CAP_INTERNAL | MALLOC_CAP_DMA);
        if (!buf) job->reason = "no_memory";
        else {
            esp_err_t ret = ts_storage_sd_begin_maintenance();
            if (ret == ESP_OK) {
                uint64_t generation = ts_storage_sd_generation();
                job->reason = prepare_card(job, session, buf);
                ts_storage_sd_finish_change(generation);
            } else job->reason = ret == ESP_FAIL ? "io_error" : "busy";
            free(buf);
        }
    }
    job->running = false;
    publish(job, job->reason ? job->phase : DONE);
}

static void prepare_task(void *arg)
{
    sd_job_t job = snapshot();
    run_prepare(&job, (uint32_t)(uintptr_t)arg);
    vTaskDelete(NULL);
}

static void add_items(cJSON *obj, const char *name, unsigned mask)
{
    cJSON *items = cJSON_AddArrayToObject(obj, name);
    for (unsigned i = 0; i < COUNT; i++)
        if (mask & (1U << i)) cJSON_AddItemToArray(items, cJSON_CreateString(paths[i]));
}

static void add_operation(cJSON *data, const sd_job_t *job)
{
    if (!job->seq) return;
    cJSON *op = cJSON_AddObjectToObject(data, "operation");
    cJSON_AddNumberToObject(op, "seq", job->seq);
    cJSON_AddStringToObject(op, "card_id", job->card);
    cJSON_AddStringToObject(op, "mode", job->format ? "format" : "fill");
    cJSON_AddBoolToObject(op, "running", job->running);
    cJSON_AddStringToObject(op, "phase", phases[job->phase]);
    bool partial = job->conflicts || (job->reason && (job->created || (job->format && job->phase >= MOUNT)));
    cJSON_AddStringToObject(op, "result", job->running ? "running" : partial ? "partial" : job->reason ? "failed" : "success");
    cJSON *done = cJSON_AddArrayToObject(op, "completed_phases");
    for (unsigned i = 0; i < job->phase; i++)
        if (job->format || (i != FORMAT && i != MOUNT)) cJSON_AddItemToArray(done, cJSON_CreateString(phases[i]));
    if (job->reason) {
        cJSON_AddStringToObject(op, "reason", job->reason);
        cJSON_AddStringToObject(op, "failed_phase", phases[job->phase]);
        if (job->failed < COUNT) cJSON_AddStringToObject(op, "failed_item", paths[job->failed]);
    }
    if (!job->running) {
        add_items(op, "created", job->created);
        add_items(op, "kept", job->kept);
        add_items(op, "conflicts", job->conflicts);
    }
}

static esp_err_t denied(ts_api_result_t *result, const char *reason)
{
    ts_api_result_error(result, TS_API_ERR_NO_PERMISSION, reason);
    return ESP_ERR_NOT_ALLOWED;
}

esp_err_t ts_api_sd_no_session(const cJSON *params, ts_api_result_t *result)
{
    return denied(result, "permission_denied");
}

esp_err_t ts_api_sd_eject(const cJSON *params, uint32_t session, ts_api_result_t *result)
{
    (void)params;
    ts_session_t user = {0};
    if (session && (ts_security_validate_session(session, &user) != ESP_OK || user.level < TS_PERM_ADMIN))
        return denied(result, "permission_denied");
    bool preparing = snapshot().running;
    esp_err_t ret = preparing ? ESP_ERR_INVALID_STATE :
                    ts_auto_config_eject_sd(session && user.level >= TS_PERM_ROOT);
    if (ret == ESP_ERR_NOT_ALLOWED) return denied(result, "sd_automation_protected");
    if (ret == ESP_ERR_INVALID_STATE || ret == TS_SD_OTA_BUSY || ret == TS_SD_FONT_BUSY) {
        ts_api_result_error(result, TS_API_ERR_BUSY, preparing ? "sd_prepare_running" :
            ret == TS_SD_OTA_BUSY ? "sd_ota_running" : ret == TS_SD_FONT_BUSY ? "sd_font_in_use" : "storage_busy");
        return ESP_ERR_INVALID_STATE;
    }
    if (ret == ESP_ERR_NOT_FOUND) {
        ts_api_result_error(result, TS_API_ERR_NOT_FOUND, "SD card not mounted");
        return ret;
    }
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_INTERNAL, ret == ESP_ERR_NOT_FINISHED ?
            "sd_automation_unconfirmed" : "sd_eject_failed");
        return ret;
    }
    cJSON *data = cJSON_CreateObject();
    if (!data) return ESP_ERR_NO_MEM;
    cJSON_AddStringToObject(data, "status", "unmounted");
    ts_api_result_ok(result, data);
    return ESP_OK;
}

/* HTTP queries decode 1 as a number and true as a string. */
static bool requested(const cJSON *params, const char *name)
{
    const cJSON *value = cJSON_GetObjectItem(params, name);
    return cJSON_IsTrue(value) || (cJSON_IsNumber(value) && value->valuedouble == 1) ||
           (cJSON_IsString(value) && !strcmp(value->valuestring, "true"));
}

esp_err_t ts_api_sd_inspect(const cJSON *params, uint32_t session, ts_api_result_t *result)
{
    if (!permitted(session, false)) return denied(result, "permission_denied");
    cJSON *data = cJSON_CreateObject();
    if (!data) return ESP_ERR_NO_MEM;
    sd_job_t job = snapshot();
    add_operation(data, &job);
    if (requested(params, "status")) {
        ts_api_result_ok(result, data);
        return ESP_OK;
    }
    ts_sd_media_t media = {0};
    const char *state = "unmounted";
    if (ts_storage_sd_pin()) {
        if (ts_storage_sd_inspect(&media, false) != ESP_OK) state = "io_error";
        else {
            const char *error = check_entries(NULL, data);
            state = error ? error : "mounted";
            const char *notice = ts_ota_recovery_notice();
            if (notice) cJSON_AddStringToObject(data, "recovery_notice", notice);
        }
        ts_storage_sd_unpin();
    } else if (errno == EBUSY) {
        state = "busy";
        media.bytes = ts_storage_sd_cached_stats(&media.stats);
    } else if (requested(params, "probe")) {
        if (!ts_storage_sd_begin_check()) state = "busy";
        else {
            esp_err_t ret = ts_storage_sd_inspect(&media, true);
            ts_storage_sd_end_check();
            if (ret == ESP_OK) state = media.filesystem ? "mountable" : "filesystem_unavailable";
            else state = ret == ESP_ERR_TIMEOUT || ret == ESP_ERR_NOT_FOUND ? "no_response" :
                         ret == ESP_ERR_NOT_SUPPORTED ? "unsupported_card" : "io_error";
        }
    }
    if (media.stats.total_bytes) {
        cJSON_AddNumberToObject(data, "free_bytes", media.stats.free_bytes);
        cJSON_AddNumberToObject(data, "used_bytes", media.stats.used_bytes);
        cJSON_AddBoolToObject(data, "cached", media.stats.cached);
    }
    cJSON_AddStringToObject(data, "media_state", state);
    cJSON_AddBoolToObject(data, "mounted", ts_storage_sd_mounted());
    if (media.id[0]) cJSON_AddStringToObject(data, "card_id", media.id);
    if (media.bytes) cJSON_AddNumberToObject(data, "capacity_bytes", media.bytes);
    else cJSON_AddNullToObject(data, "capacity_bytes");
    if (!cJSON_HasObjectItem(data, "free_bytes")) cJSON_AddNullToObject(data, "free_bytes");
    if (media.filesystem) cJSON_AddStringToObject(data, "filesystem", media.filesystem);
    cJSON_AddBoolToObject(data, "maintenance_locked", ts_maintenance_locked());
    cJSON *actions = cJSON_AddObjectToObject(data, "actions");
    bool available = !job.running && !ts_storage_sd_inhibited();
    bool mounted = !strcmp(state, "mounted");
    cJSON_AddBoolToObject(actions, "fill", available && mounted);
    cJSON_AddBoolToObject(actions, "format", available && (mounted || !strcmp(state, "filesystem_unavailable")) &&
                         media.can_format && permitted(session, true));
    ts_api_result_ok(result, data);
    return ESP_OK;
}

esp_err_t ts_api_sd_prepare(const cJSON *params, uint32_t session, ts_api_result_t *result)
{
    const char *mode = cJSON_GetStringValue(cJSON_GetObjectItem(params, "mode"));
    const char *id = cJSON_GetStringValue(cJSON_GetObjectItem(params, "card_id"));
    bool format = mode && !strcmp(mode, "format");
    if (!mode || (!format && strcmp(mode, "fill")) || !id || strlen(id) != 9 ||
        (format && !cJSON_IsTrue(cJSON_GetObjectItem(params, "confirm_erase")))) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_request");
        return ESP_ERR_INVALID_ARG;
    }
    if (!permitted(session, format)) return denied(result, format && ts_maintenance_locked() ? "maintenance_locked" : "permission_denied");
    if (ts_storage_sd_inhibited()) {
        ts_api_result_error(result, TS_API_ERR_BUSY, "busy");
        return ESP_ERR_INVALID_STATE;
    }
    sd_job_t job = {.running=true, .format=format, .failed=COUNT};
    memcpy(job.card, id, sizeof(job.card));
    job.seq = esp_random() | 1;
    portENTER_CRITICAL(&job_lock);
    bool busy = current.running;
    if (!busy) current = job;
    portEXIT_CRITICAL(&job_lock);
    if (busy) {
        ts_api_result_error(result, TS_API_ERR_BUSY, "busy");
        return ESP_ERR_INVALID_STATE;
    }
    /* Seven directory checks need no file copies or background task. */
    if (!format) {
        run_prepare(&job, session);
    } else if (xTaskCreate(prepare_task, "sd_prepare", 6144, (void *)(uintptr_t)session, 4, NULL) != pdPASS) {
        job.running = false;
        job.reason = "no_memory";
        publish(&job, PREPARE);
        ts_api_result_error(result, TS_API_ERR_NO_MEM, "Memory allocation failed");
        return ESP_ERR_NO_MEM;
    }
    cJSON *data = cJSON_CreateObject();
    if (!data) return ESP_ERR_NO_MEM;
    add_operation(data, &job);
    ts_api_result_ok(result, data);
    return ESP_OK;
}
