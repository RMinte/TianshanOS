# SSH fingerprints

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [hosts.clear](#hostsclear) | Clear all known hosts | ADMIN |
| [hosts.info](#hostsinfo) | Get known host info | READ |
| [hosts.list](#hostslist) | List all known SSH hosts | READ |
| [hosts.remove](#hostsremove) | Remove a known host | ADMIN |
| [hosts.update](#hostsupdate) | Force update a host fingerprint | ADMIN |

<a id="hostsclear"></a>

## hosts.clear

Clear all known hosts

`/api/v1/hosts/clear`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

> This action can interrupt a service or change stored data. Check the target and recovery procedure first.

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.cleared`.

### Usage notes

Affects later SSH/SFTP trust checks. Does not delete saved host connection definitions.

<a id="hostsinfo"></a>

## hosts.info

Get known host info

`/api/v1/hosts/info`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | Remote address. Trust records match address and port. | No default |
| `port` | integer | Optional | SSH port, 1-65535. | 22 |

### Request example

```json
{
  "host": "192.0.2.20",
  "port": 22
}
```

### Response and completion

`data.host/port/type/fingerprint/added`.

<a id="hostslist"></a>

## hosts.list

List all known SSH hosts

`/api/v1/hosts/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.hosts/count`. Entries host/port/type/fingerprint/added.

<a id="hostsremove"></a>

## hosts.remove

Remove a known host

`/api/v1/hosts/remove`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | Remote address. Trust records match address and port. | No default |
| `port` | integer | Optional | SSH port, 1-65535. | 22 |

### Request example

```json
{
  "host": "192.0.2.20"
}
```

### Response and completion

`data.host/port/removed`.

### Usage notes

Removing trust does not revoke remote users/keys. Verify identity again before the next connection.

<a id="hostsupdate"></a>

## hosts.update

Force update a host fingerprint

`/api/v1/hosts/update`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `host` | string | Required | Remote address. Trust records match address and port. | No default |
| `port` | integer | Optional | SSH port, 1-65535. | 22 |

### Request example

```json
{
  "host": "192.0.2.20"
}
```

### Response and completion

`data.host/port/updated/message`.

### Usage notes

Connects to the remote host and updates trust. Independently verify its identity first.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
