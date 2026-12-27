# Automation and managed services

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [automation.action.stats](#automationactionstats) | Get action execution statistics | READ |
| [automation.action.stats.reset](#automationactionstatsreset) | Reset action statistics | ADMIN |
| [automation.actions.add](#automationactionsadd) | Create a new action template | ROOT |
| [automation.actions.delete](#automationactionsdelete) | Delete an action template | ROOT |
| [automation.actions.execute](#automationactionsexecute) | Execute an action template | ADMIN |
| [automation.actions.get](#automationactionsget) | Get action template by ID | READ |
| [automation.actions.list](#automationactionslist) | List all action templates | READ |
| [automation.actions.update](#automationactionsupdate) | Update an existing action template | ROOT |
| [automation.config.apply](#automationconfigapply) | Apply the confirmed restore or source choice | ROOT |
| [automation.config.backup](#automationconfigbackup) | Save the complete emergency configuration | ROOT |
| [automation.config.enable](#automationconfigenable) | Explicitly enable or pause the current configuration | ROOT |
| [automation.config.preview](#automationconfigpreview) | Preview a configuration restore or source choice | ROOT |
| [automation.config.refresh](#automationconfigrefresh) | Check SD card once without changing the user choice | ROOT |
| [automation.config.status](#automationconfigstatus) | Current automation storage and backup status | READ |
| [automation.pause](#automationpause) | Pause automation engine | ADMIN |
| [automation.proxy.fetch](#automationproxyfetch) | Proxy fetch from external REST API | READ |
| [automation.proxy.socketio_test](#automationproxysocketio_test) | Test Socket.IO connection (v4 protocol) | ROOT |
| [automation.proxy.websocket_test](#automationproxywebsocket_test) | Test WebSocket connection | ROOT |
| [automation.reload](#automationreload) | Reload configuration | ROOT |
| [automation.resume](#automationresume) | Resume automation engine | ADMIN |
| [automation.rules.add](#automationrulesadd) | Add a new rule | ROOT |
| [automation.rules.delete](#automationrulesdelete) | Delete a rule | ROOT |
| [automation.rules.disable](#automationrulesdisable) | Disable a rule | ADMIN |
| [automation.rules.enable](#automationrulesenable) | Enable a rule | ADMIN |
| [automation.rules.get](#automationrulesget) | Get rule details by ID | READ |
| [automation.rules.list](#automationruleslist) | List all rules | READ |
| [automation.rules.trigger](#automationrulestrigger) | Manually trigger a rule | ADMIN |
| [automation.rules.update](#automationrulesupdate) | Update rule with expected revision | ROOT |
| [automation.services.list](#automationserviceslist) | List independent remote service controls | READ |
| [automation.services.status](#automationservicesstatus) | Confirm managed remote process state | READ |
| [automation.services.stop](#automationservicesstop) | Stop verified managed remote process | ADMIN |
| [automation.sources.add](#automationsourcesadd) | Add a new data source | ROOT |
| [automation.sources.add_mapping](#automationsourcesadd_mapping) | Add a field mapping to an existing data source | ROOT |
| [automation.sources.delete](#automationsourcesdelete) | Delete a data source | ROOT |
| [automation.sources.disable](#automationsourcesdisable) | Disable a data source | ADMIN |
| [automation.sources.enable](#automationsourcesenable) | Enable a data source | ADMIN |
| [automation.sources.list](#automationsourceslist) | List all data sources | READ |
| [automation.sources.remove_mapping](#automationsourcesremove_mapping) | Remove a field mapping from a data source | ROOT |
| [automation.sources.update](#automationsourcesupdate) | Update an existing data source | ROOT |
| [automation.start](#automationstart) | Start automation engine | ADMIN |
| [automation.status](#automationstatus) | Get automation engine status | READ |
| [automation.stop](#automationstop) | Stop automation engine | ADMIN |
| [automation.test.device](#automationtestdevice) | Test device control action | ADMIN |
| [automation.test.gpio](#automationtestgpio) | Test GPIO action | ADMIN |
| [automation.test.led](#automationtestled) | Test LED action | ADMIN |
| [automation.test.ssh](#automationtestssh) | Test SSH command execution | ROOT |
| [automation.variables.delete](#automationvariablesdelete) | Delete a saved user variable | ROOT |
| [automation.variables.get](#automationvariablesget) | Get variable value | READ |
| [automation.variables.list](#automationvariableslist) | List all variables | READ |
| [automation.variables.set](#automationvariablesset) | Set variable value | ROOT |

<a id="automationactionstats"></a>

## automation.action.stats

Get action execution statistics

`/api/v1/automation/action/stats`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Current action-manager runtime statistics, not a persistent audit trail.

<a id="automationactionstatsreset"></a>

## automation.action.stats.reset

Reset action statistics

`/api/v1/automation/action/stats/reset`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

code=0 reports the reset request succeeded.

<a id="automationactionsadd"></a>

## automation.actions.add

Create a new action template

`/api/v1/automation/actions/add`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#action-templates).

### Request example

```json
{
  "id": "example-action",
  "name": "Record a message",
  "enabled": true,
  "type": "log",
  "log": {
    "level": 3,
    "message": "Example action"
  },
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Use a new ID when adding an object. For updates, read the existing object first. See the linked configuration model.

<a id="automationactionsdelete"></a>

## automation.actions.delete

Delete an action template

`/api/v1/automation/actions/delete`\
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

See the shared [data model](../configuration-models.md#action-templates).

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

<a id="automationactionsexecute"></a>

## automation.actions.execute

Execute an action template

`/api/v1/automation/actions/execute`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#action-templates).

### Request example

```json
{
  "id": "example-action",
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

`data.async/status/duration_ms` and execution results. Private output is filtered for sessions below ADMIN.

### Usage notes

Executes the template's real hardware/remote effects. Continue checking the target result for asynchronous templates.

<a id="automationactionsget"></a>

## automation.actions.get

Get action template by ID

`/api/v1/automation/actions/get`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |

See the shared [data model](../configuration-models.md#action-templates).

### Request example

```json
{
  "id": "example"
}
```

### Response and completion

One action template and active_version. Sensitive fields are hidden below ADMIN.

<a id="automationactionslist"></a>

## automation.actions.list

List all action templates

`/api/v1/automation/actions/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `offset` | integer | Optional | Nonnegative return offset. | 0 |
| `limit` | integer | Optional | Return count. Omission does not request truncation. | All |

See the shared [data model](../configuration-models.md#action-templates).

### Request example

```json
{}
```

### Response and completion

`data.templates/count/total/active_version/load_error/paused`. Sessions below ADMIN receive a summary.

<a id="automationactionsupdate"></a>

## automation.actions.update

Update an existing action template

`/api/v1/automation/actions/update`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#action-templates).

### Request example

```json
{
  "id": "example-action",
  "name": "Record a message",
  "enabled": true,
  "type": "log",
  "log": {
    "level": 3,
    "message": "Example action"
  },
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Use a new ID when adding an object. For updates, read the existing object first. See the linked configuration model.

<a id="automationconfigapply"></a>

## automation.config.apply

Apply the confirmed restore or source choice

`/api/v1/automation/config/apply`\
**HTTP**　POST\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `operation` | string | Required | The same operation selected during preview. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `target_version` | string | Required | Target version returned by preview. | No default |

See the shared [data model](../response-models.md#config-result).

### Request example

```json
{
  "operation": "use_sd",
  "active_version": "CURRENT_VERSION",
  "target_version": "PREVIEW_TARGET_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Selection/recovery can replace the entire hosts/commands/rules/variables/sources set. Preview and preserve current input first.

<a id="automationconfigbackup"></a>

## automation.config.backup

Save the complete emergency configuration

`/api/v1/automation/config/backup`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../response-models.md#config-result).

### Request example

```json
{
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

<a id="automationconfigenable"></a>

## automation.config.enable

Explicitly enable or pause the current configuration

`/api/v1/automation/config/enable`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `enabled` | boolean | Required | true enables the current configuration. `false` pauses it. | No default |

See the shared [data model](../response-models.md#config-result).

### Request example

```json
{
  "active_version": "CURRENT_VERSION",
  "enabled": false
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

<a id="automationconfigpreview"></a>

## automation.config.preview

Preview a configuration restore or source choice

`/api/v1/automation/config/preview`\
**HTTP**　POST\
**Minimum access**　ROOT

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `operation` | string | Required | use_sd/save_to_sd/restore_internal. | No default |

See the shared [data model](../response-models.md#config-result).

### Request example

```json
{
  "operation": "use_sd"
}
```

### Response and completion

Preview differences, current/target versions, and selection preconditions. Apply must use the returned versions.

### Usage notes

Selection/recovery can replace the entire hosts/commands/rules/variables/sources set. Preview and preserve current input first.

<a id="automationconfigrefresh"></a>

## automation.config.refresh

Check SD card once without changing the user choice

`/api/v1/automation/config/refresh`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT

### Parameters

No business parameters.

See the shared [data model](../response-models.md#config-result).

### Request example

```json
{}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

<a id="automationconfigstatus"></a>

## automation.config.status

Current automation storage and backup status

`/api/v1/automation/config/status`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

See the shared [data model](../response-models.md#config-result).

### Request example

```json
{}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

`maintenance_locked` reports the lock state. `active_version` identifies this configuration, independently of the OS version.

<a id="automationpause"></a>

## automation.pause

Pause automation engine

`/api/v1/automation/pause`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

code=0/message reports success. Read automation.status to verify runtime state.

### Usage notes

Engine state, unfinished actions, or storage can reject requests. A stop timeout does not establish that all actions ended.

<a id="automationproxyfetch"></a>

## automation.proxy.fetch

Proxy fetch from external REST API

`/api/v1/automation/proxy/fetch`\
**HTTP**　POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `url` | string | Required | HTTP(S) destination or a supported local API address. | No default |
| `method` | string | Optional | Supports GET/POST/PUT/DELETE. No generic request-body parameter. | GET |
| `headers` | object | Optional | String-valued request headers. Keep credentials out of ordinary logs. | None |
| `timeout` | integer | Optional | Total request timeout in milliseconds. | 15000 |
| `cert_pem` | string | Optional | Private-issuer CA material, at most 16384 bytes. | System trust |
| `skip_verify` | boolean | Optional | Compatibility parameter: false only. `true` is rejected. | false |

### Request example

```json
{
  "url": "https://example.com/status",
  "method": "GET"
}
```

### Response and completion

`data.status/content_length/body`. Local API results are nested in body, whose code must also be checked.

### Usage notes

Local API forwarding retains the current session and destination permissions. External HTTP(S) requests require ROOT. Time, size, and network budgets apply. This is not an unrestricted proxy.

<a id="automationproxysocketio_test"></a>

## automation.proxy.socketio_test

Test Socket.IO connection (v4 protocol)

`/api/v1/automation/proxy/socketio_test`\
**HTTP**　POST\
**Minimum access**　ROOT

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `url` | string | Required | Socket.IO v4 server address. | No default |
| `event` | string | Optional | Target event name. | First event |
| `timeout_ms` | integer | Optional | Connection/event deadline in milliseconds. | 10000 |
| `json_path` | string | Optional | Event-data extraction path. | Complete data |

### Request example

```json
{
  "url": "https://example.com",
  "event": "status"
}
```

### Response and completion

`data.connected/sid/event/data`, possibly value/path/path_error/error.

### Usage notes

Uses Socket.IO rather than plain WebSocket. Connects to a real remote service.

<a id="automationproxywebsocket_test"></a>

## automation.proxy.websocket_test

Test WebSocket connection

`/api/v1/automation/proxy/websocket_test`\
**HTTP**　POST\
**Minimum access**　ROOT

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `uri` | string | Required | ws:// or wss:// destination. | No default |
| `timeout_ms` | integer | Optional | Connection/data wait deadline in milliseconds. | 10000 |
| `subscribe` | string | Optional | Subscription text to send after connecting. | Send nothing |
| `json_path` | string | Optional | JSON extraction path for the response. | Complete message |

### Request example

```json
{
  "uri": "wss://example.com/events",
  "timeout_ms": 10000
}
```

### Response and completion

`data.connected/message`, possibly value/path/path_error/error.

### Usage notes

Connects and can send text. One test is not a persistent subscription.

<a id="automationreload"></a>

## automation.reload

Reload configuration

`/api/v1/automation/reload`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Engine state, unfinished actions, or storage can reject requests. A stop timeout does not establish that all actions ended.

<a id="automationresume"></a>

## automation.resume

Resume automation engine

`/api/v1/automation/resume`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

code=0/message reports success. Read automation.status to verify runtime state.

### Usage notes

Engine state, unfinished actions, or storage can reject requests. A stop timeout does not establish that all actions ended.

<a id="automationrulesadd"></a>

## automation.rules.add

Add a new rule

`/api/v1/automation/rules/add`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `expected_revision` | integer | Optional | Original rule revision. Carry the latest read value for update. | Not needed for creation |

See the shared [data model](../configuration-models.md#automation-rules).

### Request example

```json
{
  "id": "example-rule",
  "name": "Temperature example",
  "enabled": false,
  "logic": "and",
  "conditions": [
    {
      "variable": "example.temperature",
      "operator": "gt",
      "value": 50
    }
  ],
  "actions": [
    {
      "type": "log",
      "level": 3,
      "message": "Temperature high"
    }
  ],
  "cooldown_ms": 10000,
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Saving and triggering are separate. Do not overwrite complete rules from filtered views.

`boot_delay_s` delays automatic runs in seconds. Set `enabled`, `manual_trigger`, `allow_manual_trigger` and `show_on_dashboard` separately. See [trigger modes](../automation.md).

<a id="automationrulesdelete"></a>

## automation.rules.delete

Delete a rule

`/api/v1/automation/rules/delete`\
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

See the shared [data model](../configuration-models.md#automation-rules).

### Request example

```json
{
  "id": "example-rule",
  "active_version": "CURRENT_VERSION",
  "preview": true
}
```

### Response and completion

[Configuration result](../response-models.md#config-result), possibly impact.

<a id="automationrulesdisable"></a>

## automation.rules.disable

Disable a rule

`/api/v1/automation/rules/disable`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `expected_revision` | integer | Optional | Current rule revision. | Recommended |

See the shared [data model](../configuration-models.md#automation-rules).

### Request example

```json
{
  "id": "example-rule",
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

<a id="automationrulesenable"></a>

## automation.rules.enable

Enable a rule

`/api/v1/automation/rules/enable`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `expected_revision` | integer | Optional | Current rule revision. | Recommended |

See the shared [data model](../configuration-models.md#automation-rules).

### Request example

```json
{
  "id": "example-rule",
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

<a id="automationrulesget"></a>

## automation.rules.get

Get rule details by ID

`/api/v1/automation/rules/get`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |

See the shared [data model](../configuration-models.md#automation-rules).

### Request example

```json
{
  "id": "example-rule"
}
```

### Response and completion

Rule definition, current revision, and runtime statistics. Full conditions and actions require ADMIN.

<a id="automationruleslist"></a>

## automation.rules.list

List all rules

`/api/v1/automation/rules/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

See the shared [data model](../configuration-models.md#automation-rules).

### Request example

```json
{}
```

### Response and completion

`data.rules/count/active_version/loaded/paused/load_error/recovery_required/invalid_items/restart_required`. Entries include ID, enablement, revision, runtime statistics. Sessions below ADMIN is restricted.

Check `allow_manual_trigger` and `enabled` before running. `show_on_dashboard` controls visibility. Read `automatic_start` when available.

<a id="automationrulestrigger"></a>

## automation.rules.trigger

Manually trigger a rule

`/api/v1/automation/rules/trigger`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

### Request example

```json
{
  "id": "example-rule",
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

`code=0` acknowledges the trigger. The reply may contain only a `message`. Check `automation.services.list` or the relevant action status. Under maintenance lock the rule must be enabled and allow manual runs. Check run records on timeout. See the [walkthrough](../automation.md).

<a id="automationrulesupdate"></a>

## automation.rules.update

Update rule with expected revision

`/api/v1/automation/rules/update`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `expected_revision` | integer | Optional | Original rule revision. Carry the latest read value for update. | Not needed for creation |

See the shared [data model](../configuration-models.md#automation-rules).

### Request example

```json
{
  "id": "example-rule",
  "name": "Temperature example",
  "enabled": false,
  "logic": "and",
  "conditions": [
    {
      "variable": "example.temperature",
      "operator": "gt",
      "value": 50
    }
  ],
  "actions": [
    {
      "type": "log",
      "level": 3,
      "message": "Temperature high"
    }
  ],
  "cooldown_ms": 10000,
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Saving and triggering are separate. Do not overwrite complete rules from filtered views.

`boot_delay_s` delays automatic runs in seconds. Set `enabled`, `manual_trigger`, `allow_manual_trigger` and `show_on_dashboard` separately. See [trigger modes](../automation.md).

<a id="automationserviceslist"></a>

## automation.services.list

List independent remote service controls

`/api/v1/automation/services/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.items` with run_id/command_id/rule_id/source/name/state/current/last_known and operation status.

### Usage notes

Retained run records do not prove a remote process still exists. Request verification explicitly when needed.

Match by `run_id` and check `current`, `state` and `can_stop`. Refresh on `automation.services.changed`.

<a id="automationservicesstatus"></a>

## automation.services.status

Confirm managed remote process state

`/api/v1/automation/services/status`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `run_id` | string | Required | Run ID from the start response or service list. | No default |
| `verify` | boolean | Optional | True starts a remote verification. Requires maintenance lock off. | false |

### Request example

```json
{
  "run_id": "YOUR_RUN_ID"
}
```

### Response and completion

By default, read the cached `state`, `source`, `last_known`, `confirmed_ms`, `generation`, `busy` and `operation_phase`. With `verify=true` a remote check starts and returns only `run_id` and `operation_id`. Keep the IDs and poll again without `verify`. Refresh the list if you see `service_record_not_found`.

<a id="automationservicesstop"></a>

## automation.services.stop

Stop verified managed remote process

`/api/v1/automation/services/stop`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `run_id` | string | Required | Run ID from the start response or service list. | No default |

### Request example

```json
{
  "run_id": "YOUR_RUN_ID"
}
```

### Response and completion

Match the intended `run_id`. Under maintenance lock, only runs still controlled by an eligible rule can be stopped. Check `can_stop=true` first. Keep `data.run_id` and `data.operation_id` and query `automation.services.status` for progress and the final state.

<a id="automationsourcesadd"></a>

## automation.sources.add

Add a new data source

`/api/v1/automation/sources/add`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#data-sources).

### Request example

```json
{
  "id": "example-source",
  "label": "Temperature",
  "type": "rest",
  "enabled": false,
  "poll_interval_ms": 5000,
  "rest_url": "https://example.com/status",
  "rest_method": "GET",
  "auto_discover": false,
  "mappings": [
    {
      "path": "temperature",
      "var": "compute.temperature"
    }
  ],
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Use a new ID when adding an object. For updates, read the existing object first. See the linked configuration model.

<a id="automationsourcesadd_mapping"></a>

## automation.sources.add_mapping

Add a field mapping to an existing data source

`/api/v1/automation/sources/add_mapping`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `json_path` | string | Required | Data field path to extract. | No default |
| `var_name` | string | Required | Destination variable name. | No default |
| `transform` | string | Optional | Optional transform expression. | None |

See the shared [data model](../configuration-models.md#data-sources).

### Request example

```json
{
  "id": "example-source",
  "active_version": "CURRENT_VERSION",
  "json_path": "temperature",
  "var_name": "compute.temperature"
}
```

### Response and completion

[Configuration result](../response-models.md#config-result) plus source_id/mapping_count/mapping_index.

<a id="automationsourcesdelete"></a>

## automation.sources.delete

Delete a data source

`/api/v1/automation/sources/delete`\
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

See the shared [data model](../configuration-models.md#data-sources).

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

<a id="automationsourcesdisable"></a>

## automation.sources.disable

Disable a data source

`/api/v1/automation/sources/disable`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#data-sources).

### Request example

```json
{
  "id": "example-source",
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

<a id="automationsourcesenable"></a>

## automation.sources.enable

Enable a data source

`/api/v1/automation/sources/enable`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#data-sources).

### Request example

```json
{
  "id": "example-source",
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

<a id="automationsourceslist"></a>

## automation.sources.list

List all data sources

`/api/v1/automation/sources/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `offset` | integer | Optional | Nonnegative return offset. | 0 |
| `limit` | integer | Optional | Return count. Omission does not request truncation. | All |

See the shared [data model](../configuration-models.md#data-sources).

### Request example

```json
{}
```

### Response and completion

`data.sources/count/total/active_version/load_error/paused`. Non-root gets restricted metadata.

<a id="automationsourcesremove_mapping"></a>

## automation.sources.remove_mapping

Remove a field mapping from a data source

`/api/v1/automation/sources/remove_mapping`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `index` | integer | One selection alternative | Nonnegative mapping index. | None |
| `json_path` | string | One selection alternative | Existing field path. | None |
| `var_name` | string | One selection alternative | Existing variable name. | None |

See the shared [data model](../configuration-models.md#data-sources).

### Request example

```json
{
  "id": "example-source",
  "active_version": "CURRENT_VERSION",
  "index": 0
}
```

### Response and completion

[Configuration result](../response-models.md#config-result) plus source_id/mapping_count.

<a id="automationsourcesupdate"></a>

## automation.sources.update

Update an existing data source

`/api/v1/automation/sources/update`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

The table covers identity and version fields. Include the linked model fields at the same level in the JSON body.

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Stable object ID. Keep the same ID when editing. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |

See the shared [data model](../configuration-models.md#data-sources).

### Request example

```json
{
  "id": "example-source",
  "label": "Temperature",
  "type": "rest",
  "enabled": false,
  "poll_interval_ms": 5000,
  "rest_url": "https://example.com/status",
  "rest_method": "GET",
  "auto_discover": false,
  "mappings": [
    {
      "path": "temperature",
      "var": "compute.temperature"
    }
  ],
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

Check `saved`, `uncertain` and `active_version`. Inspect `loaded`, `enabled` and `paused` for runtime state. See [configuration results](../response-models.md#config-result) for error details.

### Usage notes

Use a new ID when adding an object. For updates, read the existing object first. See the linked configuration model.

<a id="automationstart"></a>

## automation.start

Start automation engine

`/api/v1/automation/start`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

code=0/message reports success. Read automation.status to verify runtime state.

### Usage notes

Engine state, unfinished actions, or storage can reject requests. A stop timeout does not establish that all actions ended.

<a id="automationstatus"></a>

## automation.status

Get automation engine status

`/api/v1/automation/status`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

data contains engine state, counters, configuration source, and automatic-start information, depending on engine state.

<a id="automationstop"></a>

## automation.stop

Stop automation engine

`/api/v1/automation/stop`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

code=0/message reports success. Read automation.status to verify runtime state.

### Usage notes

Engine state, unfinished actions, or storage can reject requests. A stop timeout does not establish that all actions ended.

<a id="automationtestdevice"></a>

## automation.test.device

Test device control action

`/api/v1/automation/test/device`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `device` | string | Required | agx or lpmu. | No default |
| `action` | string | Required | A power/reset action supported by the target. | No default |

### Request example

```json
{
  "device": "agx",
  "action": "on"
}
```

### Response and completion

code=0/message reports control-call success. Read device.status afterward.

### Usage notes

Controls the real target computer.

<a id="automationtestgpio"></a>

## automation.test.gpio

Test GPIO action

`/api/v1/automation/test/gpio`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `pin` | integer | Required | Supported pin number. | No default |
| `level` | boolean | Required | true=high, false=low. | No default |
| `pulse_ms` | integer | Optional | Pulse duration in milliseconds. 0 means no timed pulse. | 0 |

### Request example

```json
{
  "pin": 1,
  "level": false,
  "pulse_ms": 0
}
```

### Response and completion

code=0/message reports action-call success. Read the target pin separately.

### Usage notes

Operates hardware pins. Verify their function first.

<a id="automationtestled"></a>

## automation.test.led

Test LED action

`/api/v1/automation/test/led`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `device` | string | Required | Target LED device. | No default |
| `index` | integer | Optional | LED index. | 0 |
| `r` | integer | Optional | Red component, 0-255. | 0 |
| `g` | integer | Optional | Green component, 0-255. | 0 |
| `b` | integer | Optional | Blue component, 0-255. | 0 |

### Request example

```json
{
  "device": "board",
  "r": 0,
  "g": 64,
  "b": 128
}
```

### Response and completion

Action execution result in data.

### Usage notes

Despite test in the name, changes the device.

<a id="automationtestssh"></a>

## automation.test.ssh

Test SSH command execution

`/api/v1/automation/test/ssh`\
**HTTP**　POST\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host_id` | string | Required | Saved SSH host configuration ID. | No default |
| `command` | string | Required | Remote command. | No default |
| `timeout_ms` | integer | Optional | Timeout in milliseconds. | 30000 |

### Request example

```json
{
  "host_id": "example-host",
  "command": "uname -a",
  "timeout_ms": 30000
}
```

### Response and completion

Remote execution result. Inspect exit code and output.

### Usage notes

Connects and executes. Not a syntax-only check.

<a id="automationvariablesdelete"></a>

## automation.variables.delete

Delete a saved user variable

`/api/v1/automation/variables/delete`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `name` | string | Required | User-variable name. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `preview` | boolean | Optional | Preview reference impact only. | false |
| `force` | boolean | Optional | Request forced deletion after confirming impact. | false |
| `pause_automation` | boolean | Optional | Pause automation before processing. | false |

See the shared [data model](../response-models.md#variable).

### Request example

```json
{
  "name": "example.temperature",
  "active_version": "CURRENT_VERSION",
  "preview": true
}
```

### Response and completion

[Configuration result](../response-models.md#config-result), possibly impact.

<a id="automationvariablesget"></a>

## automation.variables.get

Get variable value

`/api/v1/automation/variables/get`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `name` | string | Required | Complete variable name. | No default |

See the shared [data model](../response-models.md#variable).

### Request example

```json
{
  "name": "compute.temperature"
}
```

### Response and completion

Read `data.name` and `data.value`. Use `automation.variables.list` for the source and last update.

<a id="automationvariableslist"></a>

## automation.variables.list

List all variables

`/api/v1/automation/variables/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `configured_only` | boolean | Optional | List only saved user-variable definitions. | false |
| `offset` | integer | Optional | Nonnegative offset for saved definitions only. | 0 |
| `limit` | integer | Optional | Maximum saved definitions to return. | All |
| `prefix` | string | Optional | Variable-name prefix filter. | None |
| `source_id` | string | Optional | Filter by source ID. | None |
| `include_value` | boolean | Optional | Include variable values. | true |
| `include_meta` | boolean | Optional | Include timestamps, source, readonly, and other metadata. | true |

See the shared [data model](../response-models.md#variable).

### Request example

```json
{}
```

### Response and completion

Set `configured_only=true` for paginated saved definitions with `variables`, `count`, `total` and `active_version`. Otherwise filter live variables with `prefix` and `source_id`. `include_value` selects values. `include_meta` selects timing, stale state and source.

<a id="automationvariablesset"></a>

## automation.variables.set

Set variable value

`/api/v1/automation/variables/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ROOT · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `name` | string | Required | User-variable name. | No default |
| `active_version` | string | Required | Latest `active_version` from `automation.config.status`. Refresh it after each change. | No default |
| `value` | boolean / number / string / null | Required | Value to save. Do not substitute arrays/objects for numeric temperatures. | No default |
| `create_only` | boolean | Optional | Return an existing value without overwriting it. | false |
| `source_id` | string | Optional | Source identifier. | user |
| `value_type` | integer | Optional | Optional type ID. Normally infer from value. | Inferred from value |

See the shared [data model](../response-models.md#variable).

### Request example

```json
{
  "name": "example.temperature",
  "value": 42.5,
  "active_version": "CURRENT_VERSION"
}
```

### Response and completion

[Configuration result](../response-models.md#config-result) plus name/created/value.

### Usage notes

Readonly/system-source variables may reject changes. Arrays/objects are outside this simplified value model.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
