/**
 * @file ts_fan.c
 * @brief Fan Control Driver Implementation
 * 
 * 移植自 robOS fan_controller，增强功能：
 * - 温度曲线线性插值
 * - 温度迟滞控制（防止频繁调速）
 * - 完整配置持久化
 * - 自动订阅温度事件（ts_temp_source 集成）
 */

#include "ts_fan.h"
#include "esp_attr.h"
#include "ts_fan_overlay.h"
#include "ts_power_policy.h"
#include "esp_random.h"
#include "ts_temp_source.h"
#include "ts_event.h"
#include "ts_hal_pwm.h"
#include "ts_hal_gpio.h"
#include "ts_log.h"
#include "esp_timer.h"
#include "nvs_flash.h"
#include "nvs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include <stdatomic.h>
#include <string.h>
#include <stdlib.h>

#define TAG "ts_fan"
#define FAN_NVS_NAMESPACE "fan_config"
#define FAN_CONFIG_VERSION 2
#define FAN_PWM_RESOLUTION_BITS       10
#define FAN_PWM_MAX_RAW               ((1U << FAN_PWM_RESOLUTION_BITS) - 1)
#define FAN_PWM_STEP_US               200000
#define FAN_AUTO_GUARD_TEMP            950     /* 95.0°C */
#define FAN_AUTO_GUARD_RELEASE_TEMP    900     /* 90.0°C */
#define FAN_AUTO_GUARD_RELEASE_MS      30000
#define FAN_AUTO_PREDICT_WINDOW_SEC    45.0f
#define FAN_AUTO_SLOPE_WINDOW_MS       30000
#define FAN_AUTO_MIN_SAMPLE_MS         10000
#define FAN_AUTO_RESPONSE_WINDOW_MS    30000
#define FAN_AUTO_RESPONSE_DUTY_DELTA   5
#define FAN_AUTO_GAIN_DEFAULT          0.75f
#define FAN_AUTO_GAIN_MIN              0.50f
#define FAN_AUTO_GAIN_MAX              2.00f
#define FAN_AUTO_RISE_RATE_PER_SEC     12.0f
#define FAN_AUTO_FALL_RATE_PER_SEC     0.30f
#define FAN_AUTO_STALE_DUTY            25
#define FAN_AUTO_REPORT_GAP_MS         2000   /* Bound variable reports about once a second. */
#define FAN_AUTO_HISTORY_SIZE          32

/*===========================================================================*/
/*                          Internal Types                                    */
/*===========================================================================*/

typedef struct {
    int16_t temp;
    int64_t timestamp_ms;
    bool valid;
} fan_temp_sample_t;

typedef struct {
    bool initialized;
    bool enabled;
    ts_fan_config_t config;
    ts_pwm_handle_t pwm;
    ts_gpio_handle_t tach_gpio;
    ts_fan_mode_t mode;
    uint8_t current_duty;       /* Last successful logical PWM output. */
    uint16_t applied_raw;      /* Last successful logical LEDC count. */
    int64_t pwm_last_change_us;
    bool pwm_ramp_active;
    uint16_t pwm_ramp_goal;
    int64_t pwm_ramp_calc_us;
    float pwm_ramp_rate;
    float pwm_ramp_fraction;
    bool duty_valid;
    uint8_t auto_duty;          /* Background AUTO demand while TTI owns or returns PWM. */
    uint32_t overlay_config;
    uint32_t overlay_active_gen;
    ts_fan_overlay_status_t overlay;
    int64_t overlay_last_commit_ms;
    int64_t overlay_last_tick_ms;
    bool auto_allow_down;
    bool tti_enabled;
    bool power_forced_off;
    bool nvs_dirty;
    bool module_dirty;
    uint32_t config_gen;
    uint8_t requested_duty;
    uint8_t target_duty;
    uint16_t rpm;
    int16_t temperature;
    int16_t last_stable_temp;
    uint32_t last_speed_change_time;
    int64_t last_tach_time;
    bool fault;
    int16_t control_temperature;
    int16_t guard_temperature;
    int16_t predicted_temperature;
    float slope_c_per_min;
    float controller_gain;
    float cooling_response;
    ts_fan_auto_state_t auto_state;
    bool guard_active;
    bool temp_stale;
    bool safety_temp_stale;
    uint32_t observed_binding_revision; /* Sole binding owner for guard/stale observation. */
    int64_t guard_release_since_ms;
    int64_t guard_last_observation_ms;
    int64_t auto_input_ms;     /* Sole verified raw report timestamp across all modes/timers. */
    int64_t guard_reports_ms[TS_TEMP_MAX_BOUND_VARS]; /* Last complete AUTO observation, even while powered off. */
    int64_t auto_reports_ms[TS_TEMP_MAX_BOUND_VARS]; /* Samples consumed by AUTO policy. */
    uint32_t auto_binding_revision; /* Binding shared by AUTO demand and its external commands. */
    bool auto_resume_pending;
    bool response_observing;
    int64_t response_until_ms;
    float response_slope_before;
    uint16_t rise_base_raw;
    int64_t rise_last_ms;
    float rise_slope_before;
    bool auto_ramp_slope_valid;
    fan_temp_sample_t temp_history[FAN_AUTO_HISTORY_SIZE];
    uint8_t temp_history_next;
    uint8_t temp_history_count;
    int64_t last_auto_update_ms;
    float auto_fall_credit;
} fan_instance_t;

typedef enum {
    FAN_OBS_TICK = 0,
    FAN_OBS_MICROSTEP,
    FAN_OBS_COMMAND,
} fan_obs_kind_t;

typedef enum {
    FAN_TEMP_UNAVAILABLE = 0,
    FAN_TEMP_VALID,
    FAN_TEMP_SUPERSEDED,
} fan_temp_result_t;

typedef struct {
    fan_temp_result_t result;
    bool new_report;
    int64_t sample_age_ms;
    int64_t max_report_gap_ms;
} fan_temp_obs_t;

/*===========================================================================*/
/*                          Static Variables                                  */
/*===========================================================================*/

static fan_instance_t s_fans[TS_FAN_MAX] EXT_RAM_BSS_ATTR;
static atomic_uint_fast32_t s_tach_count[TS_FAN_MAX];
/* One ordinary mutex owns a fan's state through its HAL commit. Private control
 * helpers below require that ownership; ISR tach counting remains independent.
 * Static locks survive deinit so an already waiting caller never uses a deleted lock. */
static StaticSemaphore_t s_fan_mutex_storage[TS_FAN_MAX];
static SemaphoreHandle_t s_fan_mutex[TS_FAN_MAX];
/* Outer persistence lock (strict order: s_fan_save_mutex -> fan_lock). Never taken by
 * control timers or microsteps, so storage I/O never blocks PWM execution or reorders NVS. */
static StaticSemaphore_t s_fan_save_mutex_storage;
static SemaphoreHandle_t s_fan_save_mutex;

static bool fan_lock(ts_fan_id_t fan)
{
    if (!s_fan_mutex[fan]) return false;  /* Driver has not been initialized. */
    xSemaphoreTake(s_fan_mutex[fan], portMAX_DELAY);
    return true;
}

static void fan_unlock(ts_fan_id_t fan)
{
    xSemaphoreGive(s_fan_mutex[fan]);
}

static bool fan_save_lock(void)
{
    if (!s_fan_save_mutex) return false;
    xSemaphoreTake(s_fan_save_mutex, portMAX_DELAY);
    return true;
}

static void fan_save_unlock(void)
{
    xSemaphoreGive(s_fan_save_mutex);
}
static esp_timer_handle_t s_update_timer = NULL;
static esp_timer_handle_t s_pwm_ramp_timer;
static atomic_bool s_pwm_ramp_ready;
static atomic_bool s_initialized = false;
static ts_event_handler_handle_t s_temp_event_handle = NULL;
static atomic_bool s_auto_temp_enabled = true;

/*===========================================================================*/
/*                          Forward Declarations                              */
/*===========================================================================*/

static void tach_isr_callback(ts_gpio_handle_t handle, void *arg);
static void fan_update_callback(void *arg);
static uint8_t calc_duty_from_curve(fan_instance_t *fan, int16_t temp);
static esp_err_t apply_curve_with_hysteresis(fan_instance_t *fan, bool initial);
static esp_err_t update_pwm(fan_instance_t *fan, uint8_t duty);
static uint8_t auto_policy_duty(const fan_instance_t *fan);
static void temp_event_handler(const ts_event_t *event, void *user_data);

/*===========================================================================*/
/*                          Temperature Event Handler                         */
/*===========================================================================*/

/**
 * @brief 温度事件处理器
 * 
 * 自动接收 ts_temp_source 发布的温度更新事件，
 * 并同步到所有风扇实例
 */
static void temp_event_handler(const ts_event_t *event, void *user_data)
{
    (void)user_data;
    
    if (!s_auto_temp_enabled || !s_initialized) return;
    if (event == NULL || event->id != TS_EVT_TEMP_UPDATED) return;
    
    const ts_temp_event_data_t *temp_evt = (const ts_temp_event_data_t *)event->data;
    if (temp_evt == NULL) return;
    if (temp_evt->source == TS_TEMP_SOURCE_DEFAULT ||
        temp_evt->temp < TS_TEMP_MIN_VALID ||
        temp_evt->temp > TS_TEMP_MAX_VALID) {
        return;
    }
    
    /* AUTO 模式只由 fan_update_callback() 推进，事件仅服务旧的 CURVE 快照路径 */
    for (int i = 0; i < TS_FAN_MAX; i++) {
        if (!fan_lock(i)) continue;
        if (s_fans[i].initialized && s_fans[i].mode == TS_FAN_MODE_CURVE) {
            s_fans[i].temperature = temp_evt->temp;
            TS_LOGD(TAG, "Fan %d temp updated: %d.%d°C (source=%d)", 
                    i, temp_evt->temp / 10, 
                    abs(temp_evt->temp % 10),
                    temp_evt->source);
        }
        fan_unlock(i);
    }
}

/*===========================================================================*/
/*                          ISR Callback                                      */
/*===========================================================================*/

static void tach_isr_callback(ts_gpio_handle_t handle, void *arg)
{
    (void)handle;
    const uintptr_t fan_id = (uintptr_t)arg;
    atomic_fetch_add_explicit(&s_tach_count[fan_id], 1, memory_order_relaxed);
}

/*===========================================================================*/
/*                          Curve Calculation                                 */
/*===========================================================================*/

/**
 * @brief 线性插值计算曲线占空比
 */
static uint8_t calc_duty_from_curve(fan_instance_t *fan, int16_t temp)
{
    if (fan->config.curve_points == 0) {
        return fan->config.max_duty;
    }
    
    const ts_fan_curve_point_t *curve = fan->config.curve;
    uint8_t points = fan->config.curve_points;
    
    // 低于最低点
    if (temp <= curve[0].temp) {
        return curve[0].duty;
    }
    
    // 高于最高点
    if (temp >= curve[points - 1].temp) {
        return curve[points - 1].duty;
    }
    
    // 线性插值
    for (int i = 0; i < points - 1; i++) {
        if (temp >= curve[i].temp && temp < curve[i + 1].temp) {
            int32_t t_range = curve[i + 1].temp - curve[i].temp;
            int32_t d_range = (int32_t)curve[i + 1].duty - (int32_t)curve[i].duty;
            int32_t t_offset = temp - curve[i].temp;
            return curve[i].duty + (uint8_t)((t_offset * d_range) / t_range);
        }
    }
    
    return fan->config.max_duty;
}

static float clamp_float(float value, float min_value, float max_value)
{
    if (value < min_value) return min_value;
    if (value > max_value) return max_value;
    return value;
}

static uint8_t apply_duty_limits(fan_instance_t *fan, uint8_t target)
{
    if (target < fan->config.min_duty && target > 0) {
        target = fan->config.min_duty;
    }
    if (target > fan->config.max_duty) {
        target = fan->config.max_duty;
    }
    return target;
}

