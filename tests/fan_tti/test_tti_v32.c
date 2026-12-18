/* Host ASan+UBSan acceptance tests for TianshanOS v3.2 (F1-F11). */
#include <assert.h>
#include <math.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "ts_fan.h"
#include "ts_temp_source.h"
#include "ts_fan_overlay.h"
#include "cJSON.h"

typedef void *ts_pwm_handle_t;
typedef void *ts_gpio_handle_t;
typedef int nvs_handle_t;
#define FAN_NVS_NAMESPACE "fan_config"
#define FAN_CONFIG_VERSION 2
#define NVS_READWRITE 1
#define NVS_READONLY 0
#define pdTRUE 1
#define portTICK_PERIOD_MS 1
#define TS_LOGD(...) ((void)0)
#define TS_LOGI(...) ((void)0)
#define TS_LOGW(...) ((void)0)
#define TS_LOGE(...) ((void)0)
#define ESP_ERR_INVALID_SIZE 0x104
#define TS_AUTO_NAME_MAX_LEN 64
#define TS_VARIABLE_WATCH_MAX 8
#define TS_AUTO_VAL_BOOL 0
#define TS_AUTO_VAL_FLOAT 1
#define TS_AUTO_VAL_INT 2
#define TS_AUTO_VAL_STRING 3

#include "../fan_review/mutex_host.h"
#include "fan_types.inc"
#include "temp_types.inc"

static fan_instance_t s_fans[TS_FAN_MAX];
static atomic_uint_fast32_t s_tach_count[TS_FAN_MAX];
static temp_source_state_t s_state;
static atomic_uint s_auto_binding_revision = 1;
static pthread_mutex_t s_auto_binding_commit_lock = PTHREAD_MUTEX_INITIALIZER;
static bool s_auto_temp_enabled = true;
static bool s_pwm_ramp_ready = true;
static atomic_int_least64_t s_now_us = 100000000LL; /* 100s */

static int64_t esp_timer_get_time(void) { return atomic_load(&s_now_us); }
static uint32_t xTaskGetTickCount(void) { return (uint32_t)(esp_timer_get_time() / 1000); }
static void set_time_ms(int64_t ms) { atomic_store(&s_now_us, ms * 1000LL); }
static void set_time_us(int64_t us) { atomic_store(&s_now_us, us); }

#include "../fan_monitor/overlay_host.h"
static host_esp_timer_t s_update_timer_obj = { .armed = true };
static esp_timer_handle_t s_update_timer = &s_update_timer_obj;

/* ---------------- Real watch-mirror host harness (for F6) ---------------- */
typedef struct {
    int type;
    union {
        bool bool_val;
        double float_val;
        int64_t int_val;
    };
} ts_auto_value_t;

typedef struct {
    char name[TS_AUTO_NAME_MAX_LEN];
    ts_auto_value_t value;
    int64_t last_update_ms;
} ts_auto_variable_t;

typedef struct {
    ts_auto_variable_t *variables;
    int count;
    int capacity;
    pthread_mutex_t mutex_obj;
    SemaphoreHandle_t mutex;
    bool initialized;
} ts_variable_ctx_t;

static ts_auto_variable_t s_var_storage[16];
static ts_variable_ctx_t s_var_ctx = {
    .variables = s_var_storage,
    .count = 0,
    .capacity = 16,
    .mutex_obj = PTHREAD_MUTEX_INITIALIZER,
    .mutex = &s_var_ctx.mutex_obj,
    .initialized = false,
};

static int var_sem_take(SemaphoreHandle_t m, int timeout) {
    if (timeout == 0) return pthread_mutex_trylock(m) == 0 ? 1 : 0;
    return pthread_mutex_lock(m) == 0 ? 1 : 0;
}
static int var_sem_give(SemaphoreHandle_t m) {
    return pthread_mutex_unlock(m) == 0 ? 1 : 0;
}

#define xSemaphoreTake var_sem_take
#define xSemaphoreGive var_sem_give
#include "var_watch_core.inc"
#undef xSemaphoreTake
#undef xSemaphoreGive

static int find_variable_index(const char *name) {
    for (int i = 0; i < s_var_ctx.count; ++i) {
        if (strcmp(s_var_ctx.variables[i].name, name) == 0) return i;
    }
    return -1;
}

static void host_var_init(bool init) {
    pthread_mutex_lock(&s_var_ctx.mutex_obj);
    s_var_ctx.initialized = init;
    if (init) watch_resync_all_locked();
    pthread_mutex_unlock(&s_var_ctx.mutex_obj);
}

static void host_var_set_float(const char *name, double val, int64_t ts_ms) {
    pthread_mutex_lock(&s_var_ctx.mutex_obj);
    int idx = find_variable_index(name);
    if (idx < 0) {
        assert(s_var_ctx.count < s_var_ctx.capacity);
        idx = s_var_ctx.count++;
        strncpy(s_var_ctx.variables[idx].name, name, TS_AUTO_NAME_MAX_LEN - 1);
    }
    s_var_ctx.variables[idx].value.type = TS_AUTO_VAL_FLOAT;
    s_var_ctx.variables[idx].value.float_val = val;
    s_var_ctx.variables[idx].last_update_ms = ts_ms;
    watch_sync_var_locked(&s_var_ctx.variables[idx]);
    pthread_mutex_unlock(&s_var_ctx.mutex_obj);
}

static void host_var_unregister(const char *name) {
    pthread_mutex_lock(&s_var_ctx.mutex_obj);
    int idx = find_variable_index(name);
    if (idx >= 0) {
        for (int i = idx; i + 1 < s_var_ctx.count; ++i) {
            s_var_ctx.variables[i] = s_var_ctx.variables[i + 1];
        }
        s_var_ctx.count--;
        watch_invalidate_name_locked(name);
    }
    pthread_mutex_unlock(&s_var_ctx.mutex_obj);
}

/* ---------------- temp_source host stubs ---------------- */
typedef struct {
    int64_t last_update_ms;
    ts_auto_value_t value;
} ts_variable_info_t;

static bool host_force_var_busy = false;
static bool host_force_var_missing = false;
static bool host_bypass_watch = false;

static esp_err_t host_watch_read_proxy(const char *name, double *out_val, int64_t *out_ms, bool *out_num) {
    if (host_force_var_missing) return ESP_ERR_NOT_FOUND;
    if (host_bypass_watch) return ESP_ERR_NOT_SUPPORTED;
    return ts_variable_watch_read(name, out_val, out_ms, out_num);
}

static esp_err_t ts_variable_get_info(const char *name, ts_variable_info_t *info) {
    if (host_force_var_missing) return ESP_ERR_NOT_FOUND;
    pthread_mutex_lock(&s_var_ctx.mutex_obj);
    int idx = find_variable_index(name);
    if (idx < 0) { pthread_mutex_unlock(&s_var_ctx.mutex_obj); return ESP_ERR_NOT_FOUND; }
    info->last_update_ms = s_var_ctx.variables[idx].last_update_ms;
    info->value = s_var_ctx.variables[idx].value;
    pthread_mutex_unlock(&s_var_ctx.mutex_obj);
    return ESP_OK;
}

static esp_err_t ts_variable_get_info_try(const char *name, ts_variable_info_t *info) {
    if (host_force_var_busy) return ESP_ERR_TIMEOUT;
    if (host_force_var_missing) return ESP_ERR_NOT_FOUND;
    if (pthread_mutex_trylock(&s_var_ctx.mutex_obj) != 0) return ESP_ERR_TIMEOUT;
    int idx = find_variable_index(name);
    if (idx < 0) { pthread_mutex_unlock(&s_var_ctx.mutex_obj); return ESP_ERR_NOT_FOUND; }
    info->last_update_ms = s_var_ctx.variables[idx].last_update_ms;
    info->value = s_var_ctx.variables[idx].value;
    pthread_mutex_unlock(&s_var_ctx.mutex_obj);
    return ESP_OK;
}

static bool ts_variable_exists(const char *name) { (void)name; return true; }
static esp_err_t save_bound_vars_to_nvs(void) { return ESP_OK; }
static esp_err_t save_bound_variable_to_nvs(const char *name) { (void)name; return ESP_OK; }
static void export_temp_config_to_sdcard(void) {}
static void publish_temp_event(int16_t a, ts_temp_source_type_t b, int16_t c, ts_temp_source_type_t d) {
    (void)a; (void)b; (void)c; (void)d;
}

static pthread_mutex_t s_temp_mux = PTHREAD_MUTEX_INITIALIZER;
static int temp_sem_take(SemaphoreHandle_t m, int timeout) {
    (void)m;
    if (timeout == 0) return pthread_mutex_trylock(&s_temp_mux) == 0 ? 1 : 0;
    return pthread_mutex_lock(&s_temp_mux) == 0 ? 1 : 0;
}
static int temp_sem_give(SemaphoreHandle_t m) {
    (void)m;
    return pthread_mutex_unlock(&s_temp_mux) == 0 ? 1 : 0;
}

#define ts_variable_watch_read host_watch_read_proxy
#define xSemaphoreTake temp_sem_take
#define xSemaphoreGive temp_sem_give
#include "temp_core.inc"
#undef xSemaphoreTake
#undef xSemaphoreGive
#undef ts_variable_watch_read

/* ---------------- PWM / NVS / Config host stubs ---------------- */
static esp_err_t host_pwm_err = ESP_OK;
static unsigned host_pwm_writes = 0;
static void (*host_pwm_write_hook)(void);
static uint32_t host_pwm_raw = 0;
static float host_pwm_pct = 0.0f;

static esp_err_t ts_pwm_set_duty(ts_pwm_handle_t pwm, float duty) {
    (void)pwm;
    host_pwm_writes++;
    if (host_pwm_err == ESP_OK) {
        host_pwm_pct = duty;
        host_pwm_raw = (uint32_t)(duty * FAN_PWM_MAX_RAW / 100.0f);
    }
    return host_pwm_err;
}

static esp_err_t ts_pwm_set_duty_raw(ts_pwm_handle_t pwm, uint32_t raw) {
    (void)pwm;
    host_pwm_writes++;
    if (host_pwm_err == ESP_OK) {
        host_pwm_raw = raw;
        if (host_pwm_write_hook) host_pwm_write_hook();
        host_pwm_pct = raw * 100.0f / FAN_PWM_MAX_RAW;
    }
    return host_pwm_err;
}

static fan_nvs_config_t host_saved_nvs;
static bool host_have_nvs = false;
static uint8_t host_saved_tti = 0;
static bool host_have_tti_nvs = false;
static esp_err_t host_nvs_commit_err = ESP_OK;
static unsigned host_nvs_commits = 0;
static void (*host_nvs_write_hook)(const char *key);
static pthread_mutex_t host_nvs_mtx = PTHREAD_MUTEX_INITIALIZER;

static esp_err_t nvs_open(const char *ns, int mode, nvs_handle_t *h) { (void)ns; (void)mode; *h = 1; return ESP_OK; }
static esp_err_t nvs_set_blob(nvs_handle_t h, const char *k, const void *d, size_t l) {
    (void)h; (void)l;
    if (host_nvs_write_hook) host_nvs_write_hook(k);
    pthread_mutex_lock(&host_nvs_mtx);
    if (strcmp(k, "fan0") == 0) { host_saved_nvs = *(const fan_nvs_config_t *)d; host_have_nvs = true; }
    pthread_mutex_unlock(&host_nvs_mtx);
    return ESP_OK;
}
static esp_err_t nvs_get_blob(nvs_handle_t h, const char *k, void *d, size_t *l) {
    (void)h; (void)l;
    pthread_mutex_lock(&host_nvs_mtx);
    if (!host_have_nvs || strcmp(k, "fan0") != 0) {
        pthread_mutex_unlock(&host_nvs_mtx);
        return ESP_ERR_NOT_FOUND;
    }
    memcpy(d, &host_saved_nvs, sizeof(host_saved_nvs));
    pthread_mutex_unlock(&host_nvs_mtx);
    return ESP_OK;
}
static esp_err_t nvs_set_u8(nvs_handle_t h, const char *k, uint8_t v) {
    (void)h;
    pthread_mutex_lock(&host_nvs_mtx);
    if (strcmp(k, "fan0_tti") == 0) { host_saved_tti = v; host_have_tti_nvs = true; }
    pthread_mutex_unlock(&host_nvs_mtx);
    return ESP_OK;
}
static esp_err_t nvs_get_u8(nvs_handle_t h, const char *k, uint8_t *v) {
    (void)h;
    pthread_mutex_lock(&host_nvs_mtx);
    if (!host_have_tti_nvs || strcmp(k, "fan0_tti") != 0) {
        pthread_mutex_unlock(&host_nvs_mtx);
        return ESP_ERR_NOT_FOUND;
    }
    *v = host_saved_tti;
    pthread_mutex_unlock(&host_nvs_mtx);
    return ESP_OK;
}
static esp_err_t nvs_commit(nvs_handle_t h) {
    (void)h;
    pthread_mutex_lock(&host_nvs_mtx);
    host_nvs_commits++;
    esp_err_t e = host_nvs_commit_err;
    pthread_mutex_unlock(&host_nvs_mtx);
    return e;
}
static void nvs_close(nvs_handle_t h) { (void)h; }
#define TS_CONFIG_MODULE_FAN 5
static bool ts_config_module_is_registered(int m) { (void)m; return false; }
static esp_err_t ts_config_module_persist(int m) { (void)m; return ESP_OK; }

static void bind_gpu(void)
{
    ts_temp_bound_var_t gpu = {.name = "gpu.tj", .weight = 1};
    assert(ts_temp_bind_variables(&gpu, 1) == ESP_OK);
}

/* F11: change the binding after the temperature lock is released, before
 * the caller takes the fan lock. Hand the original snapshot to the driver. */
static bool host_rebind_after_read;
static void host_read_auto_binding(ts_temp_auto_sample_t *sample)
{
    ts_temp_read_auto_binding(sample);
    if (!host_rebind_after_read) return;
    host_rebind_after_read = false;
    assert(sample->result == TS_TEMP_AUTO_VALID);
    assert(sample->binding_revision == ts_temp_auto_binding_revision());
    bind_gpu();
    assert(sample->binding_revision != ts_temp_auto_binding_revision());
}

static esp_err_t update_pwm(fan_instance_t *fan, uint8_t duty);
#define ts_temp_read_auto_binding host_read_auto_binding
#include "fan_core.inc"
#undef ts_temp_read_auto_binding

#define TS_API_ERR_INVALID_ARG 1
#define TS_API_ERR_NO_PERMISSION 3
#define TS_API_ERR_HARDWARE 9
typedef struct { int code; cJSON *data; const char *message; } ts_api_result_t;
static void ts_api_result_error(ts_api_result_t *r, int code, const char *msg) { r->code = code; r->message = msg; }
static void ts_api_result_ok(ts_api_result_t *r, cJSON *data) { r->code = 0; r->data = data; }
#include "api_core.inc"

/* ---------------- License hook helper ---------------- */
static bool host_tti_licensed = true;
static bool host_license_provider(void) { return host_tti_licensed; }

