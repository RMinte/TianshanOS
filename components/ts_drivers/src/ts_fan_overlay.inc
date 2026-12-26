/* Included by ts_fan.c. All lease transitions and PWM writes share its fan lock. */
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS 0
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_MIN_TARGET
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_MIN_TARGET 15
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TARGET
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TARGET 0
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW 0
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_UP_DECIPP_S
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_UP_DECIPP_S 0
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_DOWN_DECIPP_S
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_DOWN_DECIPP_S 0
#endif
#ifndef CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TJ
#define CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TJ 0
#endif

#define TS_TTI_HOST_TIMEOUT_US      (15LL * 1000000LL)
#define TS_TTI_HORIZON_TIMEOUT_US   (15LL * 1000000LL)

static uint32_t overlay_boot[2];
static esp_timer_handle_t overlay_deadlines[TS_FAN_MAX];

/* Host activity, UI watching & offline license hooks (lock-free / atomic) */
static atomic_int_least64_t s_tti_last_host_us = 0;
static atomic_bool s_tti_ui_active = false;
static atomic_int_least64_t s_tti_ui_grace_until_us = 0;
static _Atomic(ts_fan_tti_license_fn_t) s_tti_license_provider = NULL;

/* Independent per-fan Channel 2 display trajectory storage (never nests fan_lock) */
typedef struct {
    uint32_t boot[2];
    uint32_t config;
    uint32_t owner;
    uint32_t seq;
    uint32_t active_gen;
    int64_t  expires_ms;
    bool     active;
} tti_active_pub_t;

static portMUX_TYPE s_horizon_mux[TS_FAN_MAX] = {
    portMUX_INITIALIZER_UNLOCKED,
    portMUX_INITIALIZER_UNLOCKED,
    portMUX_INITIALIZER_UNLOCKED,
    portMUX_INITIALIZER_UNLOCKED,
};
static tti_active_pub_t s_horizon_active[TS_FAN_MAX];
static ts_tti_horizon_slot_t s_horizon_slots[TS_FAN_MAX];

void ts_fan_tti_note_host_activity(void)
{
    atomic_store(&s_tti_last_host_us, esp_timer_get_time());
}

void ts_fan_tti_set_ui_watching(bool active, int64_t grace_until_us)
{
    atomic_store(&s_tti_ui_active, active);
    atomic_store(&s_tti_ui_grace_until_us, active ? 0 : grace_until_us);
}

bool ts_fan_tti_is_ui_watching(void)
{
    if (atomic_load(&s_tti_ui_active)) return true;
    int64_t until = atomic_load(&s_tti_ui_grace_until_us);
    return until > 0 && esp_timer_get_time() < until;
}

void ts_fan_tti_set_license_provider(ts_fan_tti_license_fn_t fn)
{
    atomic_store(&s_tti_license_provider, fn);
}

bool ts_fan_tti_is_licensed(void)
{
    ts_fan_tti_license_fn_t fn = atomic_load(&s_tti_license_provider);
    return fn ? fn() : false;
}

static void overlay_publish_active_locked(fan_instance_t *f)
{
    size_t idx = (size_t)(f - s_fans);
    if (idx >= TS_FAN_MAX) return;
    const ts_fan_overlay_slot_t *act = &f->overlay.active;
    bool live_active = f->tti_enabled && ts_fan_tti_is_licensed() &&
                       act->command.seq != 0 && act->applied_ms > 0;
    f->overlay_active_gen++;
    uint32_t gen = f->overlay_active_gen;

    portENTER_CRITICAL(&s_horizon_mux[idx]);
    if (live_active) {
        s_horizon_active[idx] = (tti_active_pub_t){
            .boot = {act->command.boot[0], act->command.boot[1]},
            .config = act->command.config,
            .owner = act->command.owner,
            .seq = act->command.seq,
            .active_gen = gen,
            .expires_ms = act->command.expires_ms,
            .active = true,
        };
    } else {
        s_horizon_active[idx] = (tti_active_pub_t){ .active_gen = gen, .active = false };
    }
    if (!live_active || s_horizon_slots[idx].active_gen != gen) {
        s_horizon_slots[idx].valid = false;
    }
    portEXIT_CRITICAL(&s_horizon_mux[idx]);
}

static bool overlay_active_valid_locked(const fan_instance_t *f, int64_t now_ms)
{
    return f->tti_enabled && ts_fan_tti_is_licensed() &&
           f->overlay.active.command.seq != 0 &&
           f->overlay.active.applied_ms > 0 &&
           now_ms < f->overlay.active.command.expires_ms;
}

static ts_fan_tti_state_t overlay_adjudicate_tti_state_locked(const fan_instance_t *f, int64_t now_ms)
{
    if (!f->tti_enabled || f->mode != TS_FAN_MODE_AUTO) {
        return TS_FAN_TTI_DISABLED;
    }
    if (!ts_fan_tti_is_licensed()) {
        return TS_FAN_TTI_UNLICENSED;
    }
    if (overlay_active_valid_locked(f, now_ms)) {
        return TS_FAN_TTI_ACTIVE;
    }
    int64_t last_host_us = atomic_load(&s_tti_last_host_us);
    int64_t now_us = esp_timer_get_time();
    if (last_host_us > 0 && now_us >= last_host_us &&
        (now_us - last_host_us) < TS_TTI_HOST_TIMEOUT_US) {
        return TS_FAN_TTI_STANDBY;
    }
    return TS_FAN_TTI_NOT_READY;
}