static bool is_temp_data_basic_valid(const ts_temp_data_t *data)
{
    if (!data ||
        !data->valid ||
        data->source == TS_TEMP_SOURCE_DEFAULT ||
        data->value < TS_TEMP_MIN_VALID ||
        data->value > TS_TEMP_MAX_VALID) {
        return false;
    }

    return true;
}

static void clear_auto_learning_window(fan_instance_t *fan)
{
    fan->response_observing = false;
    fan->response_until_ms = 0;
    fan->response_slope_before = 0.0f;
    fan->rise_base_raw = 0;
    fan->rise_last_ms = 0;
    fan->rise_slope_before = 0.0f;
}

/* Final safety gate enforced inside fan_lock before every PWM write.
 * Priority: !enabled > power_forced_off > guard_active (95°C) > 6s stale > user mode. */
static uint8_t fan_enforce_safety_duty(const fan_instance_t *fan, uint8_t requested)
{
    if (!fan->enabled || fan->power_forced_off) {
        return 0;
    }
    if (fan->guard_active) {
        return 100;
    }
    if (fan->safety_temp_stale && fan->mode != TS_FAN_MODE_OFF) {
        if (fan->mode == TS_FAN_MODE_AUTO) {
            return FAN_AUTO_STALE_DUTY;
        }
        return requested < FAN_AUTO_STALE_DUTY ? FAN_AUTO_STALE_DUTY : requested;
    }
    return requested > 100 ? 100 : requested;
}

/* Logical raw counts use the same quantization as the percent HAL path. */
static uint16_t fan_duty_to_raw(const fan_instance_t *fan, uint8_t duty)
{
    unsigned pin_percent = fan->config.invert_pwm ? 100 - duty : duty;
    uint16_t pin_raw = pin_percent * FAN_PWM_MAX_RAW / 100;
    return fan->config.invert_pwm ? FAN_PWM_MAX_RAW - pin_raw : pin_raw;
}

static float fan_raw_to_duty(uint16_t raw)
{
    return raw * 100.0f / FAN_PWM_MAX_RAW;
}

static uint8_t fan_raw_to_percent(uint16_t raw)
{
    return (raw * 100 + FAN_PWM_MAX_RAW / 2) / FAN_PWM_MAX_RAW;
}

static void cancel_pwm_ramp(fan_instance_t *fan)
{
    fan->pwm_ramp_active = false;
    fan->pwm_ramp_fraction = 0.0f;
}

static void record_pwm_write(fan_instance_t *fan, uint16_t raw, esp_err_t ret)
{
    if (ret == ESP_OK) {
        if (!fan->duty_valid || fan->fault || fan->applied_raw != raw)
            fan->pwm_last_change_us = esp_timer_get_time();
        fan->applied_raw = raw;
        fan->current_duty = fan_raw_to_percent(raw);
        fan->duty_valid = true;
        fan->fault = false;
    } else {
        cancel_pwm_ramp(fan);
        fan->fault = true;
    }
}

static esp_err_t write_pwm_raw(fan_instance_t *fan, uint16_t raw)
{
    if (!fan->enabled || fan->power_forced_off) {
        cancel_pwm_ramp(fan);
        raw = 0;
    } else if (fan->guard_active) {
        cancel_pwm_ramp(fan);
        raw = FAN_PWM_MAX_RAW;
    } else if (fan->safety_temp_stale && fan->mode != TS_FAN_MODE_OFF) {
        uint16_t min_raw = fan_duty_to_raw(fan, FAN_AUTO_STALE_DUTY);
        if (raw < min_raw) {
            cancel_pwm_ramp(fan);
            raw = min_raw;
        }
    }
    uint16_t pin_raw = fan->config.invert_pwm ? FAN_PWM_MAX_RAW - raw : raw;
    esp_err_t ret = ts_pwm_set_duty_raw(fan->pwm, pin_raw);
    if (ret != ESP_OK && !fan->fault)
        TS_LOGW(TAG, "Fan PWM microstep failed: %s", esp_err_to_name(ret));
    record_pwm_write(fan, raw, ret);
    return ret;
}

static void set_pwm_ramp(fan_instance_t *fan, uint8_t target, float rate, int64_t not_before_us)
{
    uint16_t goal = fan_duty_to_raw(fan, target);
    if (!fan->pwm_ramp_active) {
        fan->pwm_ramp_calc_us = fan->pwm_last_change_us;
        fan->pwm_ramp_fraction = 0.0f;
    } else if (fan->pwm_ramp_calc_us < not_before_us) {
        fan->pwm_ramp_fraction = 0.0f;
    }
    if (fan->pwm_ramp_calc_us < not_before_us)
        fan->pwm_ramp_calc_us = not_before_us;
    fan->pwm_ramp_goal = goal;
    fan->pwm_ramp_rate = rate * FAN_PWM_MAX_RAW / 100.0f;
    fan->pwm_ramp_active = goal != fan->applied_raw;
}

static esp_err_t step_pwm_ramp(fan_instance_t *fan, bool require_commit)
{
    uint16_t previous = fan->applied_raw;
    uint16_t next = previous;
    if (fan->pwm_ramp_active) {
        int64_t now = esp_timer_get_time();
        int64_t elapsed = now - fan->pwm_ramp_calc_us;
        if (elapsed > FAN_PWM_STEP_US) elapsed = FAN_PWM_STEP_US;
        if (elapsed > 0) {
            float budget = fan->pwm_ramp_fraction + fan->pwm_ramp_rate * elapsed / 1000000.0f;
            unsigned step = (unsigned)budget;
            fan->pwm_ramp_calc_us = now;
            fan->pwm_ramp_fraction = budget - step;
            uint16_t goal = fan->pwm_ramp_goal;
            unsigned distance = goal > previous ? goal - previous : previous - goal;
            if (step >= distance) next = goal;
            else if (goal > previous) next = previous + step;
            else next = previous - step;
        }
    }
    if (next == previous && !require_commit) return ESP_OK;
    esp_err_t ret = write_pwm_raw(fan, next);
    if (next == fan->pwm_ramp_goal) cancel_pwm_ramp(fan);
    return ret;
}

static esp_err_t apply_native_pwm(fan_instance_t *fan, uint8_t target,
                                  float down_limit_pp_s)
{
    if (!s_pwm_ramp_ready || !fan->duty_valid || fan->fault ||
        fan->applied_raw == 0 || target == 0)
        return update_pwm(fan, target);
    uint16_t goal = fan_duty_to_raw(fan, target);
    if (goal == fan->applied_raw) {
        cancel_pwm_ramp(fan);
        return ESP_OK;
    }
    /* AUTO already allowed the requested down-step using its temperature
     * and fall credit. Spread that step across one control interval. */
    float rate = goal > fan->applied_raw ? FAN_AUTO_RISE_RATE_PER_SEC :
        fan_raw_to_duty(fan->applied_raw - goal) * 1000.0f / CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS;
    if (goal < fan->applied_raw && down_limit_pp_s > 0 && rate > down_limit_pp_s)
        rate = down_limit_pp_s;
    set_pwm_ramp(fan, target, rate, 0);
    return step_pwm_ramp(fan, false);
}

static void reset_adaptive_auto_state(fan_instance_t *fan)
{
    /* Shared temperature observation state (observed_binding_revision, auto_input_ms,
     * guard_active, guard_release_since_ms, guard_last_observation_ms, safety_temp_stale)
     * belongs solely to fan_observe_temp_locked() and is NEVER cleared by AUTO resets. */
    cancel_pwm_ramp(fan);
    fan->auto_duty = fan->current_duty;
    fan->target_duty = fan->current_duty;
    fan->control_temperature = fan->temperature;
    if (!fan->guard_active) {
        fan->guard_temperature = fan->temperature;
    }
    fan->predicted_temperature = fan->temperature;
    fan->slope_c_per_min = 0.0f;
    fan->controller_gain = FAN_AUTO_GAIN_DEFAULT;
    fan->cooling_response = 0.0f;
    fan->auto_state = fan->guard_active ? TS_FAN_AUTO_STATE_GUARD : TS_FAN_AUTO_STATE_IDLE;
    memset(fan->auto_reports_ms, 0, sizeof(fan->auto_reports_ms));
    fan->auto_binding_revision = 0;
    fan->auto_resume_pending = false;
    clear_auto_learning_window(fan);
    memset(fan->temp_history, 0, sizeof(fan->temp_history));
    fan->temp_history_next = 0;
    fan->temp_history_count = 0;
    fan->last_auto_update_ms = 0;
    fan->auto_fall_credit = 0.0f;
    fan->auto_allow_down = false;
}

static void record_auto_temp_sample(fan_instance_t *fan, int16_t temp, int64_t now_ms)
{
    fan->temp_history[fan->temp_history_next].temp = temp;
    fan->temp_history[fan->temp_history_next].timestamp_ms = now_ms;
    fan->temp_history[fan->temp_history_next].valid = true;
    fan->temp_history_next = (fan->temp_history_next + 1) % FAN_AUTO_HISTORY_SIZE;
    if (fan->temp_history_count < FAN_AUTO_HISTORY_SIZE) {
        fan->temp_history_count++;
    }
}

static bool calculate_auto_slope(fan_instance_t *fan, int16_t current_temp,
                                 int64_t now_ms, uint32_t min_span_ms,
                                 float *slope_c_per_min)
{
    const fan_temp_sample_t *oldest = NULL;
    int64_t oldest_age = 0;

    if (!fan || !slope_c_per_min || fan->temp_history_count == 0) {
        return false;
    }

    for (uint8_t i = 0; i < fan->temp_history_count; i++) {
        const fan_temp_sample_t *sample = &fan->temp_history[i];
        if (!sample->valid) {
            continue;
        }
        int64_t age = now_ms - sample->timestamp_ms;
        if (age < 0 || age > FAN_AUTO_SLOPE_WINDOW_MS) {
            continue;
        }
        if (!oldest || age > oldest_age) {
            oldest = sample;
            oldest_age = age;
        }
    }

    if (!oldest || oldest_age < min_span_ms) {
        return false;
    }

    float delta_c = (current_temp - oldest->temp) / 10.0f;
    *slope_c_per_min = delta_c * 60000.0f / (float)oldest_age;
    return true;
}

static uint8_t apply_auto_rate_limit(fan_instance_t *fan, uint8_t target,
                                     bool allow_down, int64_t now_ms)
{
    uint8_t current = auto_policy_duty(fan);
    float dt_sec = 1.0f;
    if (fan->last_auto_update_ms > 0) {
        dt_sec = (now_ms - fan->last_auto_update_ms) / 1000.0f;
    }
    if (dt_sec <= 0.0f) {
        dt_sec = 1.0f;
    }

    if (target > current) {
        fan->auto_fall_credit = 0.0f;
        uint8_t max_step = (uint8_t)clamp_float(FAN_AUTO_RISE_RATE_PER_SEC * dt_sec + 0.5f,
                                               1.0f, 100.0f);
        if ((uint16_t)target > (uint16_t)current + max_step) {
            target = current + max_step;
        }
        if (current == 0 && target > 0 &&
            target < fan->config.min_duty) {
            target = fan->config.min_duty;
        }
    } else if (target < current) {
        if (!allow_down) {
            fan->auto_fall_credit = 0.0f;
            target = current;
        } else {
            /* 已不需要的额外风量按温度趋势窗口平滑退出，避免峰值留下数分钟尾巴。
             * 接近当前需求时仍使用原来的慢速退档；升档和退档许可保持不变。 */
            float excess_rate = (current - target) / (FAN_AUTO_SLOPE_WINDOW_MS / 1000.0f);
            float fall_rate = excess_rate > FAN_AUTO_FALL_RATE_PER_SEC
                            ? excess_rate : FAN_AUTO_FALL_RATE_PER_SEC;
            fan->auto_fall_credit += fall_rate * dt_sec;
            uint8_t desired_step = current - target;
            uint8_t max_step = fan->auto_fall_credit >= desired_step
                             ? desired_step : (uint8_t)fan->auto_fall_credit;
            if (max_step == 0) {
                target = current;
            } else {
                target = current - max_step;
                /* Permission belongs to this outstanding demand, not a later one. */
                fan->auto_fall_credit = max_step == desired_step
                                      ? 0.0f : fan->auto_fall_credit - max_step;
            }
        }
    } else {
        fan->auto_fall_credit = 0.0f;
    }

    fan->last_auto_update_ms = now_ms;
    return target;
}

