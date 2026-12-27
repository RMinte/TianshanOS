# Configuration models

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

This page documents the persistent data schemas for SSH hosts, commands, data sources, action templates, and automation rules. When prototyping, create definitions with `enabled: false` and read them back first.

## Read the version before writing

Using a `READ` session, query `automation.config.status` to get `active_version` and place it at the top level of each write request, advancing to the returned version after every write (for rule updates, also send the read `revision` as `expected_revision`). On version conflict, reread and merge.

All model fields live at the top level of the request JSON (no extra `config` wrapper except explicit subobjects below). Lower-privilege reads may return a `restricted: true` summary (full SSH host/command, rule, and action payloads require `ADMIN`; `automation.sources.list` secrets require `ROOT`)—never write omitted fields back as empty values. Update semantics vary by type: hosts and sources merge with existing JSON, commands and action templates expect complete definitions, and rules apply their own merge and revision checks.

## SSH hosts

Used by `ssh.hosts.add` / `update` (up to **16 hosts**). Stores target host, user, and key reference (fingerprints are stored separately under `hosts.*`).

```json
{"id":"example-host","active_version":"CURRENT_VERSION","host":"192.0.2.20","port":22,"username":"YOUR_USER","auth_type":"key","keyid":"example-key","enabled":true}
```

| Field | Type, limit, and meaning |
| --- | --- |
| `id` | Stable string, ≤ 31 bytes (unique on add; existing on update) |
| `host` | Host address, ≤ 63 bytes |
| `port` | SSH port, 1–65535 (typically `22`) |
| `username` | Remote user, ≤ 31 bytes |
| `auth_type` | `key` / `password` (`key` recommended for saved hosts) |
| `keyid` | Saved controller SSH key ID, ≤ 31 bytes |
| `enabled` | Boolean, default `true` |
| `created_time` | Optional unsigned 32-bit timestamp (retain existing value) |

Saved host records do not persist remote passwords; pass passwords directly on one-off calls when needed.

## SSH commands

Used by `ssh.commands.add` / `update` (up to **64 commands**). Use `service_mode: false` for short commands, or `service_mode: true` for managed long-running services started via `ssh.services.start`.

```json
{"id":"example-command","active_version":"CURRENT_VERSION","host_id":"example-host","name":"Read OS","command":"uname -a","timeout_sec":30,"enabled":true,"service_mode":false}
```

| Field | Type, limit, and meaning |
| --- | --- |
| `id` / `host_id` | Strings, ≤ 31 bytes each (`host_id` references a saved host) |
| `name` / `command` | Strings, ≤ 63 / 1023 bytes |
| `desc` / `icon` | Optional strings, ≤ 127 / 63 bytes |
| `expect_pattern` / `fail_pattern` / `extract_pattern` | Optional match/extraction patterns, ≤ 127 bytes each |
| `var_name` | Optional output variable prefix, ≤ 31 bytes |
| `timeout_sec` | 0–65535 seconds (default `30`, in seconds) |
| `stop_on_match` / `nohup` / `enabled` / `service_mode` | Booleans (`enabled` defaults `true`; others `false`) |
| `ready_pattern` / `service_fail_pattern` | Service readiness/failure patterns, ≤ 127 bytes each |
| `ready_timeout_sec` / `ready_check_interval_ms` | 0–65535, seconds / milliseconds respectively |
| `created_time` | Optional unsigned 32-bit timestamp |

Legacy aliases (`timeout`, `expectPattern`, `failPattern`, `extractPattern`, `varName`, `stopOnMatch`, `serviceMode`, `readyPattern`, `serviceFailPattern`, `readyTimeout`, `readyInterval`) remain accepted—prefer canonical names above and avoid mixing both. Preserve system-managed `_object_id` and `runtime_instance` values as returned.

## Data sources

Used by `automation.sources.add` / `update` to ingest external or device metrics into variables.

```json
{"id":"example-source","active_version":"CURRENT_VERSION","label":"Temperature","type":"rest","enabled":false,"poll_interval_ms":5000,"auto_discover":false,"rest_url":"https://example.com/status","rest_method":"GET","mappings":[{"path":"temperature","var":"compute.temperature"}]}
```