static bool overlay_asymmetric_profile(void)
{
    return CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_UP_DECIPP_S > 0 &&
           CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_DOWN_DECIPP_S > 0;
}

static float overlay_rate(bool rising)
{
    if (!overlay_asymmetric_profile()) return CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW;
    return (rising ? CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_UP_DECIPP_S :
                     CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_DOWN_DECIPP_S) / 10.0f;
}

static bool overlay_enabled(const fan_instance_t *f)
{
#if CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS > 0 && CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TARGET > 0 && \
    CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TJ > 0
    bool directional_config = CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_UP_DECIPP_S > 0 ||
                              CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW_DOWN_DECIPP_S > 0;
    bool usable_rate = directional_config ? overlay_asymmetric_profile() && s_pwm_ramp_ready :
                                           CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW > 0;
    return usable_rate && s_update_timer && esp_timer_is_active(s_update_timer) &&
           overlay_deadlines[f - s_fans];
#else
    (void)f;
    return false;
#endif
}

static bool overlay_schedule(const fan_instance_t *f, int64_t deadline_ms)
{
    int64_t remaining_us = deadline_ms * 1000 - esp_timer_get_time();
    if (remaining_us <= 0) return false;
    esp_timer_handle_t timer = overlay_deadlines[f - s_fans];
    esp_err_t ret = esp_timer_restart(timer, (uint64_t)remaining_us);
    if (ret == ESP_ERR_INVALID_STATE)
        ret = esp_timer_start_once(timer, (uint64_t)remaining_us);
    return ret == ESP_OK;
}

static uint8_t overlay_floor_for(uint8_t min_duty)
{
    return min_duty > CONFIG_TS_DRIVERS_FAN_OVERLAY_MIN_TARGET ?
           min_duty : CONFIG_TS_DRIVERS_FAN_OVERLAY_MIN_TARGET;
}

static uint8_t overlay_ceiling_for(uint8_t max_duty)
{
    const uint8_t ceiling = CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TARGET;
    return max_duty < ceiling ?
           max_duty : ceiling;
}

static uint8_t overlay_floor(const fan_instance_t *f)
{
    return overlay_floor_for(f->config.min_duty);
}

static uint8_t overlay_ceiling(const fan_instance_t *f)
{
    return overlay_ceiling_for(f->config.max_duty);
}

static bool overlay_live(const fan_instance_t *f)
{
    return f->overlay.active.command.seq || f->overlay.pending.command.seq;
}

static int64_t overlay_deadline(const ts_fan_overlay_slot_t *active,
                                const ts_fan_overlay_slot_t *pending)
{
    int64_t deadline = active->command.seq ? active->command.expires_ms : 0;
    if (pending->command.seq) {
        /* Integer milliseconds permit commit exactly at start_by. */
        int64_t pending_deadline = pending->command.start_by_ms + 1;
        if (!deadline || pending_deadline < deadline) deadline = pending_deadline;
    }
    return deadline;
}

static void overlay_reschedule(const fan_instance_t *f)
{
    int64_t deadline = overlay_deadline(&f->overlay.active, &f->overlay.pending);
    if (deadline) overlay_schedule(f, deadline);
}

static void overlay_finish(ts_fan_overlay_status_t *s, ts_fan_overlay_slot_t *slot,
                           const char *reason, int64_t now)
{
    if (!slot->command.seq) return;
    slot->reason = reason;
    slot->ended_ms = now;
    s->last_terminal = *slot;
    if (slot->command.seq == s->command.seq) {
        s->state = FAN_OVERLAY_ENDED;
        s->reason = reason;
        s->ended_ms = now;
    }
    *slot = (ts_fan_overlay_slot_t){0};
}

static void overlay_clear_restore_receipt(ts_fan_overlay_status_t *s)
{
    s->restore_applied_ms = 0;
    s->restore_outcome = FAN_RESTORE_NONE;
    s->restore_target_pp = 0;
}

/* Lease ownership ends before AUTO decides what PWM to write. Only an
 * applied command can start a return. Expiry leaves a newer pending slot alone. */
static bool overlay_ordinary_auto_return(const fan_instance_t *f)
{
    return f->overlay.restore_pending && f->overlay.restore_outcome == FAN_RESTORE_IN_PROGRESS;
}

/* An interrupted return can still owe AUTO its first write with both slots empty. */
static bool overlay_awaiting_auto_takeover(const fan_instance_t *f)
{
    return f->overlay.restore_pending && !overlay_ordinary_auto_return(f) &&
           !f->fault && !f->guard_active &&
           s_auto_temp_enabled && ts_power_policy_research_is_normal();
}

static bool overlay_retire_active(fan_instance_t *f, const char *reason, int64_t now)
{
    ts_fan_overlay_status_t *s = &f->overlay;
    if (!s->active.command.seq) return false;

    overlay_finish(s, &s->active, reason, now);
    overlay_publish_active_locked(f);
    cancel_pwm_ramp(f);
    overlay_clear_restore_receipt(s);
    s->restored_ms = 0;
    s->restore_pending = true;
    s->restore_outcome = FAN_RESTORE_IN_PROGRESS;
    return true;
}

static bool overlay_cancel_commands(fan_instance_t *f, const char *reason, int64_t now)
{
    bool had_active = overlay_retire_active(f, reason, now);
    overlay_finish(&f->overlay, &f->overlay.pending, reason, now);
    return had_active;
}

/* Forced changes (mode, power, measured guard, source loss) replace the
 * ordinary return. The actual output still needs a successful write. */
