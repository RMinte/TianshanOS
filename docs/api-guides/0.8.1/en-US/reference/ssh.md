# SSH connections and commands

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [ssh.cancel](#sshcancel) | Cancel running SSH exec session | ROOT |
| [ssh.commands.add](#sshcommandsadd) | Add a new SSH command | ROOT |
| [ssh.commands.get](#sshcommandsget) | Get SSH command configuration by ID | READ |
| [ssh.commands.list](#sshcommandslist) | List all SSH command configurations | READ |
| [ssh.commands.remove](#sshcommandsremove) | Remove SSH command configuration | ROOT |
| [ssh.commands.update](#sshcommandsupdate) | Update an existing SSH command | ROOT |
| [ssh.copyid](#sshcopyid) | Deploy public key to remote server | ADMIN |
| [ssh.exec](#sshexec) | Execute remote command via SSH | ROOT |
| [ssh.exec_status](#sshexec_status) | Read owned current or latest SSH result | ROOT |
| [ssh.exec_stream](#sshexec_stream) | Execute remote command with streaming output via WebSocket | ROOT |
| [ssh.hosts.add](#sshhostsadd) | Add SSH host configuration | ADMIN |
| [ssh.hosts.get](#sshhostsget) | Get SSH host configuration by ID | READ |
| [ssh.hosts.list](#sshhostslist) | List all SSH host configurations | READ |
| [ssh.hosts.remove](#sshhostsremove) | Remove SSH host configuration | ADMIN |
| [ssh.hosts.update](#sshhostsupdate) | Update an existing SSH host | ADMIN |
| [ssh.keygen](#sshkeygen) | Generate SSH key pair | ADMIN |
| [ssh.revoke](#sshrevoke) | Revoke (remove) deployed public key from remote server | ADMIN |
| [ssh.services.start](#sshservicesstart) | Start a stored managed service | ADMIN |
| [ssh.test](#sshtest) | Test SSH connection | ADMIN |

<a id="sshcancel"></a>

## ssh.cancel

Cancel running SSH exec session

`/api/v1/ssh/cancel`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `session_id` | integer | Required | Execution ID returned by ssh.exec_stream. | No default |
| `boot_id` | string | Optional | When supplied with result_key, must match the start receipt. The initiating login session may omit both. | No default |
| `result_key` | string | Optional | Private receipt key supplied together with boot_id. | No default |

### Request example

```json
{
  "session_id": 1
}
```

### Response and completion

`data.cancelled`=true accepts cancellation intent. Continue querying final status.

### Usage notes

Requires the initiating login session. Another root session cannot cancel it. A supplied receipt is still checked as a complete matching pair. `cancelled` acknowledges intent only. `exec_status` still needs the complete receipt.

<a id="sshcommandsadd"></a>

## ssh.commands.add

Add a new SSH command

`/api/v1/ssh/commands/add`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#ssh-commands).

### Request example

```json
{
  "id": "example-command",
  "host_id": "example-host",
  "name": "Read OS",
  "command": "uname -a",
  "timeout_sec": 30,
  "enabled": true,
  "service_mode": false,
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Use a new ID when adding an object. For updates, read the existing object first. See the linked configuration model.

<a id="sshcommandsget"></a>

## ssh.commands.get

Get SSH command configuration by ID

`/api/v1/ssh/commands/get`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |

See the shared [data model](../configuration-models.md#ssh-commands).

### Request example

```json
{
  "id": "example"
}
```

### Response and completion

One SSH command and active_version. Sensitive fields are hidden below ADMIN.

<a id="sshcommandslist"></a>

## ssh.commands.list

List all SSH command configurations

`/api/v1/ssh/commands/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `offset` | integer | Optional | Nonnegative return offset. | 0 |
| `limit` | integer | Optional | Return count. Omission does not request truncation. | All |
| `host_id` | string | Optional | Filter by saved host ID. | All |

See the shared [data model](../configuration-models.md#ssh-commands).

### Request example

```json
{}
```

### Response and completion

`data.commands/count/total/active_version/load_error/paused`. Sessions below ADMIN receive a summary.

<a id="sshcommandsremove"></a>

## ssh.commands.remove

Remove SSH command configuration

`/api/v1/ssh/commands/remove`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `preview` | boolean | Optional | true previews impact. `false` performs deletion. | false |
| `replacement_id` | string | Optional | Replacement object ID for dependent references. | None |
| `mode` | string | Optional | cascade requests cascade handling. Choose one strategy rather than combining force/replacement. | Ordinary deletion |
| `force` | boolean | Optional | Force deletion of a referenced object only after previewing impact. | false |
| `pause_automation` | boolean | Optional | Pause automation before handling. | false |

See the shared [data model](../configuration-models.md#ssh-commands).

### Request example

```json
{
  "id": "example",
  "active_version": "CURRENT_VERSION",
  "preview": true
}
```

### Response and completion

[Configuration result](../response-models.md#config-result) plus impact describing references affected.

### Usage notes

Deleting local definitions does not automatically stop remote programs or revoke public keys.

<a id="sshcommandsupdate"></a>

## ssh.commands.update

Update an existing SSH command

`/api/v1/ssh/commands/update`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#ssh-commands).

### Request example

```json
{
  "id": "example-command",
  "host_id": "example-host",
  "name": "Read OS",
  "command": "uname -a",
  "timeout_sec": 30,
  "enabled": true,
  "service_mode": false,
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Use a new ID when adding an object. For updates, read the existing object first. See the linked configuration model.

<a id="sshcopyid"></a>

## ssh.copyid

Deploy public key to remote server

`/api/v1/ssh/copyid`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | Remote address. | No default |
| `user` | string | Required | Remote account. | No default |
| `port` | integer | Optional | SSH port. | 22 |
| `password` | string | Required | Password for this remote authentication. | No default |
| `keyid` | string | Required | Local key ID whose public key is being deployed/revoked. | No default |
| `trust_new` | boolean | Optional | Accept a new host only after independent verification. | false |
| `accept_changed` | boolean | Optional | Accept a changed host fingerprint only after verification. | false |
| `confirmed_fingerprint` | string | Optional | Verified fingerprint matching the host being confirmed. | None |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `verify` | boolean | Optional | Verify after deployment. | true |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "password": "REMOTE_PASSWORD",
  "keyid": "example-key",
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

`data.deployed/verified/registered/registration_error`, host_id and host/key details. Check remote deployment separately from local registration.

### Usage notes

Remote deployment can succeed while local registration fails. Do not immediately install again.

<a id="sshexec"></a>

## ssh.exec

Execute remote command via SSH

`/api/v1/ssh/exec`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | SSH host address. | No default |
| `user` | string | Required | Remote username. | No default |
| `port` | integer | Optional | Port 1-65535. | 22 |
| `password` | string | Authentication alternative | Password for this remote login, not the TianshanOS account. | None |
| `keyid` | string | Authentication alternative | Saved SSH private-key ID on the device. | None |
| `keypath` | string | Supported immediate-call authentication alternative | Device private-key path. Support varies by entry point. | None |
| `command` | string | Required | Remote command text. | No default |
| `timeout_ms` | integer | Optional | Connection/execution deadline in milliseconds. | SSH default |
| `trust_new` | boolean | Optional | Accept a new host only after independent verification. | false |
| `accept_changed` | boolean | Optional | Accept a changed host fingerprint only after verification. | false |
| `confirmed_fingerprint` | string | Optional | Verified fingerprint matching the host being confirmed. | None |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "command": "uname -a"
}
```

### Response and completion

`data.stdout/stderr/exit_code/host_status/fingerprint`. Check exit code and application output.

### Usage notes

Unknown/changed fingerprints return confirmation information. Verify before accepting. A nonzero remote exit code need not make top-level code nonzero.

<a id="sshexec_status"></a>

## ssh.exec_status

Read owned current or latest SSH result

`/api/v1/ssh/exec_status`\
**HTTP**　GET / POST\
**Minimum access**　ROOT

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `session_id` | integer | Required | Execution ID returned by ssh.exec_stream. | No default |
| `boot_id` | string | Required | 32-character hexadecimal boot identity from the receipt. | No default |
| `result_key` | string | Required | 32-character hexadecimal result credential from the receipt. | No default |

### Request example

```json
{
  "session_id": 1,
  "boot_id": "00000000000000000000000000000000",
  "result_key": "00000000000000000000000000000000"
}
```

### Response and completion

data uses WebSocket result format: ssh_exec_running while active, ssh_exec_done/cancelled/error at termination. Check status/exit_code/success and output completeness.

### Usage notes

Requires the initiating session and correct receipt. Zero-filled sample values show shape only. Use the actual start response. Querying does not rerun the command.

<a id="sshexec_stream"></a>

## ssh.exec_stream

Execute remote command with streaming output via WebSocket

`/api/v1/ssh/exec_stream`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | SSH host address. | No default |
| `user` | string | Required | Remote username. | No default |
| `port` | integer | Optional | Port 1-65535. | 22 |
| `password` | string | Authentication alternative | Password for this remote login, not the TianshanOS account. | None |
| `keyid` | string | Authentication alternative | Saved SSH private-key ID on the device. | None |
| `command` | string | Required | Command text. | No default |
| `expect_pattern` | string | Optional | Success-match pattern. | Unchanged |
| `fail_pattern` | string | Optional | Failure-match pattern. | Unchanged |
| `extract_pattern` | string | Optional | Output-extraction pattern. | Unchanged |
| `var_name` | string | Optional | Result-variable prefix. | Unchanged |
| `timeout` | integer | Optional | Milliseconds here, unlike saved-command timeout_sec. | Default execution deadline |
| `collect_output` | boolean | Optional | Retain collected output. | true |
| `max_output_size` | integer | Optional | Output-collection limit in bytes. | Device default |
| `stop_on_match` | boolean | Optional | Stop after a match. | false |
| `command_id` | string | Optional pair with command_instance | Associated saved-command ID. | None |
| `command_instance` | string | Optional pair with command_id | 16-character lowercase hexadecimal identity matching runtime_instance from the list. | None |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "command": "uname -a",
  "collect_output": true
}
```

### Response and completion

`data.session_id/boot_id/result_key`. Preserve the receipt before consuming WebSocket results or querying ssh.exec_status.

### Usage notes

Exclusive streaming slot. No generic keypath authentication here. Verify ownership, terminal status, and output completeness.

<a id="sshhostsadd"></a>

## ssh.hosts.add

Add SSH host configuration

`/api/v1/ssh/hosts/add`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#ssh-hosts).

### Request example

```json
{
  "id": "example-host",
  "host": "192.0.2.20",
  "port": 22,
  "username": "YOUR_USER",
  "auth_type": "key",
  "keyid": "example-key",
  "enabled": true,
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Use a new ID when adding an object. For updates, read the existing object first. See the linked configuration model.

<a id="sshhostsget"></a>

## ssh.hosts.get

Get SSH host configuration by ID

`/api/v1/ssh/hosts/get`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |

See the shared [data model](../configuration-models.md#ssh-hosts).

### Request example

```json
{
  "id": "example"
}
```

### Response and completion

One host and active_version. Sensitive fields are hidden below ADMIN.

<a id="sshhostslist"></a>

## ssh.hosts.list

List all SSH host configurations

`/api/v1/ssh/hosts/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `offset` | integer | Optional | Nonnegative return offset. | 0 |
| `limit` | integer | Optional | Return count. Omission does not request truncation. | All |

See the shared [data model](../configuration-models.md#ssh-hosts).

### Request example

```json
{}
```

### Response and completion

`data.hosts/count/total/active_version/load_error/paused`. Sessions below ADMIN receive a summary.

<a id="sshhostsremove"></a>

## ssh.hosts.remove

Remove SSH host configuration

`/api/v1/ssh/hosts/remove`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `preview` | boolean | Optional | true previews impact. `false` performs deletion. | false |
| `replacement_id` | string | Optional | Replacement object ID for dependent references. | None |
| `mode` | string | Optional | cascade requests cascade handling. Choose one strategy rather than combining force/replacement. | Ordinary deletion |
| `force` | boolean | Optional | Force deletion of a referenced object only after previewing impact. | false |
| `pause_automation` | boolean | Optional | Pause automation before handling. | false |

See the shared [data model](../configuration-models.md#ssh-hosts).

### Request example

```json
{
  "id": "example",
  "active_version": "CURRENT_VERSION",
  "preview": true
}
```

### Response and completion

[Configuration result](../response-models.md#config-result) plus impact describing references affected.

### Usage notes

Deleting local definitions does not automatically stop remote programs or revoke public keys.

<a id="sshhostsupdate"></a>

## ssh.hosts.update

Update an existing SSH host

`/api/v1/ssh/hosts/update`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#ssh-hosts).

### Request example

```json
{
  "id": "example-host",
  "host": "192.0.2.20",
  "port": 22,
  "username": "YOUR_USER",
  "auth_type": "key",
  "keyid": "example-key",
  "enabled": true,
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Use a new ID when adding an object. For updates, read the existing object first. See the linked configuration model.

<a id="sshkeygen"></a>

## ssh.keygen

Generate SSH key pair

`/api/v1/ssh/keygen`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Key ID. | No default |
| `type` | string | Optional | Key type accepted here, such as rsa2048/rsa4096/ec256/ec384. | rsa2048 |
| `comment` | string | Optional | Public-key comment. | Empty |

### Request example

```json
{
  "id": "example-key",
  "type": "ec256"
}
```

### Response and completion

`data.id/type/public_key`.

### Usage notes

Prefer key.generate for new integrations. Supported parameters differ.

<a id="sshrevoke"></a>

## ssh.revoke

Revoke (remove) deployed public key from remote server

`/api/v1/ssh/revoke`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | Remote address. | No default |
| `user` | string | Required | Remote account. | No default |
| `port` | integer | Optional | SSH port. | 22 |
| `password` | string | Required | Password for this remote authentication. | No default |
| `keyid` | string | Required | Local key ID whose public key is being deployed/revoked. | No default |
| `trust_new` | boolean | Optional | Accept a new host only after independent verification. | false |
| `accept_changed` | boolean | Optional | Accept a changed host fingerprint only after verification. | false |
| `confirmed_fingerprint` | string | Optional | Verified fingerprint matching the host being confirmed. | None |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "password": "REMOTE_PASSWORD",
  "keyid": "example-key"
}
```

### Response and completion

`data.revoked/found/removed_count` and remote details.

### Usage notes

Removes the specified public key only, not local keys, host definitions, or remote processes.

<a id="sshservicesstart"></a>

## ssh.services.start

Start a stored managed service

`/api/v1/ssh/services/start`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `command_id` | string | Required | Saved command ID configured as a managed service. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

### Request example

```json
{
  "command_id": "example-service",
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

`data.operation_id/run_id`. `verify` with automation.services.status.

### Usage notes

Uses saved configuration. Distinguish process running from application ready even after call success.

<a id="sshtest"></a>

## ssh.test

Test SSH connection

`/api/v1/ssh/test`\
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
| `trust_new` | boolean | Optional | Accept a new host only after independent verification. | false |
| `accept_changed` | boolean | Optional | Accept a changed host fingerprint only after verification. | false |
| `confirmed_fingerprint` | string | Optional | Verified fingerprint matching the host being confirmed. | None |
| `timeout_ms` | integer | Optional | Connection timeout in milliseconds. | Device default |

### Request example

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key"
}
```

### Response and completion

`data.success/host/port/user/host_status/fingerprint`. Connection failure may include stage/reason/error and fingerprints.

### Usage notes

Establishes connection/authentication conditions, not the usability of every remote command/service.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
