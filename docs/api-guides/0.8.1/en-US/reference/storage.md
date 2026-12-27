# Device files

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [storage.delete](#storagedelete) | Delete file or directory | ADMIN |
| [storage.info](#storageinfo) | Get file info | ADMIN |
| [storage.list](#storagelist) | List directory contents | ADMIN |
| [storage.mkdir](#storagemkdir) | Create directory | ADMIN |
| [storage.mount](#storagemount) | Mount SD card | ADMIN |
| [storage.read](#storageread) | Read file content | ADMIN |
| [storage.rename](#storagerename) | Rename/move file | ADMIN |
| [storage.sd.inspect](#storagesdinspect) | Inspect the card and its latest operation | ADMIN |
| [storage.sd.prepare](#storagesdprepare) | Add missing folders or format an SD card | ADMIN |
| [storage.status](#storagestatus) | Get storage status | Public |
| [storage.unmount](#storageunmount) | Unmount SD card | ADMIN |

<a id="storagedelete"></a>

## storage.delete

Delete file or directory

`/api/v1/storage/delete`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

> This action can interrupt a service or change stored data. Check the target and recovery procedure first.

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `path` | string | Required | Absolute device path. Managed configuration and sensitive files have additional restrictions. | No default |

### Request example

```json
{
  "path": "/sdcard/example.txt"
}
```

### Response and completion

`data.deleted` contains the deleted path.

### Usage notes

Allows permitted paths under /sdcard/, /spiffs/, and /www/. Directories may be deleted recursively. Managed configuration and storage roots remain protected.

<a id="storageinfo"></a>

## storage.info

Get file info

`/api/v1/storage/info`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `path` | string | Required | Absolute device path. Managed configuration and sensitive files have additional restrictions. | No default |

### Request example

```json
{
  "path": "/sdcard/example.txt"
}
```

### Response and completion

`data.path/name/type/size/modified`. Modified is filesystem Unix seconds.

<a id="storagelist"></a>

## storage.list

List directory contents

`/api/v1/storage/list`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `path` | string | Optional | Absolute directory path. | /sdcard |
| `recursive` | boolean | Optional | Recursion is unimplemented. Even true lists only this directory. Prefer omission. | false |

### Request example

```json
{
  "path": "/sdcard"
}
```

### Response and completion

Read `data.entries[]` for `name/type/size`. One level per request. The gallery opens `/sdcard/images`. This API defaults to `/sdcard`.

<a id="storagemkdir"></a>

## storage.mkdir

Create directory

`/api/v1/storage/mkdir`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `path` | string | Required | Absolute device path. Managed configuration and sensitive files have additional restrictions. | No default |

### Request example

```json
{
  "path": "/sdcard/example"
}
```

### Response and completion

`data.created` contains the directory path.

<a id="storagemount"></a>

## storage.mount

Mount SD card

`/api/v1/storage/mount`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Check `status=mounted` and `path`. Use the existing mount when already mounted.

<a id="storageread"></a>

## storage.read

Read file content

`/api/v1/storage/read`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `path` | string | Required | Absolute device path. Managed configuration and sensitive files have additional restrictions. | No default |

### Request example

```json
{
  "path": "/sdcard/example.txt"
}
```

### Response and completion

Maximum 8192 bytes. When `data.type=json`, `content` is a parsed JSON value. For `type=text` it is a string. `size` is measured in bytes. For larger or binary files use [file/download](../http.md).

<a id="storagerename"></a>

## storage.rename

Rename/move file

`/api/v1/storage/rename`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `from` | string | Required | Original absolute path. | No default |
| `to` | string | Required | Destination absolute path. | No default |

### Request example

```json
{
  "from": "/sdcard/example.txt",
  "to": "/sdcard/renamed.txt"
}
```

### Response and completion

`data.from/to`.

### Usage notes

Both paths must be within permitted /sdcard/, /spiffs/, or /www/ locations and pass managed-path checks. Filesystem and mount state can still limit moves.

<a id="storagesdinspect"></a>

## storage.sd.inspect

Inspect the card and its latest operation

`/api/v1/storage/sd/inspect`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `probe` | boolean | Optional | Probe an unmounted card. Use `probe=1` in a query. | false |
| `status` | boolean | Optional | Only return operation details. Takes precedence over probe. | false |

### Request example

```json
{}
```

### Response and completion

Check `media_state`, `mounted`, `card_id` and `actions.fill/format`. Capacity and free space are in bytes and can be null. `status=1` returns only the latest `operation`, if any.

<a id="storagesdprepare"></a>

## storage.sd.prepare

Add missing folders or format an SD card

`/api/v1/storage/sd/prepare`\
**HTTP**　POST\
**Minimum access**　ADMIN · Formatting also requires ROOT and maintenance lock off

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `card_id` | string | Required | Nine-character card ID from the latest inspection. | — |
| `mode` | string | Required | `fill` adds missing folders. `format` erases and initializes the whole card. | — |
| `confirm_erase` | boolean | Required for format | Formatting requires true, ROOT and maintenance lock off. | — |

### Request example

```json
{
  "card_id": "CARD_ID_1",
  "mode": "fill"
}
```

### Response and completion

Replace the sample ID. Filling normally returns the result immediately. Formatting runs in the background. Retain `operation.seq` and call `GET /api/v1/storage/sd/inspect?status=1`. Match the card and sequence before reading `running` and `result`. Inspect `reason`, `failed_phase` and `failed_item` on failure or partial completion.

<a id="storagestatus"></a>

## storage.status

Get storage status

`/api/v1/storage/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.sd/spiffs` with mounted and available path.

<a id="storageunmount"></a>

## storage.unmount

Unmount SD card

`/api/v1/storage/unmount`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Wait for `data.status=unmounted` before removing the card. If automation uses the SD card as its active source, turn off maintenance lock and use root. Wait on `sd_prepare_running`, `sd_ota_running`, `sd_font_in_use` or `storage_busy`.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
