/* Included by ts_api_fan.c. Implements pruned BN2 target_lease + Channel 2 horizon API. */
static bool overlay_number(const cJSON *obj, const char *key, double max, int64_t *out)
{
    const cJSON *x = cJSON_GetObjectItemCaseSensitive(obj, key);
    if (!cJSON_IsNumber(x) || !isfinite(x->valuedouble) || x->valuedouble < 0 ||
        x->valuedouble > max || floor(x->valuedouble) != x->valuedouble) return false;
    *out = (int64_t)x->valuedouble;
    return true;
}

static void overlay_add_slot(cJSON *data, const char *name,
                             const ts_fan_overlay_slot_t *slot)
{
    if (!slot->command.seq) {
        cJSON_AddNullToObject(data, name);
        return;
    }
    cJSON *obj = cJSON_AddObjectToObject(data, name);
    cJSON_AddNumberToObject(obj, "owner", slot->command.owner);
    cJSON_AddNumberToObject(obj, "seq", slot->command.seq);
    cJSON_AddNumberToObject(obj, "target_pp", slot->command.target_pp);
    cJSON_AddNumberToObject(obj, "start_by_ms", slot->command.start_by_ms);
    cJSON_AddNumberToObject(obj, "expires_ms", slot->command.expires_ms);
    cJSON_AddNumberToObject(obj, "accepted_ms", slot->accepted_ms);
    cJSON_AddNumberToObject(obj, "applied_ms", slot->applied_ms);
    cJSON_AddNumberToObject(obj, "first_pwm_change_ms", slot->first_pwm_change_ms);
    cJSON_AddNumberToObject(obj, "target_reached_ms", slot->target_reached_ms);
    cJSON_AddNumberToObject(obj, "ended_ms", slot->ended_ms);
    if (slot->reason) cJSON_AddStringToObject(obj, "reason", slot->reason);
    else cJSON_AddNullToObject(obj, "reason");
}

static void overlay_add_auto_compat(cJSON *data, const ts_fan_auto_compat_t *a)
{
    cJSON *obj = cJSON_AddObjectToObject(data, "auto_learning");
    if (!obj) return;
    cJSON_AddBoolToObject(obj, "external_output_owned", a->external_output_owned);
    cJSON_AddNumberToObject(obj, "report_ms", (double)a->report_ms);
    cJSON_AddNumberToObject(obj, "auto_state", a->auto_state);
    cJSON_AddNumberToObject(obj, "control_temp_decic", a->control_temp_decic);
    cJSON_AddNumberToObject(obj, "guard_temp_decic", a->guard_temp_decic);
    cJSON_AddNumberToObject(obj, "predicted_temp_decic", a->predicted_temp_decic);
    cJSON_AddNumberToObject(obj, "binding_revision", a->binding_revision);
}