static void update_response_learning(fan_instance_t *fan, bool slope_valid,
                                     float slope, int64_t now_ms)
{
    if (!fan->response_observing || now_ms < fan->response_until_ms) {
        return;
    }

    fan->response_observing = false;
    if (!slope_valid) {
        return;
    }

    fan->cooling_response = fan->response_slope_before - slope;
    if (fan->cooling_response < 0.2f) {
        fan->controller_gain *= 1.15f;
    } else if (fan->cooling_response > 1.5f || slope < -0.5f) {
        fan->controller_gain *= 0.95f;
    }
    fan->controller_gain = clamp_float(fan->controller_gain,
                                       FAN_AUTO_GAIN_MIN,
                                       FAN_AUTO_GAIN_MAX);
}

static void note_native_auto_write(fan_instance_t *fan, uint16_t before_raw,
                                   float before_slope, bool slope_valid, int64_t now_ms)
{
    if (fan->response_observing) return;
    uint16_t applied_raw = fan->applied_raw;
    if (!slope_valid || applied_raw < before_raw) {
        fan->rise_last_ms = 0;
        return;
    }
    if (applied_raw == before_raw) return;
    if (!fan->rise_last_ms || now_ms - fan->rise_last_ms > FAN_AUTO_REPORT_GAP_MS) {
        fan->rise_base_raw = before_raw;
        fan->rise_slope_before = before_slope;
    }
    fan->rise_last_ms = now_ms;
    if (applied_raw >= fan->rise_base_raw &&
        (unsigned)(applied_raw - fan->rise_base_raw) * 100 >= FAN_AUTO_RESPONSE_DUTY_DELTA * FAN_PWM_MAX_RAW) {
        fan->response_observing = true;
        fan->response_until_ms = now_ms + FAN_AUTO_RESPONSE_WINDOW_MS;
        fan->response_slope_before = fan->rise_slope_before;
        fan->rise_last_ms = 0;
    }
}

static void update_guard_observation(fan_instance_t *fan, const ts_temp_auto_sample_t *sample,
                                     fan_obs_kind_t kind, bool guard_valid, bool valid,
                                     bool new_report, bool report_gap,
                                     int64_t now_ms, int64_t max_poll_gap_ms, int64_t max_report_gap_ms)
{
    /* A hot member is enough to engage protection; release needs the complete binding. */
    if (guard_valid) {
        fan->guard_temperature = sample->guard_value;
        if (sample->guard_value >= FAN_AUTO_GUARD_TEMP) fan->guard_active = true;
    }
    if (!fan->guard_active) return;

    /* A new warm reading interrupts cooling on every path. Only the
     * ordinary control tick can advance or complete the release interval. */
    bool warm = guard_valid && sample->guard_value > FAN_AUTO_GUARD_RELEASE_TEMP;
    if (kind != FAN_OBS_TICK && !warm) return;
    if (!valid || warm || now_ms - sample->timestamp_ms > max_report_gap_ms) {
        fan->guard_release_since_ms = 0;
        fan->guard_last_observation_ms = 0;
        return;
    }

    if (fan->guard_last_observation_ms == 0 ||
        now_ms <= fan->guard_last_observation_ms ||
        now_ms - fan->guard_last_observation_ms > max_poll_gap_ms || report_gap) {
        fan->guard_release_since_ms = 0;
    }
    fan->guard_last_observation_ms = now_ms;
    if (!new_report) return;

    if (fan->guard_release_since_ms == 0) {
        fan->guard_release_since_ms = now_ms;
    } else if (sample->timestamp_ms - fan->guard_release_since_ms >= FAN_AUTO_GUARD_RELEASE_MS) {
        /* Commit the latch change in order with binding replacement. The
         * earlier snapshot check alone cannot cover a rebind on another core. */
        if (ts_temp_auto_binding_begin_commit(sample->binding_revision)) {
            fan->guard_active = false;
            ts_temp_auto_binding_end_commit();
        }
        fan->guard_release_since_ms = 0;
        fan->guard_last_observation_ms = 0;
    }
}

/* Single authoritative temperature observer shared by all modes, microsteps, and lease checks. */
static void fan_observe_temp_locked(fan_instance_t *fan, const ts_temp_auto_sample_t *sample,
                                    int64_t now_ms, uint32_t binding_revision,
                                    fan_obs_kind_t kind, fan_temp_obs_t *out)
{
    fan_temp_obs_t obs = {0};

    if (fan->observed_binding_revision != 0 && fan->observed_binding_revision != binding_revision) {
        fan->guard_release_since_ms = 0;
        fan->guard_last_observation_ms = 0;
        fan->auto_input_ms = 0;
        fan->safety_temp_stale = false;
        fan->temp_stale = false;
    }
    /* Non-AUTO modes track the aggregate timestamp. Keep the release
     * interval itself across mode changes, never compare unrelated slots. */
    if (fan->mode != TS_FAN_MODE_AUTO || fan->observed_binding_revision != binding_revision)
        memset(fan->guard_reports_ms, 0, sizeof(fan->guard_reports_ms));
    fan->observed_binding_revision = binding_revision;

    if (!s_auto_temp_enabled) {
        fan->safety_temp_stale = false;
        if (fan->mode != TS_FAN_MODE_AUTO) fan->temp_stale = false;
        if (out) *out = obs;
        return;
    }

    int64_t sample_age_ms = now_ms - sample->timestamp_ms;
    int64_t guard_age_ms = now_ms - sample->guard_timestamp_ms;
    bool current_binding = sample->binding_revision == binding_revision;
    bool guard_valid = current_binding && sample->guard_timestamp_ms > 0 &&
                       guard_age_ms >= 0 && guard_age_ms < TS_TEMP_AUTO_STALE_MS &&
                       sample->guard_timestamp_ms >= fan->auto_input_ms;
    bool valid = current_binding && sample->result == TS_TEMP_AUTO_VALID &&
                 sample->timestamp_ms > 0 &&
                 sample_age_ms >= 0 && sample_age_ms < TS_TEMP_AUTO_STALE_MS &&
                 sample->timestamp_ms >= fan->auto_input_ms;

    int64_t max_poll_gap_ms = 2LL * CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS;
    if (max_poll_gap_ms > TS_TEMP_AUTO_STALE_MS) max_poll_gap_ms = TS_TEMP_AUTO_STALE_MS;
    int64_t max_report_gap_ms = max_poll_gap_ms > FAN_AUTO_REPORT_GAP_MS
                              ? max_poll_gap_ms : FAN_AUTO_REPORT_GAP_MS;

    bool auto_report = false;
    bool guard_report = false;
    bool report_gap = false;
    if (valid) {
        if (fan->mode == TS_FAN_MODE_AUTO) {
            for (size_t i = 0; i < TS_TEMP_MAX_BOUND_VARS; i++) {
                int64_t previous = fan->guard_reports_ms[i];
                int64_t current = sample->reports_ms[i];
                if (current < previous) {
                    valid = false;
                    break;
                }
                guard_report |= current > previous;
                auto_report |= current > fan->auto_reports_ms[i];
                report_gap |= previous > 0 && current - previous > max_report_gap_ms;
            }
        } else {
            guard_report = sample->timestamp_ms > fan->auto_input_ms;
            report_gap = fan->auto_input_ms > 0 &&
                         (sample->timestamp_ms - fan->auto_input_ms) > max_report_gap_ms;
        }
    }

    update_guard_observation(fan, sample, kind, guard_valid, valid, valid && guard_report,
                             report_gap, now_ms, max_poll_gap_ms, max_report_gap_ms);

    /* Safety observes every regular tick. Smart consumes only the reports
     * that reach apply_adaptive_auto, including the first one after resume. */
    if (valid && kind == FAN_OBS_TICK && fan->mode == TS_FAN_MODE_AUTO && guard_report) {
        memcpy(fan->guard_reports_ms, sample->reports_ms, sizeof(fan->guard_reports_ms));
        if (fan->power_forced_off) {
            fan->temperature = sample->value;
            fan->control_temperature = sample->value;
        }
    }
    if (kind != FAN_OBS_COMMAND) {
        if (valid) {
            if (sample->timestamp_ms > fan->auto_input_ms) {
                fan->auto_input_ms = sample->timestamp_ms;
            }
            fan->safety_temp_stale = false;
            fan->temp_stale = false;
        } else if (kind == FAN_OBS_TICK && fan->mode != TS_FAN_MODE_AUTO &&
                   fan->auto_input_ms > 0 &&
                   (now_ms - fan->auto_input_ms) >= TS_TEMP_AUTO_STALE_MS) {
            fan->temp_stale = true;
            fan->safety_temp_stale = !fan->guard_active;
        }
    }

    /* A busy source read has no binding revision to compare. */
    if (valid) obs.result = FAN_TEMP_VALID;
    else if (sample->binding_revision && !current_binding) obs.result = FAN_TEMP_SUPERSEDED;
    obs.new_report = valid && auto_report && kind == FAN_OBS_TICK;
    obs.sample_age_ms = sample_age_ms;
    obs.max_report_gap_ms = max_report_gap_ms;
    if (out) *out = obs;
}

#include "ts_fan_overlay.inc"

/* Update all-mode safety latch (95°C measured guard & 6s stale) from true bound
 * variables only (never debug test_temp). Used for non-AUTO modes in fan_update_callback. */
static void update_all_mode_safety_locked(fan_instance_t *fan, const ts_temp_auto_sample_t *sample)
{
    bool was_guard = fan->guard_active;
    bool was_stale = fan->safety_temp_stale;
    int64_t now_ms = esp_timer_get_time() / 1000;
    fan_observe_temp_locked(fan, sample, now_ms, ts_temp_auto_binding_revision(), FAN_OBS_TICK, NULL);

    if (fan->guard_active) {
        fan->safety_temp_stale = false;
        cancel_pwm_ramp(fan);
        overlay_end(fan, "guard");
    } else if ((was_guard || was_stale != fan->safety_temp_stale) &&
               fan->mode == TS_FAN_MODE_CURVE) {
        /* Force immediate curve re-evaluation when exiting guard or changing stale state */
        fan->last_stable_temp = -1000;
        fan->last_speed_change_time = 0;
    }
}

