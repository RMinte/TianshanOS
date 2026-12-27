# Compute monitoring

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [monitor.config](#monitorconfig) | Get Compute monitor configuration | READ |
| [monitor.data](#monitordata) | Get latest Compute telemetry data | READ |
| [monitor.set_server](#monitorset_server) | Set compute monitoring server IP and port | ADMIN |
| [monitor.start](#monitorstart) | Start Compute monitoring | ADMIN |
| [monitor.status](#monitorstatus) | Get Compute monitor status | READ |
| [monitor.stop](#monitorstop) | Stop Compute monitoring | ADMIN |

<a id="monitorconfig"></a>

## monitor.config

Get Compute monitor configuration

`/api/v1/monitor/config`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.server/port/reconnect_ms/heartbeat_timeout_ms/startup_delay_ms/auto_start/update_temp_source`.

<a id="monitordata"></a>

## monitor.data

Get latest Compute telemetry data

`/api/v1/monitor/data`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.timestamp`. Cpu cores/data(id/usage/freq). Memory ram/swap used/total(MB). Temperature cpu/soc0/soc1/soc2/tj(Celsius). Power gpu_soc/cpu_cv/sys_5v current/average(mW). Gpu.gr3d_freq_pct.

### Usage notes

Missing valid compute data returns a business error. These are compute-host metrics.

<a id="monitorset_server"></a>

## monitor.set_server

Set compute monitoring server IP and port

`/api/v1/monitor/set_server`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `server` | string | Required | Monitoring-server address. | No default |
| `port` | integer | Optional | Port 1-65535. Omission follows driver defaults. | 0 selects default handling |

### Request example

```json
{
  "server": "192.0.2.20",
  "port": 58090
}
```

### Response and completion

`data.server/port/saved`.

<a id="monitorstart"></a>

## monitor.start

Start Compute monitoring

`/api/v1/monitor/start`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Check `data.started` on startup. An already running monitor can succeed without `data`. Read `monitor.status`, then `monitor.data` once fresh readings arrive.

<a id="monitorstatus"></a>

## monitor.status

Get Compute monitor status

`/api/v1/monitor/status`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.initialized/running/connection/reconnects/messages/errors/reliability/connected_time_ms`. `last_error` may appear.

<a id="monitorstop"></a>

## monitor.stop

Stop Compute monitoring

`/api/v1/monitor/stop`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Check `data.stopped`. If already stopped, the response may only include `code=0`. Verify with `monitor.status`.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