static esp_err_t overlay_snapshot_result(int64_t id, const ts_fan_overlay_status_t *snapshot,
                                         ts_api_result_t *result)
{
    const char *states[] = {"idle", "pending", "active", "ended"};
    const char *restore_outcomes[] = {
        [FAN_RESTORE_NONE] = "none",
        [FAN_RESTORE_IN_PROGRESS] = "in_progress",
        [FAN_RESTORE_TARGET_REACHED] = "target_reached",
        [FAN_RESTORE_HELD_BY_AUTO] = "held_by_auto",
        [FAN_RESTORE_OVERRIDDEN] = "overridden",
    };
    cJSON *data = cJSON_CreateObject();
    char boot[17];
    snprintf(boot, sizeof(boot), "%08lx%08lx", (unsigned long)snapshot->boot[0], (unsigned long)snapshot->boot[1]);
    cJSON_AddStringToObject(data, "boot", boot);
    cJSON_AddNumberToObject(data, "config", snapshot->current_config);
    cJSON_AddNumberToObject(data, "id", (double)id);
    cJSON_AddNumberToObject(data, "now_ms", (double)snapshot->now_ms);
    if (snapshot->last_control_tick_ms > 0)
        cJSON_AddNumberToObject(data, "last_control_tick_ms", (double)snapshot->last_control_tick_ms);
    else
        cJSON_AddNullToObject(data, "last_control_tick_ms");
    cJSON_AddNumberToObject(data, "control_interval_ms", snapshot->control_interval_ms);
    overlay_add_slot(data, "active", &snapshot->active);
    overlay_add_slot(data, "pending", &snapshot->pending);
    overlay_add_slot(data, "last_terminal", &snapshot->last_terminal);
    cJSON_AddBoolToObject(data, "enabled", snapshot->enabled);
    cJSON_AddNumberToObject(data, "max_ms", snapshot->max_ms);
    cJSON_AddNumberToObject(data, "min_target_pp", snapshot->min_target_pp);
    cJSON_AddNumberToObject(data, "max_target_pp", snapshot->max_target_pp);
    cJSON_AddNumberToObject(data, "max_slew_pp_s", snapshot->max_slew_pp_s);
    cJSON_AddStringToObject(data, "slew_profile", snapshot->asymmetric_slew ?
                            "asymmetric_v2" : "legacy_symmetric");
    cJSON_AddBoolToObject(data, "microstep_ready", snapshot->microstep_ready);
    cJSON_AddNumberToObject(data, "microstep_ms", snapshot->microstep_ms);
    cJSON_AddNumberToObject(data, "pwm_resolution_bits", snapshot->pwm_resolution_bits);
    cJSON_AddNumberToObject(data, "lease_up_pp_s", snapshot->lease_up_pp_s);
    cJSON_AddNumberToObject(data, "lease_down_pp_s", snapshot->lease_down_pp_s);
    cJSON_AddNumberToObject(data, "native_up_pp_s", snapshot->native_up_pp_s);
    if (snapshot->asymmetric_slew)
        cJSON_AddNumberToObject(data, "native_down_pp_s", snapshot->native_down_pp_s);
    else
        cJSON_AddNullToObject(data, "native_down_pp_s");
    cJSON_AddNumberToObject(data, "return_up_pp_s", snapshot->native_up_pp_s);
    cJSON_AddNumberToObject(data, "return_down_pp_s", snapshot->lease_down_pp_s);
    cJSON_AddNumberToObject(data, "native_guard_tj_decic", snapshot->native_guard_tj_decic);
    cJSON_AddNumberToObject(data, "native_guard_release_tj_decic", snapshot->native_guard_release_tj_decic);
    cJSON_AddNumberToObject(data, "native_guard_release_hold_ms", snapshot->native_guard_release_hold_ms);
    cJSON_AddNumberToObject(data, "temperature_stale_ms", snapshot->temperature_stale_ms);
    cJSON_AddNumberToObject(data, "stale_fallback_pp", snapshot->stale_fallback_pp);
    cJSON_AddNumberToObject(data, "max_tj_decic", snapshot->max_tj_decic);
    cJSON_AddStringToObject(data, "state", states[snapshot->state]);
    cJSON_AddNumberToObject(data, "owner", snapshot->command.owner);
    cJSON_AddNumberToObject(data, "seq", snapshot->command.seq);
    cJSON_AddNumberToObject(data, "accepted_ms", (double)snapshot->accepted_ms);
    cJSON_AddNumberToObject(data, "start_by_ms", (double)snapshot->command.start_by_ms);
    cJSON_AddNumberToObject(data, "expires_ms", (double)snapshot->command.expires_ms);
    if (snapshot->command.expires_ms > 0) cJSON_AddNumberToObject(data, "target_pp", snapshot->command.target_pp);
    else cJSON_AddNullToObject(data, "target_pp");
    cJSON_AddNumberToObject(data, "applied_ms", (double)snapshot->applied_ms);
    cJSON_AddNumberToObject(data, "ended_ms", (double)snapshot->ended_ms);
    cJSON_AddNumberToObject(data, "restored_ms", (double)snapshot->restored_ms);
    cJSON_AddNumberToObject(data, "restore_applied_ms", (double)snapshot->restore_applied_ms);
    cJSON_AddStringToObject(data, "restore_outcome", restore_outcomes[snapshot->restore_outcome]);
    if (snapshot->restore_outcome == FAN_RESTORE_NONE ||
        snapshot->restore_outcome == FAN_RESTORE_OVERRIDDEN)
        cJSON_AddNullToObject(data, "restore_target_pp");
    else
        cJSON_AddNumberToObject(data, "restore_target_pp", snapshot->restore_target_pp);
    if (snapshot->restore_outcome == FAN_RESTORE_TARGET_REACHED)
        cJSON_AddNumberToObject(data, "restore_target_reached_ms", (double)snapshot->restored_ms);
    else
        cJSON_AddNullToObject(data, "restore_target_reached_ms");
    cJSON_AddBoolToObject(data, "ramp_active", snapshot->ramp_active);
    if (snapshot->applied_valid)
        cJSON_AddNumberToObject(data, "applied_pp_precise", snapshot->applied_pp_precise);
    else
        cJSON_AddNullToObject(data, "applied_pp_precise");
    cJSON_AddBoolToObject(data, "restore_pending", snapshot->restore_pending);
    cJSON_AddBoolToObject(data, "guard_active", snapshot->guard_active);
    cJSON_AddBoolToObject(data, "predicted_guard", snapshot->predicted_guard);
    cJSON_AddBoolToObject(data, "ordinary_auto_return", snapshot->ordinary_auto_return);
    cJSON_AddBoolToObject(data, "fault", snapshot->fault);
    cJSON_AddBoolToObject(data, "temp_stale", snapshot->temp_stale);
    cJSON_AddBoolToObject(data, "power_protection_active", snapshot->power_protection_active);
    if (snapshot->reason) cJSON_AddStringToObject(data, "reason", snapshot->reason);
    else cJSON_AddNullToObject(data, "reason");
    cJSON_AddNumberToObject(data, "auto_pp", snapshot->auto_pp);
    cJSON_AddBoolToObject(data, "applied_valid", snapshot->applied_valid);
    if (snapshot->applied_valid) cJSON_AddNumberToObject(data, "applied_pp", snapshot->applied_pp);
    else cJSON_AddNullToObject(data, "applied_pp");
    /* Purely additive TTI status booleans */
    cJSON_AddBoolToObject(data, "ui_watching", snapshot->ui_watching);
    cJSON_AddBoolToObject(data, "tti_licensed", snapshot->tti_licensed);
    cJSON_AddBoolToObject(data, "tti_enabled", snapshot->tti_enabled);
    overlay_add_auto_compat(data, &snapshot->auto_learning);
    ts_api_result_ok(result, data);
    return ESP_OK;
}

