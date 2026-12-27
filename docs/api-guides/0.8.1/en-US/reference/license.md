# Identity and licensing

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [license.import](#licenseimport) | Install a reviewed license | ADMIN |
| [license.preview](#licensepreview) | Preview a license | ADMIN |
| [license.status](#licensestatus) | Check activation and feature licenses | ADMIN |

<a id="licenseimport"></a>

## license.import

Install a reviewed license

`/api/v1/license/import`\
**HTTP**　POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `file` | string | Required | Full `.tslic` text encoded as a JSON string. | — |

### Request example

```json
{
  "file": "REPLACE_WITH_COMPLETE_TSLIC_TEXT"
}
```

### Response and completion

Submit the exact text you previewed. `TS_LIC_OK` indicates success. `TS_LIC_OK_PENDING_UPGRADE` leaves a feature pending. Confirm with `license.status`.

<a id="licensepreview"></a>

## license.preview

Preview a license

`/api/v1/license/preview`\
**HTTP**　POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `file` | string | Required | Full `.tslic` text encoded as a JSON string. | — |

### Request example

```json
{
  "file": "REPLACE_WITH_COMPLETE_TSLIC_TEXT"
}
```

### Response and completion

Preview only. Compare `result`, `payload`, `changes` and `current_sn`. Stop on mismatch and check the device and file.

<a id="licensestatus"></a>

## license.status

Check activation and feature licenses

`/api/v1/license/status`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

No parameters.

### Request example

```json
{}
```

### Response and completion

Check `result`. Read `identity.status` for `registered` or `unregistered`. Inspect `features[]` by ID. Each `state` is `active` or `pending_os_upgrade`. Check `min_os_version`.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
