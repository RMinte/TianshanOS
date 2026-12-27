# Temperature

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [temp.bind](#tempbind) | Bind/unbind temperature to a system variable | ADMIN |
| [temp.manual](#tempmanual) | Set/get manual temperature mode | ADMIN |
| [temp.read](#tempread) | Read current temperature | READ |
| [temp.select](#tempselect) | Set/get preferred temperature source | ADMIN |
| [temp.sources](#tempsources) | Get all temperature sources info | READ |
| [temp.status](#tempstatus) | Get temperature system status | Public |

<a id="tempbind"></a>

## temp.bind

Bind/unbind temperature to a system variable

`/api/v1/temp/bind`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Changes require ROOT

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `variables` | array | Optional | Up to 8 `{name, weight}` entries. Send `{"variables":[]}` to clear all bindings. | Unchanged |
| `variable` | string / null | Optional | For a single variable, supply a nonempty name to bind or send `{"variable":null}` to unbind. | Unchanged |

### Request example

```json
{
  "variables": [
    {
      "name": "compute.temperature",
      "weight": 1
    }
  ]
}
```

### Response and completion

`data.bound_variables`, binding state, valid counts/weights, weighted_temp_c, partial_stale/valid. Unauthorized variable values are filtered.

### Usage notes

Variables must exist and provide numeric temperatures. Send `{}` as `ADMIN` to query. Changes and unbinding require `ROOT`. Use one form per request. If both are present, the `variables` array takes precedence. After unbinding, check that `data.bound_variables` is empty.

<a id="tempmanual"></a>

## temp.manual

Set/get manual temperature mode

`/api/v1/temp/manual`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `enable` | boolean | Optional | Enable or disable manual temperature mode. | Unchanged |
| `temperature_c` | number | Optional | Celsius, -50.0 to 150.0. | Unchanged |
| `temperature` | number | Optional | Alias of temperature_c. Preferably send only one temperature field. | Unchanged |
| `temperature_01c` | integer | Optional | Tenths of Celsius, -500 to 1500. Used when no Celsius field is supplied. | Unchanged |

### Request example

```json
{
  "enable": true,
  "temperature_c": 45
}
```

### Response and completion

`data.manual_mode/current_temp_c/current_temp_01c/active_source`.

### Usage notes

Changes temperature input used by control. Explicitly disable manual mode and read back state after testing.

<a id="tempread"></a>

## temp.read

Read current temperature

`/api/v1/temp/read`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `source` | string | Optional | default/local or sensor_local/agx or agx_auto/variable/manual. | Current active source |

See the shared [data model](../response-models.md#temperature).

### Request example

```json
{}
```

### Response and completion

`data.temperature_c/temperature_01c/source/timestamp_ms/valid`. Variable sources may include partial_stale and binding counts/weights.

Variable sources can also report `partial_stale`, `bound_valid_count`, `bound_total_count` and valid and total weights. Flag stale input on the dashboard.

<a id="tempselect"></a>

## temp.select

Set/get preferred temperature source

`/api/v1/temp/select`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `source` | string | Optional | auto/agx/sensor/variable. | Query only |

### Request example

```json
{
  "source": "auto"
}
```

### Response and completion

`data.preferred_source/active_source/temperature_c/valid`.

<a id="tempsources"></a>

## temp.sources

Get all temperature sources info

`/api/v1/temp/sources`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

Current temperature/validity plus providers. Entries include name/type/active/valid/stale/last_value_c/last_value_01c/last_update_ms/age_ms/update_count.

### Usage notes

age_ms=null means no usable update time. Variable sources also report partial failures and valid counts/weights.

<a id="tempstatus"></a>

## temp.status

Get temperature system status

`/api/v1/temp/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

See the shared [data model](../response-models.md#temperature).

### Request example

```json
{}
```

### Response and completion

`data.initialized/manual_mode/active_source/preferred_source/temperature_c/temperature_01c/timestamp_ms/valid`, possibly bound_variable.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
