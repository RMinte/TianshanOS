#!/usr/bin/env python3
"""Host ASan+UBSan acceptance suite for TianshanOS v3.2 (F1-F11)."""
from pathlib import Path
import argparse
import os
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def function(text, name):
    m = re.search(r'^(?:static )?[\w *]+\b' + name + r'\([^;]*?\)\n\{', text, re.M)
    assert m, f"missing function: {name}"
    return text[m.start():text.index('\n}', m.start()) + 2]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cjson-dir', type=Path)
    parser.add_argument('--period-ms', type=int, default=1000)
    args = parser.parse_args()

    fan_src = (ROOT / 'components/ts_drivers/src/ts_fan.c').read_text()
    temp_src = (ROOT / 'components/ts_drivers/src/ts_temp_source.c').read_text()
    api_src = (ROOT / 'components/ts_api/src/ts_api_fan.c').read_text()

    with tempfile.TemporaryDirectory(prefix='ts-fan-tti-v32-') as tmp:
        out = Path(tmp)

        # Extract fan types
        start = fan_src.index('#define FAN_PWM_RESOLUTION_BITS')
        end = fan_src.index('/*===========================================================================*/',
                            fan_src.index('typedef struct {'))
        nvs_end = fan_src.index('} fan_nvs_config_t;') + len('} fan_nvs_config_t;')
        nvs_start = fan_src.rfind('typedef struct {', 0, nvs_end)
        (out / 'fan_types.inc').write_text(fan_src[start:end] + '\n' + fan_src[nvs_start:nvs_end])

        # Extract fan core + overlay
        pre_names = [
            'fan_lock', 'fan_unlock', 'fan_save_lock', 'fan_save_unlock',
            'calc_duty_from_curve', 'clamp_float', 'apply_duty_limits',
            'is_temp_data_basic_valid', 'fan_enforce_safety_duty', 'fan_duty_to_raw',
            'fan_raw_to_duty', 'fan_raw_to_percent', 'cancel_pwm_ramp', 'record_pwm_write',
            'write_pwm_raw', 'set_pwm_ramp', 'step_pwm_ramp', 'apply_native_pwm',
            'clear_auto_learning_window', 'reset_adaptive_auto_state',
            'update_guard_observation', 'fan_observe_temp_locked',
        ]
        post_names = [
            'record_auto_temp_sample', 'calculate_auto_slope', 'apply_auto_rate_limit',
            'update_response_learning', 'note_native_auto_write',
            'update_all_mode_safety_locked', 'apply_adaptive_auto', 'apply_auto_immediate',
            'apply_curve_with_hysteresis', 'update_pwm', 'overlay_deadline_callback',
            'fan_pwm_ramp_callback', 'fan_update_callback',
            'ts_fan_set_mode_ex', 'ts_fan_set_mode', 'ts_fan_set_power_forced_off',
            'ts_fan_set_duty', 'ts_fan_update_params', 'ts_fan_has_unsaved_config',
            'ts_fan_has_unsaved_module',
            'ts_fan_get_config_gen', 'ts_fan_clear_module_dirty_if_gen',
            'ts_fan_enable', 'ts_fan_get_status',
            'ts_fan_get_status_with_horizon', 'fan_snapshot_locked', 'write_fan_snapshot', 'persist_fan_snapshot',
            'ts_fan_save_config', 'ts_fan_save_full_config',
            'ts_fan_load_config', 'ts_fan_get_config', 'ts_fan_get_default_config', 'ts_fan_set_limits',
            'install_curve_locked', 'ts_fan_set_curve', 'ts_fan_set_hysteresis', 'ts_fan_import_config',
        ]
        fan_core = ('\n\n'.join(function(fan_src, n) for n in pre_names)
                    + '\n\n#include "ts_fan_overlay.inc"\n\n'
                    + '\n\n'.join(function(fan_src, n) for n in post_names))
        (out / 'fan_core.inc').write_text(fan_core)

        # Extract temp_source types + core
        t_start = temp_src.index('typedef struct {')
        t_end = temp_src.index('/*===========================================================================*/', t_start)
        (out / 'temp_types.inc').write_text(temp_src[t_start:t_end])
        temp_names = [
            'get_current_ms', 'advance_auto_binding_revision', 'sanitize_bound_weight',
            'has_positive_bound_weight', 'is_cached_variable_fresh_locked', 'store_variable_snapshot',
            'read_fresh_variable_float', 'read_variable_temp_snapshot', 'is_provider_valid',
            'evaluate_active_source_with_lock_mode', 'evaluate_active_source',
            'sync_bound_variable_compat', 'sync_watch_vars_unlocked',
            'ts_temp_bind_variables', 'ts_temp_unbind_variable', 'is_cached_active_source_valid_locked',
            'fill_invalid_temp_data', 'fill_effective_data_locked', 'ts_temp_get_effective_impl',
            'ts_temp_get_effective_nonblocking', 'ts_temp_get_status',
            'ts_temp_auto_binding_revision', 'ts_temp_auto_binding_begin_commit',
            'ts_temp_auto_binding_end_commit', 'ts_temp_read_auto_binding',
        ]
        (out / 'temp_core.inc').write_text('\n\n'.join(function(temp_src, n) for n in temp_names))

        # Extract API functions (mode + limits + curve + status)
        api_names = ['mode_to_string', 'auto_state_to_string', 'tti_state_to_string',
                     'parse_mode_string', 'status_to_json_with_horizon', 'status_to_json',
                     'api_fan_status', 'api_fan_mode', 'fan_integer', 'fan_hysteresis_valid', 'parse_fan_curve',
                     'api_fan_limits', 'api_fan_curve', 'api_fan_import_config']
        (out / 'api_core.inc').write_text('\n\n'.join(function(api_src, n) for n in api_names))

        # Extract real watch-mirror core from ts_variable.c for F6 multithreaded concurrency test
        var_src = (ROOT / 'components/ts_automation/src/ts_variable.c').read_text()
        w_start = var_src.index('/* Static scalar mirror for bound thermal variables')
        w_end = var_src.index('void ts_variable_registration_begin', w_start)
        watch_public = '\n\n'.join(function(var_src, n) for n in ['ts_variable_watch_set', 'ts_variable_watch_read'])
        (out / 'var_watch_core.inc').write_text(var_src[w_start:w_end] + '\n\n' + watch_public)

        cjson = args.cjson_dir
        if not cjson:
            cjson = ROOT / 'managed_components/espressif__cjson'
            if not (cjson / 'cJSON.c').exists():
                idf_path = os.environ.get('IDF_PATH')
                if idf_path:
                    cjson = Path(idf_path) / 'components/json/cJSON'
                else:
                    cjson = Path('/Users/massif/esp/v5.5.2/esp-idf/components/json/cJSON')

        exe = out / 'test_tti_v32'
        cmd = [
            'cc', '-std=c11', '-pthread', '-g', '-Wall', '-Wextra',
            '-Wno-unused-function', '-Wno-unused-parameter', '-Wno-deprecated-declarations',
            '-fsanitize=address,undefined',
            '-DCONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS=' + str(args.period_ms),
            '-I' + str(ROOT / 'tests/fan_monitor/stubs'),
            '-I' + str(ROOT / 'components/ts_drivers/include'),
            '-I' + str(ROOT / 'components/ts_drivers/src'),
            '-I' + str(cjson),
            '-I' + tmp,
            str(ROOT / 'tests/fan_tti/test_tti_v32.c'),
            str(cjson / 'cJSON.c'),
            '-lm', '-o', str(exe),
        ]
        subprocess.run(cmd, check=True)
        subprocess.run([str(exe)], check=True, timeout=60)


if __name__ == '__main__':
    main()