/* ---------------- Common reset & stepping helpers ---------------- */
static void reset_env(int init_duty, double init_temp_c) {
    s_host_timer_count = 0;
    memset(s_host_timers, 0, sizeof(s_host_timers));
    memset(overlay_deadlines, 0, sizeof(overlay_deadlines));
    memset(&s_state, 0, sizeof(s_state));
    memset(s_fans, 0, sizeof(s_fans));
    memset(s_horizon_active, 0, sizeof(s_horizon_active));
    memset(s_horizon_slots, 0, sizeof(s_horizon_slots));
    s_var_ctx.count = 0;
    s_var_ctx.initialized = true;
    s_watch_count = 0;
    s_watch_revision = 0;
    memset(s_watch_slots, 0, sizeof(s_watch_slots));

    s_state.initialized = true;
    s_state.mutex = (SemaphoreHandle_t)1;
    s_auto_temp_enabled = true;
    s_pwm_ramp_ready = true;
    host_power_policy_normal = true;
    host_force_var_busy = false;
    host_force_var_missing = false;
    host_bypass_watch = false;
    host_pwm_err = ESP_OK;
    host_pwm_writes = 0;
    host_pwm_write_hook = NULL;
    host_nvs_commit_err = ESP_OK;
    host_nvs_commits = 0;
    host_have_nvs = false;
    host_have_tti_nvs = false;
    host_tti_licensed = true;
    ts_fan_tti_set_license_provider(host_license_provider);

    overlay_boot[0] = 0x11223344u;
    overlay_boot[1] = 0x55667788u;
    esp_timer_create_args_t da = { .callback = overlay_deadline_callback, .arg = (void *)0, .name = "ov0" };
    assert(esp_timer_create(&da, &overlay_deadlines[0]) == ESP_OK);

    set_time_ms(10000);
    host_var_set_float("cpu.tj", init_temp_c, 10000);
    ts_temp_bound_var_t bv = { .name = "cpu.tj", .weight = 1.0f };
    assert(ts_temp_bind_variables(&bv, 1) == ESP_OK);

    fan_instance_t *f = &s_fans[0];
    f->initialized = true;
    f->enabled = true;
    f->pwm = (void *)1;
    f->mode = TS_FAN_MODE_AUTO;
    f->tti_enabled = true;
    f->config.min_duty = 10;
    f->config.max_duty = 100;
    f->config.hysteresis = 20;
    f->config.min_interval = 1000;
    f->config.curve_points = 4;
    ts_fan_curve_point_t pts[] = { {300, 10}, {500, 20}, {700, 60}, {850, 90} };
    memcpy(f->config.curve, pts, sizeof(pts));
    reset_adaptive_auto_state(f);
    assert(update_pwm(f, (uint8_t)init_duty) == ESP_OK);
    f->requested_duty = (uint8_t)init_duty;
    f->auto_duty = (uint8_t)init_duty;
    f->overlay_config = 1;
    ts_fan_tti_note_host_activity();
}

static void step_1s(int64_t ms, double temp_c, bool report) {
    set_time_ms(ms);
    if (report) host_var_set_float("cpu.tj", temp_c, ms);
    host_fire_due_timers();
    fan_update_callback(NULL);
}

static void step_200ms(int64_t ms, double temp_c, bool report) {
    set_time_ms(ms);
    if (report) host_var_set_float("cpu.tj", temp_c, ms);
    host_fire_due_timers();
    fan_pwm_ramp_callback(NULL);
}

static ts_fan_overlay_command_t make_cmd(uint32_t seq, uint8_t target, int64_t start_by_ms, int64_t expires_ms) {
    ts_fan_overlay_command_t c = {
        .boot = { overlay_boot[0], overlay_boot[1] },
        .config = s_fans[0].overlay_config,
        .owner = 42,
        .seq = seq,
        .start_by_ms = start_by_ms,
        .expires_ms = expires_ms,
        .target_pp = target,
    };
    return c;
}

static esp_err_t release_lease(uint32_t owner, uint32_t seq) {
    ts_fan_overlay_command_t c = {
        .boot = { overlay_boot[0], overlay_boot[1] },
        .config = s_fans[0].overlay_config,
        .owner = owner,
        .seq = seq,
    };
    return ts_fan_target_lease_release(0, &c);
}

/* =========================================================================
 * F1: Cancel queued pending during smooth AUTO return — 300-step equivalence
 * ========================================================================= */
