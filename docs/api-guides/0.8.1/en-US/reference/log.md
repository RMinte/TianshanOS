# Logs

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [log.capture](#logcapture) | Enable/disable ESP_LOG capture | ADMIN |
| [log.clear](#logclear) | Clear log buffer | ADMIN |
| [log.list](#loglist) | Get log entries with filtering | ADMIN |
| [log.setLevel](#logsetlevel) | Set log level | ADMIN |
| [log.stats](#logstats) | Get log system statistics | ADMIN |

<a id="logcapture"></a>

## log.capture

Enable/disable ESP_LOG capture

`/api/v1/log/capture`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `enable` | boolean | Required | Capture system logs into the log buffer. | No default |

### Request example

```json
{
  "enable": true
}
```

### Response and completion

Check `data.success` and the resulting switch `data.captureEnabled`.

<a id="logclear"></a>

## log.clear

Clear log buffer

`/api/v1/log/clear`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Clearing removes existing buffered entries. Read `data.success` and `data.message`.

<a id="loglist"></a>

## log.list

Get log entries with filtering

`/api/v1/log/list`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `offset` | integer | Optional | Starting offset within this search result. | 0 |
| `limit` | integer | Optional | Return limit, 1-200. | 50 |
| `level` | integer | Optional | Exact log level 1-5. Do not combine with range filters. | All |
| `minLevel` | integer | Optional | Minimum log level. | ERROR |
| `maxLevel` | integer | Optional | Maximum log level. | VERBOSE |
| `tag` | string | Optional | Module-name substring filter. | None |
| `keyword` | string | Optional | Message keyword. | None |

### Request example

```json
{
  "limit": 50
}
```

### Response and completion

`data.logs/total/offset/returned/bufferCapacity/bufferCount`. Entries have timestamp(milliseconds since start),level/levelName/tag/message/task.

### Usage notes

Memory history is bounded. Offset applies within the selected search result, not an unlimited archive.

<a id="logsetlevel"></a>

## log.setLevel

Set log level

`/api/v1/log/setLevel`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `level` | integer / string | Required | Integer 0-5 or a level name such as error/warn/info/debug/verbose. | No default |
| `tag` | string | Optional | Specific module. Omit for global. | Global |

### Request example

```json
{
  "level": 3
}
```

### Response and completion

`data.level` is the level name. Tag is included for a module-specific change.

<a id="logstats"></a>

## log.stats

Get log system statistics

`/api/v1/log/stats`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Compare `bufferCount` with `bufferCapacity`. Check `totalCaptured`, `dropped`, `espLogCaptureEnabled`, `currentLevel` and `currentLevelName`.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