static esp_err_t apply_adaptive_auto(fan_instance_t *fan, const ts_temp_auto_sample_t *sample,
                                    fan_obs_kind_t kind)
{
    const bool ramp_only = kind == FAN_OBS_MICROSTEP;
    if (!fan->enabled || fan->power_forced_off)
        return update_pwm(fan, 0);

    int64_t now_us = esp_timer_get_time();
    int64_t now_ms = now_us / 1000;
    /* Resolve a rebind after sampling, without acquiring a temperature lock here. */
    uint32_t binding_revision = ts_temp_auto_binding_revision();
    if (ramp_only && !overlay_live(fan) && !fan->overlay.restore_pending &&
        (fan->auto_binding_revision != binding_revision ||
         (sample->binding_revision && sample->binding_revision != binding_revision))) {
        cancel_pwm_ramp(fan);
        fan->rise_last_ms = 0;
        return ESP_OK;
    }
    if ((fan->auto_binding_revision != 0 && fan->auto_binding_revision != binding_revision) ||
        (fan->observed_binding_revision != 0 && fan->observed_binding_revision != binding_revision)) {
        /* Source replacement ends the old commands, not the return to AUTO.
         * IDLE starts the new policy at the last confirmed output. */
        ++fan->overlay_config;
        overlay_cancel_commands(fan, "source_changed", now_ms);
        reset_adaptive_auto_state(fan);
    }
    fan->auto_binding_revision = binding_revision;

    if (CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS > 0 && auto_can_hold_busy(fan, sample, now_ms)) {
        overlay_tick(fan, sample, now_ms);
        fan->pwm_ramp_calc_us = now_us;
        fan->overlay_last_commit_ms = now_ms;
        if (!ramp_only) fan->last_auto_update_ms = now_ms;
        return ESP_OK;
    }

    bool was_stale = fan->temp_stale;
    bool was_guard = fan->guard_active;
    bool was_in_stale_state = fan->auto_state == TS_FAN_AUTO_STATE_STALE;
    uint8_t old_duty = auto_policy_duty(fan);
    const bool awaiting_takeover = overlay_awaiting_auto_takeover(fan);
    fan_temp_obs_t obs = {0};
    fan_observe_temp_locked(fan, sample, now_ms, binding_revision, kind, &obs);
    /* Neither kind of handback can decide source loss from the old binding. */
    if (obs.result == FAN_TEMP_SUPERSEDED &&
        (overlay_ordinary_auto_return(fan) || awaiting_takeover) &&
        !fan->guard_active && !fan->fault && ts_power_policy_research_is_normal()) {
        return ESP_OK;
    }
    bool valid = obs.result == FAN_TEMP_VALID;
    bool new_report = obs.new_report;
    int64_t sample_age_ms = obs.sample_age_ms;
    int64_t max_report_gap_ms = obs.max_report_gap_ms;

    fan->temp_stale = !valid;
    /* Pair the control reading with its report time without consuming the
     * sample for Smart until the regular tick. */
    if (new_report || (ramp_only && awaiting_takeover && valid))
        fan->control_temperature = sample->value;
    bool slope_valid = false;
    if (new_report) {
        memcpy(fan->auto_reports_ms, sample->reports_ms, sizeof(fan->auto_reports_ms));
        fan->temperature = sample->value;
        record_auto_temp_sample(fan, sample->value, now_ms);
        slope_valid = calculate_auto_slope(fan, sample->value, now_ms,
                                           FAN_AUTO_MIN_SAMPLE_MS, &fan->slope_c_per_min);
        if (!slope_valid) fan->slope_c_per_min = 0.0f;
    }

    if (was_stale != fan->temp_stale || was_guard != fan->guard_active) {
        TS_LOGI(TAG, "AUTO input t=%lld binding=%lu read=%d report=%lld age=%lld stale=%d guard=%d duty=%u",
                (long long)now_ms, (unsigned long)binding_revision, sample->result,
                (long long)sample->timestamp_ms, sample->timestamp_ms > 0 ? (long long)sample_age_ms : -1LL,
                fan->temp_stale, fan->guard_active, fan->current_duty);
    }
    if (fan->guard_active) return fan_commit_guard(fan, sample, now_ms);

    if (!valid) {
        clear_auto_learning_window(fan);
        bool brief_return_gap = !fan->overlay.active.command.seq &&
                                fan->overlay.restore_pending &&
                                auto_can_hold_brief_return_gap(fan, now_ms);
        if (brief_return_gap) {
            /* Transient missing sample (< 6 s) during AUTO return: hold confirmed
             * output and keep ramp paused without writing lower background target. */
            fan->pwm_ramp_calc_us = now_us;
            if (!ramp_only) fan->last_auto_update_ms = now_ms;
            return ESP_OK;
        }
        bool lease_owned = overlay_live(fan) || fan->overlay.restore_pending;
        if (lease_owned) cancel_pwm_ramp(fan);
        else fan->pwm_ramp_calc_us = now_us;
        overlay_end(fan, "temperature_unusable");
        if (!ramp_only || lease_owned) fan->last_auto_update_ms = now_ms;
        if (s_auto_temp_enabled && fan->duty_valid && !was_in_stale_state &&
            auto_report_in_window(fan, now_ms)) {
            return ESP_OK;
        }
        if (!was_in_stale_state) {
            TS_LOGI(TAG, "AUTO fallback t=%lld binding=%lu read=%d last_report=%lld last_age=%lld duty=%u target=%u",
                    (long long)now_ms, (unsigned long)binding_revision, sample->result,
                    (long long)fan->auto_input_ms, fan->auto_input_ms > 0 ? (long long)(now_ms - fan->auto_input_ms) : -1LL,
                    fan->current_duty, FAN_AUTO_STALE_DUTY);
        }
        fan->safety_temp_stale = true;
        fan->auto_state = TS_FAN_AUTO_STATE_STALE;
        fan->auto_fall_credit = 0.0f;
        fan->last_auto_update_ms = now_ms;
        fan->target_duty = FAN_AUTO_STALE_DUTY;
        fan->predicted_temperature = fan->control_temperature;
        return overlay_commit_auto(fan, sample, FAN_AUTO_STALE_DUTY, now_ms, true);
    }

    overlay_tick(fan, sample, now_ms);
    if (ramp_only) {
        /* Guard and stale have already acted. Only a control tick may
         * replace the held PWM with a new Smart demand. */
        if (awaiting_takeover) return ESP_OK;
        if (fan->overlay.active.command.seq || fan->overlay.restore_pending)
            return overlay_commit(fan, sample, fan->auto_duty, now_ms, kind, false);

        /* The microstep timer observes input health and protection. Only the
         * regular control tick recalculates the demand or learns from a report. */
        if (binding_revision != ts_temp_auto_binding_revision() ||
            (fan->pwm_ramp_goal < fan->applied_raw && !fan->auto_allow_down)) {
            cancel_pwm_ramp(fan);
            fan->rise_last_ms = 0;
            return ESP_OK;
        }
        if (fan->pwm_ramp_goal < fan->applied_raw &&
            fan->guard_temperature > FAN_AUTO_GUARD_RELEASE_TEMP) {
            /* Temporary >90°C sample pauses descent while preserving microstep observation. */
            fan->pwm_ramp_calc_us = now_us;
            return ESP_OK;
        }
        uint16_t before = fan->applied_raw;
        esp_err_t ret = step_pwm_ramp(fan, false);
        if (ret == ESP_OK) {
            note_native_auto_write(fan, before, fan->slope_c_per_min, fan->auto_ramp_slope_valid, now_ms);
        } else {
            fan->rise_last_ms = 0;
        }
        return ret;
    }

    if (!new_report && !fan->auto_resume_pending) {
        if (sample_age_ms > max_report_gap_ms) fan->last_auto_update_ms = now_ms;
        if (!overlay_live(fan) && !fan->overlay.restore_pending) return ESP_OK;
        return overlay_commit(fan, sample, fan->auto_duty, now_ms, kind, false);
    }

    int16_t control_temp = sample->value;
    int16_t guard_temp = sample->guard_value;
    bool native_auto_write = !overlay_live(fan) && !fan->overlay.restore_pending;
    uint16_t before_raw = fan->applied_raw;
    if (native_auto_write && new_report)
        update_response_learning(fan, slope_valid, fan->slope_c_per_min, now_ms);
    if (fan->auto_resume_pending) fan->last_auto_update_ms = 0;

    uint8_t baseline = auto_curve_duty(fan, sample);
    uint8_t target = baseline;

    if (slope_valid) {
        float predicted = control_temp + (fan->slope_c_per_min * (FAN_AUTO_PREDICT_WINDOW_SEC / 60.0f) * 10.0f);
        if (predicted < TS_TEMP_MIN_VALID) predicted = TS_TEMP_MIN_VALID;
        if (predicted > TS_TEMP_MAX_VALID) predicted = TS_TEMP_MAX_VALID;
        fan->predicted_temperature = (int16_t)predicted;

        if (fan->predicted_temperature >= FAN_AUTO_GUARD_TEMP) {
            fan->auto_state = TS_FAN_AUTO_STATE_GUARD;
            target = fan->config.max_duty;
        } else {
            float boost = 0.0f;
            float margin_c = (FAN_AUTO_GUARD_TEMP - guard_temp) / 10.0f;
            if (margin_c < 25.0f) {
                boost += (25.0f - margin_c) * 1.2f;
            }
            if (fan->predicted_temperature > 850) {
                boost += ((fan->predicted_temperature - 850) / 10.0f) * 1.5f;
            }
            if (fan->slope_c_per_min > 0.0f) {
                boost += fan->slope_c_per_min * 2.0f;
            }

            float adaptive_target = baseline + boost * fan->controller_gain;
            if (adaptive_target > 100.0f) adaptive_target = 100.0f;
            target = apply_duty_limits(fan, (uint8_t)(adaptive_target + 0.5f));
            fan->auto_state = TS_FAN_AUTO_STATE_ACTIVE;
        }
    } else {
        fan->predicted_temperature = control_temp;
        fan->auto_state = TS_FAN_AUTO_STATE_BASELINE;
    }

    /* Keep slow thermal-trend permission separate from instantaneous >90°C pause. */
    bool policy_allow_down = !slope_valid || fan->slope_c_per_min <= 0.0f;
    bool allow_down = (guard_temp <= FAN_AUTO_GUARD_RELEASE_TEMP) && policy_allow_down;
    fan->auto_allow_down = policy_allow_down;
    uint8_t bounded_old = apply_duty_limits(fan, old_duty);
    if (target < bounded_old && !allow_down && !was_in_stale_state) {
        target = bounded_old;
    }

    if (was_in_stale_state && target < old_duty) {
        fan->auto_fall_credit = 0.0f;
        fan->last_auto_update_ms = now_ms;
    } else {
        target = apply_auto_rate_limit(fan, target, allow_down, now_ms);
    }
    target = apply_duty_limits(fan, target);
    fan->target_duty = target;
    if (native_auto_write && !allow_down && fan->pwm_ramp_active &&
        fan->pwm_ramp_goal < fan->applied_raw)
        cancel_pwm_ramp(fan);
    bool native_immediate = fan->auto_state == TS_FAN_AUTO_STATE_GUARD ||
                            was_in_stale_state || fan->auto_resume_pending ||
                            (native_auto_write && fan_output_out_of_bounds(fan));
    fan->auto_ramp_slope_valid = slope_valid;
    esp_err_t ret = overlay_commit(fan, sample, target, now_ms, kind, native_immediate);
    if (ret == ESP_OK) {
        fan->auto_resume_pending = false;
        if (native_auto_write && !fan->overlay.active.command.seq &&
            !fan->overlay.restore_pending && !native_immediate)
            note_native_auto_write(fan, before_raw, fan->slope_c_per_min, slope_valid, now_ms);
    }
    if (native_auto_write && (ret != ESP_OK || native_immediate)) fan->rise_last_ms = 0;

    return ret;
}

#if CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS > 0
static void overlay_deadline_callback(void *arg)
{
    ts_fan_id_t id = (ts_fan_id_t)(uintptr_t)arg;
    ts_temp_auto_sample_t sample = {0};
    ts_temp_read_auto_binding(&sample);
    if (!fan_lock(id)) return;
    fan_instance_t *fan = &s_fans[id];
    if (fan->initialized && overlay_live(fan)) {
        overlay_expire(fan, esp_timer_get_time() / 1000);
        if (fan->overlay.restore_pending)
            apply_adaptive_auto(fan, &sample, FAN_OBS_MICROSTEP);
    }
    fan_unlock(id);
}
#endif

static esp_err_t apply_auto_immediate(fan_instance_t *fan, const ts_temp_auto_sample_t *sample)
{
    reset_adaptive_auto_state(fan);
    fan->auto_resume_pending = true;
    return apply_adaptive_auto(fan, sample, FAN_OBS_TICK);
}

/**
 * @brief 应用曲线（带迟滞控制）
 */
static esp_err_t apply_curve_with_hysteresis(fan_instance_t *fan, bool initial)
{
    if (fan->config.curve_points == 0) {
        return ESP_ERR_INVALID_STATE;
    }
    
    uint32_t current_time = xTaskGetTickCount() * portTICK_PERIOD_MS;
    
    // 计算目标占空比
    uint8_t target = calc_duty_from_curve(fan, fan->temperature);
    
    // 应用最小/最大限制
    target = apply_duty_limits(fan, target);
    
    fan->target_duty = target;
    
    // 温度迟滞控制
    int16_t temp_diff = fan->temperature > fan->last_stable_temp ?
                        fan->temperature - fan->last_stable_temp :
                        fan->last_stable_temp - fan->temperature;
    
    bool significant_change = temp_diff >= fan->config.hysteresis;
    bool enough_time = fan->last_stable_temp == -1000 ||
                       (current_time - fan->last_speed_change_time) >= fan->config.min_interval;
    
    // 决定是否调速（仅在硬件写入确认成功后推进迟滞基准）
    if (initial || (significant_change && enough_time)) {
        /* An explicit takeover needs a confirmed write, even at the same
         * displayed percentage as the previous 10-bit output. */
        if (initial || fan_enforce_safety_duty(fan, target) != fan->current_duty) {
            esp_err_t ret = update_pwm(fan, target);
            if (ret != ESP_OK) {
                return ret;
            }
        }
        fan->last_stable_temp = fan->temperature;
        fan->last_speed_change_time = current_time;
    }
    
    return ESP_OK;
}