static void test_F1_queue_cancel_equivalence(void) {
    const int64_t cancel_times[] = { 17000, 17001, 17010, 18000 };
    /* Baseline: no queued command during return */
    uint16_t base_raw[300];
    int64_t base_restore_applied = 0;

    reset_env(90, 40.0);
    step_1s(11000, 40.0, true);
    ts_fan_overlay_command_t c1 = make_cmd(1, 90, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    step_1s(12000, 40.0, true);
    assert(s_fans[0].overlay.active.command.seq == 1);
    /* Release at 15000 -> starts smooth return from 90% down toward AUTO ~10% */
    set_time_ms(15000);
    assert(release_lease(42, 1) == ESP_OK);
    assert(s_fans[0].overlay.restore_pending && s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
    base_restore_applied = s_fans[0].overlay.restore_applied_ms;
    assert(base_restore_applied == 15000);
    for (int k = 0; k < 300; ++k) {
        int64_t t = 15200 + k * 200LL;
        step_200ms(t, 40.0, (t % 1000) == 0);
        if ((t % 1000) == 0) step_1s(t, 40.0, false);
        base_raw[k] = s_fans[0].applied_raw;
    }
    assert(!s_fans[0].overlay.restore_pending);
    assert(s_fans[0].overlay.restore_outcome == FAN_RESTORE_TARGET_REACHED);

    /* Compare with queued seq=2 at 16500 cancelled at 17000/17001/17010/18000 */
    for (size_t ci = 0; ci < sizeof(cancel_times) / sizeof(cancel_times[0]); ++ci) {
        int64_t ct = cancel_times[ci];
        reset_env(90, 40.0);
        step_1s(11000, 40.0, true);
        c1 = make_cmd(1, 90, 13000, 25000);
        assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
        step_1s(12000, 40.0, true);
        set_time_ms(15000);
        assert(release_lease(42, 1) == ESP_OK);
        int64_t ra0 = s_fans[0].overlay.restore_applied_ms;
        assert(ra0 == base_restore_applied);

        bool queued = false, cancelled = false;
        for (int k = 0; k < 300; ++k) {
            int64_t t = 15200 + k * 200LL;
            if (!queued && t >= 16400) {
                set_time_ms(16500);
                ts_fan_overlay_command_t c2 = make_cmd(2, 60, 19000, 28000);
                assert(ts_fan_target_lease_set(0, &c2) == ESP_OK);
                queued = true;
            }
            if (queued && !cancelled && ct == 17000 && t == 17000) {
                set_time_ms(ct);
                unsigned w_before = host_pwm_writes;
                assert(release_lease(42, 2) == ESP_OK);
                assert(host_pwm_writes == w_before); /* ZERO extra PWM write on pending-only cancel */
                assert(s_fans[0].overlay.restore_applied_ms == ra0); /* Unchanged */
                cancelled = true;
            }
            step_200ms(t, 40.0, (t % 1000) == 0);
            if ((t % 1000) == 0) {
                step_1s(t, 40.0, false);
                if (queued && !cancelled && ct > 17000 && t == 17000) {
                    /* seq=2 was promoted at 17000 tick; verify promote-then-cancel smoothly resumes descent */
                    assert(s_fans[0].overlay.active.command.seq == 2);
                    assert(s_fans[0].overlay.restore_outcome == FAN_RESTORE_OVERRIDDEN);
                    set_time_ms(ct);
                    assert(release_lease(42, 2) == ESP_OK);
                    assert(s_fans[0].overlay.restore_pending && s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
                    cancelled = true;
                }
            }
            if (ct == 17000) {
                assert(s_fans[0].applied_raw == base_raw[k]);
            }
        }
        assert(cancelled && !s_fans[0].overlay.restore_pending);
    }
    puts("PASS F1: pending cancel equivalence (300 steps, 0 extra PWM write, restore_applied_ms preserved) + promote-then-cancel");
}

/* =========================================================================
 * F2: Bug #2 smooth release (90%->10% ~53s), mid-ramp override, late_start, repeat cancel
 * ========================================================================= */
static void test_F2_smooth_release_and_edges(void) {
    /* Realistic RM-01 scenario: AUTO sits at 10% (30C), TTI takes over to 90%, then releases */
    reset_env(10, 30.0);
    step_1s(11000, 30.0, true);
    assert(s_fans[0].auto_duty == 10);
    ts_fan_overlay_command_t c1 = make_cmd(1, 90, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    /* Ramp up from 10% -> 90% at 12 pp/s (~6.7s) */
    for (int64_t t = 12000; t <= 20000; t += 200) {
        if ((t % 1000) == 0) step_1s(t, 30.0, true);
        else step_200ms(t, 30.0, false);
    }
    assert(s_fans[0].current_duty == 90 && s_fans[0].auto_duty == 10);

    /* Explicit /release at 90% MUST NOT hard-cut to 10% in 56ms */
    set_time_ms(20200);
    assert(release_lease(42, 1) == ESP_OK);
    assert(s_fans[0].overlay.restore_pending && s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
    assert(s_fans[0].current_duty >= 88); /* No hard jump to 10% */

    /* Repeat release during smooth return MUST NOT rewrite restore_applied_ms or restart ramp */
    int64_t ra = s_fans[0].overlay.restore_applied_ms;
    set_time_ms(20500);
    assert(release_lease(42, 1) == ESP_OK);
    assert(s_fans[0].overlay.restore_applied_ms == ra);

    /* Step until reached: 90% -> 10% at 1.5 pp/s should take ~53.3s */
    int64_t t = 20400;
    while (s_fans[0].overlay.restore_pending && t < 90000) {
        step_200ms(t, 30.0, (t % 1000) == 0);
        if ((t % 1000) == 0) step_1s(t, 30.0, false);
        t += 200;
    }
    int64_t dur_ms = s_fans[0].overlay.restored_ms - ra;
    printf("  F2 release 90%%->%u%% (auto=%u%%): ra=%lld restored=%lld dur_ms=%lld outcome=%d\n",
           s_fans[0].current_duty, s_fans[0].auto_duty, (long long)ra,
           (long long)s_fans[0].overlay.restored_ms, (long long)dur_ms,
           (int)s_fans[0].overlay.restore_outcome);
    assert(!s_fans[0].overlay.restore_pending);
    assert(dur_ms >= 51000 && dur_ms <= 56000); /* ~53.3s */

    /* Switching from TTI to Smart (ts_fan_set_mode_ex(AUTO, false)) also smooth-returns! */
    reset_env(90, 40.0);
    step_1s(11000, 40.0, true);
    c1 = make_cmd(1, 90, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    step_1s(12000, 40.0, true);
    set_time_ms(13000);
    assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, false) == ESP_OK);
    assert(!s_fans[0].tti_enabled);
    assert(s_fans[0].overlay.restore_pending && s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
    assert(s_fans[0].current_duty >= 88);

    /* late_start timeout */
    reset_env(20, 40.0);
    step_1s(11000, 40.0, true);
    ts_fan_overlay_command_t late = make_cmd(5, 60, 11500, 20000);
    assert(ts_fan_target_lease_set(0, &late) == ESP_OK);
    step_1s(12000, 40.0, true); /* past start_by_ms=11500 */
    assert(!s_fans[0].overlay.active.command.seq && !s_fans[0].overlay.pending.command.seq);
    assert(strcmp(s_fans[0].overlay.last_terminal.reason, "late_start") == 0);
    puts("PASS F2: Bug #2 fixed (90%->10% ~53s smooth release & Smart switch), repeat cancel safe, late_start ok");
}

/* All exits start from the same applied lease. A zero AUTO target is a normal
 * stop only while the current temperature permits a drop. */
enum return_path { TO_SMART, REVOKE, RELEASE, EXPIRE, CUTOFF, LIMITS };

static void finish_lease(enum return_path path, int64_t now)
{
    set_time_ms(now);
    switch (path) {
    case TO_SMART: assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, false) == ESP_OK); break;
    case REVOKE: host_tti_licensed = false; ts_fan_tti_on_license_changed(false); break;
    case RELEASE: assert(release_lease(42, 1) == ESP_OK); break;
    case EXPIRE: host_fire_due_timers(); break;
    case CUTOFF: fan_pwm_ramp_callback(NULL); break;
    case LIMITS: assert(ts_fan_set_limits(0, 0, 80) == ESP_OK); break;
    }
}

static fan_instance_t *start_cool_lease(uint8_t floor, uint8_t target, int64_t expires_ms)
{
    reset_env(floor, 25);
    const ts_fan_curve_point_t curve[] = {{300, floor}, {700, 80}, {800, 100}};
    assert(ts_fan_set_curve(0, curve, 3) == ESP_OK);
    assert(ts_fan_set_limits(0, floor, 100) == ESP_OK);
    step_1s(120000 - CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS, 25, true);
    set_time_ms(119100);
    host_var_set_float("cpu.tj", 25, 119100);
    ts_fan_overlay_command_t cmd = make_cmd(1, target, 120500, expires_ms);
    assert(ts_fan_target_lease_set(0, &cmd) == ESP_OK);
    for (int t = 120000; t < 122400; t += 200) {
        if (t % CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS == 0) step_1s(t, 25, true);
        step_200ms(t, 25, true);
    }
    fan_instance_t *f = &s_fans[0];
    assert(f->auto_duty == floor && f->overlay.active.command.seq);
    return f;
}

static uint16_t revoked_raw;

static void revoke_during_write(void)
{
    revoked_raw = host_pwm_raw;
    host_tti_licensed = false;
    host_pwm_write_hook = NULL;
}

static void check_write_revocation(void)
{
    /* Active alone, replacement in flight, and a new command during return. */
    for (int scenario = 0; scenario < 3; ++scenario) {
        fan_instance_t *f = start_cool_lease(33, 90, 134000);
        set_time_ms(122400);
        if (scenario == 2) assert(release_lease(42, 1) == ESP_OK);
        int64_t first = f->overlay.restore_applied_ms;
        if (scenario) {
            ts_fan_overlay_command_t next = make_cmd(2, 85, 123500, 135000);
            assert(ts_fan_target_lease_set(0, &next) == ESP_OK);
        }
        uint16_t before = host_pwm_raw;
        host_pwm_write_hook = revoke_during_write;
        if (scenario) step_1s(123000, 25, true);
        else step_200ms(123000, 25, true);
        assert(!host_pwm_write_hook && revoked_raw > before);
        assert(!overlay_live(f) && !strcmp(f->overlay.last_terminal.reason, "revoked"));
        assert(overlay_ordinary_auto_return(f) && !f->overlay.restored_ms);
        assert(host_pwm_raw == revoked_raw && f->applied_raw == revoked_raw);
        assert(f->overlay.restore_applied_ms == (first ? first : 123000));
        ts_fan_tti_on_license_changed(false);
        for (int t = 123200; t <= 124000; t += 200) step_200ms(t, 25, true);
        assert(host_pwm_raw == revoked_raw - 15 && overlay_ordinary_auto_return(f));
        assert(f->overlay.restore_applied_ms == (first ? first : 123000));
    }

    /* The very first command never became active. Restore native output. */
    reset_env(20, 50);
    step_1s(11000, 50, true);
    ts_fan_overlay_command_t cmd = make_cmd(1, 75, 12500, 24000);
    assert(ts_fan_target_lease_set(0, &cmd) == ESP_OK);
    host_pwm_write_hook = revoke_during_write;
    step_1s(12000, 50, true);
    fan_instance_t *f = &s_fans[0];
    assert(!host_pwm_write_hook && !overlay_live(f) && !f->overlay.restore_pending);
    assert(!f->overlay.restore_applied_ms && !f->overlay.applied_ms);
    assert(f->current_duty == f->auto_duty && !f->pwm_ramp_active);
}

static void check_zero_return(enum return_path path, int temp)
{
    fan_instance_t *f = start_cool_lease(0, 40, path == EXPIRE ? 122600 : 134000);
    step_200ms(122400, 25, true);
    assert(f->current_duty == 40 && f->auto_duty == 0 && f->overlay.active.command.seq);
    uint16_t before = f->applied_raw;
    host_var_set_float("cpu.tj", temp, 122600);
    finish_lease(path, 122600);
    assert(!f->overlay.active.command.seq && host_pwm_raw == f->applied_raw);
    if (temp == 25) {
        assert(!f->overlay.restore_pending && host_pwm_raw == 0);
        return;
    }
    if (temp < 95) {
        assert(overlay_ordinary_auto_return(f) && host_pwm_raw == before);
        assert(fan_needs_microstep(f));
        step_200ms(122800, 96, true);
    }
    assert(f->guard_active && host_pwm_raw == FAN_PWM_MAX_RAW && !f->overlay.restore_pending);
}

/* =========================================================================
 * F3: Prompt ascent (41%->64%), normal stop (0%), warm hold (HELD_BY_AUTO)
 * ========================================================================= */
static void test_F3_ascent_stop_and_warm_hold(void) {
    /* Prompt ascent on release: 41% -> 64% should ramp up / commit immediately without 1.5 pp/s lag */
    reset_env(41, 70.0);
    s_fans[0].config.curve[2].duty = 64;
    step_1s(11000, 70.0, true);
    ts_fan_overlay_command_t c1 = make_cmd(1, 41, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    step_1s(12000, 70.0, true);
    s_fans[0].auto_duty = 64;
    set_time_ms(13000);
    assert(release_lease(42, 1) == ESP_OK);
    assert(!s_fans[0].overlay.restore_pending);
    assert(s_fans[0].current_duty == 64);

    for (enum return_path path = TO_SMART; path <= LIMITS; ++path) {
        if (path != CUTOFF) {
            check_zero_return(path, 25);
            check_zero_return(path, 85);
        }
        check_zero_return(path, 90);
        check_zero_return(path, 91);
        check_zero_return(path, 96);
    }

    /* Warm hold: 40 -> 41.5C rising temperature prevents descent -> FAN_RESTORE_HELD_BY_AUTO */
    reset_env(60, 40.0);
    step_1s(11000, 40.0, true);
    c1 = make_cmd(1, 60, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    step_1s(12000, 40.0, true);
    step_1s(13000, 41.5, true);
    s_fans[0].auto_allow_down = false;
    set_time_ms(13500);
    assert(release_lease(42, 1) == ESP_OK);
    assert(s_fans[0].overlay.restore_outcome == FAN_RESTORE_HELD_BY_AUTO);
    assert(s_fans[0].current_duty == 60);
    puts("PASS F3: prompt ascent, confirmed stop, 85/90/91C hold and 96C takeover");
}

/* =========================================================================
 * F4: Brief missing sample hold during return, HAL failure retry, update_params
 * ========================================================================= */
static void test_F4_brief_gap_hal_retry_and_params(void) {
    reset_env(86, 40.0);
    step_1s(11000, 40.0, true);
    ts_fan_overlay_command_t c1 = make_cmd(1, 86, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    step_1s(12000, 40.0, true);
    set_time_ms(13000);
    assert(release_lease(42, 1) == ESP_OK);
    step_200ms(13200, 40.0, false);
    uint16_t before_gap = s_fans[0].applied_raw;
    assert(before_gap > 800);

    host_bypass_watch = true;
    host_force_var_missing = true;
    step_200ms(13400, 40.0, false);
    step_1s(14000, 40.0, false);
    assert(s_fans[0].applied_raw == before_gap);
    assert(s_fans[0].overlay.restore_pending);

    step_1s(19000, 40.0, false);
    assert(s_fans[0].temp_stale && s_fans[0].current_duty == 25);

    /* Realistic curve (<6s missing variable spanning 1s callback, then valid sample returns):
     * MUST keep the return in progress and resume 1.5 pp/s ramp without jumping to 15%! */
    reset_env(15, 40.0);
    const ts_fan_curve_point_t rcurve[] = {
        {300, 0}, {400, 15}, {500, 20}, {550, 35}, {600, 40}, {650, 45}, {700, 50}, {800, 55}, {900, 60}
    };
    memcpy(s_fans[0].config.curve, rcurve, sizeof(rcurve));
    s_fans[0].config.curve_points = sizeof(rcurve) / sizeof(*rcurve);
    s_fans[0].config.hysteresis = 20;
    s_fans[0].config.min_interval = 5000;
    step_1s(11000, 40.0, true);
    c1 = make_cmd(1, 90, 13000, 26000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    for (int t = 11200; t <= 21000; t += 200) {
        if (t % 1000 == 0) step_1s(t, 40.0, true);
        step_200ms(t, 40.0, false);
    }
    assert(release_lease(42, 2) == ESP_OK);
    for (int t = 21200; t <= 23600; t += 200) {
        if (t % 1000 == 0) step_1s(t, 40.0, true);
        step_200ms(t, 40.0, false);
    }
    uint16_t raw_at_23600 = s_fans[0].applied_raw;
    assert(raw_at_23600 >= 870); /* ~86.12% */
    host_var_unregister("cpu.tj");
    for (int t = 23800; t <= 24800; t += 200) {
        if (t % 1000 == 0) step_1s(t, 40.0, false);
        step_200ms(t, 40.0, false);
    }
    assert(s_fans[0].applied_raw == raw_at_23600);
    assert(s_fans[0].overlay.restore_pending && s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
    /* Valid 40C sample returns at t=25000 (<6s): resumes 1.5 pp/s ramp from ~86%, NOT jump to 15%! */
    step_1s(25000, 40.0, true);
    step_200ms(25000, 40.0, false);
    assert(s_fans[0].applied_raw >= 860 && s_fans[0].applied_raw < raw_at_23600);
    assert(s_fans[0].overlay.restore_pending && s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);

    reset_env(80, 40.0);
    step_1s(11000, 40.0, true);
    c1 = make_cmd(1, 80, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    step_1s(12000, 40.0, true);
    host_pwm_err = ESP_FAIL;
    set_time_ms(13000);
    assert(release_lease(42, 1) == ESP_FAIL);
    assert(s_fans[0].overlay.restore_applied_ms == 0 && s_fans[0].overlay.restore_pending);
    host_pwm_err = ESP_OK;
    /* Next 1s control tick recovers from HAL failure and completes AUTO restore */
    step_1s(14000, 40.0, true);
    assert(s_fans[0].overlay.restore_applied_ms == 14000);

    reset_env(50, 45.0);
    step_1s(11000, 45.0, true);
    c1 = make_cmd(1, 50, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    step_1s(12000, 45.0, true);
    uint32_t cfg0 = s_fans[0].overlay_config;
    bool chg = false;
    assert(ts_fan_update_params(0, true, 10, true, 100, true, 35, true, 2500, &chg) == ESP_OK);
    assert(s_fans[0].overlay.active.command.seq == 1 && s_fans[0].overlay_config == cfg0);
    assert(ts_fan_update_params(0, true, 14, true, 100, true, 35, true, 2500, &chg) == ESP_OK);
    assert(s_fans[0].overlay.active.command.seq == 1 && s_fans[0].overlay_config == cfg0);
    assert(ts_fan_update_params(0, true, 25, true, 100, true, 35, true, 2500, &chg) == ESP_OK);
    assert(s_fans[0].overlay.active.command.seq == 0 && s_fans[0].overlay_config == cfg0 + 1);

    host_nvs_commit_err = ESP_FAIL;
    cJSON *p = cJSON_Parse("{\"id\":0,\"min_duty\":25,\"max_duty\":100,\"hysteresis\":4.0,\"min_interval\":2500}");
    ts_api_result_t res = {0};
    assert(api_fan_limits(p, &res) == ESP_FAIL && res.code != 0);
    assert(ts_fan_has_unsaved_config(0));
    cJSON_Delete(res.data); res = (ts_api_result_t){0};
    host_nvs_commit_err = ESP_OK;
    unsigned c_before = host_nvs_commits;
    assert(api_fan_limits(p, &res) == ESP_OK && res.code == 0);
    assert(host_nvs_commits == c_before + 1 && !ts_fan_has_unsaved_config(0));
    cJSON_Delete(res.data); res = (ts_api_result_t){0};
    c_before = host_nvs_commits;
    assert(api_fan_limits(p, &res) == ESP_OK && res.code == 0);
    assert(host_nvs_commits == c_before);
    cJSON_Delete(res.data); cJSON_Delete(p);
    puts("PASS F4: brief missing sample hold, HAL write retry, effective-bounds & NVS dirty-retry no-op");
}

/* =========================================================================
 * F5: All-mode 95C safety rescue, guard+stale, power_forced_off, OFF+stale
 * ========================================================================= */
static void check_power_cooling(void)
{
    fan_instance_t *f = &s_fans[0];
    ts_fan_status_t st;
    for (int during = 0; during < 2; ++during) {
        reset_env(30, 40);
        ts_fan_tti_set_license_provider(NULL);
        step_1s(11000, 40, true);
        if (during) assert(ts_fan_set_power_forced_off(0, true) == ESP_OK);
        step_1s(12000, 96, true);
        if (!during) assert(ts_fan_set_power_forced_off(0, true) == ESP_OK);
        assert(f->guard_active);
        assert(ts_fan_get_status(0, &st) == ESP_OK && !st.temp_stale && st.temp == 960);
        int64_t consumed = f->auto_reports_ms[0];
        unsigned history = f->temp_history_next;
        for (int t = 13000; t < 43000; t += 1000) {
            step_1s(t, 45, true);
            assert(f->guard_active && !host_pwm_raw);
        }
        step_1s(42999, 45, true);
        assert(f->guard_active);
        step_1s(43000, 45, true);
        assert(!f->guard_active && !host_pwm_raw);
        assert(f->control_temperature == 450 && f->auto_input_ms == 43000);
        assert(ts_fan_get_status(0, &st) == ESP_OK && !st.temp_stale && st.temp == 450);
        assert(f->auto_reports_ms[0] == consumed && f->temp_history_next == history);
        assert(ts_fan_set_power_forced_off(0, false) == ESP_OK && !host_pwm_raw);
        step_1s(44000, 45, false);
        assert(f->auto_reports_ms[0] == 43000 && f->temp_history_next != history);
        history = f->temp_history_next;
        step_1s(45000, 45, false);
        assert(f->temp_history_next == history);
    }

    /* Continuous observations survive a mode change while cooling. */
    reset_env(30, 40);
    step_1s(11000, 95, true);
    for (int t = 12000; t <= 42000; t += 1000) {
        if (t == 22000) assert(ts_fan_set_mode(0, TS_FAN_MODE_MANUAL) == ESP_OK);
        if (t == 27000) {
            set_time_ms(t - 500);
            assert(ts_fan_set_mode(0, TS_FAN_MODE_AUTO) == ESP_OK);
        }
        step_1s(t, 90, true);
        assert(f->guard_active == (t < 42000));
    }

    /* Guard follows the hottest member. A single source cannot prove cooling. */
    reset_env(30, 40);
    step_1s(11000, 40, true);
    assert(ts_fan_set_power_forced_off(0, true) == ESP_OK);
    ts_temp_bound_var_t vars[] = {{.name="cpu.tj", .weight=0.25f}, {.name="gpu.tj", .weight=0.75f}};
    assert(ts_temp_bind_variables(vars, 2) == ESP_OK);
    host_var_set_float("gpu.tj", 96, 12000);
    step_1s(12000, 20, true);
    assert(f->guard_active && f->control_temperature == 770 && f->guard_temperature == 960);
    assert(ts_fan_get_status(0, &st) == ESP_OK && st.temp == 770 && st.guard_temp == 960);
    for (int t = 13000; t <= 45000; t += 1000) {
        if (t < 18000 || t >= 28000) host_var_set_float("gpu.tj", 40, t);
        step_1s(t, 20, true);
        assert(f->guard_active && !host_pwm_raw);
    }
    bind_gpu();
    for (int t = 46000; t <= 76000; t += 1000) {
        host_var_set_float("gpu.tj", 40, t);
        step_1s(t, 20, false);
        assert(f->guard_active == (t < 76000) && !host_pwm_raw);
    }
}

static void test_F5_all_mode_safety_gate(void) {
    /* 96C triggers 100% rescue in MANUAL 0%, OFF, CURVE, and survives load_config & set_duty(0) */
    reset_env(0, 45.0);
    assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_MANUAL, false) == ESP_OK);
    assert(ts_fan_set_duty(0, 0) == ESP_OK);
    step_1s(11000, 45.0, true);
    assert(s_fans[0].current_duty == 0);

    /* Inject 96C -> forced 100%, requested_duty stays 0 */
    step_1s(12000, 96.0, true);
    ts_fan_status_t st;
    assert(ts_fan_get_status(0, &st) == ESP_OK);
    assert(st.guard_active && st.duty_percent == 100 && st.requested_duty == 0);

    /* Calling set_duty(0), set_mode(OFF), set_mode(CURVE), and load_config MUST NOT drop below 100% */
    assert(ts_fan_set_duty(0, 0) == ESP_OK);
    assert(s_fans[0].current_duty == 100 && s_fans[0].guard_active && s_fans[0].requested_duty == 0);
    assert(ts_fan_set_mode(0, TS_FAN_MODE_OFF) == ESP_OK);
    assert(s_fans[0].current_duty == 100 && s_fans[0].guard_active);
    assert(ts_fan_save_full_config(0) == ESP_OK);
    assert(ts_fan_load_config() == ESP_OK);
    assert(s_fans[0].current_duty == 100 && s_fans[0].guard_active);

    /* Guard + 6s stale MUST stay 100% (never downgrade to 25%) */
    step_1s(20000, 96.0, false);
    assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);

    /* power_forced_off has HIGHER priority than 95C guard -> forced 0% */
    assert(ts_fan_set_power_forced_off(0, true) == ESP_OK);
    assert(ts_fan_get_status(0, &st) == ESP_OK);
    assert(st.power_forced_off && st.duty_percent == 0);
    /* Clearing power_forced_off restores 100% because 95C guard is still latched */
    assert(ts_fan_set_power_forced_off(0, false) == ESP_OK);
    assert(s_fans[0].current_duty == 100 && s_fans[0].guard_active);

    /* User OFF with 6s stale MUST NOT spin up to 25% */
    reset_env(0, 45.0);
    assert(ts_fan_set_mode(0, TS_FAN_MODE_OFF) == ESP_OK);
    step_1s(11000, 45.0, true);
    assert(s_fans[0].current_duty == 0);
    step_1s(18000, 45.0, false); /* 7s stale */
    assert(s_fans[0].temp_stale && !s_fans[0].guard_active && s_fans[0].current_duty == 0);

    /* Curve mode 6s stale -> 25% -> fresh recovery -> 20%, and power_forced_off clear -> immediate 20% (#2) */
    reset_env(20, 40.0);
    s_fans[0].config.min_duty = 20;
    assert(ts_fan_set_mode(0, TS_FAN_MODE_CURVE) == ESP_OK);
    step_1s(11000, 40.0, true);
    assert(s_fans[0].current_duty == 20);
    for (int t = 12000; t <= 17000; t += 1000) step_1s(t, 40.0, false);
    assert(s_fans[0].temp_stale && s_fans[0].current_duty == 25);
    step_1s(18000, 40.0, true);
    assert(!s_fans[0].temp_stale && s_fans[0].current_duty == 20);
    assert(ts_fan_set_power_forced_off(0, true) == ESP_OK);
    assert(s_fans[0].current_duty == 0);
    step_1s(19000, 40.0, true);
    assert(s_fans[0].current_duty == 0);
    assert(ts_fan_set_power_forced_off(0, false) == ESP_OK);
    assert(s_fans[0].current_duty == 20);

    /* 96C occurring DURING power_forced_off latches guard and restores 100% immediately on clear (#3b) */
    reset_env(0, 40.0);
    assert(ts_fan_set_mode(0, TS_FAN_MODE_MANUAL) == ESP_OK);
    assert(ts_fan_set_duty(0, 0) == ESP_OK);
    assert(ts_fan_set_power_forced_off(0, true) == ESP_OK);
    step_1s(12000, 96.0, true);
    assert(s_fans[0].current_duty == 0 && s_fans[0].guard_active);
    assert(ts_fan_set_power_forced_off(0, false) == ESP_OK);
    assert(s_fans[0].current_duty == 100 && s_fans[0].guard_active);

    /* 96C on 200ms microstep callback during active lease AND smooth return drives 100% immediately (#3a) */
    reset_env(86, 40.0);
    step_1s(11000, 40.0, true);
    ts_fan_overlay_command_t hot_cmd = make_cmd(1, 86, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &hot_cmd) == ESP_OK);
    step_1s(12000, 40.0, true);
    step_200ms(12200, 96.0, true);
    assert(s_fans[0].guard_active && s_fans[0].applied_raw == FAN_PWM_MAX_RAW && s_fans[0].current_duty == 100);

    for (int exit_way = 0; exit_way < 4; ++exit_way) {
        reset_env(86, 40.0);
        step_1s(11000, 40.0, true);
        hot_cmd = make_cmd(1, 86, 13000, 15000);
        assert(ts_fan_target_lease_set(0, &hot_cmd) == ESP_OK);
        step_1s(12000, 40.0, true);
        int64_t hot_t = 13400;
        if (exit_way == 0) {
            set_time_ms(13000);
            assert(release_lease(42, 2) == ESP_OK);
            step_200ms(13200, 40.0, false);
        } else if (exit_way == 1) {
            for (int t = 12200; t <= 15200; t += 200) {
                if (t % 1000 == 0) step_1s(t, 40.0, true);
                step_200ms(t, 40.0, false);
            }
            hot_t = 15400;
        } else if (exit_way == 2) {
            set_time_ms(13000);
            assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, false) == ESP_OK);
            step_200ms(13200, 40.0, false);
        } else {
            set_time_ms(13000);
            host_tti_licensed = false;
            ts_fan_tti_on_license_changed(false);
            step_200ms(13200, 40.0, false);
        }
        assert(s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
        step_200ms(hot_t, 96.0, true);
        assert(s_fans[0].guard_active && s_fans[0].applied_raw == FAN_PWM_MAX_RAW && s_fans[0].current_duty == 100);
        assert(!s_fans[0].pwm_ramp_active && !s_fans[0].overlay.restore_pending);
    }
    puts("PASS F5: all-mode 95C rescue, guard+stale=100%, power_forced_off>guard, OFF+stale=0%");
}

/* =========================================================================
 * F6: Real ts_variable.c watch mirror concurrency + cold-start + anti-reorder
 * ========================================================================= */
static atomic_bool f6_stop = false;
static atomic_uint f6_busy_count = 0;

static void *f6_writer_thread(void *arg) {
    (void)arg;
    for (int i = 1; i <= 3000; ++i) {
        double v = 40.0 + (i % 40) * 0.5;
        host_var_set_float("cpu.tj", v, 10000 + i);
    }
    atomic_store(&f6_stop, true);
    return NULL;
}

static void *f6_reader_thread(void *arg) {
    (void)arg;
    while (!atomic_load(&f6_stop)) {
        double v = 0.0;
        int64_t ts = 0;
        bool num = false;
        esp_err_t ret = ts_variable_watch_read("cpu.tj", &v, &ts, &num);
        if (ret == ESP_OK) {
            assert(num && v >= 40.0 && v <= 60.0 && ts >= 10000);
        } else {
            atomic_fetch_add(&f6_busy_count, 1);
        }
    }
    return NULL;
}

static void test_F6_watch_mirror_concurrency(void) {
    /* Cold start: bind BEFORE ts_variable_init -> watch pre-registered -> init resyncs */
    reset_env(20, 45.0);
    s_var_ctx.count = 0;
    s_var_ctx.initialized = false;
    s_watch_count = 0;
    s_watch_revision = 0;
    const char *names[] = { "cpu.tj" };
    ts_variable_watch_set(names, 1, 10);
    /* Anti-reorder: lower binding_revision MUST be ignored */
    const char *stale_names[] = { "other.var" };
    ts_variable_watch_set(stale_names, 1, 9);
    assert(s_watch_revision == 10 && strcmp(s_watch_slots[0].name, "cpu.tj") == 0);

    /* Variable registered and initialized -> resync populates mirror */
    host_var_set_float("cpu.tj", 48.5, 12000);
    host_var_init(true);
    double v = 0.0; int64_t ts = 0; bool num = false;
    assert(ts_variable_watch_read("cpu.tj", &v, &ts, &num) == ESP_OK);
    assert(num && fabs(v - 48.5) < 0.01 && ts == 12000);

    /* Same-value update refreshes last_update_ms in mirror */
    host_var_set_float("cpu.tj", 48.5, 13000);
    assert(ts_variable_watch_read("cpu.tj", &v, &ts, &num) == ESP_OK);
    assert(ts == 13000);

    /* Even if s_var_ctx.mutex is HELD by another thread, watch_read NEVER blocks or fails */
    pthread_mutex_lock(&s_var_ctx.mutex_obj);
    assert(ts_variable_watch_read("cpu.tj", &v, &ts, &num) == ESP_OK && fabs(v - 48.5) < 0.01);
    pthread_mutex_unlock(&s_var_ctx.mutex_obj);

    /* Multithreaded stress: 0 busy / 0 torn reads */
    atomic_store(&f6_stop, false);
    atomic_store(&f6_busy_count, 0);
    pthread_t tw, tr;
    assert(pthread_create(&tw, NULL, f6_writer_thread, NULL) == 0);
    assert(pthread_create(&tr, NULL, f6_reader_thread, NULL) == 0);
    assert(pthread_join(tw, NULL) == 0);
    assert(pthread_join(tr, NULL) == 0);
    assert(atomic_load(&f6_busy_count) == 0);

    /* Unregister invalidates mirror -> returns ESP_ERR_NOT_FOUND */
    host_var_unregister("cpu.tj");
    assert(ts_variable_watch_read("cpu.tj", &v, &ts, &num) == ESP_ERR_NOT_FOUND);
    puts("PASS F6: watch mirror cold-start, anti-reorder, same-value ts refresh, 0-busy multithreaded concurrency & unregister");
}

/* =========================================================================
 * F7: Channel 2 active-only, exact 15s us boundary, duplicate plan_seq, license, mode reject
 * ========================================================================= */
static void test_F7_channel2_license_and_api(void) {
    reset_env(30, 45.0);
    step_1s(11000, 45.0, true);

    /* License default-deny check (NULL provider and false provider) */
    ts_fan_tti_set_license_provider(NULL);
    ts_fan_overlay_command_t c1 = make_cmd(1, 70, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &c1) == ESP_ERR_INVALID_STATE);
    ts_fan_tti_set_license_provider(host_license_provider);
    host_tti_licensed = false;
    assert(ts_fan_target_lease_set(0, &c1) == ESP_ERR_INVALID_STATE);
    ts_fan_status_t st;
    assert(ts_fan_get_status(0, &st) == ESP_OK && st.tti_state == TS_FAN_TTI_UNLICENSED);

    assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, true) == ESP_ERR_INVALID_STATE);
    cJSON *request = cJSON_Parse("{\"id\":0,\"mode\":\"auto\",\"tti_enabled\":true}");
    ts_api_result_t denied = {0};
    assert(api_fan_mode(request, &denied) == ESP_ERR_INVALID_STATE);
    assert(denied.code == TS_API_ERR_NO_PERMISSION);
    cJSON_Delete(request);

    /* Grant license -> pending lease MUST NOT pass Channel 2 or light active */
    host_tti_licensed = true;
    assert(ts_fan_target_lease_set(0, &c1) == ESP_OK);
    assert(ts_fan_get_status(0, &st) == ESP_OK && st.tti_state != TS_FAN_TTI_ACTIVE);

    ts_tti_horizon_pt_t pts[2] = { { 5, 460, 40 }, { 60, 490, 70 } };
    ts_fan_overlay_command_t id_ok = { .boot = { overlay_boot[0], overlay_boot[1] }, .config = s_fans[0].overlay_config, .owner = 42, .seq = 1 };
    ts_fan_overlay_command_t id_bad_owner = id_ok; id_bad_owner.owner = 999;
    ts_fan_overlay_command_t id_bad_seq = id_ok; id_bad_seq.seq = 2;

    /* Pending-only -> Channel 2 rejected */
    assert(ts_fan_tti_horizon_set(0, &id_ok, 100, 0, pts, 2) == ESP_ERR_INVALID_STATE);

    /* Promote at 12000ms -> active! */
    step_1s(12000, 45.0, true);
    assert(ts_fan_get_status(0, &st) == ESP_OK);
    assert(st.tti_state == TS_FAN_TTI_ACTIVE && st.tti_target_valid && st.tti_target_duty == 70);

    /* Wrong owner / seq rejected */
    assert(ts_fan_tti_horizon_set(0, &id_bad_owner, 100, 0, pts, 2) == ESP_ERR_INVALID_STATE);
    assert(ts_fan_tti_horizon_set(0, &id_bad_seq, 100, 0, pts, 2) == ESP_ERR_INVALID_STATE);

    /* Valid push at t = 12,000,000 us with plan_seq=100 */
    set_time_us(12000000LL);
    assert(ts_fan_tti_horizon_set(0, &id_ok, 100, 0, pts, 2) == ESP_OK);

    /* Duplicate plan_seq=100 at t = 17,000,000 us MUST NOT refresh rx_us! */
    set_time_us(17000000LL);
    assert(ts_fan_tti_horizon_set(0, &id_ok, 100, 0, pts, 2) == ESP_OK);

    /* Extend lease expires_ms so only horizon 15s age is tested at boundary */
    s_horizon_active[0].expires_ms = 60000;
    s_fans[0].overlay.active.command.expires_ms = 60000;

    ts_tti_horizon_pt_t out_pts[TS_TTI_HORIZON_MAX_POINTS];
    uint8_t out_cnt = 0; int out_age = -1; bool out_has = false;
    /* Exact 14,999,999 us -> VALID (age = 14s) */
    set_time_us(12000000LL + 14999999LL);
    assert(ts_fan_get_status_with_horizon(0, &st, out_pts, &out_cnt, &out_age, &out_has) == ESP_OK);
    assert(out_has && out_cnt == 2 && out_age == 14);
    /* Exact 15,000,000 us -> EXPIRED */
    set_time_us(12000000LL + 15000000LL);
    assert(ts_fan_get_status_with_horizon(0, &st, out_pts, &out_cnt, &out_age, &out_has) == ESP_OK);
    assert(!out_has);
    /* Exact 15,000,001 us -> EXPIRED */
    set_time_us(12000000LL + 15000001LL);
    assert(ts_fan_get_status_with_horizon(0, &st, out_pts, &out_cnt, &out_age, &out_has) == ESP_OK);
    assert(!out_has);

    /* Higher plan_seq=101 refreshes rx_us */
    assert(ts_fan_tti_horizon_set(0, &id_ok, 101, 0, pts, 2) == ESP_OK);
    assert(ts_fan_get_status_with_horizon(0, &st, out_pts, &out_cnt, &out_age, &out_has) == ESP_OK);
    assert(out_has && out_age == 0);

    /* Unknown mode strings ("tti", "smart") rejected by api_fan_mode */
    const char *bad_modes[] = { "{\"id\":0,\"mode\":\"tti\"}", "{\"id\":0,\"mode\":\"smart\"}" };
    for (int i = 0; i < 2; ++i) {
        cJSON *p = cJSON_Parse(bad_modes[i]);
        ts_api_result_t r = {0};
        assert(api_fan_mode(p, &r) == ESP_ERR_INVALID_ARG && r.code == TS_API_ERR_INVALID_ARG);
        cJSON_Delete(p);
    }
    host_tti_licensed = false;
    assert(ts_fan_target_lease_set(0, &c1) == ESP_ERR_INVALID_STATE);
    host_tti_licensed = true;
    puts("PASS F7: Channel 2 active-only, 14.999999s/15.000000s/15.000001s boundary, duplicate plan_seq no refresh, license & mode validation");
}

/* =========================================================================
 * F8: PR #80 surgical regressions (B1, B2, H1, W1, L1, L2, N1, S1)
 * ========================================================================= */
static void test_F8_pr80_regressions(void) {
    /* B1: Rebinding temp source + switching mode MUST NOT inherit old 29s guard-release timer */
    for (int to_auto = 0; to_auto < 2; ++to_auto) {
        reset_env(20, 40.0);
        step_1s(11000, 96.0, true);
        assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
        /* Cool <= 90C for 29 seconds on binding A */
        for (int s = 1; s <= 29; ++s) {
            step_1s(11000 + s * 1000, 85.0, true);
        }
        assert(s_fans[0].guard_active && s_fans[0].guard_release_since_ms > 0);
        /* Rebind temp source to B and switch mode immediately */
        host_var_set_float("gpu.tj", 85.0, 41000);
        ts_temp_bound_var_t v = { .weight = 1.0f };
        strcpy(v.name, "gpu.tj");
        assert(ts_temp_bind_variables(&v, 1) == ESP_OK);
        set_time_ms(41000);
        if (to_auto) {
            assert(ts_fan_set_mode(0, TS_FAN_MODE_MANUAL) == ESP_OK);
            assert(ts_fan_set_mode(0, TS_FAN_MODE_AUTO) == ESP_OK);
            assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
            /* Advance through t=42000 (full 30s from t=12000): old buggy code released at t=42000 */
            host_var_set_float("gpu.tj", 85.0, 42000);
            set_time_ms(42000);
            fan_update_callback(NULL);
            assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
        } else {
            assert(ts_fan_set_mode(0, TS_FAN_MODE_MANUAL) == ESP_OK);
            host_var_set_float("gpu.tj", 85.0, 42000);
            set_time_ms(42000);
            fan_update_callback(NULL);
            assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
        }
    }

    /* H1: Renewing active lease when 96C arrives commits 100% PWM immediately */
    reset_env(40, 45.0);
    step_1s(11000, 45.0, true);
    ts_fan_overlay_command_t h1_c1 = make_cmd(1, 40, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &h1_c1) == ESP_OK);
    step_1s(12000, 45.0, true);
    assert(s_fans[0].overlay.active.command.seq == 1 && s_fans[0].current_duty == 40);
    host_var_set_float("cpu.tj", 96.0, 12200);
    set_time_ms(12200);
    ts_fan_overlay_command_t h1_c2 = make_cmd(2, 40, 14000, 26000);
    assert(ts_fan_target_lease_set(0, &h1_c2) == ESP_ERR_INVALID_STATE);
    assert(s_fans[0].guard_active && s_fans[0].current_duty == 100 && s_fans[0].applied_raw == FAN_PWM_MAX_RAW);

    /* B2: Smooth handback via Smart-switch / license revocation MUST enter stale 25% after 6s gap */
    for (int way = 0; way < 2; ++way) {
        reset_env(10, 40.0);
        step_1s(11000, 40.0, true);
        ts_fan_overlay_command_t b2_c = make_cmd(1, 60, 13000, 25000);
        assert(ts_fan_target_lease_set(0, &b2_c) == ESP_OK);
        step_1s(12000, 40.0, true);
        /* Ramp up to ~40% while temp is fresh at t=14000 */
        for (int t = 12200; t <= 14000; t += 200) {
            step_200ms(t, 40.0, t == 14000);
        }
        assert(s_fans[0].current_duty >= 35 && s_fans[0].auto_duty <= 15);
        set_time_ms(14000);
        if (way == 0) {
            assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, false) == ESP_OK);
        } else {
            host_tti_licensed = false;
            ts_fan_tti_on_license_changed(false);
        }
        assert(s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
        /* Stop updating temperature and advance via 200ms ticks past 6s stale threshold (t=20000) */
        for (int t = 14200; t <= 21000; t += 200) {
            step_200ms(t, 40.0, false);
        }
        assert(s_fans[0].temp_stale && s_fans[0].current_duty == FAN_AUTO_STALE_DUTY);
    }

    /* W1: Repeated watch_set never exposes unhydrated present=false slot */
    reset_env(20, 45.0);
    const char *w1_names[] = { "cpu.tj" };
    assert(ts_variable_watch_set(w1_names, 1, ts_temp_auto_binding_revision()) == ESP_OK);
    double wv = 0; int64_t wts = 0; bool wnum = false;
    assert(ts_variable_watch_read("cpu.tj", &wv, &wts, &wnum) == ESP_OK && wnum && fabs(wv - 45.0) < 0.01);

    /* L1 & L2: Lowering max_duty cancels native AUTO ramp and clamps; CURVE re-evaluates immediately */
    reset_env(12, 40.0);
    s_fans[0].config.min_duty = 10;
    s_fans[0].config.max_duty = 100;
    s_fans[0].mode = TS_FAN_MODE_AUTO;
    s_fans[0].tti_enabled = false;
    s_fans[0].current_duty = 12;
    s_fans[0].applied_raw = fan_duty_to_raw(&s_fans[0], 12);
    s_fans[0].duty_valid = true;
    set_pwm_ramp(&s_fans[0], 22, 12.0f, 11000000LL);
    assert(s_fans[0].pwm_ramp_active);
    assert(ts_fan_set_limits(0, 10, 15) == ESP_OK);
    assert(!s_fans[0].pwm_ramp_active && s_fans[0].current_duty <= 15);

    reset_env(20, 30.0);
    s_fans[0].config.min_duty = 10;
    s_fans[0].config.max_duty = 100;
    assert(ts_fan_set_mode(0, TS_FAN_MODE_CURVE) == ESP_OK);
    step_1s(11000, 30.0, true);
    assert(s_fans[0].current_duty == 10);
    assert(ts_fan_set_limits(0, 40, 100) == ESP_OK);
    assert(s_fans[0].current_duty == 40);

    /* N1: config_gen protects nvs_dirty & module_dirty against stale generation clear */
    uint32_t g1 = ts_fan_get_config_gen(0);
    assert(ts_fan_set_limits(0, 45, 100) == ESP_OK);
    uint32_t g2 = ts_fan_get_config_gen(0);
    assert(g2 > g1 && ts_fan_has_unsaved_module(0));
    ts_fan_clear_module_dirty_if_gen(0, g1);
    assert(ts_fan_has_unsaved_module(0));
    ts_fan_clear_module_dirty_if_gen(0, g2);
    assert(!ts_fan_has_unsaved_module(0));

    /* S1: Atomic status + horizon read always pairs matching active_gen */
    reset_env(30, 45.0);
    step_1s(11000, 45.0, true);
    ts_fan_overlay_command_t s1_c = make_cmd(1, 65, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &s1_c) == ESP_OK);
    step_1s(12000, 45.0, true);
    ts_tti_horizon_pt_t s1_pts[2] = { { 10, 470, 65 }, { 60, 500, 65 } };
    ts_fan_overlay_command_t s1_id = { .boot = { overlay_boot[0], overlay_boot[1] }, .config = s_fans[0].overlay_config, .owner = 42, .seq = 1 };
    set_time_us(12000000LL);
    assert(ts_fan_tti_horizon_set(0, &s1_id, 1, 0, s1_pts, 2) == ESP_OK);
    ts_fan_status_t s1_st;
    ts_tti_horizon_pt_t s1_out[TS_TTI_HORIZON_MAX_POINTS];
    uint8_t s1_cnt = 0; int s1_age = -1; bool s1_has = false;
    assert(ts_fan_get_status_with_horizon(0, &s1_st, s1_out, &s1_cnt, &s1_age, &s1_has) == ESP_OK);
    assert(s1_st.tti_state == TS_FAN_TTI_ACTIVE && s1_st.tti_target_duty == 65 && s1_has && s1_cnt == 2);

    puts("PASS F8: PR #80 surgical regressions (B1, B2, H1, W1, L1, L2, N1, S1)");
}

