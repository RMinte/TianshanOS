# Controller services

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [service.list](#servicelist) | List all services | Public |
| [service.restart](#servicerestart) | Restart a service | ROOT |
| [service.start](#servicestart) | Start a service | ROOT |
| [service.status](#servicestatus) | Get service status | Public |
| [service.stop](#servicestop) | Stop a service | ROOT |

<a id="servicelist"></a>

## service.list

List all services

`/api/v1/service/list`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.total/running/services`. Entries name/state/phase/healthy/start_time_ms/start_duration_ms.

<a id="servicerestart"></a>

## service.restart

Restart a service

`/api/v1/service/restart`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `name` | string | Required | Service name obtained from service.list. | No default |

### Request example

```json
{
  "name": "SERVICE_FROM_LIST"
}
```

### Response and completion

`data.name/status`.

### Usage notes

Maintenance can interrupt network/WebUI/dependencies. Use automation.services for remote applications.

<a id="servicestart"></a>

## service.start

Start a service

`/api/v1/service/start`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `name` | string | Required | Service name obtained from service.list. | No default |

### Request example

```json
{
  "name": "SERVICE_FROM_LIST"
}
```

### Response and completion

`data.name/status`.

### Usage notes

Maintenance can interrupt network/WebUI/dependencies. Use automation.services for remote applications.

<a id="servicestatus"></a>

## service.status

Get service status

`/api/v1/service/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `name` | string | Required | Service name obtained from service.list. | No default |

### Request example

```json
{
  "name": "webui"
}
```

### Response and completion

`data.name/state/phase/healthy/start_time_ms/start_duration_ms`.

<a id="servicestop"></a>

## service.stop

Stop a service

`/api/v1/service/stop`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `name` | string | Required | Service name obtained from service.list. | No default |

### Request example

```json
{
  "name": "SERVICE_FROM_LIST"
}
```

### Response and completion

`data.name/status`.

### Usage notes

Maintenance can interrupt network/WebUI/dependencies. Use automation.services for remote applications.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
