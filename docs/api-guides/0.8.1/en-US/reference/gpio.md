# Pin maintenance

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [gpio.info](#gpioinfo) | Get GPIO pin info | READ |
| [gpio.list](#gpiolist) | List all controllable GPIO pins | READ |
| [gpio.set](#gpioset) | Set GPIO level | ADMIN |
| [gpio.toggle](#gpiotoggle) | Toggle GPIO level | ADMIN |

<a id="gpioinfo"></a>

## gpio.info

Get GPIO pin info

`/api/v1/gpio/info`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `pin` | integer | pin or name required | Whitelisted GPIO number from gpio.list. | None |
| `name` | string | pin or name required | Pin name from gpio.list. | None |

### Request example

```json
{
  "name": "AGX_RESET"
}
```

### Response and completion

`data.gpio/name/description/level/default/modified`.

<a id="gpiolist"></a>

## gpio.list

List all controllable GPIO pins

`/api/v1/gpio/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.count/pins`. Entries gpio/name/description/level/default/modified.

### Usage notes

Advanced maintenance with whitelisted pins only, not arbitrary GPIO access.

Pins 8 and 48 on RM-01 are dedicated to USB switching. Use `device.usb.set`.

<a id="gpioset"></a>

## gpio.set

Set GPIO level

`/api/v1/gpio/set`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `pin` | integer | pin or name required | Whitelisted GPIO number from gpio.list. | None |
| `name` | string | pin or name required | Pin name from gpio.list. | None |
| `level` | integer | Required | 0 or 1. | No default |

### Request example

```json
{
  "name": "AGX_RESET",
  "level": 0
}
```

### Response and completion

Check the reported pin and level. A pin may directly control reset or power. Confirm the hardware effect before calling.

<a id="gpiotoggle"></a>

## gpio.toggle

Toggle GPIO level

`/api/v1/gpio/toggle`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

> This action can interrupt a service or change stored data. Check the target and recovery procedure first.

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `pin` | integer | pin or name required | Whitelisted GPIO number from gpio.list. | None |
| `name` | string | pin or name required | Pin name from gpio.list. | None |

### Request example

```json
{
  "name": "AGX_RESET"
}
```

### Response and completion

`data.gpio/name/previous/level`.

### Usage notes

Repeats toggle again. Do not replay blindly after a network timeout.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
