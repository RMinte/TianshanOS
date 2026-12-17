#!/usr/bin/env python3
"""Exercise source-extracted production control; no video frame becomes an input sample."""
import argparse
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--source', type=Path, default=ROOT / 'components/ts_drivers/src/ts_fan.c')
parser.add_argument('--csv', type=Path, required=True)
args = parser.parse_args()
source = args.source.read_text()


def function(name):
    match = re.search(r'^(?:static )?(?:float|void|bool|uint8_t|uint16_t|esp_err_t) '
                      + name + r'\([^;]*?\)\n\{', source, re.M)
    assert match, name
    return source[match.start():source.index('\n}', match.start()) + 2]


with tempfile.TemporaryDirectory(prefix='ts-fan-decay-') as tmp:
    out = Path(tmp)
    slew_impl = 'FAN_PWM_RESOLUTION_BITS' in source
    start = source.index('#define FAN_PWM_RESOLUTION_BITS' if slew_impl else '#define FAN_AUTO_GUARD_TEMP ')
    end = source.index('/*===========================================================================*/', source.index('typedef struct {'))
    (out / 'fan_types.inc').write_text(source[start:end])
    names = ['calc_duty_from_curve', 'clamp_float', 'apply_duty_limits',
             'is_temp_data_basic_valid', 'is_auto_temp_data_usable',
             'fan_enforce_safety_duty', 'clear_auto_learning_window',
             'reset_adaptive_auto_state', 'get_adaptive_temperatures',
             'record_auto_temp_sample', 'calculate_auto_slope', 'apply_auto_rate_limit',
             'update_response_learning', 'update_all_mode_safety_locked', 'apply_adaptive_auto', 'apply_auto_immediate',
             'apply_curve_with_hysteresis', 'update_pwm', 'fan_update_callback',
             'ts_fan_set_mode_ex', 'ts_fan_set_mode', 'ts_fan_get_status', 'ts_fan_get_status_with_horizon']
    bound_auto = 'ts_temp_read_auto_binding(' in source
    if bound_auto:
        names = [n for n in names if n not in ('is_auto_temp_data_usable', 'get_adaptive_temperatures')]
    if 'static bool fan_lock(' in source:
        names[:0] = ['fan_lock', 'fan_unlock']
    if 'static void update_guard_observation(' in source:
        names.insert(names.index('record_auto_temp_sample'), 'update_guard_observation')
    if 'static void fan_observe_temp_locked(' in source:
        names.insert(names.index('record_auto_temp_sample'), 'fan_observe_temp_locked')
    if 'static bool fan_sample_temp_pauses_descent_locked(' in source:
        names.insert(names.index('record_auto_temp_sample'), 'fan_sample_temp_pauses_descent_locked')
    if slew_impl:
        names[names.index('reset_adaptive_auto_state'):names.index('reset_adaptive_auto_state')] = [
            'fan_duty_to_raw', 'fan_raw_to_duty', 'fan_raw_to_percent', 'cancel_pwm_ramp', 'record_pwm_write', 'write_pwm_raw', 'set_pwm_ramp', 'step_pwm_ramp', 'apply_native_pwm']
        names.insert(names.index('apply_adaptive_auto'), 'note_native_auto_write')
        ramp_helpers = ['fan_pwm_ramp_callback']
        if 'static bool pwm_ramp_sample_allows_step(' in source:
            ramp_helpers.insert(0, 'pwm_ramp_sample_allows_step')
        names[names.index('fan_update_callback'):names.index('fan_update_callback')] = ramp_helpers
    core = '\n\n'.join(function(name) for name in names)
    anchor = 'static void record_auto_temp_sample('
    core = core.replace(anchor, '#include "ts_fan_overlay.inc"\n\n' + anchor, 1)
    # Observe the demand BEFORE the production permission and slew rules.
    needle = '    bool allow_down = (guard_temp <= FAN_AUTO_GUARD_RELEASE_TEMP)'
    assert core.count(needle) == 1
    core = core.replace(needle, '    observed_demand = target;\n' + needle)
    (out / 'fan_core.inc').write_text(core)
    exe = out / 'decay'
    subprocess.run(['cc', '-std=c11', '-pthread', '-g', '-Wall', '-Wextra',
                    '-Wno-unused-function', '-Wno-unused-parameter',
                    '-fsanitize=address,undefined', '-DBOUND_AUTO=' + str(int(bound_auto)), '-DSLEW_IMPL=' + str(int(slew_impl)), '-I' + str(ROOT / 'tests/fan_monitor/stubs'),
                    '-I' + str(ROOT / 'components/ts_drivers/include'), '-I' + str(ROOT / 'components/ts_drivers/src'), '-I' + tmp,
                    str(ROOT / 'tests/fan_decay/test_decay.c'), '-lm', '-o', str(exe)], check=True)
    args.csv.parent.mkdir(parents=True, exist_ok=True)
    with args.csv.open('w') as output:
        subprocess.run([str(exe)], stdout=output, check=True)
    print('PASS production controller invariants; trace:', args.csv)
