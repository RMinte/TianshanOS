# Common response models

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

This page describes common fields returned inside `data` (see [Common calling rules](conventions.md) for HTTP status and `code` handling). Returned fields depend on hardware state, initialization, and role—treat omitted fields as unknown rather than defaulting them to `0` or `false`.

## temperature

| Field | Meaning |
| --- | --- |
| `temperature_c`, `temperature_01c` | Temperature in °C and tenths of °C (same reading) |
| `valid` | Whether the reading is usable (`false` must not trigger alerts or cooling) |
| `source`, `active_source`, `preferred_source` | Reading source, active source, and preferred source |
| `timestamp_ms`, `last_update_ms` | Milliseconds since boot (not Unix time) |
| `stale`, `age_ms` | Staleness flag and age in ms (`null` if never updated) |
| `partial_stale`, `valid_count`, `stale_count` | Partial-failure breakdown for multi-variable bindings |

Inputs may originate from local sensors, compute telemetry, variables, or manual simulations—check `source` and `valid` before acting.

## fan

`fan.status` returns one fan object when `id` is provided, or a summary object containing `fans`, `temperature`, `temp_valid`, and `temp_source` when `id` is omitted.

| Field | Type, unit, and meaning |
| --- | --- |
| `id` | Fan ID |
| `mode` | Control mode: `off`, `manual`, `auto`, or `curve` |
| `duty_valid`, `duty` | Validity flag and known duty % (`null` when unknown) |
| `requested_duty`, `target_duty`, `applied_duty_pp` | Requested, target, and fine-grained applied duty % (`ramp_active` may be `true` while ramping) |
| `rpm` | Measured revolutions per minute |
| `enabled`, `running`, `fault` | Enablement, running state (`null` if unknown), and fault flag |
| `temperature`, `control_temperature`, `guard_temperature`, `predicted_temperature` | Relevant, control, guard, and predicted temperatures (°C) |
| `slope_c_per_min` | Temperature rate of change (°C/min) |
| `auto_state`, `guard_active`, `temp_stale` | Auto-control phase, protection active flag, and stale flag |
| `controller_gain`, `cooling_response` | Internal controller diagnostics |
| `tti_target_duty`, `tti_horizon` | TTI target duty and forecast curve (`null` when inactive; see [Cooling](cooling.md)) |

Config writes report `applied` and `persisted` independently.

## power

`power.status` aggregates input voltage, power chip telemetry, protection, and statistics; use `power.voltage`, `power.chip`, and `power.protection.status` for focused reads.

| Field | Unit and meaning |
| --- | --- |
| `voltage_v`, `current_a`, `power_w` | Voltage (V), current (A), and power (W) |
| `voltage_mv` | Voltage in mV (convert before comparing with V) |
| `valid`, `crc_valid` | Data validity and CRC check (verify both for power-chip readings) |
| `timestamp_ms` | Milliseconds since boot |
| `state`, `countdown_sec` / `countdown_remaining_sec` | Protection stage and countdown in seconds (`protection.countdown_sec` in `power.status`; `countdown_remaining_sec` in `power.protection.status`) |
| `initialized`, `running` | Protection initialization and running flags |

`device.power.status` reports per-rail telemetry (compute monitor `power` may also use mW):

| Field | Unit and meaning |
| --- | --- |
| `rails[].voltage_mv`, `current_ma`, `power_mw` | Per-rail voltage (mV), current (mA), and power (mW) |
| `total_power_mw` | Combined power (mW) |

## config-result

Configuration writes and source switches return a subset of these status flags:

| Field | Meaning |
| --- | --- |
| `active_version` | Current config version (pass this value on the next write) |
| `source` | Active configuration source |
| `loaded`, `configured`, `enabled`, `paused` | Independent lifecycle flags for loaded, configured, enabled, and paused state |
| `saved`, `uncertain` | Persistence status and whether the outcome is uncertain |
| `load_error`, `internal_error` | Active-config or internal-backup errors |
| `sd_available`, `internal_exists`, `internal_valid` | SD availability and internal backup presence/validity |
| `comparison_known`, `backup_matches` | Whether comparison succeeded and copies match (unknown is not a match) |
| `awaiting_sd_choice` | Awaiting explicit selection of SD vs. internal config |
| `internal_saved_at` | Internal backup save timestamp |
| `collection`, `id`, `dependency`, `impact` | Target collection/object, dependency location, and delete/replace impact |

## variable

`automation.variables.get` returns `name` and `value`; fetch full metadata via `automation.variables.list` using `include_value` and `include_meta` (an omitted `value` field differs from a `null` value):

| Field | Meaning |
| --- | --- |
| `name`, `type` / `value_type`, `value` | Variable name, data type, and current value |
| `source_id`, `persistent`, `readonly`, `flags` | Source ID, persistence, read-only status, and flags |
| `last_change_ms`, `last_update_ms`, `age_ms`, `stale` | Change/update timestamps, age, and staleness |

## color

RGB channels use `0`–`255`. Direct color parameters accept a supported color string, an `{"r", "g", "b"}` object, or a decimal integer matching `0xRRGGBB`. `led.color.hsv` uses `h` in `0`–`359` degrees and `s`/`v` in `0`–`255`.

Color correction uses nested objects (device `brightness` `0`–`255` differs from correction `factor`):

| Field | Meaning and range |
| --- | --- |
| `enabled` | Master color-correction toggle |
| `white_point` | `{enabled, red_scale, green_scale, blue_scale}`, scales `0`–`2` |
| `gamma` | `{enabled, gamma}`, range `0.1`–`4` |
| `brightness`, `saturation` | `{enabled, factor}`, scales `0`–`2` |

## ota

URL and SD updates report device-wide progress via `ota.progress` (no per-session receipt):

| Group | Key fields and completion |
| --- | --- |
| APP progress | `state`, `percent`, `total_size`, `received_size`, `message` (`pending_reboot` = written, awaiting reboot) |
| WWW progress | `state`, `percent`, `total`, `received`, `message`, `running` (complete when `state=completed` and `running=false`) |
| Partitions & abort | `label`, `address`, `size`, bootability, `version`, `project`, `can_rollback`, `aborted` |

Direct uploads use their own response shape (HTTP 409 with `status=partial`, `flash_written=true`, `backup=failed` indicates flash succeeded while backup failed; see [Transfers](transfers.md)).

## network

Ethernet interface and DHCP service state are reported separately:

| Field | Meaning |
| --- | --- |
| `interface_present`, `link_up` | Interface presence and physical link (link up does not guarantee IP configuration succeeded) |
| `config_error`, `config_error_name` | Configuration-application error code and name |
| DHCP `running` / Ethernet `want_running` | Actual running state vs. desired state |
| `restore_error`, `apply_error`, `resume_error` | Errors during restore, apply, and reconnect resume (`0` = no error) |