| Shared field | Type and meaning |
| --- | --- |
| `id` / `label` | Strings, ≤ 63 / 47 bytes |
| `type` | `builtin` / `websocket` / `socketio` / `rest` / `variable` (or integers 0–4) |
| `enabled` / `auto_discover` | Booleans (`auto_discover` defaults `true`; set `false` to ingest mapped fields only) |
| `poll_interval_ms` | 0–4294967295 ms (actual update cadence depends on source type) |
| `mappings` | Up to 4 items: field path `path` (≤ 95 bytes, e.g., `cpu.cores[0].freq`), target `var` (≤ 63 bytes), optional `transform` (≤ 63 bytes); also accepts `json_path` / `var_name` |

| `type` | Type-specific fields |
| --- | --- |
| `websocket` | `ws_uri` (≤ 95 bytes), `ws_path` (legacy single-field path, ≤ 63 bytes), `reconnect_ms` (0–65535 ms) |
| `socketio` | `sio_url` (≤ 95 bytes), `sio_event` (≤ 63 bytes) |
| `rest` | `rest_url` (≤ 95 bytes), `rest_method` (≤ 7 bytes), `rest_auth` (≤ 47 bytes), `rest_path` (legacy path, ≤ 63 bytes) |
| `variable` | `var_name`, `var_prefix`, `var_watch_all`; SSH flows also use `ssh_host_id`, `ssh_command` (≤ 95 bytes), `expect_pattern`, `fail_pattern`, `extract_pattern`, `timeout_sec` (0–65535 s) |
| `builtin` | `builtin` subobject: `type` selects a built-in sampler (`pin` for GPIO, `channel`/`atten` for ADC, optional `device_index` for host status; copy IDs from existing definitions) |

Convenience aliases (prefer canonical names above): WebSocket `uri`/`json_path`, Socket.IO `url`/`event`, REST `url`/`method`/`auth_header`/`json_path`. Variable-source string fields are generally ≤ 63 bytes.

## User variables

Write via `automation.variables.set`, and read via `.get` or `.list`:

```json
{"name":"example.temperature","value":42.5,"active_version":"CURRENT_VERSION"}
```

`value` accepts `null`, booleans, finite numbers (signed 32-bit ints or floats), or strings ≤ 63 bytes. Omit `value_type` for automatic inference; explicit values (`0=null`, `1=bool`, `2=int`, `3=float`, `4=string`) must match `value`.

`source_id` defaults to `user`. `create_only: true` creates the variable only if absent and leaves an existing value intact. System-owned and read-only variables reject writes; temperature bindings require numeric variables.

## Action templates

Used by `automation.actions.add` / `update` to define reusable actions:

```json
{"id":"example-action","active_version":"CURRENT_VERSION","name":"Record a message","enabled":true,"type":"log","async":false,"delay_ms":0,"log":{"level":3,"message":"Example action"}}
```

Shared fields: `id` ≤ 63 bytes, `name` ≤ 47 bytes, `description` ≤ 63 bytes, `enabled` default `true`, `async` default `false`, `delay_ms` 0–65535 ms, optional nonnegative `created_at`.

| `type` | Type-specific subobject and fields |
| --- | --- |
| `log` | `log`: `level`, `message` (≤ 47 bytes) |
| `set_var` | `set_var`: `variable`, `value`, optional `value_type` |
| `ssh_cmd` | `ssh`: `host_ref`, `command`, `timeout_ms`, `async` |
| `ssh_cmd_ref` | `ssh_ref`: `cmd_id` (references a saved SSH command) |
| `gpio` | `gpio`: `pin`, `level` (**boolean**), `pulse_ms` |
| `device_ctrl` | `device`: `device`, `action` |
| `cli` | `cli`: `command`, `var_name`, `timeout_ms` |
| `webhook` | `webhook`: `url`, `method`, `body_template` |
| `led` | `led`: `device`, `ctrl_type`, and display fields below |

Reference strings are generally ≤ 63 bytes; inline SSH/CLI commands and webhook URLs are ≤ 95 bytes (shorter than `ssh.commands` at 1023 bytes), `method` ≤ 7 bytes, and `body_template` ≤ 63 bytes. Overlong values are rejected.

### LED action fields

`led.ctrl_type` uses string values: `fill` / `effect` / `brightness` / `off` / `text` / `image` / `qrcode` / `filter` / `filter_stop` / `text_stop`.

