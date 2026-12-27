# Network forwarding

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [nat.disable](#natdisable) | Disable NAT gateway | ADMIN |
| [nat.enable](#natenable) | Enable NAT gateway | ADMIN |
| [nat.save](#natsave) | Save NAT configuration | ADMIN |
| [nat.status](#natstatus) | Get NAT gateway status | READ |

<a id="natdisable"></a>

## nat.disable

Disable NAT gateway

`/api/v1/nat/disable`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.success`.

### Usage notes

Enabling requires connected WiFi STA. Save runtime changes with nat.save.

<a id="natenable"></a>

## nat.enable

Enable NAT gateway

`/api/v1/nat/enable`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.success`.

### Usage notes

Enabling requires connected WiFi STA. Save runtime changes with nat.save.

<a id="natsave"></a>

## nat.save

Save NAT configuration

`/api/v1/nat/save`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.success`.

### Usage notes

Enabling requires connected WiFi STA. Save runtime changes with nat.save.

<a id="natstatus"></a>

## nat.status

Get NAT gateway status

`/api/v1/nat/status`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.enabled/state/wifi_connected/eth_up`.

### Usage notes

Enabling requires connected WiFi STA. Save runtime changes with nat.save.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
