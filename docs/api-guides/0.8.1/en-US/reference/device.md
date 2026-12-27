# Computers and USB

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [device.fan.set](#devicefanset) | Set fan mode and duty | ADMIN |
| [device.fan.status](#devicefanstatus) | Get fan status | Public |
| [device.ping](#deviceping) | Check IPv4 reachability (ICMP) | ADMIN |
| [device.power](#devicepower) | Control device power (on/off/force_off) | ADMIN |
| [device.power.status](#devicepowerstatus) | Get power measurements | Public |
| [device.reset](#devicereset) | Reset device | ADMIN |
| [device.status](#devicestatus) | Get device power status | Public |
| [device.usb.set](#deviceusbset) | Set USB MUX target | ADMIN |
| [device.usb.status](#deviceusbstatus) | Get USB MUX status | Public |

<a id="devicefanset"></a>

## device.fan.set

Set fan mode and duty

`/api/v1/device/fan/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `fan` | integer | Required | Fan ID. | No default |
| `mode` | string | Optional | off/manual/auto/curve. This compatibility entry has its own handling. | Unchanged |
| `duty` | integer | Optional | Manual duty, 0-100 percent. | Unchanged |

### Request example

```json
{
  "fan": 0,
  "mode": "manual",
  "duty": 50
}
```

### Response and completion

`data.fan/success`.

### Usage notes

Prefer separate fan.mode and fan.set calls for new integrations.

<a id="devicefanstatus"></a>

## device.fan.status

Get fan status

`/api/v1/device/fan/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `fan` | integer | Optional | Fan ID. | All |

### Request example

```json
{}
```

### Response and completion

Read `data.fans` as an array even for one selected fan. Temperature is `temp` in °C. Prefer `fan.status` in new clients.

Check `tti_capable`, `tti_licensed`, `tti_enabled` and `tti_state`. `requested_duty` is the requested value. `power_forced_off` signals power protection. See [how to confirm takeover](../cooling.md).

<a id="deviceping"></a>

## device.ping

Check IPv4 reachability (ICMP)

`/api/v1/device/ping`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Optional | Target IPv4 address. | 10.10.99.99 |
| `timeout` | integer | Optional | 1–30000 milliseconds. | 1000 |

### Request example

```json
{
  "host": "10.10.99.99",
  "timeout": 1000
}
```

### Response and completion

`data.host/reachable`. Success may include latency_ms, failure error.

### Usage notes

reachable=false is a diagnostic result, not proof the API did not execute.

<a id="devicepower"></a>

## device.power

Control device power (on/off/force_off)

`/api/v1/device/power`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `device` | string | Optional | Target computer: agx=inference, lpmu=application. | agx |
| `action` | string | Required | on/off/toggle/force_off. | No default |

### Request example

```json
{
  "device": "agx",
  "action": "on"
}
```

### Response and completion

`data.device/action/success` reports the control call. Continue reading device.status.

### Usage notes

force_off can lose unsaved data. Prefer normal shutdown. Repeating toggle reverses state again.

<a id="devicepowerstatus"></a>

## device.power.status

Get power measurements

`/api/v1/device/power/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.rails` entries: name/voltage_mv/current_ma/power_mw. `total_power_mw`. Units are mV/mA/mW.

<a id="devicereset"></a>

## device.reset

Reset device

`/api/v1/device/reset`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

> This action can interrupt a service or change stored data. Check the target and recovery procedure first.

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `device` | string | Optional | Target computer: agx=inference, lpmu=application. | agx |

### Request example

```json
{
  "device": "agx"
}
```

### Response and completion

`data.device/reset`. Recheck computer and application state afterward.

### Usage notes

Interrupts the target computer's work.

<a id="devicestatus"></a>

## device.status

Get device power status

`/api/v1/device/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `device` | string | Optional | Target computer: agx=inference, lpmu=application. | agx |

### Request example

```json
{
  "device": "agx"
}
```

### Response and completion

`data.device/state/power_good/uptime_ms/boot_count`. State is off/standby/on/booting/error.

### Usage notes

Power state does not establish OS/application readiness.

<a id="deviceusbset"></a>

## device.usb.set

Set USB MUX target

`/api/v1/device/usb/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `target` | string | Required | esp32/agx/lpmu/disconnect. | No default |

### Request example

```json
{
  "target": "agx"
}
```

### Response and completion

`data.target/success`.

### Usage notes

Switching can interrupt control/transfers on the original route.

Maintenance lock prevents switching back to the controller.

<a id="deviceusbstatus"></a>

## device.usb.status

Get USB MUX status

`/api/v1/device/usb/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.target/configured`. Target can be esp32/agx/lpmu/disconnected.

Read `maintenance_locked` for the lock state.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