static void overlay_end(fan_instance_t *f, const char *reason)
{
    ts_fan_overlay_status_t *s = &f->overlay;
    int64_t now = esp_timer_get_time() / 1000;
    bool live = overlay_live(f);
    overlay_cancel_commands(f, reason, now);
    if (s->restore_pending) {
        overlay_clear_restore_receipt(s);
        cancel_pwm_ramp(f);
    } else if (live) {
        s->restored_ms = now;
    }
}

static void overlay_expire(fan_instance_t *f, int64_t now)
{
    ts_fan_overlay_status_t *s = &f->overlay;
    bool changed = false;
    if (s->active.command.seq && now >= s->active.command.expires_ms)
        changed = overlay_retire_active(f, "expired", now);
    if (s->pending.command.seq && now > s->pending.command.start_by_ms) {
        overlay_finish(s, &s->pending, "late_start", now);
        if (!s->active.command.seq && !s->restore_pending) s->restored_ms = now;
        changed = true;
    }
    if (changed) overlay_reschedule(f);
}

static void overlay_changed(fan_instance_t *f)
{
    overlay_end(f, "config_or_mode_changed");
    ++f->overlay_config;
    overlay_publish_active_locked(f);
}

static bool overlay_identity(const fan_instance_t *f, const ts_fan_overlay_command_t *cmd)
{
    return cmd->boot[0] == overlay_boot[0] && cmd->boot[1] == overlay_boot[1] &&
           cmd->config == f->overlay_config && cmd->owner != 0 && cmd->seq != 0;
}

static uint8_t auto_policy_duty(const fan_instance_t *f)
{
    return overlay_live(f) || f->overlay.restore_pending ? f->auto_duty : f->current_duty;
}

static bool overlay_fresh(const ts_temp_auto_sample_t *sample, int64_t now)
{
    return sample->result == TS_TEMP_AUTO_VALID &&
           sample->timestamp_ms > 0 && sample->timestamp_ms <= now &&
           now - sample->timestamp_ms < TS_TEMP_AUTO_STALE_MS &&
           sample->guard_timestamp_ms > 0 && sample->guard_timestamp_ms <= now &&
           now - sample->guard_timestamp_ms < TS_TEMP_AUTO_STALE_MS;
}

static bool overlay_temperature_cutoff(const ts_temp_auto_sample_t *sample)
{
    return (sample->timestamp_ms > 0 && sample->value >= CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TJ) ||
           (sample->guard_timestamp_ms > 0 && sample->guard_value >= CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TJ);
}

static bool overlay_protected(const fan_instance_t *f, const ts_temp_auto_sample_t *sample)
{
    return f->guard_active || f->fault || f->power_forced_off || overlay_temperature_cutoff(sample);
}

static bool auto_input_busy(const ts_temp_auto_sample_t *sample)
{
    return sample->result == TS_TEMP_AUTO_SOURCE_BUSY ||
           sample->result == TS_TEMP_AUTO_VARIABLE_BUSY;
}

static bool auto_report_in_window(const fan_instance_t *f, int64_t now)
{
    return f->auto_input_ms > 0 && now >= f->auto_input_ms &&
           now - f->auto_input_ms < TS_TEMP_AUTO_STALE_MS;
}

/* A busy read adds no evidence. Only the existing, same-binding report may
 * cover a held output, and only until its original deadline. */
static bool auto_can_hold_busy(const fan_instance_t *f,
                               const ts_temp_auto_sample_t *sample, int64_t now)
{
    uint32_t binding = ts_temp_auto_binding_revision();
    return auto_input_busy(sample) && s_auto_temp_enabled &&
           f->enabled && !f->power_forced_off && f->mode == TS_FAN_MODE_AUTO && f->duty_valid &&
           !f->temp_stale && !overlay_protected(f, sample) &&
           ts_power_policy_research_is_normal() &&
           f->auto_binding_revision == binding &&
           (sample->result == TS_TEMP_AUTO_SOURCE_BUSY || sample->binding_revision == binding) &&
           auto_report_in_window(f, now);
}

/* During AUTO handback, a transient single missing sample (< 6 s since last valid
 * same-binding report) holds confirmed output rather than abruptly jumping down. */
static bool auto_can_hold_brief_return_gap(const fan_instance_t *f, int64_t now)
{
    uint32_t binding = ts_temp_auto_binding_revision();
    return s_auto_temp_enabled && f->enabled && !f->power_forced_off &&
           f->mode == TS_FAN_MODE_AUTO && f->duty_valid && !f->fault &&
           f->auto_state != TS_FAN_AUTO_STATE_STALE && !f->guard_active &&
           ts_power_policy_research_is_normal() &&
           f->auto_binding_revision == binding &&
           auto_report_in_window(f, now);
}

