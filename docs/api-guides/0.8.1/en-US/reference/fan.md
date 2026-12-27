# Fans

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [fan.config](#fanconfig) | Get fan configuration including curve | READ |
| [fan.curve](#fancurve) | Set temperature curve for fan | ADMIN |
| [fan.enable](#fanenable) | Enable or disable a fan | ADMIN |
| [fan.import_config](#fanimport_config) | Apply a complete fan curve | ADMIN |
| [fan.limits](#fanlimits) | Set duty cycle limits (min/max) | ADMIN |
| [fan.mode](#fanmode) | Set fan operating mode | ADMIN |
| [fan.save](#fansave) | Save fan configuration to NVS | ADMIN |
| [fan.set](#fanset) | Set fan speed (manual mode) | ADMIN |
| [fan.status](#fanstatus) | Get fan status | Public |
| [fan.target_lease.release](#fantarget_leaserelease) | Return control to the device | ADMIN |
| [fan.target_lease.set](#fantarget_leaseset) | Request or renew temporary control | ADMIN |
| [fan.target_lease.status](#fantarget_leasestatus) | Check who controls the fan | READ |
| [fan.tti_horizon.set](#fantti_horizonset) | Send a forecast for display | ADMIN |

<a id="fanconfig"></a>

## fan.config

Get fan configuration including curve

`/api/v1/fan/config`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Target ID from `fan.status`. | — |

### Request example

```json
{
  "id": 0
}
```

### Response and completion

Returns `id`, `mode`, `min_duty`, `max_duty`, `invert_pwm`, `hysteresis`, `min_interval` and `curve` for one fan. Each point has `temp` in °C and `duty` in percent.

<a id="fancurve"></a>

## fan.curve

Set temperature curve for fan

`/api/v1/fan/curve`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID within the device's supported range. | No default |
| `curve` | array | Required | At most 10 {temp:Celsius, duty:percent} points. Ascending temperatures and duty 0-100. | No default |
| `hysteresis` | number | Optional | Temperature hysteresis, 0-20 Celsius. | Current value |
| `min_interval` | integer | Optional | Minimum adjustment interval, integer 100-60000 milliseconds. | Current value |

### Request example

```json
{
  "id": 0,
  "curve": [
    {
      "temp": 30,
      "duty": 30
    },
    {
      "temp": 60,
      "duty": 80
    }
  ],
  "hysteresis": 3,
  "min_interval": 2000
}
```

### Response and completion

`data.id/points/applied/persisted`.

### Usage notes

Curve configuration and control mode are separate. Read back configuration and select curve mode if needed.

<a id="fanenable"></a>

## fan.enable

Enable or disable a fan

`/api/v1/fan/enable`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID within the device's supported range. | No default |
| `enable` | boolean | Required | true enables. `false` disables. | No default |

### Request example

```json
{
  "id": 0,
  "enable": true
}
```

### Response and completion

`data.id/enabled`.

### Usage notes

Disabling can reduce cooling. Check temperature and protection separately.

<a id="fanimport_config"></a>

## fan.import_config

Apply a complete fan curve

`/api/v1/fan/import_config`\
**HTTP**　POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID from `fan.status`. | — |
| `curve` | array | Required | 2–10 points in rising temperature order with `temp` in °C and integer `duty` in percent (0–100). | — |
| `min_duty` | integer | Required | Minimum output, 0–100%. | — |
| `max_duty` | integer | Required | Maximum output, from the minimum to 100%. | — |
| `hysteresis` | number | Required | Hysteresis in °C, 0–20. | — |
| `min_interval` | integer | Required | Minimum time between adjustments, 100–60000 ms. | — |

### Request example

```json
{
  "id": 0,
  "curve": [
    {
      "temp": 30,
      "duty": 35
    },
    {
      "temp": 65,
      "duty": 90
    }
  ],
  "min_duty": 30,
  "max_duty": 100,
  "hysteresis": 2,
  "min_interval": 2000
}
```

### Response and completion

Switches to `curve` mode. Check `applied` and `persisted` separately, then read `fan.config`. The destination keeps its bindings and hardware settings.

<a id="fanlimits"></a>

## fan.limits

Set duty cycle limits (min/max)

`/api/v1/fan/limits`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID within the device's supported range. | No default |
| `min_duty` | integer | Optional | Minimum duty, 0-100 percent, no greater than maximum. | Current value |
| `max_duty` | integer | Optional | Maximum duty, 0-100 percent. | Current value |
| `hysteresis` | number | Optional | Hysteresis in °C, 0–20. | Current |
| `min_interval` | integer | Optional | Minimum time between adjustments, 100–60000 ms. | Current |

### Request example

```json
{
  "id": 0,
  "min_duty": 20,
  "max_duty": 100
}
```

### Response and completion

Check `id`, `min_duty`, `max_duty`, `hysteresis` in °C and `min_interval` in ms. Inspect `applied` and `persisted` separately.

<a id="fanmode"></a>

## fan.mode

Set fan operating mode

`/api/v1/fan/mode`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID within the device's supported range. | No default |
| `mode` | string | Required | off/manual/auto/curve. | No default |
| `tti_enabled` | boolean | Optional | Only applies to `auto`. True enables licensed TTI, false selects Smart. | false |

### Request example

```json
{
  "id": 0,
  "mode": "auto",
  "tti_enabled": false
}
```

### Response and completion

`data.id/mode/applied/persisted`. Distinguish runtime application from storage failure.

Read `fan.status` to distinguish `tti_enabled` from `tti_state=active`. See [cooling](../cooling.md).

<a id="fansave"></a>

## fan.save

Save fan configuration to NVS

`/api/v1/fan/save`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Optional | Fan ID. | All fans |

### Request example

```json
{}
```

### Response and completion

`data.status/persisted`. Inspect failure details. Do not assume retention after restart.

<a id="fanset"></a>

## fan.set

Set fan speed (manual mode)

`/api/v1/fan/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID within the device's supported range. | No default |
| `duty` | integer | Required | Requested duty, 0-100 percent. | No default |

See the shared [data model](../response-models.md#fan).

### Request example

```json
{
  "id": 0,
  "duty": 50
}
```

### Response and completion

Applied fan state. Inspect duty_valid/duty/target_duty/mode.

### Usage notes

Affects cooling. Change deliberately and read back actual/requested output.

Setting the duty directly switches to manual mode and disables TTI.

<a id="fanstatus"></a>

## fan.status

Get fan status

`/api/v1/fan/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Optional | Fan ID. Obtain it from fan.status first. | All when omitted |

See the shared [data model](../response-models.md#fan).

### Request example

```json
{
  "id": 0
}
```

### Response and completion

With id, data is one fan. Otherwise `data.fans` plus temperature/temp_valid/temp_source. See the fan response model.

Check `tti_capable`, `tti_licensed`, `tti_enabled` and `tti_state`. `requested_duty` is the requested value. `power_forced_off` signals power protection. See [how to confirm takeover](../cooling.md).

<a id="fantarget_leaserelease"></a>

## fan.target_lease.release

Return control to the device

`/api/v1/fan/target_lease/release`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID from `fan.status`. | — |
| `boot` | string | Required | Boot identifier, 16 lowercase hex digits. | — |
| `config` | integer | Required | Current configuration number from the status response. | — |
| `owner` | integer | Required | Client ID, 1–4294967295. Retain for renewals. | — |
| `seq` | integer | Required | Command sequence, 1–4294967295. | — |

### Request example

```json
{
  "id": 0,
  "boot": "0123456789abcdef",
  "config": 7,
  "owner": 31,
  "seq": 43
}
```

### Response and completion

Keep the owner and advance the sequence. Recheck `restore_pending`, `restore_outcome` and actual output as speed adjusts.

<a id="fantarget_leaseset"></a>

## fan.target_lease.set

Request or renew temporary control

`/api/v1/fan/target_lease/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID from `fan.status`. | — |
| `boot` | string | Required | Boot identifier, 16 lowercase hex digits. | — |
| `config` | integer | Required | Current configuration number from the status response. | — |
| `owner` | integer | Required | Client ID, 1–4294967295. Retain for renewals. | — |
| `seq` | integer | Required | Command sequence, 1–4294967295. | — |
| `start_by_ms` | integer | Required | Latest start on the device’s `now_ms` clock. | — |
| `expires_ms` | integer | Required | Later than the start deadline and at most `max_ms` from now. | — |
| `target_pp` | integer | Required | Whole percent within the current limits. | — |

### Request example

```json
{
  "id": 0,
  "boot": "0123456789abcdef",
  "config": 7,
  "owner": 31,
  "seq": 42,
  "start_by_ms": 102000,
  "expires_ms": 110000,
  "target_pp": 60
}
```

### Response and completion

Requires licensed and enabled TTI in auto mode. The illustration assumes `now_ms=100000`. Refresh values and advance the sequence for each new command. Match owner and sequence in `active`. Protection or expiry can prevent takeover.

<a id="fantarget_leasestatus"></a>

## fan.target_lease.status

Check who controls the fan

`/api/v1/fan/target_lease/status`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID from `fan.status`. | — |

### Request example

```json
{
  "id": 0
}
```

### Response and completion

Read `boot/config/now_ms`, `max_ms` and `min_target_pp/max_target_pp` first. Compare `pending`, `active` and `last_terminal`. Trust `applied_pp` only when `applied_valid` is true. Inspect `guard_active/temp_stale/restore_pending` for protection, stale input and handback.

<a id="fantti_horizonset"></a>

## fan.tti_horizon.set

Send a forecast for display

`/api/v1/fan/tti_horizon/set`\
**HTTP**　POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | integer | Required | Fan ID from `fan.status`. | — |
| `boot` | string | Required | Boot identifier, 16 lowercase hex digits. | — |
| `config` | integer | Required | Current configuration number from the status response. | — |
| `owner` | integer | Required | Client ID, 1–4294967295. Retain for renewals. | — |
| `seq` | integer | Required | Command sequence, 1–4294967295. | — |
| `plan_seq` | integer | Required | Forecast sequence, 1–4294967295. | — |
| `plan_age_s` | integer | Required | Forecast age in seconds, 0–15. | — |
| `points` | array | Required | 2–12 triples [seconds ahead, °C, output percent]. Use increasing integers 1–180, temperatures −40 to 150 and integer outputs 0–100. | — |

### Request example

```json
{
  "id": 0,
  "boot": "0123456789abcdef",
  "config": 7,
  "owner": 31,
  "seq": 42,
  "plan_seq": 3,
  "plan_age_s": 0,
  "points": [
    [
      15,
      48.2,
      45
    ],
    [
      60,
      49,
      48
    ]
  ]
}
```

### Response and completion

Use the active lease identity and sequence. `accepted=true` acknowledges display data. The control target stays unchanged.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
