# Time

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [time.force_sync](#timeforce_sync) | Force NTP sync | ADMIN |
| [time.info](#timeinfo) | Get time sync info | Public |
| [time.set_ntp](#timeset_ntp) | Set NTP server | ADMIN |
| [time.set_timezone](#timeset_timezone) | Set timezone | ADMIN |
| [time.sync](#timesync) | Sync time from browser | ADMIN |

<a id="timeforce_sync"></a>

## time.force_sync

Force NTP sync

`/api/v1/time/force_sync`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.syncing/message`. Inspect time.info for actual synchronization.

<a id="timeinfo"></a>

## time.info

Get time sync info

`/api/v1/time/info`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.timestamp` (Unix seconds), timestamp_ms, datetime/timezone, and source/sync_status/synced/last_sync/sync_count/ntp_server.

<a id="timeset_ntp"></a>

## time.set_ntp

Set NTP server

`/api/v1/time/set_ntp`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `server` | string | Required | NTP server hostname or address. | No default |
| `index` | integer | Optional | Server slot index. | 0 |

### Request example

```json
{
  "server": "YOUR_NTP_SERVER",
  "index": 0
}
```

### Response and completion

`data.server/index/success`.

<a id="timeset_timezone"></a>

## time.set_timezone

Set timezone

`/api/v1/time/set_timezone`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `timezone` | string | Required | POSIX timezone string, such as CST-8. | No default |

### Request example

```json
{
  "timezone": "CST-8"
}
```

### Response and completion

`data.timezone/local_time/success`.

<a id="timesync"></a>

## time.sync

Sync time from browser

`/api/v1/time/sync`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `timestamp_ms` | integer | Required | Unix timestamp in milliseconds. | No default |

### Request example

```json
{
  "timestamp_ms": 1793894400000
}
```

### Response and completion

`data.datetime/synced/source`.

### Usage notes

Changing system time affects certificate validity checks. Read time.info afterwards to confirm.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