static void overlay_tick(fan_instance_t *f, const ts_temp_auto_sample_t *sample, int64_t now)
{
    if (!overlay_live(f) && !overlay_ordinary_auto_return(f)) return;
    if (f->power_forced_off || !ts_power_policy_research_is_normal()) {
        overlay_end(f, "power_protection");
        return;
    }
    if (overlay_live(f) && (!f->tti_enabled || !ts_fan_tti_is_licensed())) {
        ++f->overlay_config;
        overlay_cancel_commands(f, "revoked", now);
        if (!overlay_ordinary_auto_return(f)) return;
    }
    if (overlay_protected(f, sample)) {
        if (f->guard_active || f->fault) {
            overlay_end(f, "protection");
            return;
        }
        if (overlay_live(f)) {
            /* 90°C external-lease cutoff (< 95°C hard guard): end lease without abrupt drop. */
            overlay_cancel_commands(f, "protection", now);
            return;
        }
    }
    if (!overlay_enabled(f) || !s_auto_temp_enabled) {
        overlay_end(f, "temperature_unusable");
    } else if (ts_temp_auto_binding_revision() != f->auto_binding_revision ||
               (sample->binding_revision != f->auto_binding_revision &&
                sample->result != TS_TEMP_AUTO_SOURCE_BUSY)) {
        overlay_cancel_commands(f, "source_changed", now);
    } else if (overlay_fresh(sample, now) || auto_can_hold_busy(f, sample, now) ||
               (overlay_ordinary_auto_return(f) && auto_can_hold_brief_return_gap(f, now))) {
        overlay_expire(f, now);
    } else {
        overlay_end(f, "temperature_unusable");
    }
}

static void overlay_note_restored(fan_instance_t *f, int64_t now,
                                  ts_fan_restore_outcome_t outcome)
{
    f->overlay.applied_pp = f->current_duty;
    f->overlay.applied_valid = true;
    f->overlay.restore_outcome = outcome;
    f->overlay.restored_ms = now;
    f->overlay.restore_pending = false;
}

/* Both sides of a PWM write must refer to the binding that supplied
 * the demand. Changing source cancels commands without applying that demand. */
static bool overlay_check_binding(fan_instance_t *f, int64_t now)
{
    if (ts_temp_auto_binding_revision() == f->auto_binding_revision) return true;
    overlay_cancel_commands(f, "source_changed", now);
    cancel_pwm_ramp(f);
    return false;
}

typedef enum {
    OVERLAY_WRITE_ALLOWED,
    OVERLAY_WRITE_REVOKED,
    OVERLAY_WRITE_POWER_BLOCKED,
} overlay_write_result_t;

/* The same ownership decision applies before and after the hardware write. */
static overlay_write_result_t overlay_check_write(fan_instance_t *f, int64_t now)
{
    if (f->power_forced_off || !ts_power_policy_research_is_normal()) {
        overlay_end(f, "power_protection");
        return OVERLAY_WRITE_POWER_BLOCKED;
    }
    if (!f->tti_enabled || !ts_fan_tti_is_licensed()) {
        overlay_cancel_commands(f, "revoked", now);
        return OVERLAY_WRITE_REVOKED;
    }
    return OVERLAY_WRITE_ALLOWED;
}

static uint8_t overlay_slew(const fan_instance_t *f, uint8_t target, int64_t now)
{
    int64_t elapsed = now - f->overlay_last_commit_ms;
    if (elapsed < 0) elapsed = 0;
    if (elapsed > CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS)
        elapsed = CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS;
    int allowance = (int)(elapsed * CONFIG_TS_DRIVERS_FAN_OVERLAY_SLEW / 1000);
    int difference = (int)target - (int)f->current_duty;
    if (difference > allowance) difference = allowance;
    if (difference < -allowance) difference = -allowance;
    return (uint8_t)(f->current_duty + difference);
}

static bool fan_needs_microstep(const fan_instance_t *f)
{
    return f->mode == TS_FAN_MODE_AUTO && f->enabled && !f->power_forced_off &&
           (f->overlay.active.command.seq || (overlay_ordinary_auto_return(f) && !f->fault) ||
            overlay_awaiting_auto_takeover(f) || f->pwm_ramp_active);
}

static bool fan_output_out_of_bounds(const fan_instance_t *f)
{
    return f->duty_valid && f->applied_raw > 0 &&
           (f->applied_raw < fan_duty_to_raw(f, f->config.min_duty) ||
            f->applied_raw > fan_duty_to_raw(f, f->config.max_duty));
}

static esp_err_t overlay_clamp_output(fan_instance_t *f, int64_t now)
{
    uint8_t limit = f->applied_raw < fan_duty_to_raw(f, f->config.min_duty) ?
                    f->config.min_duty : f->config.max_duty;
    esp_err_t ret = update_pwm(f, limit);
    if (ret == ESP_OK && f->overlay.restore_pending)
        overlay_note_restored(f, now, FAN_RESTORE_OVERRIDDEN);
    if (f->overlay.active.command.seq) {
        f->overlay.applied_valid = ret == ESP_OK;
        if (ret == ESP_OK) {
            f->overlay.applied_pp = f->current_duty;
            f->overlay_last_commit_ms = now;
        }
    }
    return ret;
}

static uint8_t auto_curve_duty(fan_instance_t *f, const ts_temp_auto_sample_t *sample)
{
    return apply_duty_limits(f, calc_duty_from_curve(f, sample->value));
}

/* Only an AUTO tick computes demand for a new binding. A microstep can
 * continue a ramp, but a stop is immediate and needs a current zero request. */
static bool auto_return_ready(fan_instance_t *f, const ts_temp_auto_sample_t *sample,
                              uint16_t goal)
{
    if (f->auto_state == TS_FAN_AUTO_STATE_IDLE) return false;
    if (goal >= f->applied_raw) return true;
    if (f->guard_temperature > FAN_AUTO_GUARD_RELEASE_TEMP) return false;
    return goal != 0 || (!overlay_temperature_cutoff(sample) && auto_curve_duty(f, sample) == 0);
}

