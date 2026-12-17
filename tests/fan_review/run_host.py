#!/usr/bin/env python3
import argparse
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
p = argparse.ArgumentParser()
p.add_argument('--source', type=Path, default=ROOT / 'components/ts_drivers/src/ts_fan.c')
p.add_argument('--console', type=Path, default=ROOT / 'components/ts_console/commands/ts_cmd_fan.c')
p.add_argument('--device-api', type=Path, default=ROOT / 'components/ts_api/src/ts_api_device.c')
p.add_argument('--api', type=Path, default=ROOT / 'components/ts_api/src/ts_api_fan.c')
p.add_argument('--output', type=Path, required=True)
p.add_argument('--cjson-dir', type=Path)
p.add_argument('--period-ms', type=int, default=1000)
p.add_argument('--cadence-only', action='store_true')
p.add_argument('--check', action='store_true')
args = p.parse_args()
source, api = args.source.read_text(), args.api.read_text()
device_api = args.device_api.read_text()


def function(text, name):
    m = re.search(r'^(?:static )?[\w *]+\b' + name + r'\([^;]*?\)\n\{', text, re.M)
    assert m, name
    return text[m.start():text.index('\n}', m.start()) + 2]


with tempfile.TemporaryDirectory(prefix='fan-review-') as tmp:
    out = Path(tmp)
    slew_impl = 'FAN_PWM_RESOLUTION_BITS' in source
    start = source.index('#define FAN_PWM_RESOLUTION_BITS' if slew_impl else '#define FAN_AUTO_GUARD_TEMP ')
    end = source.index('/*===========================================================================*/', source.index('typedef struct {'))
    nvs_end = source.index('} fan_nvs_config_t;') + len('} fan_nvs_config_t;')
    nvs_start = source.rfind('typedef struct {', 0, nvs_end)
    (out / 'fan_types.inc').write_text(source[start:end] + source[nvs_start:nvs_end])
    names = ['calc_duty_from_curve', 'clamp_float', 'apply_duty_limits',
             'is_temp_data_basic_valid', 'is_auto_temp_data_usable',
             'fan_enforce_safety_duty', 'clear_auto_learning_window', 'reset_adaptive_auto_state',
             'get_adaptive_temperatures', 'record_auto_temp_sample', 'calculate_auto_slope',
             'apply_auto_rate_limit', 'update_response_learning', 'update_all_mode_safety_locked', 'apply_adaptive_auto',
             'apply_auto_immediate', 'apply_curve_with_hysteresis', 'update_pwm',
             'overlay_deadline_callback', 'fan_update_callback', 'ts_fan_init', 'ts_fan_deinit', 'ts_fan_configure',
             'ts_fan_set_mode_ex', 'ts_fan_set_mode', 'ts_fan_set_power_forced_off',
             'ts_fan_set_duty', 'ts_fan_update_params', 'ts_fan_has_unsaved_config',
             'ts_fan_has_unsaved_module',
             'ts_fan_get_config_gen', 'ts_fan_clear_module_dirty_if_gen',
             'ts_fan_enable', 'ts_fan_get_status',
             'ts_fan_get_status_with_horizon', 'ts_fan_emergency_full',
             'fan_snapshot_locked', 'write_fan_snapshot', 'persist_fan_snapshot',
             'ts_fan_save_config', 'ts_fan_save_full_config', 'ts_fan_load_config',
             'ts_fan_get_config', 'ts_fan_set_temperature', 'temp_event_handler', 'ts_fan_set_limits', 'install_curve_locked', 'ts_fan_set_curve', 'ts_fan_set_hysteresis', 'ts_fan_import_config']
    bound_auto = 'ts_temp_read_auto_binding(' in source
    if bound_auto:
        names = [n for n in names if n not in ('is_auto_temp_data_usable', 'get_adaptive_temperatures')]
    if 'static bool fan_lock(' in source:
        names[:0] = ['fan_lock', 'fan_unlock']
    if 'static bool fan_save_lock(' in source:
        names[2:2] = ['fan_save_lock', 'fan_save_unlock']
    if 'static void update_guard_observation(' in source:
        names.insert(names.index('record_auto_temp_sample'), 'update_guard_observation')
    if 'static void fan_observe_temp_locked(' in source:
        names.insert(names.index('record_auto_temp_sample'), 'fan_observe_temp_locked')
    if 'static bool fan_sample_temp_pauses_descent_locked(' in source:
        names.insert(names.index('record_auto_temp_sample'), 'fan_sample_temp_pauses_descent_locked')
    if slew_impl:
        names[names.index('clear_auto_learning_window'):names.index('clear_auto_learning_window')] = [
            'fan_duty_to_raw', 'fan_raw_to_duty', 'fan_raw_to_percent', 'cancel_pwm_ramp', 'record_pwm_write', 'write_pwm_raw', 'set_pwm_ramp', 'step_pwm_ramp', 'apply_native_pwm']
        names.insert(names.index('apply_adaptive_auto'), 'note_native_auto_write')
        ramp_helpers = ['fan_pwm_ramp_callback']
        if 'static bool pwm_ramp_sample_allows_step(' in source:
            ramp_helpers.insert(0, 'pwm_ramp_sample_allows_step')
        names[names.index('fan_update_callback'):names.index('fan_update_callback')] = ramp_helpers
    fan_core = '\n\n'.join(function(source, n) for n in names)
    anchor = 'static void record_auto_temp_sample('
    fan_core = fan_core.replace(anchor, '#include "ts_fan_overlay.inc"\n\n' + anchor, 1)
    (out / 'fan_core.inc').write_text(fan_core)
    api_names = ['mode_to_string', 'auto_state_to_string', 'tti_state_to_string', 'parse_mode_string',
                 'status_to_json_with_horizon', 'status_to_json', 'api_fan_set', 'api_fan_mode',
                 'fan_integer', 'fan_hysteresis_valid', 'parse_fan_curve', 'api_fan_limits',
                 'api_fan_curve', 'api_fan_import_config', 'api_fan_save']
    (out / 'api_core.inc').write_text('\n\n'.join(function(api, n) for n in api_names))
    (out / 'device_core.inc').write_text('\n\n'.join(function(device_api, n) for n in ['fan_mode_to_str', 'fan_auto_state_to_str', 'api_device_fan_status']))
    console = args.console.read_text()
    (out / 'console_core.inc').write_text('\n\n'.join(function(console, n) for n in ['mode_to_str', 'do_fan_status']))
    cjson = ROOT / 'managed_components/espressif__cjson'
    if not (cjson / 'cJSON.c').exists():
        cjson = Path('/Users/massif/esp/v5.5.2/esp-idf/components/json/cJSON')
    if args.cjson_dir: cjson = args.cjson_dir
    exe = out / 'review'
    command = ['cc', '-std=c11', '-pthread', '-g', '-Wall', '-Wextra', '-Wno-unused-function', '-Wno-unused-parameter', '-Wno-deprecated-declarations',
               '-fsanitize=address,undefined', '-DBOUND_AUTO=' + str(int(bound_auto)), '-DSLEW_IMPL=' + str(int(slew_impl)), '-DCONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS=' + str(args.period_ms), '-DREPAIRED=' + str(int('guard_last_observation_ms' in source)),
               '-I' + str(ROOT / 'tests/fan_monitor/stubs'), '-I' + str(ROOT / 'components/ts_drivers/include'),
               '-I' + str(ROOT / 'components/ts_drivers/src'),
               '-I' + str(cjson), '-I' + tmp, str(ROOT / 'tests/fan_review/test_review.c'), str(cjson / 'cJSON.c'),
               '-lm', '-o', str(exe)]
    subprocess.run(command, check=True)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open('w') as result:
        subprocess.run([str(exe), 'cadence' if args.cadence_only else 'check' if args.check else 'probe'], stdout=result, check=True, timeout=30)
    print('PASS execution' + (' and repaired assertions' if args.check or args.cadence_only else ' (probe, not acceptance)') + ': ' + str(args.output))
