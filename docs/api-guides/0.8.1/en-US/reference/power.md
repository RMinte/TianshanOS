# Power and protection

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [power.chip](#powerchip) | Get power chip data | Public |
| [power.debug](#powerdebug) | Set debug mode | ADMIN |
| [power.interval.set](#powerintervalset) | Set sampling interval | ADMIN |
| [power.monitor.start](#powermonitorstart) | Start power monitoring | ADMIN |
| [power.monitor.stop](#powermonitorstop) | Stop power monitoring | ADMIN |
| [power.protection.config](#powerprotectionconfig) | Get voltage protection configuration | READ |
| [power.protection.set](#powerprotectionset) | Configure voltage protection | ADMIN |
| [power.protection.status](#powerprotectionstatus) | Get voltage protection status | Public |
| [power.stats](#powerstats) | Get monitoring statistics | READ |
| [power.stats.reset](#powerstatsreset) | Reset monitoring statistics | ADMIN |
| [power.status](#powerstatus) | Get power monitoring status | Public |
| [power.threshold.set](#powerthresholdset) | Set voltage thresholds | ADMIN |
| [power.voltage](#powervoltage) | Read current voltage | Public |

<a id="powerchip"></a>

## power.chip

Get power chip data

`/api/v1/power/chip`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.voltage_v/current_a/power_w/valid/crc_valid/timestamp_ms/raw_data`. Use only valid, integrity-checked values.

<a id="powerdebug"></a>

## power.debug

Set debug mode

`/api/v1/power/debug`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `enable` | boolean | Required | Enable debug output. | No default |

### Request example

```json
{
  "enable": false
}
```

### Response and completion

`data.debug_enabled`.

<a id="powerintervalset"></a>

## power.interval.set

Set sampling interval

`/api/v1/power/interval/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `interval_ms` | integer | Required | Sampling interval in milliseconds. The device rejects values below its supported range. | No default |

### Request example

```json
{
  "interval_ms": 1000
}
```

### Response and completion

`data.interval_ms`.

<a id="powermonitorstart"></a>

## power.monitor.start

Start power monitoring

`/api/v1/power/monitor/start`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.running`.

### Usage notes

Stopping sampling affects future updates. Check the data required by protection as well.

<a id="powermonitorstop"></a>

## power.monitor.stop

Stop power monitoring

`/api/v1/power/monitor/stop`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.running`.

### Usage notes

Stopping sampling affects future updates. Check the data required by protection as well.

<a id="powerprotectionconfig"></a>

## power.protection.config

Get voltage protection configuration

`/api/v1/power/protection/config`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.low_voltage_threshold/recovery_voltage_threshold`(V), shutdown_delay_sec/recovery_hold_sec/fan_stop_delay_sec(seconds), and defaults.

<a id="powerprotectionset"></a>

## power.protection.set

Configure voltage protection

`/api/v1/power/protection/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `enable` | boolean | Optional | Start/stop protection. Supplying this field always saves enablement. | Unchanged |
| `low_threshold` | number | Optional | Low-voltage threshold in V. | Unchanged |
| `recovery_threshold` | number | Optional | Recovery threshold in V. | Unchanged |
| `shutdown_delay` | integer | Optional | Low-voltage shutdown delay in seconds. | Unchanged |
| `recovery_hold` | integer | Optional | Required recovery hold time in seconds. | Unchanged |
| `fan_stop_delay` | integer | Optional | Fan-stop delay after computer shutdown, in seconds. | Unchanged |
| `persist` | boolean | Optional | true saves parameter-only changes. Enablement changes are saved automatically. | false |

### Request example

```json
{
  "persist": true
}
```

### Response and completion

`data.low_threshold_v/recovery_threshold_v/running/persisted`.

### Usage notes

Affects protection and automatic shutdown. Partial application can precede failure. Read back configuration/state.

<a id="powerprotectionstatus"></a>

## power.protection.status

Get voltage protection status

`/api/v1/power/protection/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.initialized/running/state/current_voltage_v/countdown_remaining_sec/recovery_timer_sec/protection_count/uptime_ms`. Devices has agx_powered/lpmu_powered/agx_connected.

### Usage notes

initialized=false does not establish active protection.

<a id="powerstats"></a>

## power.stats

Get monitoring statistics

`/api/v1/power/stats`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.voltage_samples/power_chip_packets/crc_errors/timeout_errors/threshold_violations/avg_voltage_v/avg_current_a/avg_power_w/uptime_ms`.

<a id="powerstatsreset"></a>

## power.stats.reset

Reset monitoring statistics

`/api/v1/power/stats/reset`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.reset`.

### Usage notes

Resets statistics, not sensor calibration.

<a id="powerstatus"></a>

## power.status

Get power monitoring status

`/api/v1/power/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

See the shared [data model](../response-models.md#power).

### Request example

```json
{}
```

### Response and completion

`data.voltage`. `power_chip` has voltage_v/current_a/power_w/valid/crc_valid. Protection, stats, monitoring_active describe protection, aggregates, and sampling.

<a id="powerthresholdset"></a>

## power.threshold.set

Set voltage thresholds

`/api/v1/power/threshold/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `min_v` | number | Required | Minimum voltage in V. | No default |
| `max_v` | number | Required | Maximum voltage in V. Greater than minimum. | No default |

### Request example

```json
{
  "min_v": 12,
  "max_v": 24
}
```

### Response and completion

`data.min_v/max_v`.

### Usage notes

Monitoring thresholds and protection policy are separate. Use power.protection.set for protection.

<a id="powervoltage"></a>

## power.voltage

Read current voltage

`/api/v1/power/voltage`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `now` | boolean | Optional | true samples now. `false` reads the latest value. | false |

### Request example

```json
{}
```

### Response and completion

`data.voltage_v`(V)/voltage_mv(mV)/adc_raw/timestamp_ms.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
