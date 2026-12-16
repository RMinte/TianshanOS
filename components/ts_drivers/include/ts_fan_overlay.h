#pragma once
#include "ts_fan.h"
#include "ts_temp_source.h"
#include <stddef.h>

#define TS_TTI_HORIZON_MAX_POINTS 12
#define TS_TTI_HORIZON_REQ_MAX    512

typedef struct {
    uint32_t boot[2];
    uint32_t config;
    uint32_t owner;
    uint32_t seq;
    int64_t start_by_ms;
    int64_t expires_ms;
    uint8_t target_pp;
} ts_fan_overlay_command_t;

typedef enum {
    FAN_OVERLAY_IDLE = 0,
    FAN_OVERLAY_PENDING,
    FAN_OVERLAY_ACTIVE,
    FAN_OVERLAY_ENDED,
} ts_fan_overlay_state_t;

typedef struct {
    ts_fan_overlay_command_t command;
    const char *reason;
    int64_t accepted_ms, applied_ms, ended_ms;
    int64_t first_pwm_change_ms, target_reached_ms;
} ts_fan_overlay_slot_t;

/* Minimal AUTO telemetry compatibility subset for target_lease/status */
typedef struct {
    int64_t report_ms;
    uint32_t binding_revision;
    int16_t control_temp_decic;
    int16_t guard_temp_decic;
    int16_t predicted_temp_decic;
    ts_fan_auto_state_t auto_state;
    bool external_output_owned;
} ts_fan_auto_compat_t;

typedef enum {
    FAN_RESTORE_NONE = 0,
    FAN_RESTORE_IN_PROGRESS,
    FAN_RESTORE_TARGET_REACHED,
    FAN_RESTORE_HELD_BY_AUTO,
    FAN_RESTORE_OVERRIDDEN,
} ts_fan_restore_outcome_t;

typedef struct {
    ts_fan_overlay_command_t command;
    ts_fan_overlay_state_t state;
    const char *reason;
    int64_t accepted_ms, applied_ms, ended_ms, restored_ms;
    int64_t now_ms;
    int64_t last_control_tick_ms;
    uint32_t control_interval_ms;
    ts_fan_overlay_slot_t active, pending, last_terminal;
    uint8_t auto_pp, applied_pp;
    bool applied_valid;
    float applied_pp_precise;
    bool ramp_active;
    int64_t restore_applied_ms;  /* First successful write under AUTO. */
    ts_fan_restore_outcome_t restore_outcome;
    uint8_t restore_target_pp;
    bool restore_pending;
    bool enabled;
    uint32_t current_config;
    uint32_t max_ms, max_tj_decic;
    float max_slew_pp_s, lease_up_pp_s, lease_down_pp_s, native_up_pp_s, native_down_pp_s;
    bool asymmetric_slew, microstep_ready;
    uint32_t microstep_ms, pwm_resolution_bits;
    uint32_t native_guard_tj_decic, native_guard_release_tj_decic, native_guard_release_hold_ms;
    uint32_t temperature_stale_ms, stale_fallback_pp;
    uint8_t min_target_pp, max_target_pp;
    bool guard_active, predicted_guard, ordinary_auto_return;
    bool fault, temp_stale, power_protection_active;
    bool ui_watching, tti_licensed, tti_enabled;
    uint32_t boot[2];
    ts_fan_auto_compat_t auto_learning;
} ts_fan_overlay_status_t;

/* Channel 2 display trajectory point & static slot (96 B / fan, 384 B / 4 fans) */
typedef struct {
    uint16_t dt_s;         /* 1..180 */
    int16_t  temp_deci_c;  /* 0.1°C */
    uint8_t  duty_pct;     /* 0..100 */
} ts_tti_horizon_pt_t;

typedef struct {
    int64_t  rx_us;        /* Placed first to avoid 8-byte alignment hole */
    uint32_t active_gen;
    uint32_t plan_seq;
    uint8_t  plan_age_s;
    uint8_t  count;        /* 2..12 */
    bool     valid;
    uint8_t  reserved;
    ts_tti_horizon_pt_t pts[TS_TTI_HORIZON_MAX_POINTS];
} ts_tti_horizon_slot_t;

_Static_assert(sizeof(ts_tti_horizon_pt_t) == 6, "tti horizon pt size");
_Static_assert(sizeof(ts_tti_horizon_slot_t) == 96, "tti horizon slot size");
_Static_assert(sizeof(ts_tti_horizon_slot_t) * TS_FAN_MAX <= 512, "tti horizon total <= 512B");

/* External target lease driver API (compatible with BN2 target_lease contract) */
esp_err_t ts_fan_target_lease_status(ts_fan_id_t id, ts_fan_overlay_status_t *status);
esp_err_t ts_fan_target_lease_set(ts_fan_id_t id, const ts_fan_overlay_command_t *cmd);
esp_err_t ts_fan_target_lease_release(ts_fan_id_t id, const ts_fan_overlay_command_t *identity);

/* Authenticated host activity heartbeat (never called by browser fan.status polls) */
void ts_fan_tti_note_host_activity(void);

/* UI watching indicator driven directly by ws_subscriptions table */
void ts_fan_tti_set_ui_watching(bool active, int64_t grace_until_us);
bool ts_fan_tti_is_ui_watching(void);

/* Offline .tslic (tti.1) entitlement hook (default deny until provider returns true) */
typedef bool (*ts_fan_tti_license_fn_t)(void);
void ts_fan_tti_set_license_provider(ts_fan_tti_license_fn_t fn);
bool ts_fan_tti_is_licensed(void);
void ts_fan_tti_on_license_changed(bool licensed);

/* Channel 2 display trajectory API (strictly isolated from fan control core) */
esp_err_t ts_fan_tti_horizon_set(ts_fan_id_t id,
                                 const ts_fan_overlay_command_t *identity,
                                 uint32_t plan_seq, uint8_t plan_age_s,
                                 const ts_tti_horizon_pt_t *pts, uint8_t count);

/* Atomic single-lock read of fan status paired with its matching active lease horizon */
esp_err_t ts_fan_get_status_with_horizon(ts_fan_id_t fan, ts_fan_status_t *status,
                                         ts_tti_horizon_pt_t *pts, uint8_t *count,
                                         int *age_s, bool *has_horizon);