static esp_err_t overlay_commit_auto(fan_instance_t *f, const ts_temp_auto_sample_t *sample,
                                     uint8_t auto_pp, int64_t now, bool native_immediate)
{
    ts_fan_overlay_status_t *s = &f->overlay;
    uint16_t goal = fan_duty_to_raw(f, auto_pp);
    bool down = goal < f->applied_raw;
    bool returning = overlay_ordinary_auto_return(f);
    bool held = false;
    esp_err_t ret;

    if (returning && !auto_return_ready(f, sample, goal)) {
        /* Track background demand without touching PWM or the return receipt. */
        f->auto_duty = auto_pp;
        f->pwm_ramp_calc_us = esp_timer_get_time();
        return ESP_OK;
    }
    if (s->restore_pending) s->restore_target_pp = auto_pp;
    if (returning && down) {
        if (!f->auto_allow_down) {
            held = true;
            cancel_pwm_ramp(f);
            ret = write_pwm_raw(f, f->applied_raw);
            auto_pp = f->current_duty;
        } else if (!goal) {
            ret = update_pwm(f, 0);
        } else {
            bool first = !s->restore_applied_ms;
            set_pwm_ramp(f, auto_pp, overlay_rate(false), first ? esp_timer_get_time() : 0);
            ret = step_pwm_ramp(f, first);
        }
    } else if (s->restore_pending || native_immediate) {
        /* Immediate ascent, equal output, or a non-ordinary takeover. */
        ret = update_pwm(f, auto_pp);
    } else if (down && (!f->auto_allow_down || f->guard_temperature > FAN_AUTO_GUARD_RELEASE_TEMP)) {
        cancel_pwm_ramp(f);
        ret = f->fault ? write_pwm_raw(f, f->applied_raw) : ESP_OK;
    } else {
        float down_limit = overlay_asymmetric_profile() ? overlay_rate(false) : 0.0f;
        ret = apply_native_pwm(f, auto_pp, down_limit);
    }
    if (ret != ESP_OK) {
        s->applied_valid = false;
        return ret;
    }
    f->auto_duty = auto_pp;
    s->auto_pp = auto_pp;
    f->overlay_last_commit_ms = now;
    s->applied_pp = f->current_duty;
    s->applied_valid = true;
    if (s->restore_pending) {
        int64_t written = esp_timer_get_time() / 1000;
        /* The PWM was applied. Only the same binding can confirm the AUTO return. */
        if (returning && !overlay_check_binding(f, written)) return ESP_OK;
        if (!s->restore_applied_ms) s->restore_applied_ms = written;
        if (held)
            overlay_note_restored(f, written, FAN_RESTORE_HELD_BY_AUTO);
        else if (f->applied_raw == goal)
            overlay_note_restored(f, written, FAN_RESTORE_TARGET_REACHED);
    }
    return ESP_OK;
}

static esp_err_t fan_commit_guard(fan_instance_t *f, const ts_temp_auto_sample_t *sample,
                                  int64_t now)
{
    f->safety_temp_stale = false;
    f->auto_state = TS_FAN_AUTO_STATE_GUARD;
    f->auto_resume_pending = false;
    clear_auto_learning_window(f);
    f->auto_fall_credit = 0.0f;
    f->target_duty = 100;
    f->predicted_temperature = f->guard_temperature;
    f->last_auto_update_ms = now;
    overlay_end(f, "guard");
    return overlay_commit_auto(f, sample, 100, now, true);
}

/* A command observes protection without advancing the AUTO control clock. */
static esp_err_t fan_observe_command(fan_instance_t *f, const ts_temp_auto_sample_t *sample,
                                     int64_t now)
{
    bool was_guard = f->guard_active;
    fan_observe_temp_locked(f, sample, now, ts_temp_auto_binding_revision(), FAN_OBS_COMMAND, NULL);
    if (f->guard_active && f->enabled && !f->power_forced_off &&
        (!was_guard || !f->duty_valid || f->applied_raw != FAN_PWM_MAX_RAW))
        return fan_commit_guard(f, sample, now);
    return ESP_OK;
}

