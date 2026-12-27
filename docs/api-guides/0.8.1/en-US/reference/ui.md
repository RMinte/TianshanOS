# Monitoring layout

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [ui.widgets.get](#uiwidgetsget) | Get data widgets configuration | READ |
| [ui.widgets.set](#uiwidgetsset) | Save data widgets configuration | ADMIN |

<a id="uiwidgetsget"></a>

## ui.widgets.get

Get data widgets configuration

`/api/v1/ui/widgets/get`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.widgets/refresh_interval/source`. Layout is saved in device configuration.

<a id="uiwidgetsset"></a>

## ui.widgets.set

Save data widgets configuration

`/api/v1/ui/widgets/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `widgets` | array | Required | Widget configuration array. See the widget model. | No default |
| `refresh_interval` | integer | Optional | Refresh interval in milliseconds. | 5000 |

See the shared [data model](../configuration-models.md#monitoring-widgets).

### Request example

```json
{
  "widgets": [],
  "refresh_interval": 5000
}
```

### Response and completion

`data.nvs_saved`. Read layout back with ui.widgets.get.

### Usage notes

Serialized configuration is limited to 4000 bytes.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