/* =========================================================================
 * F9: Round 3 single-owner consolidation regressions (R1, R5, R6, B4, R2, R3, R4)
 * ========================================================================= */
typedef struct {
    pthread_mutex_t mu;
    pthread_cond_t cv;
    bool slow_entered;
    bool slow_release;
    bool use_all_save;
} r2_race_t;

static r2_race_t *s_r2_race = NULL;
static void r2_nvs_hook(const char *k) {
    if (!s_r2_race || strcmp(k, "fan0") != 0) return;
    r2_race_t *rc = s_r2_race;
    pthread_mutex_lock(&rc->mu);
    if (!rc->slow_entered) {
        rc->slow_entered = true;
        pthread_cond_broadcast(&rc->cv);
        while (!rc->slow_release) {
            pthread_cond_wait(&rc->cv, &rc->mu);
        }
    }
    pthread_mutex_unlock(&rc->mu);
}
static void r2_wait_hook(void) {
    if (!s_r2_race) return;
    r2_race_t *rc = s_r2_race;
    pthread_mutex_lock(&rc->mu);
    rc->slow_release = true;
    pthread_cond_broadcast(&rc->cv);
    pthread_mutex_unlock(&rc->mu);
}
static void *r2_slow_thread(void *arg) {
    r2_race_t *rc = (r2_race_t *)arg;
    esp_err_t ret = rc->use_all_save ? ts_fan_save_config() : ts_fan_save_full_config(0);
    assert(ret == ESP_OK);
    return NULL;
}