/*===========================================================================*/
/*                          PWM Control                                       */
/*===========================================================================*/

static esp_err_t update_pwm(fan_instance_t *fan, uint8_t duty)
{
    cancel_pwm_ramp(fan);
    if (!fan->pwm) {
        return ESP_ERR_INVALID_STATE;
    }

    duty = fan_enforce_safety_duty(fan, duty);
    if (duty > 100) duty = 100;

    // PWM 反转
    uint8_t actual = fan->config.invert_pwm ? (100 - duty) : duty;

    esp_err_t ret = ts_pwm_set_duty(fan->pwm, (float)actual);
    bool was_fault = fan->fault;
    record_pwm_write(fan, fan_duty_to_raw(fan, duty), ret);
    if (ret == ESP_OK) {
        if (fan->overlay.restore_pending &&
            (fan->mode != TS_FAN_MODE_AUTO || !fan->enabled || fan->power_forced_off)) {
            overlay_note_restored(fan, esp_timer_get_time() / 1000, FAN_RESTORE_OVERRIDDEN);
        }
    } else {
        if (fan->mode == TS_FAN_MODE_AUTO && !was_fault) {
            TS_LOGW(TAG, "AUTO PWM t=%lld target=%u previous=%u valid=%d guard=%d err=%d",
                    (long long)(esp_timer_get_time() / 1000), duty, fan->current_duty,
                    fan->duty_valid, fan->guard_active, (int)ret);
        }
    }

    return ret;
}

/*===========================================================================*/
/*                          Timer Callback                                    */
/*===========================================================================*/

static void fan_pwm_ramp_callback(void *arg)
{
    (void)arg;
    if (!s_pwm_ramp_ready) return;
    ts_temp_auto_sample_t sample = {0};
    bool sampled = false;
    for (unsigned i = 0; i < TS_FAN_MAX; ++i) {
        if (!fan_lock(i)) continue;
        fan_instance_t *fan = &s_fans[i];
        if (fan->initialized && !sampled && fan_needs_microstep(fan)) {
            fan_unlock(i);
            if (s_auto_temp_enabled) ts_temp_read_auto_binding(&sample);
            sampled = true;
            if (!fan_lock(i)) continue;
        }
        if (fan->initialized && fan_needs_microstep(fan))
            apply_adaptive_auto(fan, &sample, FAN_OBS_MICROSTEP);
        fan_unlock(i);
    }
}

static void fan_update_callback(void *arg)
{
    int64_t now = esp_timer_get_time();
    static uint32_t s_log_counter = 0;
    ts_temp_data_t temp_data = {0};
    ts_temp_auto_sample_t auto_sample = {0};
    bool basic_temp_data_valid = false;
    
    /* 温度监控独立于风扇模式，手动/关闭模式下也保持有效温度快照更新。 */
    if (s_auto_temp_enabled) {
        ts_temp_read_auto_binding(&auto_sample);
        ts_temp_get_effective_nonblocking(&temp_data);
        basic_temp_data_valid = is_temp_data_basic_valid(&temp_data);
        
        /* 每 10 秒输出一次调试日志 */
        if (++s_log_counter >= 10) {
            s_log_counter = 0;
            TS_LOGD(TAG, "[FAN-CB] temp=%d.%d°C, source=%d, valid=%d",
                    temp_data.value / 10, temp_data.value % 10,
                    temp_data.source, temp_data.valid);
        }
    }
    
    for (int i = 0; i < TS_FAN_MAX; i++) {
        if (!fan_lock(i)) continue;
        fan_instance_t *fan = &s_fans[i];
        if (!fan->initialized) {
            fan_unlock(i);
            continue;
        }
        fan->overlay_last_tick_ms = now / 1000;
        if (fan->mode != TS_FAN_MODE_AUTO && basic_temp_data_valid) fan->temperature = temp_data.value;
        
        // 计算 RPM
        if (fan->tach_gpio) {
            int64_t dt_us = now - fan->last_tach_time;
            if (dt_us > 0) {
                uint32_t pulses = atomic_exchange_explicit(&s_tach_count[i], 0, memory_order_relaxed);
                fan->rpm = ((uint64_t)pulses * 60 * 1000000) / ((uint64_t)dt_us * 2);
                fan->last_tach_time = now;
            }
        }
        
        /* Priority 1 & 2: hardware disabled or power-policy forced shutdown */
        if (!fan->enabled || fan->power_forced_off) {
            if (fan->enabled && fan->power_forced_off) {
                update_all_mode_safety_locked(fan, &auto_sample);
            }
            update_pwm(fan, 0);
            fan_unlock(i);
            continue;
        }

        /* Non-AUTO modes also run independent 95°C measured guard & 6s stale check */
        if (fan->mode != TS_FAN_MODE_AUTO) {
            update_all_mode_safety_locked(fan, &auto_sample);
            if (fan->guard_active) {
                update_pwm(fan, 100);
                fan_unlock(i);
                continue;
            }
        }
        
        switch (fan->mode) {
        case TS_FAN_MODE_MANUAL:
            update_pwm(fan, fan->requested_duty);
            break;
            
        case TS_FAN_MODE_AUTO:
            apply_adaptive_auto(fan, &auto_sample, FAN_OBS_TICK);
            break;
            
        case TS_FAN_MODE_CURVE:
            apply_curve_with_hysteresis(fan, false);
            break;
            
        case TS_FAN_MODE_OFF:
        default:
            update_pwm(fan, 0);
            break;
        }
        fan_unlock(i);
    }
}

/*===========================================================================*/
/*                          Public API - Init                                 */
/*===========================================================================*/

esp_err_t ts_fan_init(void)
{
    if (s_initialized) return ESP_OK;
    overlay_boot[0] = esp_random();
    overlay_boot[1] = esp_random();
    
    // 默认曲线（30°C-20%, 50°C-40%, 70°C-80%, 80°C-100%）
    ts_fan_curve_point_t default_curve[] = {
        {300, 20}, {500, 40}, {700, 80}, {800, 100}
    };
    if (!s_fan_save_mutex) {
        s_fan_save_mutex = xSemaphoreCreateMutexStatic(&s_fan_save_mutex_storage);
    }
    
    for (int i = 0; i < TS_FAN_MAX; i++) {
        if (!s_fan_mutex[i]) {
            s_fan_mutex[i] = xSemaphoreCreateMutexStatic(&s_fan_mutex_storage[i]);
        }
        fan_lock(i);
        memset(&s_fans[i], 0, sizeof(s_fans[i]));
        atomic_store_explicit(&s_tach_count[i], 0, memory_order_relaxed);
        s_fans[i].config.min_duty = 20;
        s_fans[i].config.max_duty = 100;
        s_fans[i].config.hysteresis = TS_FAN_DEFAULT_HYSTERESIS;
        s_fans[i].config.min_interval = TS_FAN_DEFAULT_MIN_INTERVAL;
        s_fans[i].config.invert_pwm = false;
        memcpy(s_fans[i].config.curve, default_curve, sizeof(default_curve));
        s_fans[i].config.curve_points = 4;
        s_fans[i].last_stable_temp = 250;  // 25.0°C
        s_fans[i].temperature = 250;
        s_fans[i].enabled = true;
        s_fans[i].tti_enabled = false;
        s_fans[i].power_forced_off = false;
        s_fans[i].requested_duty = 0;
        reset_adaptive_auto_state(&s_fans[i]);
        overlay_publish_active_locked(&s_fans[i]);
#if CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS > 0
        esp_timer_create_args_t deadline = {
            .callback = overlay_deadline_callback, .arg = (void *)(uintptr_t)i,
            .name = "fan_lease_expiry"
        };
        if (esp_timer_create(&deadline, &overlay_deadlines[i]) != ESP_OK)
            TS_LOGW(TAG, "External lease disabled for fan %u: missing expiry timer", (unsigned)i);
#endif
        fan_unlock(i);
    }
    
    // 启动更新定时器
    esp_timer_create_args_t timer_args = {
        .callback = fan_update_callback,
        .name = "fan_update"
    };
    esp_timer_create(&timer_args, &s_update_timer);
    
#ifdef CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS
    esp_timer_start_periodic(s_update_timer, CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS * 1000);
#else
    esp_timer_start_periodic(s_update_timer, 1000000);  // 1 秒
#endif
    
    const esp_timer_create_args_t ramp_args = {
        .callback = fan_pwm_ramp_callback,
        .name = "fan_pwm_ramp",
        .skip_unhandled_events = true,
    };
    esp_err_t ramp_ret = esp_timer_create(&ramp_args, &s_pwm_ramp_timer);
    if (ramp_ret == ESP_OK)
        ramp_ret = esp_timer_start_periodic(s_pwm_ramp_timer, FAN_PWM_STEP_US);
    s_pwm_ramp_ready = ramp_ret == ESP_OK;
    if (!s_pwm_ramp_ready)
        TS_LOGW(TAG, "PWM microsteps unavailable (%s)", esp_err_to_name(ramp_ret));

    /* 订阅温度更新事件 */
    esp_err_t ret = ts_event_register(
        TS_EVENT_BASE_TEMP,
        TS_EVT_TEMP_UPDATED,
        temp_event_handler,
        NULL,
        &s_temp_event_handle
    );
    if (ret == ESP_OK) {
        TS_LOGI(TAG, "Subscribed to temperature events");
    } else {
        TS_LOGW(TAG, "Failed to subscribe temp events: %s", esp_err_to_name(ret));
    }
    
    s_initialized = true;
    TS_LOGI(TAG, "Fan driver initialized");
    
    return ESP_OK;
}

esp_err_t ts_fan_deinit(void)
{
    if (!s_initialized) return ESP_OK;
    
    /* 注销温度事件订阅 */
    if (s_temp_event_handle != NULL) {
        ts_event_unregister(s_temp_event_handle);
        s_temp_event_handle = NULL;
    }
    
    s_pwm_ramp_ready = false;
    if (s_pwm_ramp_timer) {
        esp_timer_stop(s_pwm_ramp_timer);
        esp_timer_delete(s_pwm_ramp_timer);
        s_pwm_ramp_timer = NULL;
    }

    if (s_update_timer) {
        esp_timer_stop(s_update_timer);
        esp_timer_delete(s_update_timer);
        s_update_timer = NULL;
    }
    
    for (int i = 0; i < TS_FAN_MAX; i++) {
        fan_lock(i);
        s_fans[i].initialized = false;
        if (overlay_deadlines[i]) {
            esp_timer_stop(overlay_deadlines[i]);
            esp_timer_delete(overlay_deadlines[i]);
            overlay_deadlines[i] = NULL;
        }
        overlay_publish_active_locked(&s_fans[i]);
        if (s_fans[i].pwm) {
            ts_pwm_destroy(s_fans[i].pwm);
            s_fans[i].pwm = NULL;
        }
        if (s_fans[i].tach_gpio) {
            ts_gpio_destroy(s_fans[i].tach_gpio);
            s_fans[i].tach_gpio = NULL;
        }
        atomic_store_explicit(&s_tach_count[i], 0, memory_order_relaxed);
        fan_unlock(i);
    }
    
    s_initialized = false;
    return ESP_OK;
}

bool ts_fan_is_initialized(void)
{
    return s_initialized;
}

/*===========================================================================*/
/*                          Public API - Configuration                        */
/*===========================================================================*/

