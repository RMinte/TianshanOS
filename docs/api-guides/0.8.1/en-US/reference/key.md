# SSH keys

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [key.delete](#keydelete) | Delete a key | ADMIN |
| [key.export](#keyexport) | Export public key | READ |
| [key.exportPrivate](#keyexportprivate) | Export private key (only for exportable keys) | ADMIN |
| [key.generate](#keygenerate) | Generate a new key | ADMIN |
| [key.info](#keyinfo) | Get key info | READ |
| [key.list](#keylist) | List all stored keys | READ |

<a id="keydelete"></a>

## key.delete

Delete a key

`/api/v1/key/delete`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Local key ID. | No default |
| `preview` | boolean | Optional | true previews associated hosts/runs. `false` deletes. | false |

### Request example

```json
{
  "id": "example-key",
  "preview": true
}
```

### Response and completion

Preview: `data.hosts/runs/complete`. Delete: `data.id/deleted`.

### Usage notes

Does not stop remote processes or remove public keys from authorized_keys. Deletion may remove the ability to verify/stop an existing run.

<a id="keyexport"></a>

## key.export

Export public key

`/api/v1/key/export`\
**HTTP**　GET / POST\
**Minimum access**　READ · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Local key ID. | No default |

### Request example

```json
{
  "id": "example-key"
}
```

### Response and completion

`data.id/type/public_key/comment`. `public_key` is OpenSSH text.

### Usage notes

Hidden-key reads require the appropriate role.

<a id="keyexportprivate"></a>

## key.exportPrivate

Export private key (only for exportable keys)

`/api/v1/key/exportPrivate`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Local key ID. | No default |

### Request example

```json
{
  "id": "example-key"
}
```

### Response and completion

`data.id/type/private_key/comment/warning`.

### Usage notes

Requires ADMIN and exportable=true. Keys are non-exportable by default. Treat the response as secret, not ordinary log content.

<a id="keygenerate"></a>

## key.generate

Generate a new key

`/api/v1/key/generate`\
**HTTP**　POST / PUT / DELETE\
**Minimum access**　ADMIN · Unavailable under maintenance lock

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Local key ID. | No default |
| `type` | string | Optional | rsa2048/rsa4096/ec256/ecdsa/ec384. | rsa2048 |
| `comment` | string | Optional | Key comment, up to 72 bytes. | Empty |
| `alias` | string | Optional | Key alias, up to 72 bytes. | Empty |
| `hidden` | boolean | Optional | Hide the key. | false |
| `exportable` | boolean | Optional | Permit later private-key export. | false |
| `request_id` | string | Optional | Optional request correlation value, fewer than 32 bytes, alphanumeric/hyphen only. | None |

### Request example

```json
{
  "id": "example-key",
  "type": "ec256",
  "exportable": false
}
```

### Response and completion

`data.generated/id/type`. Failure may include failed_stage/esp_error/cleanup_complete/cleanup_error.

### Usage notes

Check generated. Existing IDs and generation failures are errors. Keys are not automatically overwritten.

<a id="keyinfo"></a>

## key.info

Get key info

`/api/v1/key/info`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `id` | string | Required | Local key ID. | No default |

### Request example

```json
{
  "id": "example-key"
}
```

### Response and completion

`data.id/type/type_desc/comment/alias/created/last_used/has_public_key/exportable/hidden`.

<a id="keylist"></a>

## key.list

List all stored keys

`/api/v1/key/list`\
**HTTP**　GET / POST\
**Minimum access**　READ

### Parameters

No business parameters.

### Request example

```json
{}
```

### Response and completion

`data.keys/count/max_keys`. Metadata id/type/type_desc/comment/alias/created/last_used/has_pubkey/exportable/hidden.

### Usage notes

Below-ADMIN receives permitted key metadata only. Lists contain no private keys.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