static void test_F9_round3_consolidation(void) {
    /* R1 (P1): Reverse switch AUTO(A) -> MANUAL/CURVE/OFF -> rebind B (no TTI license) */
    const ts_fan_mode_t r1_modes[3] = { TS_FAN_MODE_MANUAL, TS_FAN_MODE_CURVE, TS_FAN_MODE_OFF };
    for (int m = 0; m < 3; ++m) {
        /* R1a: guard latched -> B reports 30C from t=12s -> MUST release at exact t=42s */
        reset_env(10, 40.0);
        ts_fan_tti_set_license_provider(NULL);
        step_1s(10000, 96.0, true);
        assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
        assert(ts_fan_set_mode_ex(0, r1_modes[m], false) == ESP_OK);
        host_var_set_float("gpu.tj", 30.0, 12000);
        ts_temp_bound_var_t vb = { .weight = 1.0f };
        strcpy(vb.name, "gpu.tj");
        assert(ts_temp_bind_variables(&vb, 1) == ESP_OK);
        for (int t = 12000; t <= 42000; t += 1000) {
            host_var_set_float("gpu.tj", 30.0, t);
            set_time_ms(t);
            fan_update_callback(NULL);
            if (t < 42000) assert(s_fans[0].guard_active);
        }
        assert(!s_fans[0].guard_active);

        /* R1b: no guard -> B reports until t=14s then missing -> t=20s enters stale */
        reset_env(10, 40.0);
        ts_fan_tti_set_license_provider(NULL);
        step_1s(10000, 40.0, true);
        assert(ts_fan_set_mode_ex(0, r1_modes[m], false) == ESP_OK);
        if (r1_modes[m] == TS_FAN_MODE_MANUAL) {
            assert(ts_fan_set_duty(0, 10) == ESP_OK);
        } else if (r1_modes[m] == TS_FAN_MODE_CURVE) {
            ts_fan_curve_point_t flat[2] = { { 200, 10 }, { 800, 10 } };
            assert(ts_fan_set_curve(0, flat, 2) == ESP_OK);
        }
        host_var_set_float("gpu.tj", 35.0, 12000);
        assert(ts_temp_bind_variables(&vb, 1) == ESP_OK);
        for (int t = 12000; t <= 14000; t += 1000) {
            host_var_set_float("gpu.tj", 35.0, t);
            set_time_ms(t);
            fan_update_callback(NULL);
            assert(!s_fans[0].temp_stale);
        }
        host_force_var_missing = true;
        for (int t = 15000; t <= 19000; t += 1000) {
            set_time_ms(t);
            fan_update_callback(NULL);
            assert(!s_fans[0].temp_stale);
        }
        set_time_ms(20000);
        fan_update_callback(NULL);
        assert(s_fans[0].temp_stale);
        if (r1_modes[m] == TS_FAN_MODE_OFF) {
            assert(s_fans[0].current_duty == 0);
        } else {
            assert(s_fans[0].current_duty == FAN_AUTO_STALE_DUTY);
        }
    }

    /* R5 (P2): Same-ms rejected lease requests must NOT disturb guard release timer */
    reset_env(20, 40.0);
    ts_fan_tti_set_license_provider(NULL);
    step_1s(10000, 96.0, true);
    assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
    for (int s = 1; s <= 31; ++s) {
        int64_t t = 10000 + s * 1000;
        step_1s(t, 40.0, true);
        /* Fire a rejected lease request on the exact same ms as every tick */
        ts_fan_overlay_command_t rej = make_cmd((uint32_t)s, 40, t + 1000, t + 10000);
        assert(ts_fan_target_lease_set(0, &rej) == ESP_ERR_INVALID_STATE);
        if (s < 31) assert(s_fans[0].guard_active);
    }
    assert(!s_fans[0].guard_active);

    /* R6 (P2): Microstep fresh report updates shared auto_input_ms; stale hits at exact +6.0s on all 4 distinct exit paths */
    const char *r6_reasons[4] = { "tti_disabled", "license_revoked", "released", "expired" };
    for (int way = 0; way < 4; ++way) {
        reset_env(10, 35.0);
        step_1s(120000, 35.0, true);
        int64_t lease_exp = (way == 3) ? 124800 : 134000;
        ts_fan_overlay_command_t c = make_cmd(1, 60, 121000, lease_exp);
        assert(ts_fan_target_lease_set(0, &c) == ESP_OK);
        step_1s(120200, 35.0, true);
        for (int t = 120400; t <= 124000; t += 200) {
            step_200ms(t, 35.0, t == 124000);
        }
        int64_t last_rep = 124800;
        if (way == 3) {
            step_200ms(124600, 35.0, true);
            assert(s_fans[0].overlay.active.command.seq == 1);
            host_var_set_float("cpu.tj", 35.0, last_rep);
            set_time_ms(last_rep);
            host_fire_due_timers();
            step_200ms(last_rep, 35.0, false);
        } else {
            step_200ms(last_rep, 35.0, true);
            /* Verify lease is STILL active before each explicit exit path */
            assert(s_fans[0].overlay.active.command.seq == 1);
            set_time_ms(last_rep);
            if (way == 0) assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, false) == ESP_OK);
            else if (way == 1) { host_tti_licensed = false; ts_fan_tti_on_license_changed(false); }
            else {
                ts_fan_overlay_command_t rel = make_cmd(1, 0, 0, 0);
                assert(ts_fan_target_lease_release(0, &rel) == ESP_OK);
            }
        }
        assert(s_fans[0].overlay.last_terminal.reason &&
               strcmp(s_fans[0].overlay.last_terminal.reason, r6_reasons[way]) == 0);
        assert(s_fans[0].overlay.restore_pending && s_fans[0].current_duty >= 40);
        /* Variable becomes truly missing (watch mirror + storage) immediately after last_rep */
        host_force_var_missing = true;
        for (int64_t t = last_rep + 200; t < last_rep + TS_TEMP_AUTO_STALE_MS; t += 200) {
            step_200ms(t, 35.0, false);
            assert(s_fans[0].auto_state != TS_FAN_AUTO_STATE_STALE);
            assert(s_fans[0].current_duty >= 40);
        }
        /* At exact +5999ms still held */
        set_time_ms(last_rep + TS_TEMP_AUTO_STALE_MS - 1);
        fan_pwm_ramp_callback(NULL);
        assert(s_fans[0].auto_state != TS_FAN_AUTO_STATE_STALE);
        /* At exact +6000ms enters STALE 25% */
        step_200ms(last_rep + TS_TEMP_AUTO_STALE_MS, 35.0, false);
        assert(s_fans[0].auto_state == TS_FAN_AUTO_STATE_STALE && s_fans[0].current_duty == FAN_AUTO_STALE_DUTY);
    }

    /* B4 + R3-2 (P1): Temporary >90C pauses descent WITHOUT ending handback or microstep observation:
     * - 90.1C / 91.0C holds exact applied_raw across all 4 exit paths;
     * - Next 200ms microstep seeing 96.0C jumps straight to 100% (no regular tick needed);
     * - Next microstep seeing 89.0C resumes smooth descent;
     * - Next microsteps seeing missing variable hit STALE 25% at +6.0s;
     * - Native Smart descending ramp also preserves microstep observation across 91C -> 96C. */
    const double b4_temps[2] = { 90.1, 91.0 };
    for (int ti = 0; ti < 2; ++ti) {
        for (int way = 0; way < 4; ++way) {
            reset_env(10, 30.0);
            step_1s(11000, 30.0, true);
            int64_t lease_exp = (way == 3) ? 18000 : 25000;
            ts_fan_overlay_command_t c = make_cmd(1, 51, 13000, lease_exp);
            assert(ts_fan_target_lease_set(0, &c) == ESP_OK);
            step_1s(12000, 30.0, true);
            for (int t = 12200; t <= 16000; t += 200) {
                step_200ms(t, 30.0, t % 1000 == 0);
            }
            assert(s_fans[0].current_duty >= 50 && s_fans[0].auto_duty <= 15);
            if (way == 3) {
                host_var_set_float("cpu.tj", 30.0, 18000);
                set_time_ms(18000);
                host_fire_due_timers();
            } else {
                set_time_ms(16000);
                if (way == 0) assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, false) == ESP_OK);
                else if (way == 1) { host_tti_licensed = false; ts_fan_tti_on_license_changed(false); }
                else {
                    ts_fan_overlay_command_t rel = make_cmd(1, 0, 0, 0);
                    assert(ts_fan_target_lease_release(0, &rel) == ESP_OK);
                }
            }
            uint16_t start_raw = s_fans[0].applied_raw;
            int64_t t0 = (way == 3) ? 18200 : 16200;
            for (int64_t t = t0; t <= t0 + 1600; t += 200) {
                step_200ms(t, b4_temps[ti], true);
                assert(s_fans[0].applied_raw >= start_raw);
                assert(s_fans[0].overlay.restore_pending && s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
            }
            /* 96.0C on the VERY NEXT 200ms microstep MUST jump straight to 100% without a regular tick */
            step_200ms(t0 + 1800, 96.0, true);
            assert(s_fans[0].guard_active && s_fans[0].applied_raw == FAN_PWM_MAX_RAW);
        }
    }
    /* R3-2b: 91C -> 89C resumes smooth descent; 91C -> missing hits 25% at +6.0s */
    for (int sub = 0; sub < 2; ++sub) {
        reset_env(10, 30.0);
        step_1s(11000, 30.0, true);
        ts_fan_overlay_command_t c = make_cmd(1, 51, 13000, 25000);
        assert(ts_fan_target_lease_set(0, &c) == ESP_OK);
        step_1s(12000, 30.0, true);
        for (int t = 12200; t <= 16000; t += 200) step_200ms(t, 30.0, t % 1000 == 0);
        set_time_ms(16000);
        assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, false) == ESP_OK);
        uint16_t paused_raw = s_fans[0].applied_raw;
        step_200ms(16200, 91.0, true);
        assert(s_fans[0].applied_raw == paused_raw && s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
        if (sub == 0) {
            for (int t = 16400; t <= 17200; t += 200) step_200ms(t, 89.0, true);
            assert(s_fans[0].applied_raw < paused_raw);
        } else {
            host_force_var_missing = true;
            for (int t = 16400; t < 22200; t += 200) {
                step_200ms(t, 91.0, false);
                assert(s_fans[0].auto_state != TS_FAN_AUTO_STATE_STALE);
            }
            step_200ms(22200, 91.0, false);
            assert(s_fans[0].auto_state == TS_FAN_AUTO_STATE_STALE && s_fans[0].current_duty == FAN_AUTO_STALE_DUTY);
        }
    }
    /* R3-2c: Native Smart descending ramp (unlicensed): 91C pauses, next 200ms 96C hits 100% */
    reset_env(90, 40.0);
    ts_fan_tti_set_license_provider(NULL);
    s_fans[0].mode = TS_FAN_MODE_AUTO;
    s_fans[0].tti_enabled = false;
    step_1s(11000, 40.0, true);
    s_fans[0].auto_allow_down = true;
    set_pwm_ramp(&s_fans[0], 20, 1.5f, 11000000LL);
    uint16_t smart_raw = s_fans[0].applied_raw;
    step_200ms(11200, 91.0, true);
    assert(s_fans[0].applied_raw == smart_raw && s_fans[0].pwm_ramp_active);
    step_200ms(11400, 96.0, true);
    assert(s_fans[0].guard_active && s_fans[0].applied_raw == FAN_PWM_MAX_RAW);

    /* R3-1 (Bot P1): Confirmed fresh >90C on lease-check interrupts 29s cooling timer */
    /* Manual 0% -> 96C guard -> 29s cooling -> 96C at 40.5s -> 40C at 41s MUST stay 100% until 71s */
    reset_env(0, 40.0);
    ts_fan_tti_set_license_provider(NULL);
    assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_MANUAL, false) == ESP_OK);
    assert(ts_fan_set_duty(0, 0) == ESP_OK);
    step_1s(10000, 96.0, true);
    assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
    for (int t = 11000; t <= 40000; t += 1000) step_1s(t, 40.0, true);
    assert(s_fans[0].guard_active && s_fans[0].guard_release_since_ms == 11000);
    /* Fresh 96C at 40.5s observed via rejected lease request */
    host_var_set_float("cpu.tj", 96.0, 40500);
    set_time_ms(40500);
    ts_fan_overlay_command_t r3_1_cmd = make_cmd(1, 40, 41500, 50000);
    assert(ts_fan_target_lease_set(0, &r3_1_cmd) == ESP_ERR_INVALID_STATE);
    assert(s_fans[0].guard_release_since_ms == 0);
    /* 40C at 41s MUST stay 100% and restart 30s countdown from 41s -> releases at 71s */
    for (int t = 41000; t <= 71000; t += 1000) {
        step_1s(t, 40.0, true);
        if (t < 71000) assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
    }
    assert(!s_fans[0].guard_active && s_fans[0].current_duty == 0);
    /* Smart control: 90.1C at 41.5s interrupts; 90.0C at 41.5s does NOT interrupt */
    for (int hot = 0; hot < 2; ++hot) {
        reset_env(20, 40.0);
        ts_fan_tti_set_license_provider(NULL);
        s_fans[0].mode = TS_FAN_MODE_AUTO;
        s_fans[0].tti_enabled = false;
        step_1s(11000, 96.0, true);
        for (int t = 12000; t <= 41000; t += 1000) step_1s(t, 40.0, true);
        host_var_set_float("cpu.tj", hot ? 90.1 : 90.0, 41500);
        set_time_ms(41500);
        ts_fan_overlay_command_t probe = make_cmd(1, 40, 42500, 50000);
        assert(ts_fan_target_lease_set(0, &probe) == ESP_ERR_INVALID_STATE);
        step_1s(42000, 40.0, true);
        assert(s_fans[0].guard_active == (hot == 1));
    }

    /* R2 (P2): Two real host pthreads racing slow save(20%) vs fast fan.limits(40%); reload MUST yield 40% */
    for (int use_all = 0; use_all < 2; ++use_all) {
        reset_env(20, 40.0);
        s_fans[0].config.min_duty = 20;
        s_fans[0].config.max_duty = 100;
        r2_race_t race = {
            .mu = PTHREAD_MUTEX_INITIALIZER,
            .cv = PTHREAD_COND_INITIALIZER,
            .slow_entered = false,
            .slow_release = false,
            .use_all_save = (use_all == 1),
        };
        s_r2_race = &race;
        host_nvs_write_hook = r2_nvs_hook;
        host_lock_waiting = r2_wait_hook;

        pthread_t th;
        assert(pthread_create(&th, NULL, r2_slow_thread, &race) == 0);
        pthread_mutex_lock(&race.mu);
        while (!race.slow_entered) pthread_cond_wait(&race.cv, &race.mu);
        pthread_mutex_unlock(&race.mu);

        /* Thread 2 updates min_duty=40% and saves; blocks on s_fan_save_mutex (waking Thread 1) */
        cJSON *p40 = cJSON_Parse("{\"id\":0,\"min_duty\":40,\"max_duty\":100}");
        ts_api_result_t r40 = {0};
        assert(api_fan_limits(p40, &r40) == ESP_OK && r40.code == 0);
        cJSON_Delete(r40.data);
        cJSON_Delete(p40);
        assert(pthread_join(th, NULL) == 0);

        host_nvs_write_hook = NULL;
        host_lock_waiting = NULL;
        s_r2_race = NULL;

        /* Verify reloaded NVS matches 40% and dirty flag is clean */
        assert(!s_fans[0].nvs_dirty);
        s_fans[0].config.min_duty = 10; /* clobber RAM to prove ts_fan_load_config reads NVS */
        assert(ts_fan_load_config() == ESP_OK);
        assert(s_fans[0].config.min_duty == 40);
    }

    /* R3 (P2): HAL write failure in CURVE mode MUST return error (applied=false, persisted=false)
     * and NOT advance hysteresis; next normal tick after HAL recovers reaches 70% at constant 30C. */
    reset_env(10, 30.0);
    s_fans[0].config.min_duty = 10;
    s_fans[0].config.max_duty = 100;
    ts_fan_curve_point_t c_init[2] = { { 300, 10 }, { 700, 80 } };
    assert(ts_fan_set_curve(0, c_init, 2) == ESP_OK);
    assert(ts_fan_set_mode(0, TS_FAN_MODE_CURVE) == ESP_OK);
    step_1s(11000, 30.0, true);
    assert(s_fans[0].current_duty == 10);

    host_pwm_err = ESP_FAIL;
    cJSON *p_curve = cJSON_Parse("{\"id\":0,\"curve\":[{\"temp\":30,\"duty\":70},{\"temp\":70,\"duty\":90}]}");
    ts_api_result_t r_curve = {0};
    assert(api_fan_curve(p_curve, &r_curve) != ESP_OK && r_curve.code == TS_API_ERR_HARDWARE);
    assert(r_curve.data && cJSON_IsFalse(cJSON_GetObjectItem(r_curve.data, "applied")));
    assert(cJSON_IsFalse(cJSON_GetObjectItem(r_curve.data, "persisted")));
    cJSON_Delete(r_curve.data);
    cJSON_Delete(p_curve);
    assert(s_fans[0].current_duty == 10 && s_fans[0].fault);

    /* Recover HAL; next regular tick at constant 30C immediately applies 70% */
    host_pwm_err = ESP_OK;
    step_1s(12000, 30.0, true);
    assert(s_fans[0].current_duty == 70 && !s_fans[0].fault);

    /* R4 (Option B): Explicit user max_duty=20 clamps immediately at 85C & 91C (no guard),
     * while 96C guard_active keeps 100%; HAL write error reported honestly. */
    const double r4_temps[2] = { 85.0, 91.0 };
    for (int i = 0; i < 2; ++i) {
        reset_env(90, r4_temps[i]);
        s_fans[0].mode = TS_FAN_MODE_AUTO;
        s_fans[0].tti_enabled = false;
        s_fans[0].config.min_duty = 10;
        s_fans[0].config.max_duty = 100;
        step_1s(11000, r4_temps[i], true);
        assert(!s_fans[0].guard_active && s_fans[0].current_duty >= 80);
        cJSON *p20 = cJSON_Parse("{\"id\":0,\"min_duty\":10,\"max_duty\":20}");
        ts_api_result_t r20 = {0};
        assert(api_fan_limits(p20, &r20) == ESP_OK && r20.code == 0);
        cJSON_Delete(r20.data);
        cJSON_Delete(p20);
        assert(!s_fans[0].pwm_ramp_active && s_fans[0].current_duty == 20);
    }
    /* At 96C (guard_active), lowering max_duty to 20 MUST keep 100% during guard and clamp to 20% on release */
    reset_env(90, 96.0);
    s_fans[0].mode = TS_FAN_MODE_AUTO;
    s_fans[0].tti_enabled = false;
    step_1s(11000, 96.0, true);
    assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
    cJSON *p_guard = cJSON_Parse("{\"id\":0,\"min_duty\":10,\"max_duty\":20}");
    ts_api_result_t r_guard = {0};
    assert(api_fan_limits(p_guard, &r_guard) == ESP_OK && r_guard.code == 0);
    cJSON_Delete(r_guard.data);
    cJSON_Delete(p_guard);
    assert(s_fans[0].guard_active && s_fans[0].current_duty == 100);
    for (int t = 12000; t <= 42000; t += 1000) step_1s(t, 40.0, true);
    assert(!s_fans[0].guard_active && s_fans[0].current_duty == 20);

    /* R3-3 (Bot P2): Failed HAL clamp + same-value retry actually clamps; 3rd identical submit writes 0 times;
     * active-lease clamp does 1 HAL write; handback failed clamp does NOT prematurely record OVERRIDDEN. */
    reset_env(80, 45.0);
    s_fans[0].mode = TS_FAN_MODE_AUTO;
    s_fans[0].tti_enabled = false;
    step_1s(11000, 45.0, true);
    host_pwm_err = ESP_FAIL;
    cJSON *p_fail = cJSON_Parse("{\"id\":0,\"min_duty\":10,\"max_duty\":20}");
    ts_api_result_t r_fail = {0};
    assert(api_fan_limits(p_fail, &r_fail) != ESP_OK && r_fail.code == TS_API_ERR_HARDWARE);
    assert(r_fail.data && cJSON_IsFalse(cJSON_GetObjectItem(r_fail.data, "applied")));
    cJSON_Delete(r_fail.data);
    assert(s_fans[0].current_duty == 80 && s_fans[0].fault);
    /* Recover HAL and resubmit exact same max_duty=20 -> MUST clamp to 20% and persist */
    host_pwm_err = ESP_OK;
    ts_api_result_t r_retry = {0};
    assert(api_fan_limits(p_fail, &r_retry) == ESP_OK && r_retry.code == 0);
    assert(cJSON_IsTrue(cJSON_GetObjectItem(r_retry.data, "applied")));
    assert(cJSON_IsTrue(cJSON_GetObjectItem(r_retry.data, "persisted")));
    cJSON_Delete(r_retry.data);
    assert(s_fans[0].current_duty == 20 && !s_fans[0].fault && !s_fans[0].nvs_dirty);
    /* Third identical submit -> 0 HAL writes */
    unsigned w_before = host_pwm_writes;
    ts_api_result_t r_noop = {0};
    assert(api_fan_limits(p_fail, &r_noop) == ESP_OK && r_noop.code == 0);
    cJSON_Delete(r_noop.data);
    assert(host_pwm_writes == w_before);
    cJSON_Delete(p_fail);

    /* Active lease -> lowering max_duty=20 performs exactly 1 HAL write */
    reset_env(10, 30.0);
    step_1s(11000, 30.0, true);
    ts_fan_overlay_command_t r3_c = make_cmd(1, 60, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &r3_c) == ESP_OK);
    step_1s(12000, 30.0, true);
    for (int t = 12200; t <= 16000; t += 200) step_200ms(t, 30.0, t % 1000 == 0);
    assert(s_fans[0].current_duty >= 50);
    unsigned lease_w = host_pwm_writes;
    cJSON *p_cap = cJSON_Parse("{\"id\":0,\"min_duty\":10,\"max_duty\":20}");
    ts_api_result_t r_cap = {0};
    assert(api_fan_limits(p_cap, &r_cap) == ESP_OK && r_cap.code == 0);
    cJSON_Delete(r_cap.data);
    assert(host_pwm_writes == lease_w + 1 && s_fans[0].current_duty == 20);
    assert(s_fans[0].overlay.restore_outcome == FAN_RESTORE_OVERRIDDEN && !s_fans[0].overlay.restore_pending);

    /* Handback clamp HAL failure MUST NOT prematurely mark OVERRIDDEN; retry completes it */
    reset_env(10, 30.0);
    step_1s(11000, 30.0, true);
    ts_fan_overlay_command_t r3_hb = make_cmd(1, 45, 13000, 25000);
    assert(ts_fan_target_lease_set(0, &r3_hb) == ESP_OK);
    step_1s(12000, 30.0, true);
    for (int t = 12200; t <= 16000; t += 200) step_200ms(t, 30.0, t % 1000 == 0);
    set_time_ms(16000);
    assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, false) == ESP_OK);
    assert(s_fans[0].overlay.restore_pending && s_fans[0].current_duty >= 40);
    host_pwm_err = ESP_FAIL;
    ts_api_result_t r_hb_fail = {0};
    assert(api_fan_limits(p_cap, &r_hb_fail) != ESP_OK);
    cJSON_Delete(r_hb_fail.data);
    assert(s_fans[0].overlay.restore_pending && s_fans[0].overlay.restore_outcome != FAN_RESTORE_OVERRIDDEN);
    host_pwm_err = ESP_OK;
    ts_api_result_t r_hb_ok = {0};
    assert(api_fan_limits(p_cap, &r_hb_ok) == ESP_OK);
    cJSON_Delete(r_hb_ok.data);
    cJSON_Delete(p_cap);
    assert(!s_fans[0].overlay.restore_pending && s_fans[0].overlay.restore_outcome == FAN_RESTORE_OVERRIDDEN);
    assert(s_fans[0].current_duty == 20);

    puts("PASS F9: Round 3+4 single-owner & R3 acceptance regressions (R1-R6, B4, R3-1, R3-2, R3-3)");
}