void ts_fan_get_default_config(ts_fan_config_t *config)
{
    if (!config) return;
    
    memset(config, 0, sizeof(ts_fan_config_t));
    config->gpio_pwm = -1;
    config->gpio_tach = -1;
    config->min_duty = 20;
    config->max_duty = 100;
    config->hysteresis = TS_FAN_DEFAULT_HYSTERESIS;
    config->min_interval = TS_FAN_DEFAULT_MIN_INTERVAL;
    config->invert_pwm = false;
    
    // 默认曲线
    ts_fan_curve_point_t default_curve[] = {
        {300, 20}, {500, 40}, {700, 80}, {800, 100}
    };
    memcpy(config->curve, default_curve, sizeof(default_curve));
    config->curve_points = 4;
}

esp_err_t ts_fan_get_config(ts_fan_id_t fan, ts_fan_config_t *config)
{
    if (fan >= TS_FAN_MAX || !config) return ESP_ERR_INVALID_ARG;
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }
    
    *config = s_fans[fan].config;
    fan_unlock(fan);
    return ESP_OK;
}

esp_err_t ts_fan_configure(ts_fan_id_t fan, const ts_fan_config_t *config)
{
    if (fan >= TS_FAN_MAX || !config) return ESP_ERR_INVALID_ARG;
    
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    fan_instance_t *f = &s_fans[fan];
    overlay_changed(f);
    f->config = *config;
    cancel_pwm_ramp(f);
    f->duty_valid = false;
    
    // 创建 PWM 句柄
    f->pwm = ts_pwm_create_raw(config->gpio_pwm, "fan");
    if (!f->pwm) {
        TS_LOGE(TAG, "Failed to create PWM for fan %d", fan);
        fan_unlock(fan);
        return ESP_FAIL;
    }
    
    // 配置 PWM (25kHz PC 风扇标准)
    ts_pwm_config_t pwm_cfg = {
        .frequency = 25000,
        .resolution_bits = FAN_PWM_RESOLUTION_BITS,
        .timer = TS_PWM_TIMER_AUTO,
        .invert = config->invert_pwm,
        .initial_duty = 0.0f
    };
    esp_err_t ret = ts_pwm_configure(f->pwm, &pwm_cfg);
    if (ret != ESP_OK) {
        TS_LOGE(TAG, "Failed to configure PWM for fan %d", fan);
        ts_pwm_destroy(f->pwm);
        f->pwm = NULL;
        fan_unlock(fan);
        return ret;
    }
    
    // 配置转速计（如果有）
    if (config->gpio_tach >= 0) {
        f->tach_gpio = ts_gpio_create_raw(config->gpio_tach, "fan_tach");
        if (f->tach_gpio) {
            ts_gpio_config_t gpio_cfg = {
                .direction = TS_GPIO_DIR_INPUT,
                .pull_mode = TS_GPIO_PULL_UP,
                .intr_type = TS_GPIO_INTR_NEGEDGE,
                .drive = TS_GPIO_DRIVE_2,
                .invert = false,
                .initial_level = -1
            };
            ts_gpio_configure(f->tach_gpio, &gpio_cfg);
            ts_gpio_set_isr_callback(f->tach_gpio, tach_isr_callback, (void *)(uintptr_t)fan);
            ts_gpio_intr_enable(f->tach_gpio);
            f->last_tach_time = esp_timer_get_time();
        }
    }
    
    f->initialized = true;
    f->enabled = true;
    f->mode = TS_FAN_MODE_MANUAL;
    f->current_duty = 0;
    f->fault = false;
    f->nvs_dirty = false;
    f->module_dirty = false;
    reset_adaptive_auto_state(f);
    f->target_duty = config->min_duty;
    f->requested_duty = f->target_duty;
    ret = update_pwm(f, f->target_duty);
    
    TS_LOGI(TAG, "Fan %d configured: PWM=GPIO%d, TACH=%d, curve=%d points", 
            fan, config->gpio_pwm, config->gpio_tach, config->curve_points);
    
    fan_unlock(fan);
    return ret;
}

/*===========================================================================*/
/*                          Public API - Control                              */
/*===========================================================================*/

esp_err_t ts_fan_set_mode_ex(ts_fan_id_t fan, ts_fan_mode_t mode, bool tti_enabled)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    bool want_tti = (mode == TS_FAN_MODE_AUTO) && tti_enabled;
    if (want_tti && !ts_fan_tti_is_licensed()) return ESP_ERR_INVALID_STATE;
    ts_temp_data_t temp_data = {0};
    ts_temp_auto_sample_t auto_sample = {0};
    if (s_auto_temp_enabled && mode == TS_FAN_MODE_AUTO) {
        ts_temp_read_auto_binding(&auto_sample);
    } else if (s_auto_temp_enabled && mode == TS_FAN_MODE_CURVE) {
        ts_temp_get_effective_nonblocking(&temp_data);
    }
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    fan_instance_t *f = &s_fans[fan];
    if (!f->initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }

    ts_fan_mode_t old_mode = f->mode;
    bool old_tti = f->tti_enabled;
    uint8_t old_duty = f->current_duty;
    esp_err_t ret = ESP_OK;

    if (old_mode == TS_FAN_MODE_AUTO && mode == TS_FAN_MODE_AUTO) {
        if (old_tti && !want_tti) {
            /* User switched TTI -> Smart: disable admission, bump config,
             * invalidate horizon, and smoothly hand back to AUTO. */
            f->tti_enabled = false;
            f->nvs_dirty = true;
            f->module_dirty = true;
            f->config_gen++;
            ret = overlay_handback_locked(f, "tti_disabled", NULL, true, &auto_sample);
        } else if (!old_tti && want_tti) {
            f->tti_enabled = true;
            f->nvs_dirty = true;
            f->module_dirty = true;
            f->config_gen++;
            overlay_publish_active_locked(f);
        }
        fan_unlock(fan);
        return ret;
    }

    if (mode != old_mode) {
        f->tti_enabled = want_tti;
        f->nvs_dirty = true;
        f->module_dirty = true;
        f->config_gen++;
        overlay_changed(f);
        cancel_pwm_ramp(f);
    }
    f->mode = mode;

    if (mode == TS_FAN_MODE_MANUAL && old_mode != mode) {
        f->requested_duty = f->guard_active ? f->requested_duty : old_duty;
        f->target_duty = f->requested_duty;
    }
    if (mode == TS_FAN_MODE_OFF) {
        f->requested_duty = 0;
        f->target_duty = 0;
        ret = update_pwm(f, 0);
    }

    /* 切换到曲线/自动模式时，重置迟滞状态以允许立即生效 */
    if ((mode == TS_FAN_MODE_CURVE || mode == TS_FAN_MODE_AUTO) && old_mode != mode) {
        f->last_stable_temp = -1000;
        f->last_speed_change_time = 0;
        if (mode == TS_FAN_MODE_AUTO) {
            ret = apply_auto_immediate(f, &auto_sample);
        } else if (is_temp_data_basic_valid(&temp_data)) {
            f->temperature = temp_data.value;
        }
        TS_LOGI(TAG, "Fan %d mode -> %d (tti=%d): hysteresis reset, temp=%d",
                fan, mode, want_tti, f->temperature);
    } else {
        TS_LOGI(TAG, "Fan %d mode set to %d (tti=%d)", fan, mode, want_tti);
    }

    fan_unlock(fan);
    return ret;
}

esp_err_t ts_fan_set_mode(ts_fan_id_t fan, ts_fan_mode_t mode)
{
    return ts_fan_set_mode_ex(fan, mode, false);
}

esp_err_t ts_fan_set_power_forced_off(ts_fan_id_t fan, bool forced_off)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    fan_instance_t *f = &s_fans[fan];
    if (!f->initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }
    bool changed = (f->power_forced_off != forced_off);
    f->power_forced_off = forced_off;
    esp_err_t ret = ESP_OK;
    if (forced_off) {
        overlay_end(f, "power_protection");
        cancel_pwm_ramp(f);
        ret = update_pwm(f, 0);
    } else if (changed) {
        /* Exiting electrical protection: re-apply safety/user output immediately */
        if (f->mode == TS_FAN_MODE_AUTO) {
            f->auto_resume_pending = true;
        }
        if (f->guard_active) {
            ret = update_pwm(f, 100);
        } else if (f->mode == TS_FAN_MODE_MANUAL) {
            ret = update_pwm(f, f->requested_duty);
        } else if (f->mode == TS_FAN_MODE_CURVE) {
            f->last_stable_temp = -1000;
            f->last_speed_change_time = 0;
            ret = apply_curve_with_hysteresis(f, false);
        }
    }
    fan_unlock(fan);
    return ret;
}

esp_err_t ts_fan_get_mode(ts_fan_id_t fan, ts_fan_mode_t *mode)
{
    if (fan >= TS_FAN_MAX || !mode) return ESP_ERR_INVALID_ARG;
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }
    
    *mode = s_fans[fan].mode;
    fan_unlock(fan);
    return ESP_OK;
}

esp_err_t ts_fan_set_duty(ts_fan_id_t fan, uint8_t duty_percent)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }
    
    if (duty_percent > 100) duty_percent = 100;

    fan_instance_t *f = &s_fans[fan];
    f->tti_enabled = false;
    overlay_changed(f);
    f->mode = TS_FAN_MODE_MANUAL;
    reset_adaptive_auto_state(f);
    f->requested_duty = duty_percent;
    f->target_duty = duty_percent;
    f->nvs_dirty = true;
    f->module_dirty = true;
    f->config_gen++;

    esp_err_t ret = update_pwm(f, duty_percent);
    fan_unlock(fan);
    return ret;
}

esp_err_t ts_fan_enable(ts_fan_id_t fan, bool enable)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }
    
    fan_instance_t *f = &s_fans[fan];
    if (f->enabled != enable) {
        overlay_changed(f);
        f->auto_resume_pending = enable && f->mode == TS_FAN_MODE_AUTO;
        f->nvs_dirty = true;
        f->module_dirty = true;
        f->config_gen++;
    }
    f->enabled = enable;
    
    if (!enable) {
        esp_err_t ret = update_pwm(f, 0);
        fan_unlock(fan);
        return ret;
    }
    
    TS_LOGI(TAG, "Fan %d %s", fan, enable ? "enabled" : "disabled");
    fan_unlock(fan);
    return ESP_OK;
}

esp_err_t ts_fan_is_enabled(ts_fan_id_t fan, bool *enabled)
{
    if (fan >= TS_FAN_MAX || !enabled) return ESP_ERR_INVALID_ARG;
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }
    
    *enabled = s_fans[fan].enabled;
    fan_unlock(fan);
    return ESP_OK;
}

/*===========================================================================*/
/*                          Public API - Temperature & Curve                  */
/*===========================================================================*/

esp_err_t ts_fan_set_temperature(ts_fan_id_t fan, int16_t temp_01c)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    if (temp_01c < TS_TEMP_MIN_VALID || temp_01c > TS_TEMP_MAX_VALID) {
        return ESP_ERR_INVALID_ARG;
    }
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }
    s_fans[fan].temperature = temp_01c;
    fan_unlock(fan);
    return ESP_OK;
}

static void install_curve_locked(fan_instance_t *f, const ts_fan_curve_point_t *curve, uint8_t points)
{
    overlay_changed(f);
    cancel_pwm_ramp(f);
    f->config.curve_points = points;
    /* Stable insertion order for equal temperatures. */
    for (int i = 0; i < points; ++i) {
        int j = i;
        while (j > 0 && f->config.curve[j - 1].temp > curve[i].temp) {
            f->config.curve[j] = f->config.curve[j - 1];
            --j;
        }
        f->config.curve[j] = curve[i];
    }
    f->nvs_dirty = true;
    f->module_dirty = true;
    ++f->config_gen;
    if (f->mode == TS_FAN_MODE_CURVE) {
        f->last_stable_temp = -1000;
        f->last_speed_change_time = 0;
    }
}