static esp_err_t overlay_commit(fan_instance_t *f, const ts_temp_auto_sample_t *sample,
                                uint8_t auto_pp, int64_t now, fan_obs_kind_t kind, bool native_immediate)
{
    ts_fan_overlay_status_t *s = &f->overlay;
    int64_t write_ms = esp_timer_get_time() / 1000;
    if (write_ms > now) now = write_ms;
    bool external = overlay_live(f) || overlay_ordinary_auto_return(f);
    if (external && !overlay_check_binding(f, now)) return ESP_OK;
    if (!external || overlay_check_write(f, now) == OVERLAY_WRITE_ALLOWED) {
        if (overlay_live(f) && !overlay_enabled(f)) overlay_end(f, "actuator_unavailable");
        else overlay_expire(f, now);
    }
    bool promote = kind == FAN_OBS_TICK && s->pending.command.seq;
    ts_fan_overlay_slot_t *chosen = promote ? &s->pending : &s->active;
    if (!chosen->command.seq) return overlay_commit_auto(f, sample, auto_pp, now, native_immediate);

    uint8_t previous = f->current_duty;
    uint16_t previous_raw = f->applied_raw;
    uint8_t target = chosen->command.target_pp;
    esp_err_t ret;
    if (s_pwm_ramp_ready && f->applied_raw == 0) {
        ret = update_pwm(f, overlay_floor(f));
    } else if (s_pwm_ramp_ready) {
        if (promote && !s->active.command.seq) cancel_pwm_ramp(f);
        int64_t earliest_us = f->overlay_last_commit_ms * 1000;
        bool rising = fan_duty_to_raw(f, target) > f->applied_raw;
        set_pwm_ramp(f, target, overlay_rate(rising), earliest_us);
        ret = step_pwm_ramp(f, promote);
    } else {
        ret = update_pwm(f, overlay_slew(f, target, now));
    }
    if (ret != ESP_OK) {
        s->applied_valid = false;
        overlay_end(f, "hal_unknown");
        return ret;
    }

    f->auto_duty = auto_pp;
    if (promote) clear_auto_learning_window(f);
    int64_t checked = esp_timer_get_time() / 1000;
    if (!overlay_check_binding(f, checked)) {
        /* A pending command that never took ownership cannot leave a write behind. */
        return s->restore_pending ? ESP_OK : write_pwm_raw(f, previous_raw);
    }
    overlay_write_result_t result = overlay_check_write(f, checked);
    if (result == OVERLAY_WRITE_REVOKED) {
        /* Retirement already started a return for an active owner. Discard
         * a trial ramp from a pending promotion, without inventing ownership. */
        if (promote) cancel_pwm_ramp(f);
        return overlay_commit_auto(f, sample, auto_pp, checked, true);
    }
    if (result == OVERLAY_WRITE_POWER_BLOCKED || checked >= chosen->command.expires_ms ||
        (promote && checked > chosen->command.start_by_ms)) {
        if (result == OVERLAY_WRITE_ALLOWED) {
            if (promote) overlay_finish(s, &s->pending, "late_apply", checked);
            overlay_expire(f, checked);
        }
        overlay_reschedule(f);
        cancel_pwm_ramp(f);
        if (!s->active.command.seq) {
            s->restore_pending = true;
            return overlay_commit_auto(f, sample, auto_pp, checked, native_immediate);
        }
        ret = write_pwm_raw(f, previous_raw);
        s->applied_valid = ret == ESP_OK;
        if (ret != ESP_OK && overlay_live(f)) overlay_end(f, "hal_unknown");
        if (ret == ESP_OK) s->applied_pp = f->current_duty;
        return ret;
    }
    if (promote) {
        bool was_returning = s->restore_pending;
        overlay_finish(s, &s->active, "replaced", checked);
        s->active = s->pending;
        s->pending = (ts_fan_overlay_slot_t){0};
        s->active.applied_ms = checked;
        s->state = FAN_OVERLAY_ACTIVE;
        s->applied_ms = checked;
        if (was_returning) {
            overlay_note_restored(f, checked, FAN_RESTORE_OVERRIDDEN);
        } else {
            s->restore_pending = false;
            overlay_clear_restore_receipt(s);
        }
        overlay_publish_active_locked(f);
        overlay_reschedule(f);
    }
    if (!s_pwm_ramp_ready && (f->current_duty != previous || f->current_duty == target))
        f->overlay_last_commit_ms = now;
    if (!s->active.first_pwm_change_ms && f->applied_raw != previous_raw) {
        s->active.first_pwm_change_ms = checked;
    }
    if (!s->active.target_reached_ms && f->applied_raw == fan_duty_to_raw(f, target))
        s->active.target_reached_ms = checked;
    s->auto_pp = auto_pp;
    s->applied_pp = f->current_duty;
    s->applied_valid = true;
    return ESP_OK;
}

static esp_err_t apply_adaptive_auto(fan_instance_t *fan, const ts_temp_auto_sample_t *sample,
                                     fan_obs_kind_t kind);

/* Cancel covered commands and record the fence even if AUTO is already
 * returning. Cancelling a queued command never restarts the current ramp. */
static esp_err_t overlay_handback_locked(fan_instance_t *f, const char *reason,
                                         const ts_fan_overlay_command_t *fence_cmd,
                                         bool bump_config, const ts_temp_auto_sample_t *sample)
{
    ts_fan_overlay_status_t *s = &f->overlay;
    int64_t now = esp_timer_get_time() / 1000;
    bool had_active = overlay_cancel_commands(f, reason, now);
    if (fence_cmd) {
        s->command = (ts_fan_overlay_command_t){
            .boot = {fence_cmd->boot[0], fence_cmd->boot[1]},
            .config = fence_cmd->config,
            .owner = fence_cmd->owner,
            .seq = fence_cmd->seq,
        };
        s->state = FAN_OVERLAY_ENDED;
        s->reason = "release_fence";
        s->ended_ms = now;
        s->accepted_ms = s->applied_ms = 0;
        if (!had_active && !s->restore_pending) s->restored_ms = now;
    }
    if (bump_config) ++f->overlay_config;
    if (had_active || (s->restore_pending && f->fault && !s->restore_applied_ms))
        return apply_adaptive_auto(f, sample, FAN_OBS_MICROSTEP);
    return f->mode == TS_FAN_MODE_AUTO ? fan_observe_command(f, sample, now) : ESP_OK;
}