/* =========================================================================
 * F10: Round 4 first-principles invariants (P1 cross-tick 91C->96C pause,
 *      P2a Smart entry & stale recovery bounds, P2b pending/active lease bounds)
 * ========================================================================= */
/* The 10th second enables slope prediction. Both runs raise background
 * demand, but neither may lower the higher output already supplied by TTI. */
static void check_rising_return(enum return_path path, double end_temp)
{
    reset_env(60, 60);
    ts_fan_config_t cfg;
    ts_fan_get_default_config(&cfg);
    assert(ts_fan_set_curve(0, cfg.curve, cfg.curve_points) == ESP_OK);
    assert(ts_fan_set_limits(0, cfg.min_duty, cfg.max_duty) == ESP_OK);
    const double input[] = {60,60.6,61.3,61.9,62.6,63.2,63.8,64.5,65.1,65.7};
    for (int t = 11000; t < 21000; t += 200) {
        double temp = input[(t - 11000) / 1000];
        if (t % 1000 == 0) step_1s(t, temp, true);
        step_200ms(t, temp, false);
        if (t == 15000) {
            set_time_ms(15100);
            ts_fan_overlay_command_t cmd = make_cmd(1, 90, 16500, path == EXPIRE ? 20100 : 28500);
            assert(ts_fan_target_lease_set(0, &cmd) == ESP_OK);
        }
        if (t == 20000) finish_lease(path, 20100);
    }
    fan_instance_t *f = &s_fans[0];
    assert(f->overlay.restore_pending && f->auto_duty == 71);
    uint16_t before = f->applied_raw;
    step_1s(21000, end_temp, true);
    assert(f->slope_c_per_min > 0 && !f->guard_active);
    assert((f->predicted_temperature >= FAN_AUTO_GUARD_TEMP) == (end_temp > 66.3));
    assert(host_pwm_raw >= before && f->applied_raw == host_pwm_raw);
}