esp_err_t ts_fan_set_curve(ts_fan_id_t fan, const ts_fan_curve_point_t *curve, uint8_t points)
{
    if (fan >= TS_FAN_MAX || !curve || points > TS_FAN_MAX_CURVE_POINTS) {
        return ESP_ERR_INVALID_ARG;
    }
    
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    fan_instance_t *f = &s_fans[fan];
    install_curve_locked(f, curve, points);
    esp_err_t ret = ESP_OK;
    if (f->mode == TS_FAN_MODE_CURVE && f->enabled && !f->power_forced_off &&
        !f->guard_active && points > 0) {
        ret = apply_curve_with_hysteresis(f, false);
    }

    TS_LOGI(TAG, "Fan %d curve set with %d points (ret=%d)", fan, points, (int)ret);
    fan_unlock(fan);
    return ret;
}

esp_err_t ts_fan_update_params(ts_fan_id_t fan,
                               bool has_min, uint8_t min_duty,
                               bool has_max, uint8_t max_duty,
                               bool has_hyst, int16_t hysteresis,
                               bool has_interval, uint32_t min_interval,
                               bool *runtime_changed)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    if (has_min && min_duty > 100) return ESP_ERR_INVALID_ARG;
    if (has_max && max_duty > 100) return ESP_ERR_INVALID_ARG;
    if (has_hyst && (hysteresis < 0 || hysteresis > 200)) return ESP_ERR_INVALID_ARG;
    if (has_interval && (min_interval < 100 || min_interval > 60000)) return ESP_ERR_INVALID_ARG;

    ts_temp_auto_sample_t sample = {0};
    if ((has_min || has_max) && s_auto_temp_enabled) ts_temp_read_auto_binding(&sample);

    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    fan_instance_t *f = &s_fans[fan];
    if (!f->initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }

    uint8_t new_min = has_min ? min_duty : f->config.min_duty;
    uint8_t new_max = has_max ? max_duty : f->config.max_duty;
    int16_t new_hyst = has_hyst ? hysteresis : f->config.hysteresis;
    uint32_t new_interval = has_interval ? min_interval : f->config.min_interval;
    if (new_min > new_max) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_ARG;
    }

    bool changed = (new_min != f->config.min_duty) ||
                   (new_max != f->config.max_duty) ||
                   (new_hyst != f->config.hysteresis) ||
                   (new_interval != f->config.min_interval);
    if (runtime_changed) *runtime_changed = changed;

    uint8_t old_floor = overlay_floor(f);
    uint8_t old_ceil = overlay_ceiling(f);
    uint8_t new_floor = overlay_floor_for(new_min);
    uint8_t new_ceil = overlay_ceiling_for(new_max);
    bool limits_changed = (new_min != f->config.min_duty) || (new_max != f->config.max_duty);
    bool lease_bounds_changed = (new_floor != old_floor) || (new_ceil != old_ceil);
    bool check_limits = has_min || has_max;

    if (changed) {
        f->config.min_duty = new_min;
        f->config.max_duty = new_max;
        f->config.hysteresis = new_hyst;
        f->config.min_interval = new_interval;
        f->nvs_dirty = true;
        f->module_dirty = true;
        f->config_gen++;
    }

    int64_t now = esp_timer_get_time() / 1000;
    esp_err_t ret = ESP_OK;
    bool ended_active = false;
    if (lease_bounds_changed) {
        ++f->overlay_config;
        ended_active = overlay_cancel_commands(f, "limits_changed", now);
    }
    if (check_limits && f->mode == TS_FAN_MODE_AUTO) {
        /* Pending requests do not own PWM. Drop any superseded native goal. */
        if (limits_changed && !f->overlay.active.command.seq && !f->overlay.restore_pending)
            cancel_pwm_ramp(f);
        f->auto_duty = apply_duty_limits(f, f->auto_duty);
        f->target_duty = apply_duty_limits(f, f->target_duty);
        if (f->enabled && !f->power_forced_off && !f->safety_temp_stale &&
            fan_output_out_of_bounds(f)) {
            /* Limits act on confirmed PWM. A missing report cannot defer an
             * explicit command, but a newly measured guard takes precedence. */
            ret = fan_observe_command(f, &sample, now);
            if (!f->guard_active) ret = overlay_clamp_output(f, now);
        } else if (ended_active) {
            ret = apply_adaptive_auto(f, &sample, FAN_OBS_MICROSTEP);
        }
    } else if (f->mode == TS_FAN_MODE_CURVE) {
        bool curve_out_of_bounds = check_limits && f->duty_valid &&
                                   (apply_duty_limits(f, f->current_duty) != f->current_duty);
        if ((changed && (limits_changed || has_hyst || has_interval)) || curve_out_of_bounds) {
            f->last_stable_temp = -1000;
            f->last_speed_change_time = 0;
            if (f->enabled && !f->power_forced_off && !f->guard_active &&
                f->config.curve_points > 0) {
                ret = apply_curve_with_hysteresis(f, false);
            }
        }
    }

    fan_unlock(fan);
    return ret;
}

bool ts_fan_has_unsaved_config(ts_fan_id_t fan)
{
    if (fan >= TS_FAN_MAX) return false;
    if (!fan_lock(fan)) return false;
    bool dirty = s_fans[fan].initialized && s_fans[fan].nvs_dirty;
    fan_unlock(fan);
    return dirty;
}

bool ts_fan_has_unsaved_module(ts_fan_id_t fan)
{
    if (fan >= TS_FAN_MAX) return false;
    if (!fan_lock(fan)) return false;
    bool dirty = s_fans[fan].initialized && s_fans[fan].module_dirty;
    fan_unlock(fan);
    return dirty;
}

uint32_t ts_fan_get_config_gen(ts_fan_id_t fan)
{
    if (fan >= TS_FAN_MAX) return 0;
    if (!fan_lock(fan)) return 0;
    uint32_t gen = s_fans[fan].config_gen;
    fan_unlock(fan);
    return gen;
}

void ts_fan_clear_module_dirty_if_gen(ts_fan_id_t fan, uint32_t gen)
{
    if (fan >= TS_FAN_MAX) return;
    if (!fan_lock(fan)) return;
    if (s_fans[fan].config_gen == gen) {
        s_fans[fan].module_dirty = false;
    }
    fan_unlock(fan);
}

esp_err_t ts_fan_set_hysteresis(ts_fan_id_t fan, int16_t hysteresis, uint32_t min_interval)
{
    return ts_fan_update_params(fan, false, 0, false, 0, true, hysteresis, true, min_interval, NULL);
}

esp_err_t ts_fan_set_limits(ts_fan_id_t fan, uint8_t min_duty, uint8_t max_duty)
{
    return ts_fan_update_params(fan, true, min_duty, true, max_duty, false, 0, false, 0, NULL);
}

/*===========================================================================*/
/*                          Public API - Status                               */
/*===========================================================================*/

esp_err_t ts_fan_get_status(ts_fan_id_t fan, ts_fan_status_t *status)
{
    return ts_fan_get_status_with_horizon(fan, status, NULL, NULL, NULL, NULL);
}

esp_err_t ts_fan_get_status_with_horizon(ts_fan_id_t fan, ts_fan_status_t *status,
                                         ts_tti_horizon_pt_t *pts, uint8_t *count,
                                         int *age_s, bool *has_horizon)
{
    if (fan >= TS_FAN_MAX || !status) return ESP_ERR_INVALID_ARG;
    if (has_horizon) *has_horizon = false;
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }

    const fan_instance_t *f = &s_fans[fan];
    int64_t now_us = esp_timer_get_time();
    int64_t now_ms = now_us / 1000;
    status->mode = f->mode;
    status->duty_percent = f->current_duty;
    status->applied_duty_pp = fan_raw_to_duty(f->applied_raw);
    status->ramp_active = f->pwm_ramp_active;
    status->duty_valid = f->duty_valid;
    status->target_duty = f->target_duty;
    status->rpm = f->rpm;
    status->temp = f->temperature;
    status->last_stable_temp = f->last_stable_temp;
    status->is_running = f->duty_valid && f->current_duty > 0;
    status->enabled = f->enabled;
    status->fault = f->fault;
    status->control_temp = f->control_temperature;
    status->guard_temp = f->guard_temperature;
    status->predicted_temp = f->predicted_temperature;
    status->slope_c_per_min = f->slope_c_per_min;
    status->controller_gain = f->controller_gain;
    status->cooling_response = f->cooling_response;
    status->auto_state = f->auto_state;
    status->guard_active = f->guard_active;
    status->temp_stale = f->temp_stale;
    status->power_forced_off = f->power_forced_off;
    status->requested_duty = f->mode == TS_FAN_MODE_MANUAL ? f->requested_duty :
                             (f->mode == TS_FAN_MODE_OFF ? 0 : f->target_duty);
    status->tti_enabled = f->tti_enabled;
    status->tti_state = overlay_adjudicate_tti_state_locked(f, now_ms);
    if (status->tti_state == TS_FAN_TTI_ACTIVE && overlay_active_valid_locked(f, now_ms)) {
        status->tti_target_valid = true;
        status->tti_target_duty = f->overlay.active.command.target_pp;
    } else {
        status->tti_target_valid = false;
        status->tti_target_duty = 0;
    }

    if (pts && count && age_s && has_horizon && status->tti_state == TS_FAN_TTI_ACTIVE) {
        uint32_t expected_gen = f->overlay_active_gen;
        portENTER_CRITICAL(&s_horizon_mux[fan]);
        const tti_active_pub_t *pub = &s_horizon_active[fan];
        const ts_tti_horizon_slot_t *slot = &s_horizon_slots[fan];
        if (pub->active && pub->active_gen == expected_gen &&
            now_ms < pub->expires_ms &&
            slot->valid && slot->active_gen == expected_gen &&
            slot->count >= 2 && slot->count <= TS_TTI_HORIZON_MAX_POINTS) {
            int64_t age_us = (now_us - slot->rx_us) + (int64_t)slot->plan_age_s * 1000000LL;
            if (age_us >= 0 && age_us < TS_TTI_HORIZON_TIMEOUT_US) {
                memcpy(pts, slot->pts, slot->count * sizeof(ts_tti_horizon_pt_t));
                *count = slot->count;
                *age_s = (int)(age_us / 1000000LL);
                *has_horizon = true;
            }
        }
        portEXIT_CRITICAL(&s_horizon_mux[fan]);
    }

    fan_unlock(fan);
    return ESP_OK;
}

esp_err_t ts_fan_get_all_status(ts_fan_status_t *status_array, uint8_t array_size)
{
    if (!status_array || array_size < TS_FAN_MAX) {
        return ESP_ERR_INVALID_ARG;
    }
    
    for (int i = 0; i < TS_FAN_MAX; i++) {
        ts_fan_get_status(i, &status_array[i]);
    }
    
    return ESP_OK;
}

/*===========================================================================*/
/*                          Public API - Emergency                            */
/*===========================================================================*/

esp_err_t ts_fan_emergency_full(void)
{
    TS_LOGW(TAG, "Emergency: All fans to 100%%");
    
    esp_err_t result = ESP_OK;
    for (int i = 0; i < TS_FAN_MAX; i++) {
        if (!fan_lock(i)) continue;
        if (s_fans[i].initialized) {
            s_fans[i].tti_enabled = false;
            overlay_changed(&s_fans[i]);
            s_fans[i].mode = TS_FAN_MODE_MANUAL;
            s_fans[i].enabled = true;
            reset_adaptive_auto_state(&s_fans[i]);
            s_fans[i].requested_duty = 100;
            s_fans[i].target_duty = 100;
            esp_err_t ret = update_pwm(&s_fans[i], 100);
            if (ret != ESP_OK && result == ESP_OK) result = ret;
        }
        fan_unlock(i);
    }
    
    return result;
}

/*===========================================================================*/
/*                          Public API - Persistence                          */
/*===========================================================================*/

/**
 * @brief NVS 配置结构（包含完整运行时状态）
 */
typedef struct {
    uint32_t version;
    ts_fan_mode_t mode;
    uint8_t duty;
    bool enabled;
    uint8_t curve_points;
    ts_fan_curve_point_t curve[TS_FAN_MAX_CURVE_POINTS];
    int16_t hysteresis;
    uint32_t min_interval;
    uint8_t min_duty;
    uint8_t max_duty;
    bool invert_pwm;
} fan_nvs_config_t;

