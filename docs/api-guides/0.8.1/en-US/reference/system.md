# Controller status

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [system.apis](#systemapis) | List all registered APIs | READ |
| [system.cpu](#systemcpu) | Get CPU core statistics | Public |
| [system.info](#systeminfo) | Get system information | Public |
| [system.log.level](#systemloglevel) | Get/set log level | ADMIN |
| [system.memory](#systemmemory) | Get memory information | Public |
| [system.memory_detail](#systemmemory_detail) | Get detailed memory analysis | ADMIN |
| [system.reboot](#systemreboot) | Reboot the system | ADMIN |
| [system.tasks](#systemtasks) | Get task list | ADMIN |

<a id="systemapis"></a>

## system.apis

List all registered APIs

`/api/v1/system/apis`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.apis` is an array of name strings with total. Legacy monitor-presence flags may also appear.

### Usage notes

A name list does not replace parameter/access documentation.

Read `monitor.status` and `monitor.data` to check compute monitoring availability.

<a id="systemcpu"></a>

## system.cpu

Get CPU core statistics

`/api/v1/system/cpu`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.total_usage/cores`. Each core includes id/usage. These are controller metrics, not inference-computer metrics.

<a id="systeminfo"></a>

## system.info

Get system information

`/api/v1/system/info`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.app` has name/version/idf_version/compile_time/compile_date. Chip has model/cores/revision/features. `flash_size` is bytes and uptime_ms milliseconds.

<a id="systemloglevel"></a>

## system.log.level

Get/set log level

`/api/v1/system/log/level`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `level` | integer | Optional | 0=NONE,1=ERROR,2=WARN,3=INFO,4=DEBUG,5=VERBOSE. | Unchanged |
| `tag` | string | Optional | Change only this module's log level. Omission affects all modules. | Global |

### Request example

```json
{
  "level": 3
}
```

### Response and completion

`data.status`. A change also includes level/tag.

### Usage notes

Intended for temporary diagnostics. Persistent file logging is not promised.

<a id="systemmemory"></a>

## system.memory

Get memory information

`/api/v1/system/memory`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.free_heap/min_free_heap` are bytes. Internal and available psram contain total/free/allocated/largest_block, all in bytes.

<a id="systemmemory_detail"></a>

## system.memory_detail

Get detailed memory analysis

`/api/v1/system/memory_detail`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.dram/psram/iram/dma/static/rtc/nvs/tasks/history/tips` diagnostic groups. Total/free/used are memory statistics. `stack_allocation_estimated` identifies estimation.

### Usage notes

Estimates in one diagnostic snapshot are not an exact physical-memory breakdown or proof of a leak.

<a id="systemreboot"></a>

## system.reboot

Reboot the system

`/api/v1/system/reboot`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

> This action can interrupt a service or change stored data. Check the target and recovery procedure first.

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `delay` | integer | Optional | Delay in milliseconds, ultimately bounded to 100-10000. | 500 |

### Request example

```json
{
  "delay": 500
}
```

### Response and completion

`data.status`=rebooting, delay_ms, and waiting_for_maintenance=false. Restart is requested after the delay. This API does not wait for an update to finish.

### Usage notes

Interrupts management connectivity. Save required settings, wait for recovery, and log in again.

<a id="systemtasks"></a>

## system.tasks

Get task list

`/api/v1/system/tasks`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.tasks/count`. Tasks include name/state/priority/core/stack_hwm. `stack_hwm` is a native stack watermark, not total free memory.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
