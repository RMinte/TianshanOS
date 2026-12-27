# Application-computer network setup

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [network.lpmu_access.log](#networklpmu_accesslog) | Get the execution log for an application computer network access run | ADMIN |
| [network.lpmu_access.start](#networklpmu_accessstart) | Start application computer upstream-network access setup | ADMIN |
| [network.lpmu_access.status](#networklpmu_accessstatus) | Get application computer upstream-network access setup status | ADMIN |

<a id="networklpmu_accesslog"></a>

## network.lpmu_access.log

Get the execution log for an application computer network access run

`/api/v1/network/lpmu_access/log`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `run_id` | integer | Required | Current run number returned by start/status. | No default |
| `offset` | integer | Required | Nonnegative byte offset. Use 0 initially. | No default |

### Request example

```json
{
  "run_id": 1,
  "offset": 0
}
```

### Response and completion

`data.run_id/output/next_offset/done`. Continue at next_offset.

### Usage notes

At most 1024 bytes per chunk. Stale run_id is rejected. Done means the current log tail was read. Still inspect task status.

<a id="networklpmu_accessstart"></a>

## network.lpmu_access.start

Start application computer upstream-network access setup

`/api/v1/network/lpmu_access/start`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `sudo_password` | string | Required | A nonempty single-line sudo password for the application computer. | — |

### Request example

```json
{
  "sudo_password": "CURRENT_HOST_SUDO_PASSWORD"
}
```

### Response and completion

`data.run_id/running/stage`. Continue querying status/log.

### Usage notes

Fixed target 10.10.99.99:22. Requires saved host/key, one task at a time. Changes the remote network.

Check for `target=lpmu` in `device.usb.status` first. On `access_usb_target` check the USB route. Use a trusted connection and omit request bodies from logs.

<a id="networklpmu_accessstatus"></a>

## network.lpmu_access.status

Get application computer upstream-network access setup status

`/api/v1/network/lpmu_access/status`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `diagnostics` | boolean | Optional | Include additional timing/resource diagnostics. | false |

### Request example

```json
{}
```

### Response and completion

`data.run_id/running/stage`, transferred bytes, exit_code/reason/failure_stage, internet_confirmed/configuration_complete, output_tail/output_truncated. Diagnostics appear only when requested.

### Usage notes

Completion requires final-stage/script confirmation. Queuing or script exit 0 alone does not establish configured networking.

`run_id=0` means no recorded run. An `exit_code` of −1 at that point does not indicate a failed task.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