static void test_F10_round4_first_principles(void) {
    /* R4-1 (P1): 91C pause crossing a 1s regular tick MUST NOT end smooth handback
     * or drop 200ms microstep observation across any exit path, phase, or order. */
    if (CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS == 1000) {
        for (enum return_path path = TO_SMART; path <= EXPIRE; ++path) {
            check_rising_return(path, 66.3);
            check_rising_return(path, 66.4);
        }
        const int phases[5] = { 124200, 124400, 124600, 124800, 125000 };
        for (int path = 0; path < 4; ++path) {
            for (int mode = 0; mode < 9; ++mode) {
                int first = (mode < 5) ? phases[mode] : 124800;
                bool reverse = (mode == 5 || mode == 8);
                bool prewarm = (mode == 6);
                reset_env(10, 30.0);
                /* Also cross 95°C predicted at 125 s with 10 s of real history. */
                for (int t = mode >= 7 ? 115000 : 119000; t <= 119000; t += 1000)
                    step_1s(t, 30.0, true);
                set_time_ms(119100);
                host_var_set_float("cpu.tj", 30.0, 119100);
                ts_fan_overlay_command_t c = make_cmd(1, 40, 120500, (path == 3) ? 124100 : 134000);
                assert(ts_fan_target_lease_set(0, &c) == ESP_OK);
                for (int t = 120000; t <= 124000; t += 200) {
                    if (t % 1000 == 0) step_1s(t, 30.0, true);
                    step_200ms(t, 30.0, t % 1000 == 0);
                }
                assert(s_fans[0].current_duty == 40 && s_fans[0].auto_duty == 10);
                finish_lease(path, 124100);
                assert(s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);

                int hot = first + 400;
                int guard_at = -1;
                for (int t = 124200; t <= 126000; t += 200) {
                    uint16_t before = s_fans[0].applied_raw;
                    double temp = (t < first) ? (prewarm ? 89.0 : 30.0)
                                : (t < hot)   ? 91.0
                                : (t < hot + 400) ? 96.0
                                : (prewarm ? 89.0 : 50.0);
                    if (t % 1000 == 0) {
                        if (reverse) {
                            step_200ms(t, temp, true);
                            step_1s(t, temp, false);
                        } else {
                            step_1s(t, temp, true);
                            step_200ms(t, temp, false);
                        }
                    } else {
                        step_200ms(t, temp, true);
                    }
                    if (t >= first && t < hot) assert(host_pwm_raw >= before);
                    if (t == hot - 200) {
                        assert(s_fans[0].overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS);
                        assert(s_fans[0].overlay.restore_outcome != FAN_RESTORE_HELD_BY_AUTO);
                    }
                    if (t == hot) {
                        assert(s_fans[0].guard_active && s_fans[0].applied_raw == FAN_PWM_MAX_RAW);
                    }
                    if (s_fans[0].guard_active && guard_at < 0) guard_at = t;
                }
                assert(guard_at == hot);
            }
        }
    }

    /* R4-2 (P2a): Smart entry & stale recovery enforce [min_duty, max_duty] immediately. */
    const struct { double temp; uint8_t init; uint8_t lo; uint8_t hi; uint8_t want; } entries[] = {
        { 91.0, 90, 10,  20, 20 },
        { 85.0, 90, 10,  20, 20 },
        { 30.0, 10, 60, 100, 60 },
    };
    for (size_t e = 0; e < sizeof(entries) / sizeof(entries[0]); ++e) {
        for (int order = 0; order < 2; ++order) {
            reset_env(10, entries[e].temp);
            ts_fan_tti_set_license_provider(NULL);
            char body[96];
            snprintf(body, sizeof(body), "{\"id\":0,\"min_duty\":%u,\"max_duty\":%u}",
                     entries[e].lo, entries[e].hi);
            cJSON *p = cJSON_Parse(body);
            ts_api_result_t res = {0};
            if (order == 0) {
                assert(ts_fan_set_duty(0, entries[e].init) == ESP_OK);
                assert(api_fan_limits(p, &res) == ESP_OK && res.code == 0);
            } else {
                assert(api_fan_limits(p, &res) == ESP_OK && res.code == 0);
                assert(ts_fan_set_duty(0, entries[e].init) == ESP_OK);
            }
            cJSON_Delete(res.data);
            cJSON_Delete(p);
            step_1s(11000, entries[e].temp, true);
            assert(s_fans[0].current_duty == entries[e].init);
            set_time_ms(11100);
            assert(ts_fan_set_mode(0, TS_FAN_MODE_AUTO) == ESP_OK);
            assert(s_fans[0].current_duty == entries[e].want);
            step_1s(12000, entries[e].temp, true);
            assert(s_fans[0].current_duty >= entries[e].lo &&
                   s_fans[0].current_duty <= entries[e].hi);
        }
    }
    /* A missing sample is not yet the 6 s stale output. An explicit limit
     * still owns this write and cannot receive success for an ignored clamp. */
    reset_env(90, 85);
    step_1s(11000, 85, true);
    host_var_unregister("cpu.tj");
    set_time_ms(11200);
    assert(ts_fan_set_limits(0, 10, 20) == ESP_OK);
    assert(host_pwm_raw == fan_duty_to_raw(&s_fans[0], 20));
    step_1s(17000, 0, false);
    assert(s_fans[0].safety_temp_stale && s_fans[0].current_duty == 25);

    /* Stale 25% -> valid 30C recovery enforces min_duty=70 immediately on first valid tick */
    reset_env(40, 30.0);
    ts_fan_tti_set_license_provider(NULL);
    assert(ts_fan_set_mode(0, TS_FAN_MODE_AUTO) == ESP_OK);
    step_1s(11000, 30.0, true);
    host_var_unregister("cpu.tj");
    for (int t = 12000; t <= 17000; t += 1000) step_1s(t, 0.0, false);
    assert(s_fans[0].safety_temp_stale && s_fans[0].current_duty == 25);
    assert(ts_fan_set_limits(0, 70, 100) == ESP_OK);
    step_1s(18000, 30.0, true);
    assert(!s_fans[0].safety_temp_stale && s_fans[0].current_duty == 70 && s_fans[0].target_duty == 70);

    /* R4-3 (P2b): Pending lease MUST NOT shield native AUTO ramp from new max_duty=91,
     * and unchanged effective lease bounds [15,90] MUST still clamp out-of-bounds PWM. */
    if (CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS == 1000) {
        reset_env(88, 85.0);
        ts_fan_curve_point_t rc[] = { {300, 10}, {850, 100} };
        assert(ts_fan_set_curve(0, rc, 2) == ESP_OK);
        step_1s(11000, 85.0, true);
        assert(s_fans[0].pwm_ramp_active && s_fans[0].pwm_ramp_goal == FAN_PWM_MAX_RAW);
        set_time_ms(11050);
        ts_fan_overlay_command_t q = make_cmd(1, 40, 12500, 23000);
        assert(ts_fan_target_lease_set(0, &q) == ESP_OK);
        assert(s_fans[0].overlay.pending.command.seq == 1 && !s_fans[0].overlay.active.command.seq);
        set_time_ms(11100);
        uint16_t raw_cap = fan_duty_to_raw(&s_fans[0], 91);
        assert(ts_fan_set_limits(0, 10, 91) == ESP_OK);
        assert(!s_fans[0].pwm_ramp_active && s_fans[0].applied_raw <= raw_cap);
        for (int t = 11200; t <= 11800; t += 200) {
            step_200ms(t, 85.0, true);
            assert(s_fans[0].applied_raw <= raw_cap);
            assert(s_fans[0].overlay.pending.command.seq == 1 && !s_fans[0].overlay.active.command.seq);
        }
        step_1s(12000, 85.0, true);
        assert(s_fans[0].overlay.active.command.seq == 1 && s_fans[0].applied_raw <= raw_cap);

        /* Unchanged effective bounds [15, 90] still clamp out-of-bounds output in 1 write */
        for (int high = 0; high < 2; ++high) {
            for (int active = 0; active < 2; ++active) {
                reset_env(10, 30.0);
                if (high) {
                    assert(ts_fan_set_duty(0, 100) == ESP_OK);
                    assert(ts_fan_set_mode_ex(0, TS_FAN_MODE_AUTO, true) == ESP_OK);
                }
                step_1s(11000, 30.0, true);
                set_time_ms(11100);
                ts_fan_overlay_command_t b = make_cmd(1, 40, 12200, 24000);
                assert(ts_fan_target_lease_set(0, &b) == ESP_OK);
                if (active) step_1s(12000, 30.0, true);
                set_time_ms(active ? 12050 : 11150);
                uint8_t lo = high ? 10 : 15;
                uint8_t hi = high ? 90 : 100;
                unsigned w0 = host_pwm_writes;
                assert(ts_fan_set_limits(0, lo, hi) == ESP_OK);
                assert(host_pwm_writes == w0 + 1);
                assert(s_fans[0].applied_raw == fan_duty_to_raw(&s_fans[0], high ? hi : lo));
                assert((!!s_fans[0].overlay.active.command.seq) == (active != 0));
                assert((!!s_fans[0].overlay.pending.command.seq) == (active == 0));
            }
        }
    }

    puts("PASS F10: forecast and handback direction, 91C->96C across ticks, Smart and lease limits");
}

/* A binding change can arrive during the lease or during the return.
 * Drive both through the real binding API and timers, including the next tick. */
static void check_source_return(bool returning, int floor, bool hot_next)
{
    fan_instance_t *f = start_cool_lease(floor, 90, 134000);
    if (returning) finish_lease(RELEASE, 122400);
    else step_200ms(122400, 25, true);
    uint32_t before = host_pwm_raw;
    int64_t first_write = f->overlay.restore_applied_ms;
    uint32_t config = f->overlay_config;
    assert(before == f->applied_raw && before > fan_duty_to_raw(f, floor));
    set_time_ms(122600);
    host_var_set_float("gpu.tj", 91, 122600);
    bind_gpu();
    fan_pwm_ramp_callback(NULL);
    assert(!overlay_live(f) && f->overlay_config == config + 1);
    assert(f->guard_temperature == 910 && host_pwm_raw == before && f->applied_raw == before);
    assert(overlay_ordinary_auto_return(f) && fan_needs_microstep(f));
    assert(f->overlay.restore_applied_ms == first_write);
    set_time_ms(122800);
    host_var_set_float("gpu.tj", hot_next ? 96 : 91, 122800);
    fan_pwm_ramp_callback(NULL);
    if (hot_next) {
        assert(f->guard_active && host_pwm_raw == FAN_PWM_MAX_RAW);
    } else {
        assert(host_pwm_raw == before && overlay_ordinary_auto_return(f));
        int64_t period = CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS;
        int64_t tick = ((123000 + period - 1) / period) * period;
        for (int64_t t = 123000; t < tick; t += 200) {
            set_time_ms(t);
            host_var_set_float("gpu.tj", 91, t);
            fan_pwm_ramp_callback(NULL);
            assert(host_pwm_raw == before && fan_needs_microstep(f));
        }
        set_time_ms(tick);
        host_var_set_float("gpu.tj", 91, tick);
        fan_update_callback(NULL);
        assert(f->control_temperature == 910 && !f->guard_active && host_pwm_raw > before);
        assert(f->overlay.restore_outcome == FAN_RESTORE_TARGET_REACHED);
    }
    assert(!f->overlay.restore_pending && f->overlay_config == config + 1);
}

static void bind_gpu_on_write(void)
{
    host_pwm_write_hook = NULL;
    bind_gpu();
}

static void check_source_during_write(void)
{
    fan_instance_t *f = start_cool_lease(10, 90, 134000);
    uint32_t before = host_pwm_raw;
    host_var_set_float("gpu.tj", 91, 122400);
    host_pwm_write_hook = bind_gpu_on_write;
    step_200ms(122400, 25, true);
    assert(!host_pwm_write_hook && !overlay_live(f));
    assert(overlay_ordinary_auto_return(f) && host_pwm_raw >= before);
    set_time_ms(122600);
    host_var_set_float("gpu.tj", 96, 122600);
    fan_pwm_ramp_callback(NULL);
    assert(f->guard_active && host_pwm_raw == FAN_PWM_MAX_RAW);
}

static void check_source_during_first_write(void)
{
    reset_env(10, 25);
    step_1s(11000, 25, true);
    uint32_t before = host_pwm_raw;
    ts_fan_overlay_command_t cmd = make_cmd(1, 90, 12500, 24000);
    assert(ts_fan_target_lease_set(0, &cmd) == ESP_OK);
    host_var_set_float("gpu.tj", 91, 12000);
    host_pwm_write_hook = bind_gpu_on_write;
    step_1s(12000, 25, true);
    fan_instance_t *f = &s_fans[0];
    assert(!host_pwm_write_hook && !overlay_live(f));
    assert(!f->overlay.restore_pending && !f->pwm_ramp_active && host_pwm_raw == before);
}

/* Change the binding inside a successful AUTO write. The confirmed PWM is
 * real, but the old source cannot supply the return receipt. */
static void check_interrupted_return(int64_t now, int64_t first, uint32_t expected_raw)
{
    fan_instance_t *f = &s_fans[0];
    assert(!host_pwm_write_hook && f->auto_binding_revision != ts_temp_auto_binding_revision());
    assert(f->duty_valid && !f->fault && f->applied_raw == expected_raw && host_pwm_raw == expected_raw);
    ts_fan_overlay_status_t status;
    assert(ts_fan_target_lease_status(0, &status) == ESP_OK);
    assert(status.restore_pending && status.ordinary_auto_return);
    assert(status.restore_outcome == FAN_RESTORE_IN_PROGRESS && !status.restored_ms);
    assert(status.restore_applied_ms == first && !status.ramp_active && fan_needs_microstep(f));

    set_time_ms(now + 200);
    host_var_set_float("gpu.tj", 96, now + 200);
    fan_pwm_ramp_callback(NULL);
    assert(f->guard_active && host_pwm_raw == FAN_PWM_MAX_RAW && !f->overlay.restore_pending);
}

static void check_source_on_return_start(bool hold)
{
    fan_instance_t *f = start_cool_lease(10, 40, 134000);
    int64_t now = hold ? 130200 : 122600;
    for (int64_t t = 122400; t < now; t += 200) {
        if (t % 1000 == 0) step_1s(t, t == 130000 ? 26 : 25, true);
        step_200ms(t, 25, t % 1000 != 0);
    }
    /* A rising ten-second history selects the held-by-AUTO write. */
    assert(f->auto_allow_down == !hold && f->auto_duty < f->current_duty);
    uint32_t before = host_pwm_raw;
    host_var_set_float("gpu.tj", 96, now);
    host_pwm_write_hook = bind_gpu_on_write;
    finish_lease(RELEASE, now);
    check_interrupted_return(now, 0, before);
}

static void bind_gpu_at_return_goal(void)
{
    if (host_pwm_raw == fan_duty_to_raw(&s_fans[0], 10)) bind_gpu_on_write();
}

static void check_source_on_return_finish(void)
{
    fan_instance_t *f = start_cool_lease(10, 40, 134000);
    step_200ms(122400, 25, true);
    finish_lease(RELEASE, 122600);
    int64_t first = f->overlay.restore_applied_ms;
    assert(first == 122600 && f->pwm_ramp_active);
    host_pwm_write_hook = bind_gpu_at_return_goal;
    for (int64_t t = 122800; t < 150000; t += 200) {
        host_var_set_float("gpu.tj", 96, t);
        if (t % CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS == 0) step_1s(t, 25, true);
        step_200ms(t, 25, true);
        if (!host_pwm_write_hook) {
            check_interrupted_return(t, first, fan_duty_to_raw(f, 10));
            return;
        }
    }
    assert(0 && "return never reached the original 10% target");
}

enum handoff_stage { LEASE_ACTIVE, LEASE_RELEASED, SMART_SELECTED };
enum gpu_input { GPU_HOT, GPU_COOL, GPU_MISSING, GPU_BUSY };

static void check_source_after_read(enum handoff_stage stage, fan_obs_kind_t kind, enum gpu_input input)
{
    reset_env(80, 25);
    step_1s(11000, 25, true);
    set_time_ms(59100);
    host_var_set_float("cpu.tj", 25, 59100);
    ts_fan_overlay_command_t cmd = make_cmd(1, 80, 60500, 65000);
    assert(ts_fan_target_lease_set(0, &cmd) == ESP_OK);
    step_1s(60000, 25, true);
    fan_instance_t *f = &s_fans[0];
    assert(f->overlay.active.command.seq == 1 && f->applied_raw == 818);
    if (stage != LEASE_ACTIVE) finish_lease(stage == LEASE_RELEASED ? RELEASE : TO_SMART, 60100);
    int64_t first = f->overlay.restore_applied_ms;
    assert(first == (stage == LEASE_ACTIVE ? 0 : 60100));
    uint32_t config = f->overlay_config;
    unsigned writes = host_pwm_writes;

    set_time_ms(60200);
    host_var_set_float("cpu.tj", 25, 60200);
    int gpu_temp = input == GPU_HOT ? 96 : 45;
    if (input != GPU_MISSING) host_var_set_float("gpu.tj", gpu_temp, 60200);
    host_rebind_after_read = true;
    if (kind == FAN_OBS_TICK) fan_update_callback(NULL);
    else fan_pwm_ramp_callback(NULL);
    assert(!host_rebind_after_read && !overlay_live(f) && f->overlay_config == config + 1);
    assert(host_pwm_writes == writes && host_pwm_raw == 818 && f->applied_raw == 818);
    assert(f->observed_binding_revision == ts_temp_auto_binding_revision() && !f->auto_input_ms);
    ts_fan_overlay_status_t status;
    assert(ts_fan_target_lease_status(0, &status) == ESP_OK);
    assert(!status.temp_stale && !status.ramp_active && fan_needs_microstep(f));
    assert(status.restore_pending && status.ordinary_auto_return && !status.restored_ms);
    assert(status.restore_outcome == FAN_RESTORE_IN_PROGRESS && status.restore_applied_ms == first);

    /* Lock contention returns revision zero, not another superseded sample. */
    if (input == GPU_BUSY) assert(pthread_mutex_lock(&s_temp_mux) == 0);
    step_200ms(60400, 25, false);
    if (input == GPU_BUSY) assert(pthread_mutex_unlock(&s_temp_mux) == 0);
    assert(f->overlay_config == config + 1);
    if (input == GPU_MISSING || input == GPU_BUSY) {
        /* No usable report from the new binding and no grace from the old one. */
        assert(f->temp_stale && host_pwm_raw == 255 && !f->overlay.restore_pending);
    } else if (input == GPU_HOT) {
        assert(f->guard_active && host_pwm_raw == FAN_PWM_MAX_RAW && !f->overlay.restore_pending);
    } else {
        assert(!f->temp_stale && host_pwm_writes == writes && overlay_ordinary_auto_return(f));
        int64_t tick = 60000 + CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS;
        set_time_ms(tick);
        host_var_set_float("gpu.tj", gpu_temp, tick);
        fan_update_callback(NULL);
        assert(f->control_temperature == gpu_temp * 10 && !f->temp_stale);
    }
}

