# General and module configuration

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [config.delete](#configdelete) | Delete configuration value | ADMIN |
| [config.get](#configget) | Get configuration value | Public |
| [config.list](#configlist) | List configuration keys | ADMIN |
| [config.module.list](#configmodulelist) | List all config modules | READ |
| [config.module.reset](#configmodulereset) | Reset module configuration | ADMIN |
| [config.module.save](#configmodulesave) | Save module configuration to NVS | ADMIN |
| [config.module.set](#configmoduleset) | Set module configuration | ADMIN |
| [config.module.show](#configmoduleshow) | Show module configuration | READ |
| [config.save](#configsave) | Save configuration to storage | ADMIN |
| [config.set](#configset) | Set configuration value | ADMIN |

<a id="configdelete"></a>

## config.delete

Delete configuration value

`/api/v1/config/delete`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `key` | string | Required | Complete configuration key name. | No default |

### Request example

```json
{
  "key": "example.setting"
}
```

### Response and completion

`data.key/deleted`.

<a id="configget"></a>

## config.get

Get configuration value

`/api/v1/config/get`\
**HTTP**　GET / POST\
**Minimum access**　Public · Public only for `system.language`, other keys require ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `key` | string | Required | Complete configuration key name. | No default |

### Request example

```json
{
  "key": "system.language"
}
```

### Response and completion

`data.key/type/value`. Only key=system.language is anonymous. Other keys require ADMIN.

<a id="configlist"></a>

## config.list

List configuration keys

`/api/v1/config/list`\
**HTTP**　GET / POST\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.items/file_keys/nvs_keys/total_keys`, depending on registered configuration.

<a id="configmodulelist"></a>

## config.module.list

List all config modules

`/api/v1/config/module/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.modules` with name/version/dirty/nvs_namespace/registered. Global sequence information may also appear.

<a id="configmodulereset"></a>

## config.module.reset

Reset module configuration

`/api/v1/config/module/reset`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

> This action can interrupt a service or change stored data. Check the target and recovery procedure first.

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `module` | string | Required | net/dhcp/wifi/nat/led/fan/device/system. See the operation for all support. | No default |
| `persist` | boolean | Optional | Persist the reset result. | false |

### Request example

```json
{
  "module": "system",
  "persist": false
}
```

### Response and completion

`data.module/reset/persisted`.

### Usage notes

Overwrites the selected module. Read and retain needed settings first.

<a id="configmodulesave"></a>

## config.module.save

Save module configuration to NVS

`/api/v1/config/module/save`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `module` | string | Required | net/dhcp/wifi/nat/led/fan/device/system. See the operation for all support. | No default |

### Request example

```json
{
  "module": "all"
}
```

### Response and completion

Single-module result, or all with results/success_count/fail_count. Check each success/error.

<a id="configmoduleset"></a>

## config.module.set

Set module configuration

`/api/v1/config/module/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `module` | string | Required | net/dhcp/wifi/nat/led/fan/device/system. See the operation for all support. | No default |
| `key` | string | Required | Complete configuration key name. | No default |
| `value` | boolean / number / string | Required | Value matching the module field's type. | No default |

See the shared [data model](../configuration-models.md#module-configuration).

### Request example

```json
{
  "module": "system",
  "key": "timezone",
  "value": "CST-8"
}
```

### Response and completion

`data.module/key/success/dirty`. Persist with config.module.save.

<a id="configmoduleshow"></a>

## config.module.show

Show module configuration

`/api/v1/config/module/show`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `module` | string | Required | net/dhcp/wifi/nat/led/fan/device/system. See the operation for all support. | No default |

See the shared [data model](../configuration-models.md#module-configuration).

### Request example

```json
{
  "module": "wifi"
}
```

### Response and completion

Single module: `data.module/config/dirty`. All can return grouped modules. Below-ADMIN views omit passwords.

<a id="configsave"></a>

## config.save

Save configuration to storage

`/api/v1/config/save`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.saved`. Preserve/query state after failure. Do not assume complete persistence.

<a id="configset"></a>

## config.set

Set configuration value

`/api/v1/config/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `key` | string | Required | Complete configuration key name. | No default |
| `value` | boolean / number / string | Required | Configuration value. Not an object or array. | No default |

### Request example

```json
{
  "key": "system.language",
  "value": "zh-CN"
}
```

### Response and completion

`data.key/success`. Use config.save separately for persistence.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