static void overlay_status_locked(const fan_instance_t *f, ts_fan_overlay_status_t *status)
{
    *status = f->overlay;
    status->current_config = f->overlay_config;
    status->now_ms = esp_timer_get_time() / 1000;
    /* Guard against delayed expiry timer on status readback */
    if (status->active.command.seq && status->now_ms >= status->active.command.expires_ms) {
        status->active = (ts_fan_overlay_slot_t){0};
        if (status->state == FAN_OVERLAY_ACTIVE) status->state = FAN_OVERLAY_ENDED;
    }
    status->last_control_tick_ms = f->overlay_last_tick_ms;
    status->control_interval_ms = CONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS;
    status->boot[0] = overlay_boot[0];
    status->boot[1] = overlay_boot[1];
    status->min_target_pp = overlay_floor(f);
    status->max_target_pp = overlay_ceiling(f);
    status->enabled = overlay_enabled(f) && status->min_target_pp <= status->max_target_pp;
    status->max_ms = CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS;
    status->lease_up_pp_s = overlay_rate(true);
    status->lease_down_pp_s = overlay_rate(false);
    status->max_slew_pp_s = status->lease_up_pp_s > status->lease_down_pp_s ?
                            status->lease_up_pp_s : status->lease_down_pp_s;
    status->native_up_pp_s = FAN_AUTO_RISE_RATE_PER_SEC;
    status->native_down_pp_s = overlay_asymmetric_profile() ? overlay_rate(false) : 0.0f;
    status->asymmetric_slew = overlay_asymmetric_profile();
    status->microstep_ready = s_pwm_ramp_ready;
    status->microstep_ms = FAN_PWM_STEP_US / 1000;
    status->pwm_resolution_bits = FAN_PWM_RESOLUTION_BITS;
    status->native_guard_tj_decic = FAN_AUTO_GUARD_TEMP;
    status->native_guard_release_tj_decic = FAN_AUTO_GUARD_RELEASE_TEMP;
    status->native_guard_release_hold_ms = FAN_AUTO_GUARD_RELEASE_MS;
    status->temperature_stale_ms = TS_TEMP_AUTO_STALE_MS;
    status->stale_fallback_pp = FAN_AUTO_STALE_DUTY;
    status->max_tj_decic = CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_TJ;
    status->auto_pp = auto_policy_duty(f);
    status->applied_valid = f->duty_valid && !f->fault;
    status->applied_pp = f->current_duty;
    status->applied_pp_precise = fan_raw_to_duty(f->applied_raw);
    status->ramp_active = f->pwm_ramp_active;
    status->guard_active = f->guard_active;
    status->predicted_guard = !f->guard_active && f->auto_state == TS_FAN_AUTO_STATE_GUARD;
    status->ordinary_auto_return = overlay_ordinary_auto_return(f);
    status->fault = f->fault;
    status->temp_stale = f->temp_stale;
    status->power_protection_active = f->power_forced_off || !ts_power_policy_research_is_normal();
    status->ui_watching = ts_fan_tti_is_ui_watching();
    status->tti_licensed = ts_fan_tti_is_licensed();
    status->tti_enabled = f->tti_enabled;
    status->auto_learning = (ts_fan_auto_compat_t){
        .report_ms = f->auto_input_ms,
        .binding_revision = f->auto_binding_revision,
        .control_temp_decic = f->control_temperature,
        .guard_temp_decic = f->guard_temperature,
        .predicted_temp_decic = f->predicted_temperature,
        .auto_state = f->auto_state,
        .external_output_owned = status->active.command.seq || f->overlay.restore_pending,
    };
}

esp_err_t ts_fan_target_lease_status(ts_fan_id_t id, ts_fan_overlay_status_t *status)
{
    if ((unsigned)id >= TS_FAN_MAX || !status) return ESP_ERR_INVALID_ARG;
    if (!fan_lock(id)) return ESP_ERR_INVALID_STATE;
    fan_instance_t *f = &s_fans[id];
    bool initialized = f->initialized;
    if (initialized) overlay_status_locked(f, status);
    fan_unlock(id);
    return initialized ? ESP_OK : ESP_ERR_INVALID_STATE;
}

static bool overlay_same_target(const ts_fan_overlay_command_t *a, const ts_fan_overlay_command_t *b)
{
    return a->config == b->config && a->owner == b->owner && a->seq == b->seq &&
           a->start_by_ms == b->start_by_ms && a->expires_ms == b->expires_ms &&
           a->target_pp == b->target_pp;
}

esp_err_t ts_fan_target_lease_set(ts_fan_id_t id, const ts_fan_overlay_command_t *cmd)
{
    if ((unsigned)id >= TS_FAN_MAX || !cmd) return ESP_ERR_INVALID_ARG;
    ts_temp_auto_sample_t sample;
    ts_temp_read_auto_binding(&sample);
    if (!fan_lock(id)) return ESP_ERR_INVALID_STATE;
    fan_instance_t *f = &s_fans[id];
    int64_t now = esp_timer_get_time() / 1000;
    esp_err_t ret = ESP_ERR_INVALID_STATE;
    ts_fan_overlay_status_t *s = &f->overlay;
    const ts_fan_overlay_command_t *prior = &s->command;
    if (f->initialized && overlay_identity(f, cmd)) {
        fan_observe_command(f, &sample, now);
        overlay_tick(f, &sample, now);
        if (overlay_same_target(prior, cmd)) {
            /* An identical retry reads the original result only. */
            ret = ts_fan_tti_is_licensed() ? ESP_OK : ESP_ERR_INVALID_STATE;
        } else if (cmd->seq > prior->seq && overlay_enabled(f) &&
                   f->tti_enabled && ts_fan_tti_is_licensed() &&
                   (!s->restore_pending || overlay_ordinary_auto_return(f)) &&
                   (!overlay_live(f) || prior->owner == cmd->owner) &&
                   f->enabled && !f->power_forced_off && f->mode == TS_FAN_MODE_AUTO &&
                   f->duty_valid && !f->temp_stale &&
                   s_auto_temp_enabled && ts_power_policy_research_is_normal() &&
                   !overlay_protected(f, &sample) && overlay_fresh(&sample, now) &&
                   sample.binding_revision == ts_temp_auto_binding_revision() &&
                   sample.binding_revision == f->auto_binding_revision &&
                   sample.timestamp_ms >= f->auto_input_ms &&
                   cmd->target_pp >= overlay_floor(f) && cmd->target_pp <= overlay_ceiling(f) &&
                   cmd->start_by_ms >= now && cmd->expires_ms > cmd->start_by_ms &&
                   cmd->expires_ms - now <= CONFIG_TS_DRIVERS_FAN_OVERLAY_MAX_MS) {
            ts_fan_overlay_slot_t pending = {.command = *cmd, .accepted_ms = now};
            if (overlay_schedule(f, overlay_deadline(&s->active, &pending))) {
                if (!overlay_live(f) && !s->restore_pending) {
                    f->auto_duty = f->current_duty;
                    f->overlay_last_commit_ms = now;
                }
                overlay_finish(s, &s->pending, "superseded_pending", now);
                s->pending = pending;
                s->command = *cmd;
                s->state = FAN_OVERLAY_PENDING;
                s->reason = NULL;
                s->accepted_ms = now;
                s->applied_ms = s->ended_ms = 0;
                if (!s->restore_pending) {
                    s->restored_ms = 0;
                    overlay_clear_restore_receipt(s);
        }
                ret = ESP_OK;
            }
        }
    }
    fan_unlock(id);
    return ret;
}