static fan_nvs_config_t fan_snapshot_locked(const fan_instance_t *f)
{
    fan_nvs_config_t cfg = {
        .version = FAN_CONFIG_VERSION,
        .mode = f->mode,
        .duty = f->mode == TS_FAN_MODE_MANUAL ? f->requested_duty : f->current_duty,
        .enabled = f->enabled,
        .curve_points = f->config.curve_points,
        .hysteresis = f->config.hysteresis,
        .min_interval = f->config.min_interval,
        .min_duty = f->config.min_duty,
        .max_duty = f->config.max_duty,
        .invert_pwm = f->config.invert_pwm,
    };
    memcpy(cfg.curve, f->config.curve, cfg.curve_points * sizeof(*cfg.curve));
    return cfg;
}

static esp_err_t write_fan_snapshot(nvs_handle_t nvs, ts_fan_id_t fan,
                                    const fan_nvs_config_t *cfg, bool tti_enabled)
{
    char key[20];
    snprintf(key, sizeof(key), "fan%d", fan);
    esp_err_t ret = nvs_set_blob(nvs, key, cfg, sizeof(*cfg));
    if (ret != ESP_OK) return ret;
    snprintf(key, sizeof(key), "fan%d_tti", fan);
    return nvs_set_u8(nvs, key, tti_enabled);
}

esp_err_t ts_fan_save_config(void)
{
    if (!fan_save_lock()) return ESP_ERR_INVALID_STATE;

    nvs_handle_t nvs;
    esp_err_t ret = nvs_open(FAN_NVS_NAMESPACE, NVS_READWRITE, &nvs);
    if (ret != ESP_OK) {
        fan_save_unlock();
        TS_LOGE(TAG, "Failed to open NVS: %s", esp_err_to_name(ret));
        return ret;
    }
    
    esp_err_t save_error = ESP_OK;
    uint32_t snap_gen[TS_FAN_MAX] = {0};
    bool saved_mask[TS_FAN_MAX] = {false};
    for (int i = 0; i < TS_FAN_MAX; i++) {
        if (!fan_lock(i)) continue;
        if (!s_fans[i].initialized) {
            fan_unlock(i);
            continue;
        }
        
        fan_nvs_config_t cfg = fan_snapshot_locked(&s_fans[i]);
        uint8_t tti_flag = s_fans[i].tti_enabled;
        snap_gen[i] = s_fans[i].config_gen;
        saved_mask[i] = true;
        fan_unlock(i);
        ret = write_fan_snapshot(nvs, i, &cfg, tti_flag);
        if (ret != ESP_OK) {
            TS_LOGE(TAG, "Failed to save fan %d: %s", i, esp_err_to_name(ret));
            if (save_error == ESP_OK) save_error = ret;
        } else {
            TS_LOGI(TAG, "Saved fan %d: mode=%d, tti=%u, duty=%d%%, curve=%d pts", 
                    i, cfg.mode, tti_flag, cfg.duty, cfg.curve_points);
        }
    }
    
    ret = nvs_commit(nvs);
    nvs_close(nvs);
    if (save_error == ESP_OK && ret == ESP_OK) {
        for (int i = 0; i < TS_FAN_MAX; i++) {
            if (saved_mask[i] && fan_lock(i)) {
                if (s_fans[i].config_gen == snap_gen[i]) {
                    s_fans[i].nvs_dirty = false;
                }
                fan_unlock(i);
            }
        }
    }
    fan_save_unlock();
    
    return save_error != ESP_OK ? save_error : ret;
}

/* Called with the save mutex held and the fan mutex released. */
static esp_err_t persist_fan_snapshot(ts_fan_id_t fan, const fan_nvs_config_t *cfg,
                                      bool tti_enabled, uint32_t generation)
{
    nvs_handle_t nvs;
    esp_err_t ret = nvs_open(FAN_NVS_NAMESPACE, NVS_READWRITE, &nvs);
    if (ret != ESP_OK) return ret;
    ret = write_fan_snapshot(nvs, fan, cfg, tti_enabled);
    if (ret == ESP_OK) ret = nvs_commit(nvs);
    nvs_close(nvs);
    if (ret == ESP_OK && fan_lock(fan)) {
        if (s_fans[fan].config_gen == generation) s_fans[fan].nvs_dirty = false;
        fan_unlock(fan);
    }
    return ret;
}

esp_err_t ts_fan_save_full_config(ts_fan_id_t fan)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    if (!fan_save_lock()) return ESP_ERR_INVALID_STATE;
    esp_err_t ret = ESP_ERR_INVALID_STATE;
    if (fan_lock(fan)) {
        const fan_instance_t *f = &s_fans[fan];
        if (f->initialized) {
            fan_nvs_config_t cfg = fan_snapshot_locked(f);
            bool tti_enabled = f->tti_enabled;
            uint32_t generation = f->config_gen;
            fan_unlock(fan);
            ret = persist_fan_snapshot(fan, &cfg, tti_enabled, generation);
        } else {
            fan_unlock(fan);
        }
    }
    fan_save_unlock();
    return ret;
}

esp_err_t ts_fan_import_config(ts_fan_id_t fan, const ts_fan_config_t *config,
                               ts_fan_import_result_t *result)
{
    if (!result) return ESP_ERR_INVALID_ARG;
    *result = (ts_fan_import_result_t){0};
    if ((unsigned)fan >= TS_FAN_MAX || !config ||
        config->curve_points < 2 || config->curve_points > TS_FAN_MAX_CURVE_POINTS ||
        config->min_duty > config->max_duty || config->max_duty > 100 ||
        config->hysteresis < 0 || config->hysteresis > 200 ||
        config->min_interval < 100 || config->min_interval > 60000)
        return ESP_ERR_INVALID_ARG;
    for (unsigned i = 0; i < config->curve_points; ++i)
        if (config->curve[i].duty > 100) return ESP_ERR_INVALID_ARG;

    if (!fan_save_lock()) return ESP_ERR_INVALID_STATE;
    ts_temp_data_t temp = {0};
    ts_temp_auto_sample_t sample = {0};
    if (s_auto_temp_enabled) {
        ts_temp_read_auto_binding(&sample);
        ts_temp_get_effective_nonblocking(&temp);
    }
    if (!fan_lock(fan)) {
        fan_save_unlock();
        return ESP_ERR_INVALID_STATE;
    }
    fan_instance_t *f = &s_fans[fan];
    if (!f->initialized) {
        fan_unlock(fan);
        fan_save_unlock();
        return ESP_ERR_INVALID_STATE;
    }

    fan_observe_temp_locked(f, &sample, esp_timer_get_time() / 1000,
                            ts_temp_auto_binding_revision(), FAN_OBS_COMMAND, NULL);
    if (is_temp_data_basic_valid(&temp)) f->temperature = temp.value;
    f->mode = TS_FAN_MODE_CURVE;
    f->tti_enabled = false;
    f->config.min_duty = config->min_duty;
    f->config.max_duty = config->max_duty;
    f->config.hysteresis = config->hysteresis;
    f->config.min_interval = config->min_interval;
    install_curve_locked(f, config->curve, config->curve_points);
    result->installed = true;
    result->generation = f->config_gen;

    esp_err_t ret = (!f->enabled || f->power_forced_off || f->guard_active)
                  ? update_pwm(f, 0) : apply_curve_with_hysteresis(f, true);
    result->applied = ret == ESP_OK;
    fan_nvs_config_t snapshot = fan_snapshot_locked(f);
    fan_unlock(fan);
    if (ret == ESP_OK) ret = persist_fan_snapshot(fan, &snapshot, false, result->generation);
    fan_save_unlock();
    return ret;
}

esp_err_t ts_fan_load_config(void)
{
    nvs_handle_t nvs;
    esp_err_t ret = nvs_open(FAN_NVS_NAMESPACE, NVS_READONLY, &nvs);
    if (ret != ESP_OK) {
        TS_LOGD(TAG, "No saved fan config found");
        return ESP_ERR_NOT_FOUND;
    }
    
    esp_err_t result = ESP_OK;
    for (int i = 0; i < TS_FAN_MAX; i++) {
        
        char key[16];
        snprintf(key, sizeof(key), "fan%d", i);
        
        fan_nvs_config_t cfg;
        size_t len = sizeof(cfg);
        
        if (nvs_get_blob(nvs, key, &cfg, &len) != ESP_OK) {
            continue;
        }
        
        // 版本检查
        if (cfg.version != FAN_CONFIG_VERSION) {
            TS_LOGW(TAG, "Fan %d config version mismatch, skipping", i);
            continue;
        }
        uint8_t tti_flag = 0;
        char tti_key[20];
        snprintf(tti_key, sizeof(tti_key), "fan%d_tti", i);
        if (nvs_get_u8(nvs, tti_key, &tti_flag) != ESP_OK) {
            tti_flag = 0;  /* Legacy NVS config defaults to TTI disabled */
        }
        ts_temp_auto_sample_t auto_sample = {0};
        if (s_auto_temp_enabled && cfg.mode == TS_FAN_MODE_AUTO) {
            ts_temp_read_auto_binding(&auto_sample);
        }
        if (!fan_lock(i)) continue;
        if (!s_fans[i].initialized) {
            fan_unlock(i);
            continue;
        }
        // 恢复配置（保留 guard_active 等安全锁存，不被配置重载清除）
        overlay_changed(&s_fans[i]);
        bool keep_auto = s_fans[i].mode == TS_FAN_MODE_AUTO && cfg.mode == TS_FAN_MODE_AUTO &&
                         s_fans[i].enabled && cfg.enabled;
        s_fans[i].mode = cfg.mode;
        s_fans[i].tti_enabled = (cfg.mode == TS_FAN_MODE_AUTO) && (tti_flag != 0);
        s_fans[i].nvs_dirty = false;
        s_fans[i].module_dirty = false;
        if (!keep_auto) {
            reset_adaptive_auto_state(&s_fans[i]);
            s_fans[i].requested_duty = cfg.mode == TS_FAN_MODE_OFF ? 0 : cfg.duty;
            s_fans[i].target_duty = s_fans[i].requested_duty;
        }
        s_fans[i].enabled = cfg.enabled;
        s_fans[i].config.curve_points = cfg.curve_points;
        s_fans[i].config.hysteresis = cfg.hysteresis;
        s_fans[i].config.min_interval = cfg.min_interval;
        s_fans[i].config.min_duty = cfg.min_duty;
        s_fans[i].config.max_duty = cfg.max_duty;
        s_fans[i].config.invert_pwm = cfg.invert_pwm;
        memcpy(s_fans[i].config.curve, cfg.curve, 
               cfg.curve_points * sizeof(ts_fan_curve_point_t));
        
        if (s_fans[i].mode == TS_FAN_MODE_AUTO && s_fans[i].pwm) {
            ret = apply_adaptive_auto(&s_fans[i], &auto_sample, FAN_OBS_TICK);
        } else if (s_fans[i].mode == TS_FAN_MODE_MANUAL && s_fans[i].pwm) {
            ret = update_pwm(&s_fans[i], cfg.duty);
        } else if (s_fans[i].mode == TS_FAN_MODE_OFF && s_fans[i].pwm) {
            ret = update_pwm(&s_fans[i], 0);
        } else {
            ret = ESP_OK;
        }
        fan_unlock(i);
        if (ret != ESP_OK && result == ESP_OK) result = ret;
        
        TS_LOGI(TAG, "Restored fan %d: mode=%d, duty=%d%%, curve=%d pts", 
                i, cfg.mode, cfg.duty, cfg.curve_points);
    }
    
    nvs_close(nvs);
    return result;
}
/*===========================================================================*/
/*                          Temperature Source Integration                    */
/*===========================================================================*/

esp_err_t ts_fan_set_auto_temp_enabled(bool enable)
{
    s_auto_temp_enabled = enable;
    TS_LOGI(TAG, "Auto temperature subscription %s", enable ? "enabled" : "disabled");
    return ESP_OK;
}

bool ts_fan_is_auto_temp_enabled(void)
{
    return s_auto_temp_enabled;
}
