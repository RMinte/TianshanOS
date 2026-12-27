# Remote files

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [sftp.get](#sftpget) | Download file via SFTP | ADMIN |
| [sftp.ls](#sftpls) | List remote directory via SFTP | ADMIN |
| [sftp.mkdir](#sftpmkdir) | Create remote directory via SFTP | ADMIN |
| [sftp.put](#sftpput) | Upload file via SFTP | ADMIN |
| [sftp.rm](#sftprm) | Delete remote file via SFTP | ADMIN |
| [sftp.stat](#sftpstat) | Get remote file information via SFTP | ADMIN |

<a id="sftpget"></a>

## sftp.get

Download file via SFTP

`/api/v1/sftp/get`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | SSH host address. | No default |
| `user` | string | Required | Remote username. | No default |
| `port` | integer | Optional | Port 1-65535. | 22 |
| `password` | string | Authentication alternative | Password for this remote login, not the TianshanOS account. | None |
| `keyid` | string | Authentication alternative | Saved SSH private-key ID on the device. | None |
| `keypath` | string | Supported immediate-call authentication alternative | Device private-key path. Support varies by entry point. | None |
| `remote` | string | Required | Absolute remote file path. | No default |
| `local` | string | Required | Absolute local device file path. | No default |
| `timeout` | integer | Optional | Whole seconds, 1–4294967. SSH `timeout_ms` uses milliseconds. | Device default |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "remote": "/tmp/example.txt",
  "local": "/sdcard/example.txt"
}
```

### Response and completion

`data.remote/local/success`. Writes a local device file.

### Usage notes

Requires verified remote host trust and authentication. Failures do not automatically accept fingerprints. `get` has local write restrictions. `put` sends local content remotely.

<a id="sftpls"></a>

## sftp.ls

List remote directory via SFTP

`/api/v1/sftp/ls`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | SSH host address. | No default |
| `user` | string | Required | Remote username. | No default |
| `port` | integer | Optional | Port 1-65535. | 22 |
| `password` | string | Authentication alternative | Password for this remote login, not the TianshanOS account. | None |
| `keyid` | string | Authentication alternative | Saved SSH private-key ID on the device. | None |
| `keypath` | string | Supported immediate-call authentication alternative | Device private-key path. Support varies by entry point. | None |
| `path` | string | Required | Remote directory/file path. | No default |
| `timeout` | integer | Optional | Whole seconds, 1–4294967. SSH `timeout_ms` uses milliseconds. | Device default |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "path": "/tmp"
}
```

### Response and completion

`data.path/files`. Entries name/size/is_dir/mtime/permissions.

### Usage notes

Requires verified remote host trust and authentication. Failures do not automatically accept fingerprints. `get` has local write restrictions. `put` sends local content remotely.

<a id="sftpmkdir"></a>

## sftp.mkdir

Create remote directory via SFTP

`/api/v1/sftp/mkdir`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | SSH host address. | No default |
| `user` | string | Required | Remote username. | No default |
| `port` | integer | Optional | Port 1-65535. | 22 |
| `password` | string | Authentication alternative | Password for this remote login, not the TianshanOS account. | None |
| `keyid` | string | Authentication alternative | Saved SSH private-key ID on the device. | None |
| `keypath` | string | Supported immediate-call authentication alternative | Device private-key path. Support varies by entry point. | None |
| `path` | string | Required | Remote directory/file path. | No default |
| `mode` | integer | Optional | Permission bits as a decimal JSON integer. Octal 0755 is decimal 493. | 493 |
| `timeout` | integer | Optional | Whole seconds, 1–4294967. SSH `timeout_ms` uses milliseconds. | Device default |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "path": "/tmp"
}
```

### Response and completion

`data.path/created`.

### Usage notes

Requires verified remote host trust and authentication. Failures do not automatically accept fingerprints. `get` has local write restrictions. `put` sends local content remotely.

<a id="sftpput"></a>

## sftp.put

Upload file via SFTP

`/api/v1/sftp/put`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | SSH host address. | No default |
| `user` | string | Required | Remote username. | No default |
| `port` | integer | Optional | Port 1-65535. | 22 |
| `password` | string | Authentication alternative | Password for this remote login, not the TianshanOS account. | None |
| `keyid` | string | Authentication alternative | Saved SSH private-key ID on the device. | None |
| `keypath` | string | Supported immediate-call authentication alternative | Device private-key path. Support varies by entry point. | None |
| `remote` | string | Required | Absolute remote file path. | No default |
| `local` | string | Required | Absolute local device file path. | No default |
| `timeout` | integer | Optional | Whole seconds, 1–4294967. SSH `timeout_ms` uses milliseconds. | Device default |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "remote": "/tmp/example.txt",
  "local": "/sdcard/example.txt"
}
```

### Response and completion

`data.remote/local/success`. Writes a remote file.

### Usage notes

Requires verified remote host trust and authentication. Failures do not automatically accept fingerprints. `get` has local write restrictions. `put` sends local content remotely.

<a id="sftprm"></a>

## sftp.rm

Delete remote file via SFTP

`/api/v1/sftp/rm`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | SSH host address. | No default |
| `user` | string | Required | Remote username. | No default |
| `port` | integer | Optional | Port 1-65535. | 22 |
| `password` | string | Authentication alternative | Password for this remote login, not the TianshanOS account. | None |
| `keyid` | string | Authentication alternative | Saved SSH private-key ID on the device. | None |
| `keypath` | string | Supported immediate-call authentication alternative | Device private-key path. Support varies by entry point. | None |
| `path` | string | Required | Remote directory/file path. | No default |
| `timeout` | integer | Optional | Whole seconds, 1–4294967. SSH `timeout_ms` uses milliseconds. | Device default |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "path": "/tmp"
}
```

### Response and completion

`data.path/deleted`.

### Usage notes

Requires verified remote host trust and authentication. Failures do not automatically accept fingerprints. `get` has local write restrictions. `put` sends local content remotely.

<a id="sftpstat"></a>

## sftp.stat

Get remote file information via SFTP

`/api/v1/sftp/stat`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | SSH host address. | No default |
| `user` | string | Required | Remote username. | No default |
| `port` | integer | Optional | Port 1-65535. | 22 |
| `password` | string | Authentication alternative | Password for this remote login, not the TianshanOS account. | None |
| `keyid` | string | Authentication alternative | Saved SSH private-key ID on the device. | None |
| `keypath` | string | Supported immediate-call authentication alternative | Device private-key path. Support varies by entry point. | None |
| `path` | string | Required | Remote directory/file path. | No default |
| `timeout` | integer | Optional | Whole seconds, 1–4294967. SSH `timeout_ms` uses milliseconds. | Device default |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "path": "/tmp"
}
```

### Response and completion

`data.path/size/is_dir/is_link/uid/gid/permissions/atime/mtime`.

### Usage notes

Requires verified remote host trust and authentication. Failures do not automatically accept fingerprints. `get` has local write restrictions. `put` sends local content remotely.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
