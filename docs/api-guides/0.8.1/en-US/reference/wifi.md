# WiFi management

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [wifi.connect](#wificonnect) | Connect to WiFi network | ADMIN |
| [wifi.disconnect](#wifidisconnect) | Disconnect from WiFi | ADMIN |
| [wifi.scan](#wifiscan) | Scan for WiFi networks | ADMIN |
| [wifi.status](#wifistatus) | Get WiFi status | Public |

<a id="wificonnect"></a>

## wifi.connect

Connect to WiFi network

`/api/v1/wifi/connect`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `ssid` | string | Required | Target network SSID. | No default |
| `password` | string | Optional | Network password. | Empty string |

### Request example

```json
{
  "ssid": "YOUR_SSID",
  "password": "YOUR_WIFI_PASSWORD"
}
```

### Response and completion

`data.ssid/connecting`. Query WiFi state until an address is acquired.

### Usage notes

Can change the active network connection. Prepare another access route.

<a id="wifidisconnect"></a>

## wifi.disconnect

Disconnect from WiFi

`/api/v1/wifi/disconnect`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.disconnected`. Management connectivity may also end.

<a id="wifiscan"></a>

## wifi.scan

Scan for WiFi networks

`/api/v1/wifi/scan`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.count/networks`. Entries ssid/rssi/channel/auth, plus bssid for wifi.scan. RSSI is dBm.

### Usage notes

Starts a real scan. Both entries have the same access requirements but differing auth text/fields.

<a id="wifistatus"></a>

## wifi.status

Get WiFi status

`/api/v1/wifi/status`\
**HTTP**　GET / POST\
**Minimum access**　Public

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.ap/sta` with state/has_ip, available ip. STA may add gateway/rssi. Structure differs from network.status.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
