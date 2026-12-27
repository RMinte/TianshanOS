# Updates and recovery

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [ota.abort](#otaabort) | Request firmware update cancellation | ADMIN |
| [ota.partitions](#otapartitions) | Inspect update partitions | Public |
| [ota.progress](#otaprogress) | Read firmware update progress | READ |
| [ota.rollback](#otarollback) | Roll back firmware | ADMIN |
| [ota.server.get](#otaserverget) | Read update-server configuration | READ |
| [ota.server.set](#otaserverset) | Set update-server configuration | ADMIN |
| [ota.start_file](#otastart_file) | Start firmware update from SD | ADMIN |
| [ota.start_url](#otastart_url) | Start firmware update from a URL | ADMIN |
| [ota.status](#otastatus) | Read firmware update status | READ |
| [ota.test_connection](#otatest_connection) | Probe an update URL | ADMIN |
| [ota.upgrade_file](#otaupgrade_file) | Compatibility alias for ota.start_file | ADMIN |
| [ota.upgrade_url](#otaupgrade_url) | Compatibility alias for ota.start_url | ADMIN |
| [ota.upload_abort](#otaupload_abort) | Abort firmware upload control | ADMIN |
| [ota.upload_begin](#otaupload_begin) | Begin firmware upload control | ADMIN |
| [ota.upload_end](#otaupload_end) | Finish firmware upload control | ADMIN |
| [ota.validate](#otavalidate) | Confirm healthy running firmware | ADMIN |
| [ota.version](#otaversion) | Read firmware version | Public |
| [ota.www.abort](#otawwwabort) | Request WWW update cancellation | ADMIN |
| [ota.www.progress](#otawwwprogress) | Read WWW update progress | READ |
| [ota.www.start](#otawwwstart) | Start WWW update from a URL | ADMIN |
| [ota.www.start_sdcard](#otawwwstart_sdcard) | Start WWW update from SD | ADMIN |

<a id="otaabort"></a>

## ota.abort

Request firmware update cancellation

`/api/v1/ota/abort`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.aborted`=true. Read the corresponding progress to confirm state.

### Usage notes

Acts on the current update, not a private task. Do not immediately start another update while state is unclear.

<a id="otapartitions"></a>

## ota.partitions

Inspect update partitions

`/api/v1/ota/partitions`\
**HTTP**　GET / POST\
**Minimum access**　Public · Full partition details require READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Public reads return `running.label/version/project`. Use a READ session for partition details, `direct_upload`, `www_capacity` in bytes, `can_rollback`, `reboot_pending`, `sd_mounted` and `recovery_pending`. Null means unknown. Retry the check later if `sd_busy` is present. See [updates](../transfers.md).

<a id="otaprogress"></a>

## ota.progress

Read firmware update progress

`/api/v1/ota/progress`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

See the shared [data model](../response-models.md#ota).

### Request example

```json
{}
```

### Response and completion

`data.state/percent/total_size/received_size/message`. State is idle/checking/downloading/verifying/writing/pending_reboot/error.

### Usage notes

This is device-wide progress, not a per-login task result. Poll after starting. 100 percent alone does not prove the device is running the new version.

<a id="otarollback"></a>

## ota.rollback

Roll back firmware

`/api/v1/ota/rollback`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

> This action can interrupt a service or change stored data. Check the target and recovery procedure first.

### Parameters

No business parameters.

See the shared [data model](../response-models.md#ota).

### Request example

```json
{}
```

### Response and completion

Attempts to select the rollback partition and restart. The connection may close before a response. If returned, `data.rolling_back`=true.

### Usage notes

First check ota.partitions.can_rollback. Log in again after rollback and verify version/configuration compatibility. `no_reboot` is not supported.

<a id="otaserverget"></a>

## ota.server.get

Read update-server configuration

`/api/v1/ota/server/get`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

ADMIN can read `data.url/configured`. Lower roles receive configured only.

<a id="otaserverset"></a>

## ota.server.set

Set update-server configuration

`/api/v1/ota/server/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `url` | string | Required | Server URL up to 255 bytes. An empty string restores `https://ota.rminte.com`. | — |
| `save` | boolean | Optional | Persist the server address. | false |

### Request example

```json
{
  "url": "https://updates.example.com",
  "save": false
}
```

### Response and completion

`data.url/saved`.

### Usage notes

Setting the address does not start an update. The WWW URL can be derived from this address.

<a id="otastart_file"></a>

## ota.start_file

Start firmware update from SD

`/api/v1/ota/start_file`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `file` | string | file or path required | Absolute firmware file path. Prefer file. | No default |
| `path` | string | Optional | Alias of file. | Not supplied |
| `auto_reboot` | boolean | Optional | Restart automatically after firmware completion. | true |
| `no_reboot` | boolean | Optional | Inverse alias of auto_reboot. Overrides it when supplied. | Do not override |
| `allow_downgrade` | boolean | Optional | Allow an older version. Image validation still applies. | false |
| `skip_verify` | boolean | Optional | Compatibility option for SD files. There is no TLS connection. It does not bypass firmware completeness checks. | false |

See the shared [data model](../response-models.md#ota).

### Request example

```json
{
  "file": "/sdcard/firmware.bin",
  "no_reboot": true
}
```

### Response and completion

`data.started/path`.

### Usage notes

Start success means the request began. Read ota.progress and verify ota.status after restart. Use a complete image for this hardware and partition layout.

<a id="otastart_url"></a>

## ota.start_url

Start firmware update from a URL

`/api/v1/ota/start_url`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `url` | string | Required | HTTP or HTTPS URL of the complete firmware image, at most 2048 bytes. | No default |
| `auto_reboot` | boolean | Optional | Restart automatically after firmware completion. | true |
| `no_reboot` | boolean | Optional | Inverse alias of auto_reboot. Overrides it when supplied. | Do not override |
| `allow_downgrade` | boolean | Optional | Allow an older version. Image validation still applies. | false |
| `skip_verify` | boolean | Optional | Requests relaxed HTTPS server checks, subject to firmware TLS settings. The connection may still fail. Image completeness checks remain. Normally keep false. | false |

See the shared [data model](../response-models.md#ota).

### Request example

```json
{
  "url": "http://updates.example.com/firmware.bin",
  "no_reboot": true
}
```

### Response and completion

`data.started/url`.

### Usage notes

Start success means the request began. Read ota.progress and verify ota.status after restart. Use a complete image for this hardware and partition layout.

<a id="otastatus"></a>

## ota.status

Read firmware update status

`/api/v1/ota/status`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.state/running/next/pending_verify`. `rollback_timeout` when verification is pending. Partitions include label/address/size and available version information.

### Usage notes

size is bytes. After writing, restart and confirm the running version.

<a id="otatest_connection"></a>

## ota.test_connection

Probe an update URL

`/api/v1/ota/test_connection`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `url` | string | Required | Update-file URL to probe. | No default |

### Request example

```json
{
  "url": "http://updates.example.com/firmware.bin"
}
```

### Response and completion

data contains success and connection diagnostics.

### Usage notes

Makes a real network request. Connectivity does not establish image installability.

<a id="otaupgrade_file"></a>

## ota.upgrade_file

Compatibility alias for ota.start_file

`/api/v1/ota/upgrade_file`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `file` | string | file or path required | Absolute firmware file path. Prefer file. | No default |
| `path` | string | Optional | Alias of file. | Not supplied |
| `auto_reboot` | boolean | Optional | Restart automatically after firmware completion. | true |
| `no_reboot` | boolean | Optional | Inverse alias of auto_reboot. Overrides it when supplied. | Do not override |
| `allow_downgrade` | boolean | Optional | Allow an older version. Image validation still applies. | false |
| `skip_verify` | boolean | Optional | Compatibility option for SD files. There is no TLS connection. It does not bypass firmware completeness checks. | false |

See the shared [data model](../response-models.md#ota).

### Request example

```json
{
  "file": "/sdcard/firmware.bin",
  "no_reboot": true
}
```

### Response and completion

`data.started/path`.

### Usage notes

Compatibility alias with the parameters, permissions, and results of ota.start_file.

<a id="otaupgrade_url"></a>

## ota.upgrade_url

Compatibility alias for ota.start_url

`/api/v1/ota/upgrade_url`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `url` | string | Required | HTTP or HTTPS URL of the complete firmware image, at most 2048 bytes. | No default |
| `auto_reboot` | boolean | Optional | Restart automatically after firmware completion. | true |
| `no_reboot` | boolean | Optional | Inverse alias of auto_reboot. Overrides it when supplied. | Do not override |
| `allow_downgrade` | boolean | Optional | Allow an older version. Image validation still applies. | false |
| `skip_verify` | boolean | Optional | Requests relaxed HTTPS server checks, subject to firmware TLS settings. The connection may still fail. Image completeness checks remain. Normally keep false. | false |

See the shared [data model](../response-models.md#ota).

### Request example

```json
{
  "url": "http://updates.example.com/firmware.bin",
  "no_reboot": true
}
```

### Response and completion

`data.started/url`.

### Usage notes

Compatibility alias with the parameters, permissions, and results of ota.start_url.

<a id="otaupload_abort"></a>

## ota.upload_abort

Abort firmware upload control

`/api/v1/ota/upload_abort`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.aborted`.

<a id="otaupload_begin"></a>

## ota.upload_begin

Begin firmware upload control

`/api/v1/ota/upload_begin`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `size` | integer | Required | Positive total firmware byte count, also limited by the target partition. | No default |

### Request example

```json
{
  "size": 1048576
}
```

### Response and completion

`data.ready/expected_size`.

### Usage notes

This controls an upload. There is no public upload_write API for data, so begin/end alone cannot transfer firmware. Ordinary integrations should use the complete-file binary route.

<a id="otaupload_end"></a>

## ota.upload_end

Finish firmware upload control

`/api/v1/ota/upload_end`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `auto_reboot` | boolean | Optional | Restart automatically on completion. | true |

### Request example

```json
{
  "auto_reboot": false
}
```

### Response and completion

`data.completed/reboot_pending`.

### Usage notes

Requires an active upload with complete data. Fails when no upload is active.

<a id="otavalidate"></a>

## ota.validate

Confirm healthy running firmware

`/api/v1/ota/validate`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.validated`.

### Usage notes

Confirmation changes rollback state. First confirm the running version and application health.

<a id="otaversion"></a>

## ota.version

Read firmware version

`/api/v1/ota/version`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.version/project/compile_date/compile_time/idf_version`.

<a id="otawwwabort"></a>

## ota.www.abort

Request WWW update cancellation

`/api/v1/ota/www/abort`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.aborted`=true. Read the corresponding progress to confirm state.

### Usage notes

Acts on the current update, not a private task. Do not immediately start another update while state is unclear.

Only request cancellation during a download when `ota.www.progress` reports `can_abort=true`.

<a id="otawwwprogress"></a>

## ota.www.progress

Read WWW update progress

`/api/v1/ota/www/progress`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

See the shared [data model](../response-models.md#ota).

### Request example

```json
{}
```

### Response and completion

`data.state/percent/total/received/message/running`. Completion uses state=completed and running=false.

### Usage notes

This is device-wide progress, not a per-login task result. Poll after starting. 100 percent alone does not prove the device is running the new version.

Only request cancellation during a download when `ota.www.progress` reports `can_abort=true`.

<a id="otawwwstart"></a>

## ota.www.start

Start WWW update from a URL

`/api/v1/ota/www/start`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `url` | string | Optional | HTTP or HTTPS URL of www.bin. Limit the complete URL to 255 bytes. Longer input may not be retained in full. | Derived from configured update server |
| `skip_verify` | boolean | Optional | Requests relaxed HTTPS server checks, subject to firmware TLS settings. The connection may still fail. Image completeness checks remain. Normally keep false. | false |

See the shared [data model](../response-models.md#ota).

### Request example

```json
{
  "url": "http://updates.example.com/www.bin"
}
```

### Response and completion

`data.status`=started/url.

### Usage notes

Use the complete www.bin matching the firmware, not an individual HTML file. Then read ota.www.progress.

<a id="otawwwstart_sdcard"></a>

## ota.www.start_sdcard

Start WWW update from SD

`/api/v1/ota/www/start_sdcard`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `file` | string | Required | Absolute file path of the WWW image. Limit it to 255 bytes. Longer input may not be retained in full. | No default |

See the shared [data model](../response-models.md#ota).

### Request example

```json
{
  "file": "/sdcard/www.bin"
}
```

### Response and completion

`data.status`=started/file.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