static esp_err_t overlay_result(int64_t id, ts_api_result_t *result)
{
    ts_fan_overlay_status_t snapshot;
    esp_err_t ret = ts_fan_target_lease_status(id, &snapshot);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_HARDWARE, "target_lease_status_unavailable");
        return ret;
    }
    return overlay_snapshot_result(id, &snapshot, result);
}

static bool overlay_boot_token(const cJSON *params, ts_fan_overlay_command_t *cmd)
{
    const cJSON *field = cJSON_GetObjectItemCaseSensitive(params, "boot");
    if (!cJSON_IsString(field) || strlen(field->valuestring) != 16) return false;
    cmd->boot[0] = 0;
    cmd->boot[1] = 0;
    for (unsigned i = 0; i < 16; i++) {
        char c = field->valuestring[i];
        if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
        cmd->boot[i / 8] = cmd->boot[i / 8] * 16 + (c <= '9' ? c - '0' : c - 'a' + 10);
    }
    return true;
}

static esp_err_t api_target_lease_status(const cJSON *params, ts_api_result_t *result)
{
    int64_t id;
    if (overlay_number(params, "id", TS_FAN_MAX - 1, &id)) {
        ts_fan_tti_note_host_activity();
        return overlay_result(id, result);
    }
    ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_target_lease_id");
    return ESP_ERR_INVALID_ARG;
}

static esp_err_t overlay_write(const cJSON *params, ts_api_result_t *result, bool set_target)
{
    int64_t id, config, owner, seq, start_by, expires, target;
    ts_fan_overlay_command_t cmd = {0};
    if (!overlay_number(params, "id", TS_FAN_MAX - 1, &id) || !overlay_boot_token(params, &cmd) ||
        !overlay_number(params, "config", UINT32_MAX, &config) ||
        !overlay_number(params, "owner", UINT32_MAX, &owner) || !overlay_number(params, "seq", UINT32_MAX, &seq) ||
        (set_target && (!overlay_number(params, "start_by_ms", 9007199254740991., &start_by) ||
                 !overlay_number(params, "expires_ms", 9007199254740991., &expires) ||
                 !overlay_number(params, "target_pp", 100, &target)))) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_target_lease_fields");
        return ESP_ERR_INVALID_ARG;
    }
    ts_fan_tti_note_host_activity();
    cmd.config = (uint32_t)config;
    cmd.owner = (uint32_t)owner;
    cmd.seq = (uint32_t)seq;
    if (set_target) {
        cmd.start_by_ms = start_by;
        cmd.expires_ms = expires;
        cmd.target_pp = (uint8_t)target;
    }
    esp_err_t ret = set_target ? ts_fan_target_lease_set(id, &cmd) : ts_fan_target_lease_release(id, &cmd);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "target_lease_request_rejected");
        return ret;
    }
    return overlay_result(id, result);
}

