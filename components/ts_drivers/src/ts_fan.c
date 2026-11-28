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
    uint8_t target_duty;
    uint16_t rpm;
    int16_t temperature;
    int16_t last_stable_temp;
    uint32_t last_speed_change_time;
    volatile uint32_t tach_count;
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
    int64_t guard_release_since_ms;
    int64_t guard_last_observation_ms;
    int64_t auto_report_ms;
    int64_t auto_reports_ms[TS_TEMP_MAX_BOUND_VARS];
    uint32_t auto_binding_revision;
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

/*===========================================================================*/
/*                          Static Variables                                  */
/*===========================================================================*/

static fan_instance_t s_fans[TS_FAN_MAX];
/* One ordinary mutex owns a fan's state through its HAL commit. Private control
 * helpers below require that ownership; ISR tach counting remains independent.
 * Static locks survive deinit so an already waiting caller never uses a deleted lock. */
static StaticSemaphore_t s_fan_mutex_storage[TS_FAN_MAX];
static SemaphoreHandle_t s_fan_mutex[TS_FAN_MAX];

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
static esp_err_t apply_curve_with_hysteresis(fan_instance_t *fan, uint8_t fan_id);
static esp_err_t apply_adaptive_auto(fan_instance_t *fan, const ts_temp_auto_sample_t *sample);
static esp_err_t update_pwm(fan_instance_t *fan, uint8_t duty);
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
    fan_instance_t *fan = (fan_instance_t *)arg;
    fan->tach_count++;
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

