#pragma once
#include <pthread.h>
#include <stdint.h>
#include <stdbool.h>
#include "ts_fan_overlay.h"

#ifndef ESP_FAIL
#define ESP_FAIL (-1)
#endif
#ifndef ESP_ERR_NO_MEM
#define ESP_ERR_NO_MEM 0x101
#endif
#ifndef ESP_ERR_NOT_FOUND
#define ESP_ERR_NOT_FOUND 0x105
#endif
#ifndef ESP_ERR_NOT_SUPPORTED
#define ESP_ERR_NOT_SUPPORTED 0x106
#endif

#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS 15000
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_MIN_TARGET
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_MIN_TARGET 15
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TARGET
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TARGET 90
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW 0
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_UP_DECIPP_S
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_UP_DECIPP_S 120
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_DOWN_DECIPP_S
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_DOWN_DECIPP_S 15
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TJ
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TJ 900
#endif

#ifndef TS_HOST_PORTMUX_DEFINED
#define TS_HOST_PORTMUX_DEFINED 1
typedef pthread_mutex_t portMUX_TYPE;
#define portMUX_INITIALIZER_UNLOCKED PTHREAD_MUTEX_INITIALIZER
#endif

#ifndef portENTER_CRITICAL
#define portENTER_CRITICAL(mux) assert(pthread_mutex_lock(mux) == 0)
#define portEXIT_CRITICAL(mux) assert(pthread_mutex_unlock(mux) == 0)
#endif

static bool host_power_policy_normal = true;
static bool ts_power_policy_research_is_normal(void)
{
    return host_power_policy_normal;
}

static uint32_t host_rng_state = 0x12345678u;
static void esp_fill_random(void *buf, size_t len)
{
    uint8_t *p = (uint8_t *)buf;
    for (size_t i = 0; i < len; ++i) {
        host_rng_state = host_rng_state * 1664525u + 1013904223u;
        p[i] = (uint8_t)(host_rng_state >> 24);
    }
}

#ifndef TS_HOST_ESP_TIMER_DEFINED
#define TS_HOST_ESP_TIMER_DEFINED 1
typedef struct host_esp_timer {
    void (*cb)(void *);
    void *arg;
    bool armed;
    int64_t deadline_us;
} host_esp_timer_t;
typedef host_esp_timer_t *esp_timer_handle_t;
typedef struct {
    void (*callback)(void *);
    void *arg;
    const char *name;
    bool skip_unhandled_events;
} esp_timer_create_args_t;

static host_esp_timer_t s_host_timers[8];
static size_t s_host_timer_count = 0;

static esp_err_t esp_timer_create(const esp_timer_create_args_t *args, esp_timer_handle_t *out)
{
    if (s_host_timer_count >= 8) return ESP_ERR_NO_MEM;
    host_esp_timer_t *t = &s_host_timers[s_host_timer_count++];
    t->cb = args->callback;
    t->arg = args->arg;
    t->armed = false;
    t->deadline_us = 0;
    *out = t;
    return ESP_OK;
}
static esp_err_t esp_timer_start_once(esp_timer_handle_t t, uint64_t timeout_us)
{
    if (!t) return ESP_ERR_INVALID_ARG;
    t->armed = true;
    t->deadline_us = esp_timer_get_time() + (int64_t)timeout_us;
    return ESP_OK;
}
static esp_err_t esp_timer_stop(esp_timer_handle_t t)
{
    if (!t) return ESP_ERR_INVALID_ARG;
    t->armed = false;
    return ESP_OK;
}
static esp_err_t esp_timer_delete(esp_timer_handle_t t)
{
    if (t) t->armed = false;
    return ESP_OK;
}
static bool esp_timer_is_active(esp_timer_handle_t t)
{
    return t && t->armed;
}
static esp_err_t esp_timer_restart(esp_timer_handle_t t, uint64_t timeout_us)
{
    if (!t || !t->armed) return ESP_ERR_INVALID_STATE;
    t->deadline_us = esp_timer_get_time() + (int64_t)timeout_us;
    return ESP_OK;
}
static void host_fire_due_timers(void)
{
    int64_t cur = esp_timer_get_time();
    for (size_t i = 0; i < s_host_timer_count; ++i) {
        if (s_host_timers[i].armed && cur >= s_host_timers[i].deadline_us) {
            s_host_timers[i].armed = false;
            if (s_host_timers[i].cb) s_host_timers[i].cb(s_host_timers[i].arg);
        }
    }
}
#endif