- **Shared fields**: `device`, `index` (`255` = all), `color` (color string) or `r`/`g`/`b`, `brightness` (0–255), `effect`, `speed`, `duration_ms` (0–65535 ms).
- **Matrix fields**: `text` (≤ 127 bytes), `font` (≤ 31 bytes), `image_path` (≤ 127 bytes), `qr_text` (≤ 255 bytes), `qr_ecc` (`L`/`M`/`Q`/`H`), `qr_fg` (foreground), `qr_bg_image` (background path), `filter` (≤ 31 bytes), `filter_params`, `center`, `loop`, `scroll` (`none`/`left`/`right`/`up`/`down`), `align` (`left`/`center`/`right`), `x`/`y` (signed 16-bit), `auto_pos` (boolean).

## Automation rules

Used by `automation.rules.add` / `update`:

```json
{"id":"example-rule","active_version":"CURRENT_VERSION","name":"Temperature example","enabled":false,"logic":"and","cooldown_ms":10000,"conditions":[{"variable":"example.temperature","operator":"gt","value":50}],"actions":[{"type":"log","level":3,"message":"Temperature high"}]}
```

| Field | Type and meaning |
| --- | --- |
| `id` / `name` / `icon` | Strings, ≤ 63 / 47 / 63 bytes (`id` rejects path separators and control chars) |
| `enabled` | Boolean, default `true` |
| `manual_trigger` / `show_on_dashboard` / `allow_manual_trigger` | Triggering and dashboard visibility flags (see [Automation](automation.md)) |
| `boot_delay_s` | Seconds to delay automatic runs after boot (default `0`; skipped on manual runs) |
| `cooldown_ms` | Unsigned 32-bit cooldown in milliseconds |
| `revision` | Rule revision; pass as `expected_revision` on updates |
| `logic` / `conditions` | `and` / `or` (default `and`), up to 255 conditions |
| `actions` | Up to 255 actions (an enabled rule needs at least one) |

Each condition takes `{variable, operator, value}` with operator `eq` / `ne` / `lt` / `le` / `gt` / `ge` / `contains` (`conditions: {logic, items: [...]}` is also accepted).

Inline rule actions use **flat fields** (unlike nested action templates), and inline SSH uses type `ssh` (vs. `ssh_cmd` in templates). Referencing a template requires only `template_id` (which takes precedence over cached inline fields). Shared action fields include `delay_ms`, `async`, `repeat_mode` (`once`/`while_true`/`count`), `repeat_count` (0–255), `repeat_interval_ms` (0–65535 ms), and optional `condition` (`null` clears it).

| Inline `type` | Flat fields |
| --- | --- |
| `log` / `set_var` | `level`, `message` / `variable`, `value`, `value_type` |
| `ssh` / `ssh_cmd_ref` | `host_ref`, `command`, `ssh_async`, `timeout_ms` / `cmd_id` |
| `gpio` / `device_ctrl` | `pin`, `level` (boolean), `pulse_ms` / `device`, `action` |
| `webhook` / `cli` | `url`, `method`, `body_template` / `command`, `var_name`, `timeout_ms` |
| `led` | Flat display fields (`device`, `ctrl_type`, `r`/`g`/`b`, etc.), with integer enum `ctrl_type` |

Prefer referencing a saved action template for complex LED steps. For inline LED actions: `ctrl_type` maps `0=fill`, `1=effect`, `2=brightness`, `3=off`, `4=text`, `5=image`, `6=qrcode`, `7=filter`, `8=filter_stop`, `9=text_stop`; `qr_ecc` uses ASCII codes (`L=76`, `M=77`, `Q=81`, `H=72`); and `filter_params` stays an object with integer ranges `speed` 1–100, `intensity`/`density`/`decay`/`amplitude` 0–255, `scale` 1–100, `levels` 2–16, `amount`/`saturation`/`frequency` 0–100, `angle` 0–360, `width` 1–16, `wavelength` 1–32.

## Module configuration

Read the module’s config via `config.module.show`, then update individual keys via `config.module.set` while preserving value types. Supported modules: `net`, `dhcp`, `wifi`, `nat`, `led`, `fan`, `device`, `system`. Module configs persist via `config.module.save` (separate from automation’s `active_version`). Reads below `ADMIN` omit Wi-Fi passwords.

## Monitoring widgets

`ui.widgets` stores frontend dashboard layout JSON (max **4000 bytes** serialized; default `refresh_interval` `5000` ms). Always start from `ui.widgets.get` and preserve existing fields and IDs.

## Deletion and source selection

Pass `preview: true` before deleting definitions to inspect `impact` (deleting definitions does not stop running remote processes or revoke remote public keys). Switch between SD card and internal backup via `automation.config.preview` / `apply` rather than overwriting managed files directly. For legacy encrypted settings, see [Migration](migration.md).
