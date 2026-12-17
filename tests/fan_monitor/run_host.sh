#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
build=$(mktemp -d /tmp/ts-fan-monitor.XXXXXX)
trap 'rm -rf "$build"' EXIT
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Library/Developer/CommandLineTools}"

# Exercise the real timer, controller, temperature cache and status getters;
# only hardware, clock, variable input and synchronization are host stubs.
python3 - "$build" <<'PY'
from pathlib import Path
import re
import sys

out = Path(sys.argv[1])
fan = Path('components/ts_drivers/src/ts_fan.c').read_text()
temp = Path('components/ts_drivers/src/ts_temp_source.c').read_text()

def structs(source):
    start = source.index('typedef struct {')
    return source[start:source.index('/*===========================================================================*/', start)]

def functions(source, names):
    parts = []
    for name in names:
        match = re.search(r'^(?:static )?(?:int64_t|float|void|bool|int16_t|uint8_t|uint16_t|uint32_t|esp_err_t|ts_fan_tti_state_t) '
                          + name + r'\([^;]*?\)\n\{', source, re.M)
        assert match, name
        parts.append(source[match.start():source.index('\n}', match.start()) + 2])
    return '\n\n'.join(parts)

start = fan.index('#define FAN_PWM_RESOLUTION_BITS')
out.joinpath('fan_types.inc').write_text(
    fan[start:fan.index('/*===========================================================================*/', start)] + structs(fan))
out.joinpath('temp_types.inc').write_text(structs(temp))
out.joinpath('temp_core.inc').write_text(functions(temp, [
    'get_current_ms', 'advance_auto_binding_revision', 'sanitize_bound_weight', 'has_positive_bound_weight',
    'is_cached_variable_fresh_locked', 'store_variable_snapshot',
    'read_fresh_variable_float', 'read_variable_temp_snapshot', 'is_provider_valid',
    'evaluate_active_source_with_lock_mode', 'evaluate_active_source', 'sync_bound_variable_compat',
    'sync_watch_vars_unlocked',
    'ts_temp_bind_variables', 'ts_temp_unbind_variable', 'is_cached_active_source_valid_locked',
    'fill_invalid_temp_data', 'fill_effective_data_locked', 'ts_temp_get_effective_impl',
    'ts_temp_get_effective_nonblocking', 'ts_temp_get_status',
    'ts_temp_auto_binding_revision', 'ts_temp_auto_binding_begin_commit',
    'ts_temp_auto_binding_end_commit', 'ts_temp_read_auto_binding']))
pre_overlay = functions(fan, [
    'fan_lock', 'fan_unlock', 'calc_duty_from_curve', 'clamp_float', 'apply_duty_limits', 'is_temp_data_basic_valid',
    'fan_enforce_safety_duty', 'fan_duty_to_raw', 'fan_raw_to_duty', 'fan_raw_to_percent', 'cancel_pwm_ramp',
    'record_pwm_write', 'write_pwm_raw', 'set_pwm_ramp', 'step_pwm_ramp', 'apply_native_pwm',
    'clear_auto_learning_window', 'reset_adaptive_auto_state',
    'update_guard_observation', 'fan_observe_temp_locked'])
post_overlay = functions(fan, [
    'record_auto_temp_sample', 'calculate_auto_slope', 'apply_auto_rate_limit',
    'update_response_learning', 'note_native_auto_write',
    'update_all_mode_safety_locked', 'apply_adaptive_auto', 'apply_curve_with_hysteresis',
    'update_pwm', 'fan_pwm_ramp_callback', 'fan_update_callback',
    'ts_fan_get_status', 'ts_fan_get_status_with_horizon'])
fan_core = pre_overlay + '\n\n#include "ts_fan_overlay.inc"\n\n' + post_overlay
needle = '    uint32_t binding_revision = ts_temp_auto_binding_revision();\n    if (ramp_only &&'
assert fan_core.count(needle) == 1
out.joinpath('fan_core.inc').write_text(fan_core.replace(
    needle, '    uint32_t binding_revision = ts_temp_auto_binding_revision();\n    test_after_auto_binding_read();\n    if (ramp_only &&'))
PY

for period_ms in 1000 60000; do
    cc -std=c11 -pthread -g -Wall -Wextra -Wno-unused-parameter -Wno-unused-function \
        -fsanitize=address,undefined -DCONFIG_TS_DRIVERS_FAN_TEMP_UPDATE_MS="$period_ms" \
        -Itests/fan_monitor/stubs -Icomponents/ts_drivers/include -Icomponents/ts_drivers/src -I"$build" \
        tests/fan_monitor/test_monitor.c -lm -o "$build/monitor"
    "$build/monitor"
done