static esp_err_t api_target_lease_set(const cJSON *params, ts_api_result_t *result)
{
    return overlay_write(params, result, true);
}

static esp_err_t api_target_lease_release(const cJSON *params, ts_api_result_t *result)
{
    return overlay_write(params, result, false);
}

/* Channel 2 low-priority display trajectory frame (strictly decoupled from control) */
static esp_err_t api_tti_horizon_set(const cJSON *params, ts_api_result_t *result)
{
    int64_t id, config, owner, seq, plan_seq, plan_age_s;
    ts_fan_overlay_command_t identity = {0};
    if (!overlay_number(params, "id", TS_FAN_MAX - 1, &id) ||
        !overlay_boot_token(params, &identity) ||
        !overlay_number(params, "config", UINT32_MAX, &config) ||
        !overlay_number(params, "owner", UINT32_MAX, &owner) || owner == 0 ||
        !overlay_number(params, "seq", UINT32_MAX, &seq) || seq == 0 ||
        !overlay_number(params, "plan_seq", UINT32_MAX, &plan_seq) || plan_seq == 0 ||
        !overlay_number(params, "plan_age_s", 15, &plan_age_s)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_tti_horizon_fields");
        return ESP_ERR_INVALID_ARG;
    }
    const cJSON *pts_arr = cJSON_GetObjectItemCaseSensitive(params, "points");
    if (!cJSON_IsArray(pts_arr)) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_tti_horizon_points");
        return ESP_ERR_INVALID_ARG;
    }
    int count = cJSON_GetArraySize(pts_arr);
    if (count < 2 || count > TS_TTI_HORIZON_MAX_POINTS) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_tti_horizon_count");
        return ESP_ERR_INVALID_ARG;
    }

    ts_tti_horizon_pt_t pts[TS_TTI_HORIZON_MAX_POINTS];
    uint16_t prev_dt = 0;
    for (int i = 0; i < count; ++i) {
        const cJSON *row = cJSON_GetArrayItem(pts_arr, i);
        if (!cJSON_IsArray(row) || cJSON_GetArraySize(row) != 3) {
            ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_tti_horizon_tuple");
            return ESP_ERR_INVALID_ARG;
        }
        const cJSON *dt_item = cJSON_GetArrayItem(row, 0);
        const cJSON *temp_item = cJSON_GetArrayItem(row, 1);
        const cJSON *duty_item = cJSON_GetArrayItem(row, 2);
        if (!cJSON_IsNumber(dt_item) || !cJSON_IsNumber(temp_item) || !cJSON_IsNumber(duty_item)) {
            ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_tti_horizon_tuple");
            return ESP_ERR_INVALID_ARG;
        }
        double dt = dt_item->valuedouble;
        double temp = temp_item->valuedouble;
        double duty = duty_item->valuedouble;
        if (!isfinite(dt) || dt < 1.0 || dt > 180.0 || floor(dt) != dt || (uint16_t)dt <= prev_dt ||
            !isfinite(temp) || temp < -40.0 || temp > 150.0 ||
            !isfinite(duty) || duty < 0.0 || duty > 100.0 || floor(duty) != duty) {
            ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "invalid_tti_horizon_range");
            return ESP_ERR_INVALID_ARG;
        }
        pts[i].dt_s = (uint16_t)dt;
        pts[i].temp_deci_c = (int16_t)llround(temp * 10.0);
        pts[i].duty_pct = (uint8_t)duty;
        prev_dt = pts[i].dt_s;
    }

    identity.config = (uint32_t)config;
    identity.owner = (uint32_t)owner;
    identity.seq = (uint32_t)seq;

    esp_err_t ret = ts_fan_tti_horizon_set((ts_fan_id_t)id, &identity,
                                           (uint32_t)plan_seq, (uint8_t)plan_age_s,
                                           pts, (uint8_t)count);
    if (ret != ESP_OK) {
        ts_api_result_error(result, TS_API_ERR_INVALID_ARG, "tti_horizon_rejected");
        return ret;
    }
    cJSON *data = cJSON_CreateObject();
    cJSON_AddNumberToObject(data, "id", (double)id);
    cJSON_AddBoolToObject(data, "accepted", true);
    ts_api_result_ok(result, data);
    return ESP_OK;
}