static esp_err_t apply_native_pwm(fan_instance_t *fan, uint8_t target, bool direct)
{
    if (!s_pwm_ramp_ready || direct || !fan->duty_valid || fan->fault ||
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
    set_pwm_ramp(fan, target, rate, 0);
    return step_pwm_ramp(fan, false);
}

static void reset_adaptive_auto_state(fan_instance_t *fan)
{
    cancel_pwm_ramp(fan);
    fan->target_duty = fan->current_duty;
    fan->control_temperature = fan->temperature;
    fan->guard_temperature = fan->temperature;
    fan->predicted_temperature = fan->temperature;
    fan->slope_c_per_min = 0.0f;
    fan->controller_gain = FAN_AUTO_GAIN_DEFAULT;
    fan->cooling_response = 0.0f;
    fan->auto_state = TS_FAN_AUTO_STATE_IDLE;
    fan->guard_active = false;
    fan->temp_stale = false;
    fan->guard_release_since_ms = 0;
    fan->guard_last_observation_ms = 0;
    fan->auto_report_ms = 0;
    memset(fan->auto_reports_ms, 0, sizeof(fan->auto_reports_ms));
    fan->auto_binding_revision = 0;
    fan->auto_resume_pending = false;
    fan->response_observing = false;
    fan->rise_last_ms = 0;
    fan->response_until_ms = 0;
    fan->response_slope_before = 0.0f;
    memset(fan->temp_history, 0, sizeof(fan->temp_history));
    fan->temp_history_next = 0;
    fan->temp_history_count = 0;
    fan->last_auto_update_ms = 0;
    fan->auto_fall_credit = 0.0f;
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
    uint8_t current = fan->current_duty;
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
                                     bool guard_valid, bool valid, bool new_report, bool report_gap,
                                     int64_t now_ms, int64_t max_poll_gap_ms, int64_t max_report_gap_ms)
{
    /* A hot member is enough to engage protection; release needs the complete binding. */
    if (guard_valid) {
        fan->guard_temperature = sample->guard_value;
        if (sample->guard_value >= FAN_AUTO_GUARD_TEMP) fan->guard_active = true;
    }
    if (!fan->guard_active) return;

    if (!valid || sample->guard_value > FAN_AUTO_GUARD_RELEASE_TEMP ||
        now_ms - sample->timestamp_ms > max_report_gap_ms) {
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

static esp_err_t apply_adaptive_auto(fan_instance_t *fan, const ts_temp_auto_sample_t *sample)
{
    if (!fan->enabled)
        return update_pwm(fan, 0);

    int64_t now_ms = esp_timer_get_time() / 1000;
    /* Resolve a rebind after sampling, without acquiring a temperature lock here. */
    uint32_t binding_revision = ts_temp_auto_binding_revision();
    if (fan->auto_binding_revision != 0 && fan->auto_binding_revision != binding_revision) {
        bool guard_active = fan->guard_active;
        reset_adaptive_auto_state(fan);
        fan->guard_active = guard_active;
    }
    fan->auto_binding_revision = binding_revision;

    int64_t sample_age_ms = now_ms - sample->timestamp_ms;
    bool current_binding = s_auto_temp_enabled && sample->binding_revision == binding_revision;
    int64_t guard_age_ms = now_ms - sample->guard_timestamp_ms;
    bool guard_valid = current_binding && sample->guard_timestamp_ms > 0 &&
                       guard_age_ms >= 0 && guard_age_ms < TS_TEMP_AUTO_STALE_MS &&
                       sample->guard_timestamp_ms >= fan->auto_report_ms;
    bool valid = current_binding && sample->result == TS_TEMP_AUTO_VALID && sample->timestamp_ms > 0 &&
                 sample_age_ms >= 0 && sample_age_ms < TS_TEMP_AUTO_STALE_MS &&
                 sample->timestamp_ms >= fan->auto_report_ms;
    bool was_stale = fan->temp_stale;
    bool was_guard = fan->guard_active;
    bool recovered_from_stale = fan->auto_state == TS_FAN_AUTO_STATE_STALE;
    int64_t max_poll_gap_ms = 2LL * CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS;
    if (max_poll_gap_ms > TS_TEMP_AUTO_STALE_MS) max_poll_gap_ms = TS_TEMP_AUTO_STALE_MS;
    /* Faster polling must not turn a normal producer interval into a missing report. */
    int64_t max_report_gap_ms = max_poll_gap_ms > FAN_AUTO_REPORT_GAP_MS
                              ? max_poll_gap_ms : FAN_AUTO_REPORT_GAP_MS;
    /* Freshness uses the oldest input. Progress and report gaps belong to each binding slot. */
    bool new_report = false;
    bool report_gap = false;
    if (valid) {
        for (size_t i = 0; i < TS_TEMP_MAX_BOUND_VARS; i++) {
            int64_t previous = fan->auto_reports_ms[i];
            int64_t current = sample->reports_ms[i];
            if (current < previous) {
                valid = false;
                break;
            }
            new_report |= current > previous;
            report_gap |= previous > 0 && current - previous > max_report_gap_ms;
        }
    }
    new_report = valid && new_report;
    update_guard_observation(fan, sample, guard_valid, valid, new_report, report_gap,
                             now_ms, max_poll_gap_ms, max_report_gap_ms);

    fan->temp_stale = !valid;
    bool slope_valid = false;
    if (new_report) {
        fan->auto_report_ms = sample->timestamp_ms;
        memcpy(fan->auto_reports_ms, sample->reports_ms, sizeof(fan->auto_reports_ms));
        fan->temperature = sample->value;
        fan->control_temperature = sample->value;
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
    if (fan->guard_active) {
        fan->auto_state = TS_FAN_AUTO_STATE_GUARD;
        fan->auto_resume_pending = false;
        fan->response_observing = false;
        fan->rise_last_ms = 0;
        fan->auto_fall_credit = 0.0f;
        fan->target_duty = 100;
        fan->predicted_temperature = fan->guard_temperature;
        fan->last_auto_update_ms = now_ms;
        return update_pwm(fan, 100);
    }

    if (!valid) {
        cancel_pwm_ramp(fan);
        int64_t last_age_ms = now_ms - fan->auto_report_ms;
        /* A missed read gives no new rate or temperature evidence. A genuine
         * loss or a different binding must never extend the original deadline. */
        fan->last_auto_update_ms = now_ms;
        fan->response_observing = false;
        fan->rise_last_ms = 0;
        if (s_auto_temp_enabled && fan->duty_valid && !recovered_from_stale &&
            fan->auto_report_ms > 0 && last_age_ms >= 0 && last_age_ms < TS_TEMP_AUTO_STALE_MS) {
            return ESP_OK;
        }
        if (!recovered_from_stale) {
            TS_LOGI(TAG, "AUTO fallback t=%lld binding=%lu read=%d last_report=%lld last_age=%lld duty=%u target=%u",
                    (long long)now_ms, (unsigned long)binding_revision, sample->result,
                    (long long)fan->auto_report_ms, fan->auto_report_ms > 0 ? (long long)last_age_ms : -1LL,
                    fan->current_duty, FAN_AUTO_STALE_DUTY);
        }
        fan->auto_state = TS_FAN_AUTO_STATE_STALE;
        fan->auto_fall_credit = 0.0f;
        fan->target_duty = FAN_AUTO_STALE_DUTY;
        fan->predicted_temperature = fan->control_temperature;
        return update_pwm(fan, FAN_AUTO_STALE_DUTY);
    }

    if (!new_report && !fan->auto_resume_pending) {
        /* Normal asynchronous polling neither creates a sample nor erases
         * fractional fall credit. Don't bank time across a report gap. */
        if (sample_age_ms > max_report_gap_ms) fan->last_auto_update_ms = now_ms;
        return ESP_OK;
    }

    int16_t control_temp = sample->value;
    int16_t guard_temp = sample->guard_value;
    if (new_report) update_response_learning(fan, slope_valid, fan->slope_c_per_min, now_ms);
    /* Explicit re-enable can use the same valid report once, without counting
     * it as a new sample or accruing slew time while the fan was off. */
    if (fan->auto_resume_pending) fan->last_auto_update_ms = 0;

    uint8_t baseline = apply_duty_limits(fan, calc_duty_from_curve(fan, control_temp));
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

    bool allow_down = (guard_temp <= FAN_AUTO_GUARD_RELEASE_TEMP) &&
                      (!slope_valid || fan->slope_c_per_min <= 0.0f);
    if (!allow_down && fan->pwm_ramp_active && fan->pwm_ramp_goal < fan->applied_raw)
        cancel_pwm_ramp(fan);
    if (target < fan->current_duty && !allow_down && !recovered_from_stale) {
        target = fan->current_duty;
    }

    if (recovered_from_stale && target < fan->current_duty) {
        fan->auto_fall_credit = 0.0f;
        fan->last_auto_update_ms = now_ms;
    } else {
        target = apply_auto_rate_limit(fan, target, allow_down, now_ms);
    }
    fan->target_duty = target;
    bool direct = fan->auto_state == TS_FAN_AUTO_STATE_GUARD ||
                  recovered_from_stale || fan->auto_resume_pending;
    uint16_t before = fan->applied_raw;
    fan->auto_ramp_slope_valid = slope_valid;
    bool hold = !direct && !allow_down && fan_duty_to_raw(fan, target) < before;
    esp_err_t ret;
    if (hold) {
        cancel_pwm_ramp(fan);
        /* Recover HAL output validity without requesting any less airflow. */
        ret = fan->fault ? write_pwm_raw(fan, before) : ESP_OK;
    } else {
        ret = apply_native_pwm(fan, target, direct);
    }
    if (ret == ESP_OK) {
        fan->auto_resume_pending = false;
        if (!direct) note_native_auto_write(fan, before, fan->slope_c_per_min, slope_valid, now_ms);
    }
    if (ret != ESP_OK || direct) fan->rise_last_ms = 0;

    return ret;
}

static esp_err_t apply_auto_immediate(fan_instance_t *fan, const ts_temp_auto_sample_t *sample)
{
    reset_adaptive_auto_state(fan);
    fan->auto_resume_pending = true;
    return apply_adaptive_auto(fan, sample);
}

/**
 * @brief 应用曲线（带迟滞控制）
 */
static esp_err_t apply_curve_with_hysteresis(fan_instance_t *fan, uint8_t fan_id)
{
    (void)fan_id;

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
    bool enough_time = (current_time - fan->last_speed_change_time) >= fan->config.min_interval;
    
    // 决定是否调速
    if (significant_change && enough_time) {
        fan->last_stable_temp = fan->temperature;
        fan->last_speed_change_time = current_time;
        
        if (target != fan->current_duty) {
            return update_pwm(fan, target);
        }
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
    
    if (!fan->enabled) {
        duty = 0;
    }
    
    if (duty > 100) duty = 100;
    
    // PWM 反转
    uint8_t actual = fan->config.invert_pwm ? (100 - duty) : duty;
    
    esp_err_t ret = ts_pwm_set_duty(fan->pwm, (float)actual);
    bool was_fault = fan->fault;
    record_pwm_write(fan, fan_duty_to_raw(fan, duty), ret);
    if (ret != ESP_OK) {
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

static bool pwm_ramp_sample_allows_step(fan_instance_t *fan,
                                       const ts_temp_auto_sample_t *sample,
                                       int64_t now_ms)
{
    if (sample->binding_revision && sample->binding_revision != fan->auto_binding_revision) {
        cancel_pwm_ramp(fan);
        fan->rise_last_ms = 0;
        return false;
    }

    /* A busy input pauses the ramp for a tick. Real loss and a hot member
     * enter the existing AUTO fallback/protection path before another PWM step. */
    bool valid = sample->result == TS_TEMP_AUTO_VALID;
    int64_t age_ms = now_ms - sample->timestamp_ms;
    if (sample->guard_value >= FAN_AUTO_GUARD_TEMP || sample->result == TS_TEMP_AUTO_UNAVAILABLE ||
        (valid && (sample->timestamp_ms <= 0 || age_ms < 0 || age_ms >= TS_TEMP_AUTO_STALE_MS))) {
        apply_adaptive_auto(fan, sample);
        return false;
    }
    if (!valid) return false;

    if (fan->pwm_ramp_goal < fan->applied_raw && sample->guard_value > FAN_AUTO_GUARD_RELEASE_TEMP) {
        cancel_pwm_ramp(fan);
        fan->rise_last_ms = 0;
        return false;
    }
    return true;
}

static void fan_pwm_ramp_callback(void *arg)
{
    (void)arg;
    if (!s_pwm_ramp_ready) return;
    ts_temp_auto_sample_t sample = {0};
    bool sampled = false;
    for (unsigned i = 0; i < TS_FAN_MAX; ++i) {
        if (!fan_lock(i)) continue;
        fan_instance_t *fan = &s_fans[i];
        int64_t now_ms = esp_timer_get_time() / 1000;
        if (fan->initialized && fan->pwm_ramp_active && !sampled && s_auto_temp_enabled &&
            now_ms - fan->auto_report_ms >= TS_TEMP_AUTO_STALE_MS) {
            /* Read outside the fan lock, as on the regular control tick.
             * Keep this sample separate from the AUTO policy's report history. */
            fan_unlock(i);
            ts_temp_read_auto_binding(&sample);
            sampled = true;
            if (!fan_lock(i)) continue;
            now_ms = esp_timer_get_time() / 1000;
        }
        if (fan->initialized && fan->pwm_ramp_active) {
            if (!fan->enabled || fan->mode != TS_FAN_MODE_AUTO ||
                !s_auto_temp_enabled || fan->auto_binding_revision != ts_temp_auto_binding_revision() ||
                fan->temp_stale || fan->guard_active || fan->fault) {
                cancel_pwm_ramp(fan);
                fan->rise_last_ms = 0;
            } else if (now_ms - fan->auto_report_ms < TS_TEMP_AUTO_STALE_MS ||
                       pwm_ramp_sample_allows_step(fan, &sample, now_ms)) {
                uint16_t before = fan->applied_raw;
                if (step_pwm_ramp(fan, false) == ESP_OK)
                    note_native_auto_write(fan, before, fan->slope_c_per_min,
                                           fan->auto_ramp_slope_valid, now_ms);
                else
                    fan->rise_last_ms = 0;
            }
        }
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
        if (fan->mode != TS_FAN_MODE_AUTO && basic_temp_data_valid) fan->temperature = temp_data.value;
        
        // 计算 RPM
        if (fan->tach_gpio) {
            int64_t dt_us = now - fan->last_tach_time;
            if (dt_us > 0) {
                fan->rpm = (fan->tach_count * 60 * 1000000) / (dt_us * 2);
                fan->tach_count = 0;
                fan->last_tach_time = now;
            }
        }
        
        // 根据模式更新
        if (!fan->enabled) {
            update_pwm(fan, 0);
            fan_unlock(i);
            continue;
        }
        
        switch (fan->mode) {
        case TS_FAN_MODE_MANUAL:
            // 手动模式：保持当前设定
            update_pwm(fan, fan->target_duty);
            break;
            
        case TS_FAN_MODE_AUTO:
            apply_adaptive_auto(fan, &auto_sample);
            break;
            
        case TS_FAN_MODE_CURVE:
            // 曲线模式：带迟滞控制
            apply_curve_with_hysteresis(fan, i);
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
    
    // 默认曲线（30°C-20%, 50°C-40%, 70°C-80%, 80°C-100%）
    ts_fan_curve_point_t default_curve[] = {
        {300, 20}, {500, 40}, {700, 80}, {800, 100}
    };
    
    for (int i = 0; i < TS_FAN_MAX; i++) {
        if (!s_fan_mutex[i]) {
            s_fan_mutex[i] = xSemaphoreCreateMutexStatic(&s_fan_mutex_storage[i]);
        }
        fan_lock(i);
        memset(&s_fans[i], 0, sizeof(s_fans[i]));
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
        reset_adaptive_auto_state(&s_fans[i]);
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
        if (s_fans[i].pwm) {
            ts_pwm_destroy(s_fans[i].pwm);
            s_fans[i].pwm = NULL;
        }
        if (s_fans[i].tach_gpio) {
            ts_gpio_destroy(s_fans[i].tach_gpio);
            s_fans[i].tach_gpio = NULL;
        }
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
            ts_gpio_set_isr_callback(f->tach_gpio, tach_isr_callback, f);
            ts_gpio_intr_enable(f->tach_gpio);
            f->last_tach_time = esp_timer_get_time();
        }
    }
    
    f->initialized = true;
    f->enabled = true;
    f->mode = TS_FAN_MODE_MANUAL;
    f->current_duty = 0;
    f->fault = false;
    reset_adaptive_auto_state(f);
    f->target_duty = config->min_duty;
    ret = update_pwm(f, f->target_duty);
    
    TS_LOGI(TAG, "Fan %d configured: PWM=GPIO%d, TACH=%d, curve=%d points", 
            fan, config->gpio_pwm, config->gpio_tach, config->curve_points);
    
    fan_unlock(fan);
    return ret;
}

/*===========================================================================*/
/*                          Public API - Control                              */
/*===========================================================================*/

esp_err_t ts_fan_set_mode(ts_fan_id_t fan, ts_fan_mode_t mode)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    ts_temp_data_t temp_data = {0};
    ts_temp_auto_sample_t auto_sample = {0};
    if (s_auto_temp_enabled && mode == TS_FAN_MODE_AUTO) {
        ts_temp_read_auto_binding(&auto_sample);
    } else if (s_auto_temp_enabled && mode == TS_FAN_MODE_CURVE) {
        ts_temp_get_effective_nonblocking(&temp_data);
    }
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }
    
    ts_fan_mode_t old_mode = s_fans[fan].mode;
    if (old_mode != mode) cancel_pwm_ramp(&s_fans[fan]);
    s_fans[fan].mode = mode;
    esp_err_t ret = ESP_OK;
    
    if (mode == TS_FAN_MODE_MANUAL && old_mode != mode) {
        s_fans[fan].target_duty = s_fans[fan].current_duty;
    }
    if (mode == TS_FAN_MODE_OFF) {
        s_fans[fan].target_duty = 0;
        ret = update_pwm(&s_fans[fan], 0);
    }
    
    /* 切换到曲线/自动模式时，重置迟滞状态以允许立即生效 */
    if ((mode == TS_FAN_MODE_CURVE || mode == TS_FAN_MODE_AUTO) && old_mode != mode) {
        /* 将 last_stable_temp 设为一个远离实际温度的值，确保首次评估通过迟滞检查 */
        s_fans[fan].last_stable_temp = -1000;   /* -100.0°C，远低于任何实际温度 */
        s_fans[fan].last_speed_change_time = 0;  /* 允许立即调速 */
        
        if (mode == TS_FAN_MODE_AUTO) {
            ret = apply_auto_immediate(&s_fans[fan], &auto_sample);
        } else if (is_temp_data_basic_valid(&temp_data)) {
            s_fans[fan].temperature = temp_data.value;
        }
        
        TS_LOGI(TAG, "Fan %d mode -> %d: hysteresis reset, temp=%d", 
                fan, mode, s_fans[fan].temperature);
    } else {
        TS_LOGI(TAG, "Fan %d mode set to %d", fan, mode);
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
    
    s_fans[fan].mode = TS_FAN_MODE_MANUAL;
    reset_adaptive_auto_state(&s_fans[fan]);
    s_fans[fan].target_duty = duty_percent;
    
    esp_err_t ret = update_pwm(&s_fans[fan], duty_percent);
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
        f->auto_resume_pending = enable && f->mode == TS_FAN_MODE_AUTO;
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

esp_err_t ts_fan_set_curve(ts_fan_id_t fan, const ts_fan_curve_point_t *curve, uint8_t points)
{
    if (fan >= TS_FAN_MAX || !curve || points > TS_FAN_MAX_CURVE_POINTS) {
        return ESP_ERR_INVALID_ARG;
    }
    
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    // 复制曲线点
    memcpy(s_fans[fan].config.curve, curve, points * sizeof(ts_fan_curve_point_t));
    cancel_pwm_ramp(&s_fans[fan]);
    s_fans[fan].config.curve_points = points;
    
    // 按温度排序（冒泡）
    for (int i = 0; i < points - 1; i++) {
        for (int j = 0; j < points - i - 1; j++) {
            if (s_fans[fan].config.curve[j].temp > s_fans[fan].config.curve[j + 1].temp) {
                ts_fan_curve_point_t tmp = s_fans[fan].config.curve[j];
                s_fans[fan].config.curve[j] = s_fans[fan].config.curve[j + 1];
                s_fans[fan].config.curve[j + 1] = tmp;
            }
        }
    }
    
    TS_LOGI(TAG, "Fan %d curve set with %d points", fan, points);
    fan_unlock(fan);
    return ESP_OK;
}

esp_err_t ts_fan_set_hysteresis(ts_fan_id_t fan, int16_t hysteresis, uint32_t min_interval)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    
    if (hysteresis < 0 || hysteresis > 200) {  // 0-20°C
        return ESP_ERR_INVALID_ARG;
    }
    if (min_interval < 100 || min_interval > 60000) {
        return ESP_ERR_INVALID_ARG;
    }
    
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    s_fans[fan].config.hysteresis = hysteresis;
    s_fans[fan].config.min_interval = min_interval;
    
    TS_LOGI(TAG, "Fan %d hysteresis: %.1f°C, interval: %lums", 
            fan, hysteresis / 10.0f, (unsigned long)min_interval);
    
    fan_unlock(fan);
    return ESP_OK;
}

esp_err_t ts_fan_set_limits(ts_fan_id_t fan, uint8_t min_duty, uint8_t max_duty)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    
    if (min_duty > 100 || max_duty > 100) {
        return ESP_ERR_INVALID_ARG;
    }
    if (min_duty > max_duty) {
        return ESP_ERR_INVALID_ARG;
    }
    
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    cancel_pwm_ramp(&s_fans[fan]);
    s_fans[fan].config.min_duty = min_duty;
    s_fans[fan].config.max_duty = max_duty;
    
    TS_LOGI(TAG, "Fan %d limits: min=%d%%, max=%d%%", fan, min_duty, max_duty);
    
    fan_unlock(fan);
    return ESP_OK;
}

/*===========================================================================*/
/*                          Public API - Status                               */
/*===========================================================================*/

esp_err_t ts_fan_get_status(ts_fan_id_t fan, ts_fan_status_t *status)
{
    if (fan >= TS_FAN_MAX || !status) return ESP_ERR_INVALID_ARG;
    if (!fan_lock(fan)) return ESP_ERR_INVALID_STATE;
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        return ESP_ERR_INVALID_STATE;
    }
    
    fan_instance_t *f = &s_fans[fan];

    /* Status reads never mutate the requested setting or the last output. */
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
            s_fans[i].mode = TS_FAN_MODE_MANUAL;
            s_fans[i].enabled = true;
            reset_adaptive_auto_state(&s_fans[i]);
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

esp_err_t ts_fan_save_config(void)
{
    nvs_handle_t nvs;
    esp_err_t ret = nvs_open(FAN_NVS_NAMESPACE, NVS_READWRITE, &nvs);
    if (ret != ESP_OK) {
        TS_LOGE(TAG, "Failed to open NVS: %s", esp_err_to_name(ret));
        return ret;
    }
    
    esp_err_t save_error = ESP_OK;
    for (int i = 0; i < TS_FAN_MAX; i++) {
        if (!fan_lock(i)) continue;
        if (!s_fans[i].initialized) {
            fan_unlock(i);
            continue;
        }
        
        char key[16];
        snprintf(key, sizeof(key), "fan%d", i);
        
        fan_nvs_config_t cfg = {
            .version = FAN_CONFIG_VERSION,
            .mode = s_fans[i].mode,
            .duty = s_fans[i].mode == TS_FAN_MODE_MANUAL
                    ? s_fans[i].target_duty : s_fans[i].current_duty,
            .enabled = s_fans[i].enabled,
            .curve_points = s_fans[i].config.curve_points,
            .hysteresis = s_fans[i].config.hysteresis,
            .min_interval = s_fans[i].config.min_interval,
            .min_duty = s_fans[i].config.min_duty,
            .max_duty = s_fans[i].config.max_duty,
            .invert_pwm = s_fans[i].config.invert_pwm,
        };
        memcpy(cfg.curve, s_fans[i].config.curve, 
               s_fans[i].config.curve_points * sizeof(ts_fan_curve_point_t));
        
        fan_unlock(i);
        ret = nvs_set_blob(nvs, key, &cfg, sizeof(cfg));
        if (ret != ESP_OK) {
            TS_LOGE(TAG, "Failed to save fan %d: %s", i, esp_err_to_name(ret));
            if (save_error == ESP_OK) save_error = ret;
        } else {
            TS_LOGI(TAG, "Saved fan %d: mode=%d, duty=%d%%, curve=%d pts", 
                    i, cfg.mode, cfg.duty, cfg.curve_points);
        }
    }
    
    ret = nvs_commit(nvs);
    nvs_close(nvs);
    
    return save_error != ESP_OK ? save_error : ret;
}

esp_err_t ts_fan_save_full_config(ts_fan_id_t fan)
{
    if (fan >= TS_FAN_MAX) return ESP_ERR_INVALID_ARG;
    
    nvs_handle_t nvs;
    esp_err_t ret = nvs_open(FAN_NVS_NAMESPACE, NVS_READWRITE, &nvs);
    if (ret != ESP_OK) {
        return ret;
    }
    
    char key[16];
    snprintf(key, sizeof(key), "fan%d", fan);
    
    if (!fan_lock(fan)) {
        nvs_close(nvs);
        return ESP_ERR_INVALID_STATE;
    }
    if (!s_fans[fan].initialized) {
        fan_unlock(fan);
        nvs_close(nvs);
        return ESP_ERR_INVALID_STATE;
    }
    fan_nvs_config_t cfg = {
        .version = FAN_CONFIG_VERSION,
        .mode = s_fans[fan].mode,
        .duty = s_fans[fan].mode == TS_FAN_MODE_MANUAL
                    ? s_fans[fan].target_duty : s_fans[fan].current_duty,
        .enabled = s_fans[fan].enabled,
        .curve_points = s_fans[fan].config.curve_points,
        .hysteresis = s_fans[fan].config.hysteresis,
        .min_interval = s_fans[fan].config.min_interval,
        .min_duty = s_fans[fan].config.min_duty,
        .max_duty = s_fans[fan].config.max_duty,
        .invert_pwm = s_fans[fan].config.invert_pwm,
    };
    memcpy(cfg.curve, s_fans[fan].config.curve, 
           s_fans[fan].config.curve_points * sizeof(ts_fan_curve_point_t));
    
    fan_unlock(fan);
    ret = nvs_set_blob(nvs, key, &cfg, sizeof(cfg));
    if (ret == ESP_OK) {
        ret = nvs_commit(nvs);
    }
    
    nvs_close(nvs);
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
        ts_temp_auto_sample_t auto_sample = {0};
        if (s_auto_temp_enabled && cfg.mode == TS_FAN_MODE_AUTO) {
            ts_temp_read_auto_binding(&auto_sample);
        }
        if (!fan_lock(i)) continue;
        if (!s_fans[i].initialized) {
            fan_unlock(i);
            continue;
        }
        // 恢复配置
        bool keep_auto = s_fans[i].mode == TS_FAN_MODE_AUTO && cfg.mode == TS_FAN_MODE_AUTO &&
                         s_fans[i].enabled && cfg.enabled;
        s_fans[i].mode = cfg.mode;
        if (!keep_auto) {
            reset_adaptive_auto_state(&s_fans[i]);
            s_fans[i].target_duty = cfg.mode == TS_FAN_MODE_OFF ? 0 : cfg.duty;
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
            ret = apply_adaptive_auto(&s_fans[i], &auto_sample);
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