esp_err_t ts_fan_target_lease_release(ts_fan_id_t id, const ts_fan_overlay_command_t *cmd)
{
    if ((unsigned)id >= TS_FAN_MAX || !cmd) return ESP_ERR_INVALID_ARG;
    ts_temp_auto_sample_t sample;
    ts_temp_read_auto_binding(&sample);
    if (!fan_lock(id)) return ESP_ERR_INVALID_STATE;
    fan_instance_t *f = &s_fans[id];
    esp_err_t ret = ESP_ERR_INVALID_STATE;
    if (f->initialized && overlay_identity(f, cmd)) {
        ts_fan_overlay_status_t *s = &f->overlay;
        bool advance = cmd->seq > s->command.seq;
        if (cmd->seq >= s->command.seq &&
            (cmd->owner == s->command.owner || (advance && !overlay_live(f)))) {
            ret = overlay_handback_locked(f, "released", advance ? cmd : NULL, false, &sample);
        }
    }
    fan_unlock(id);
    return ret;
}

void ts_fan_tti_on_license_changed(bool licensed)
{
    if (licensed) return;
    ts_temp_auto_sample_t sample;
    ts_temp_read_auto_binding(&sample);
    for (int i = 0; i < TS_FAN_MAX; ++i) {
        if (!fan_lock(i)) continue;
        fan_instance_t *f = &s_fans[i];
        if (f->initialized) {
            overlay_handback_locked(f, "license_revoked", NULL, true, &sample);
        }
        fan_unlock(i);
    }
}

esp_err_t ts_fan_tti_horizon_set(ts_fan_id_t id,
                                 const ts_fan_overlay_command_t *identity,
                                 uint32_t plan_seq, uint8_t plan_age_s,
                                 const ts_tti_horizon_pt_t *pts, uint8_t count)
{
    if ((unsigned)id >= TS_FAN_MAX || !identity || !pts ||
        plan_seq == 0 || plan_age_s > 15 ||
        count < 2 || count > TS_TTI_HORIZON_MAX_POINTS) {
        return ESP_ERR_INVALID_ARG;
    }
    uint16_t prev_dt = 0;
    for (uint8_t i = 0; i < count; ++i) {
        if (pts[i].dt_s == 0 || pts[i].dt_s > 180 || pts[i].dt_s <= prev_dt ||
            pts[i].temp_deci_c < -400 || pts[i].temp_deci_c > 1500 ||
            pts[i].duty_pct > 100) {
            return ESP_ERR_INVALID_ARG;
        }
        prev_dt = pts[i].dt_s;
    }

    int64_t now_us = esp_timer_get_time();
    int64_t now_ms = now_us / 1000;
    esp_err_t ret = ESP_ERR_INVALID_STATE;

    portENTER_CRITICAL(&s_horizon_mux[id]);
    const tti_active_pub_t *pub = &s_horizon_active[id];
    if (pub->active && now_ms < pub->expires_ms &&
        identity->boot[0] == pub->boot[0] &&
        identity->boot[1] == pub->boot[1] &&
        identity->config == pub->config &&
        identity->owner == pub->owner &&
        identity->seq == pub->seq) {
        ts_tti_horizon_slot_t *slot = &s_horizon_slots[id];
        if (slot->valid && slot->active_gen == pub->active_gen && plan_seq <= slot->plan_seq) {
            /* Duplicate or older plan_seq for same active lease: no-op, never refresh rx_us */
            ret = ESP_OK;
        } else {
            slot->rx_us = now_us;
            slot->active_gen = pub->active_gen;
            slot->plan_seq = plan_seq;
            slot->plan_age_s = plan_age_s;
            slot->count = count;
            slot->valid = true;
            slot->reserved = 0;
            memcpy(slot->pts, pts, count * sizeof(ts_tti_horizon_pt_t));
            ret = ESP_OK;
        }
    }
    portEXIT_CRITICAL(&s_horizon_mux[id]);
    return ret;
}
