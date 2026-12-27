# Address allocation

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [dhcp.clients](#dhcpclients) | List DHCP clients | READ |
| [dhcp.start](#dhcpstart) | Start DHCP server | ADMIN |
| [dhcp.status](#dhcpstatus) | Get DHCP server status | READ |
| [dhcp.stop](#dhcpstop) | Stop DHCP server | ADMIN |

<a id="dhcpclients"></a>

## dhcp.clients

List DHCP clients

`/api/v1/dhcp/clients`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `interface` | string | Optional | ap/wifi or eth/ethernet. | Aggregate for queries. AP for start/stop |

### Request example

```json
{
  "interface": "ap"
}
```

### Response and completion

`data.clients/count`. Leases include mac/ip/hostname/lease_start/lease_expire/is_static.

<a id="dhcpstart"></a>

## dhcp.start

Start DHCP server

`/api/v1/dhcp/start`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `interface` | string | Optional | ap/wifi or eth/ethernet. | Aggregate for queries. AP for start/stop |

### Request example

```json
{
  "interface": "ap"
}
```

### Response and completion

`data.interface/started`.

<a id="dhcpstatus"></a>

## dhcp.status

Get DHCP server status

`/api/v1/dhcp/status`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `interface` | string | Optional | ap/wifi or eth/ethernet. | Aggregate for queries. AP for start/stop |

### Request example

```json
{
  "interface": "ap"
}
```

### Response and completion

`data.interfaces` or one interface contains state/running, pool, gateway/dns/netmask/lease_min, and statistics. It also includes interface_present/restore_error/apply_error. Eth adds want_running/link_up/resume_error. Error code 0 means that step reported no error.

### Usage notes

want_running is the requested state, not running. Check interface presence, link state, and recovery errors separately. Obtaining an address alone is insufficient.

<a id="dhcpstop"></a>

## dhcp.stop

Stop DHCP server

`/api/v1/dhcp/stop`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `interface` | string | Optional | ap/wifi or eth/ethernet. | Aggregate for queries. AP for start/stop |

### Request example

```json
{
  "interface": "ap"
}
```

### Response and completion

`data.interface/stopped`.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