/* F11: a rejected set must not change the next observation, even if the
 * command slots were already empty when the temperature report expired. */
static fan_instance_t *lease_at_125s(uint8_t target, int64_t expires_ms)
{
    fan_instance_t *f = start_cool_lease(10, target, expires_ms);
    for (int t = 122400; t <= 125000; t += 200) {
        if (t % CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS == 0) step_1s(t, 25, true);
        step_200ms(t, 25, true);
    }
    assert(f->current_duty == target && f->auto_duty == 10 && f->overlay.active.command.seq == 1);
    return f;
}

enum stale_path { STILL_ACTIVE, DURING_RELEASE, DURING_EXPIRY };

static void check_stale_takeover(enum stale_path path, bool send_request, int hot_at_ms)
{
    const int base = 125000;
    fan_instance_t *f = lease_at_125s(path == STILL_ACTIVE ? 15 : 60,
                                     path == DURING_EXPIRY ? base + 200 : 134000);
    /* The last report expires at +6050, between the +6000 and +6200 callbacks. */
    set_time_ms(base + 50);
    host_var_set_float("cpu.tj", 25, base + 50);
    if (path != STILL_ACTIVE)
        finish_lease(path == DURING_RELEASE ? RELEASE : EXPIRE, base + 200);
    for (int t = base + 200; t <= base + 6000; t += 200) {
        step_200ms(t, 0, false);
        if (t % CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS == 0) step_1s(t, 0, false);
    }
    assert(f->auto_input_ms == base + 50 && !f->temp_stale);
    if (path == STILL_ACTIVE) assert(f->overlay.active.command.seq == 1);
    else assert(!overlay_live(f) && overlay_ordinary_auto_return(f));

    unsigned writes = host_pwm_writes;
    if (send_request) {
        set_time_ms(base + 6150);
        ts_fan_overlay_command_t next = make_cmd(2, 45, base + 7100, base + 13000);
        assert(ts_fan_target_lease_set(0, &next) == ESP_ERR_INVALID_STATE);
        assert(!overlay_live(f) && f->overlay.restore_pending && !f->overlay.restored_ms);
        assert(host_pwm_writes == writes);
    }
    if (hot_at_ms == 6190) {
        set_time_ms(base + hot_at_ms);
        host_var_set_float("cpu.tj", 96, base + hot_at_ms);
    }
    step_200ms(base + 6200, 0, false);
    assert(host_pwm_writes == writes + 1 && !f->overlay.restore_pending);
    assert(f->overlay.restored_ms == base + 6200 && !fan_needs_microstep(f));
    assert(f->guard_active == (hot_at_ms == 6190));
    assert(host_pwm_raw == (f->guard_active ? FAN_PWM_MAX_RAW : 255));

    /* A later report belongs to independent Smart, after the 25% write. */
    if (hot_at_ms == 6300) {
        set_time_ms(base + hot_at_ms);
        host_var_set_float("cpu.tj", 96, base + hot_at_ms);
        step_200ms(base + 6400, 0, false);
        assert(host_pwm_writes == writes + 1 && host_pwm_raw == 255 && !f->guard_active);
        if (CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS == 1000) {
            step_1s(base + 7000, 0, false);
            assert(f->guard_active && host_pwm_raw == FAN_PWM_MAX_RAW);
        }
    }
}

enum takeover_sample { SAME_SOURCE, REPLACED_HOT, REPLACED_COOL, WEIGHTED, CURVE_CHANGED, CURVE_HOT };

static void check_takeover_sample(enum takeover_sample input)
{
    fan_instance_t *f = lease_at_125s(60, 134000);
    unsigned writes = host_pwm_writes;
    set_time_ms(125100);
    if (input == CURVE_CHANGED || input == CURVE_HOT) {
        const ts_fan_curve_point_t curve[] = {{300, 30}, {700, 70}};
        assert(ts_fan_set_curve(0, curve, 2) == ESP_OK);
    } else {
        host_var_unregister("cpu.tj");
    }
    step_200ms(125200, 0, false);
    assert(!overlay_live(f) && f->overlay.restore_pending && !overlay_ordinary_auto_return(f));
    assert(host_pwm_writes == writes && host_pwm_raw == 613);

    set_time_ms(125400);
    host_var_set_float("cpu.tj", input == WEIGHTED ? 20 : 35, 125400);
    if (input == REPLACED_HOT) {
        host_var_set_float("gpu.tj", 96, 125400);
        host_rebind_after_read = true;
    } else if (input == REPLACED_COOL) {
        host_var_set_float("gpu.tj", 50, 125400);
        bind_gpu();
    } else if (input == WEIGHTED) {
        const ts_temp_bound_var_t vars[] = { { .name = "cpu.tj", .weight = 0.25f },
                                            { .name = "gpu.tj", .weight = 0.75f } };
        host_var_set_float("gpu.tj", 60, 125400);
        assert(ts_temp_bind_variables(vars, 2) == ESP_OK);
    }
    step_200ms(125400, 0, false);
    ts_fan_overlay_status_t s;
    assert(ts_fan_target_lease_status(0, &s) == ESP_OK);
    assert(!host_rebind_after_read && host_pwm_writes == writes && host_pwm_raw == 613);
    assert(s.restore_pending && !s.ordinary_auto_return && s.restore_outcome == FAN_RESTORE_NONE);
    assert(!s.restore_applied_ms && !s.restored_ms && fan_needs_microstep(f));
    if (input == REPLACED_HOT) {
        assert(!s.auto_learning.report_ms);
        step_200ms(125600, 0, false);
        assert(f->guard_active && host_pwm_raw == FAN_PWM_MAX_RAW && !f->overlay.restore_pending);
        return;
    }

    int control = (input == REPLACED_COOL || input == WEIGHTED) ? 500 : 350;
    assert(!s.temp_stale && s.auto_learning.report_ms == 125400);
    assert(s.auto_learning.control_temp_decic == control);
    assert(s.auto_learning.guard_temp_decic == (input == WEIGHTED ? 600 : control));
    assert(f->auto_reports_ms[0] < 125400);
    set_time_ms(125450);
    ts_fan_overlay_command_t next = make_cmd(2, 45, 126100, 133000);
    assert(ts_fan_target_lease_set(0, &next) == ESP_ERR_INVALID_STATE);
    if (input == CURVE_HOT) {
        step_200ms(125600, 95, true);
        assert(f->guard_active && host_pwm_raw == FAN_PWM_MAX_RAW && !f->overlay.restore_pending);
        return;
    }
    if (input == WEIGHTED) {
        set_time_ms(125600);
        host_var_set_float("gpu.tj", 96, 125600);
        step_200ms(125600, 20, true);
        assert(f->control_temperature == 770 && f->guard_temperature == 960);
        assert(f->guard_active && host_pwm_raw == FAN_PWM_MAX_RAW);
        return;
    }
    step_200ms(125600, 0, false);
    step_200ms(125800, 0, false);
    assert(host_pwm_writes == writes && f->overlay.restore_pending);
    if (CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS == 1000) {
        step_1s(126000, 0, false);
        assert(f->auto_reports_ms[0] == 125400 && f->control_temperature == control);
        assert(!f->overlay.restore_pending && f->overlay.restored_ms == 126000);
    }
}

static void test_F11_source_handoff(void)
{
    for (int returning = 0; returning <= 1; ++returning) {
        check_source_return(returning, 10, true);
        check_source_return(returning, 10, false);
    }
    check_source_return(false, 0, true);
    check_source_during_write();
    check_source_during_first_write();
    check_source_on_return_start(false);
    check_source_on_return_start(true);
    check_source_on_return_finish();
    check_source_after_read(LEASE_ACTIVE, FAN_OBS_MICROSTEP, GPU_HOT);
    check_source_after_read(LEASE_RELEASED, FAN_OBS_MICROSTEP, GPU_HOT);
    check_source_after_read(SMART_SELECTED, FAN_OBS_MICROSTEP, GPU_HOT);
    check_source_after_read(LEASE_RELEASED, FAN_OBS_MICROSTEP, GPU_COOL);
    check_source_after_read(LEASE_RELEASED, FAN_OBS_MICROSTEP, GPU_MISSING);
    check_source_after_read(LEASE_RELEASED, FAN_OBS_MICROSTEP, GPU_BUSY);
    check_source_after_read(LEASE_RELEASED, FAN_OBS_TICK, GPU_HOT);
    check_stale_takeover(STILL_ACTIVE, true, 0);
    for (int mode = DURING_RELEASE; mode <= DURING_EXPIRY; ++mode) {
        for (int send = 0; send <= 1; ++send) {
            check_stale_takeover(mode, send, 0);
            check_stale_takeover(mode, send, 6190);
            check_stale_takeover(mode, send, 6300);
        }
    }
    check_takeover_sample(SAME_SOURCE);
    check_takeover_sample(REPLACED_HOT);
    check_takeover_sample(REPLACED_COOL);
    check_takeover_sample(WEIGHTED);
    check_takeover_sample(CURVE_CHANGED);
    check_takeover_sample(CURVE_HOT);
    puts("PASS F11: source changes, pending takeover, stale deadline and weighted guard");
}

static ts_api_result_t import_curve(int duty)
{
    char json[256];
    snprintf(json, sizeof(json),
             "{\"id\":0,\"min_duty\":31,\"max_duty\":67,\"hysteresis\":6.5,\"min_interval\":4200,"
             "\"curve\":[{\"temp\":75,\"duty\":%d},{\"temp\":30.5,\"duty\":%d}]}", duty, duty);
    cJSON *p = cJSON_Parse(json);
    ts_api_result_t r = {0};
    api_fan_import_config(p, &r);
    cJSON_Delete(p);
    return r;
}

static void change_during_import_save(const char *key)
{
    assert(!strcmp(key, "fan0"));
    host_nvs_write_hook = NULL;
    assert(ts_fan_set_hysteresis(0, 12, 1234) == ESP_OK);
}

static void test_complete_import(void)
{
    fan_instance_t *f = &s_fans[0];
    for (int scenario = 0; scenario < 8; ++scenario) {
        reset_env(20, 40);
        if (scenario == 0) {
            const ts_fan_curve_point_t old[] = {{300, 20}, {800, 20}};
            assert(ts_fan_set_curve(0, old, 2) == ESP_OK);
            assert(ts_fan_set_mode(0, TS_FAN_MODE_CURVE) == ESP_OK);
            step_1s(11000, 40, true);
            assert(f->current_duty == 20);
        } else if (scenario <= 3) {
            start_cool_lease(33, 90, 134000);
            if (scenario == 2) assert(release_lease(42, 1) == ESP_OK);
            if (scenario == 3) assert(write_pwm_raw(f, 515) == ESP_OK);
        } else if (scenario == 4) {
            assert(ts_fan_set_power_forced_off(0, true) == ESP_OK);
        } else if (scenario == 5) {
            host_var_set_float("cpu.tj", 96, 10000);
        } else if (scenario == 6) {
            assert(ts_fan_enable(0, false) == ESP_OK);
        } else {
            step_1s(11000, 40, true);
            ts_fan_overlay_command_t cmd = make_cmd(1, 70, 12500, 24000);
            assert(ts_fan_target_lease_set(0, &cmd) == ESP_OK);
        }
        int goal = scenario == 3 ? 50 : 61;
        uint32_t gen = f->config_gen, epoch = f->overlay_config;
        unsigned writes = host_pwm_writes, saves = host_nvs_commits;
        ts_api_result_t r = import_curve(goal);
        assert(!r.code && cJSON_IsTrue(cJSON_GetObjectItem(r.data, "persisted")));
        cJSON_Delete(r.data);
        assert(host_pwm_writes == writes + 1 && host_nvs_commits == saves + 1);
        assert(f->mode == TS_FAN_MODE_CURVE && !f->tti_enabled && !host_saved_tti);
        assert(!overlay_live(f) && !f->overlay.restore_pending && !f->pwm_ramp_active);
        assert(f->config_gen == gen + 1 && f->overlay_config == epoch + 1);
        assert(f->current_duty == ((scenario == 4 || scenario == 6) ? 0 : scenario == 5 ? 100 : goal));
        assert(!f->nvs_dirty && !f->module_dirty && host_saved_nvs.mode == TS_FAN_MODE_CURVE);
        assert(host_saved_nvs.min_duty == 31 && host_saved_nvs.max_duty == 67 &&
               host_saved_nvs.hysteresis == 65 && host_saved_nvs.min_interval == 4200 &&
               host_saved_nvs.curve_points == 2 && host_saved_nvs.curve[0].temp == 305 &&
               host_saved_nvs.curve[1].temp == 750 && host_saved_nvs.curve[0].duty == goal);
        if (scenario == 3) assert(host_pwm_raw == fan_duty_to_raw(f, 50));
        if (scenario == 0) {
            f->config = (ts_fan_config_t){0};
            assert(ts_fan_load_config() == ESP_OK && f->config.min_duty == 31 &&
                   f->config.max_duty == 67 && f->config.curve[0].duty == goal &&
                   f->config.hysteresis == 65 && f->config.min_interval == 4200);
        }
    }
    start_cool_lease(33, 90, 134000);
    unsigned writes = host_pwm_writes;
    ts_api_result_t r = import_curve(101);
    assert(r.code == TS_API_ERR_INVALID_ARG && f->overlay.active.command.seq == 1);
    assert(host_pwm_writes == writes && !host_nvs_commits);
    host_pwm_err = ESP_FAIL;
    r = import_curve(61);
    assert(r.code && cJSON_IsFalse(cJSON_GetObjectItem(r.data, "applied")));
    assert(f->config.min_duty == 31 && f->overlay.restore_pending && !host_nvs_commits);
    cJSON_Delete(r.data);
    reset_env(20, 40);
    host_nvs_commit_err = ESP_FAIL;
    r = import_curve(61);
    assert(r.code && cJSON_IsTrue(cJSON_GetObjectItem(r.data, "applied")) &&
           cJSON_IsFalse(cJSON_GetObjectItem(r.data, "persisted")) && f->nvs_dirty);
    cJSON_Delete(r.data);
    reset_env(20, 40);
    host_nvs_write_hook = change_during_import_save;
    r = import_curve(61);
    assert(!r.code && host_saved_nvs.hysteresis == 65 && f->config.hysteresis == 12);
    assert(f->nvs_dirty && f->module_dirty);
    cJSON_Delete(r.data);
    puts("PASS complete import: one final output, one save, ownership, protection and error results");
}

int main(void) {
    printf("SIZEOF ts_var_watch_slot_t=%zu (x%d=%zu B), ts_tti_horizon_slot_t=%zu (x%d=%zu B), fan_instance_t=%zu (x%d=%zu B)\n",
           sizeof(ts_var_watch_slot_t), TS_VARIABLE_WATCH_MAX, sizeof(s_watch_slots),
           sizeof(ts_tti_horizon_slot_t), TS_FAN_MAX, sizeof(s_horizon_slots),
           sizeof(fan_instance_t), TS_FAN_MAX, sizeof(s_fans));
    test_F1_queue_cancel_equivalence();
    test_F2_smooth_release_and_edges();
    check_write_revocation();
    test_F3_ascent_stop_and_warm_hold();
    test_F4_brief_gap_hal_retry_and_params();
    test_F5_all_mode_safety_gate();
    check_power_cooling();
    test_F6_watch_mirror_concurrency();
    test_F7_channel2_license_and_api();
    test_F8_pr80_regressions();
    test_F9_round3_consolidation();
    test_F10_round4_first_principles();
    test_F11_source_handoff();
    test_complete_import();
    puts("ALL v3.2 F1-F11 ACCEPTANCE TESTS PASSED");
    return 0;
}
