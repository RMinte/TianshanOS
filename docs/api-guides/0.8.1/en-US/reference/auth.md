# Accounts and sessions

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)

Examples show POST bodies. For reads, prefer GET with query parameters where supported. Replace sample values first. Response fields are under `data` unless noted.

| API | Purpose | Access |
| --- | --- | --- |
| [auth.admin.reset_password](#authadminreset_password) | Restore the admin default password | ROOT |
| [auth.admin.set_password](#authadminset_password) | Root sets admin password | ROOT |
| [auth.change_password](#authchange_password) | Change password | Body token |
| [auth.login](#authlogin) | User login | Public |
| [auth.logout](#authlogout) | User logout | Session token (header) |
| [auth.root.set_password](#authrootset_password) | Root sets root password | ROOT |
| [auth.status](#authstatus) | Check auth status | Body token |

<a id="authadminreset_password"></a>

## auth.admin.reset_password

Restore the admin default password

`/api/v1/auth/admin/reset_password`\
**HTTP**　POST\
**Minimum access**　ROOT · Send the root token in the header and JSON body

> This action can interrupt a service or change stored data. Check the target and recovery procedure first.

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `token` | string | Required | Valid login token in JSON. `session_id` is not a substitute. | No default |

### Request example

```json
{
  "token": "ROOT_TOKEN"
}
```

### Response and completion

`data.success/username/password_changed`. After success, admin logs in with default password rm01.

### Usage notes

Root restores the admin password to rm01. Use that default password after reset.

<a id="authadminset_password"></a>

## auth.admin.set_password

Root sets admin password

`/api/v1/auth/admin/set_password`\
**HTTP**　POST\
**Minimum access**　ROOT · Send the root token in the header and JSON body

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `token` | string | Required | Valid login token in JSON. `session_id` is not a substitute. | No default |
| `new_password` | string | Required | New password, 4-64 bytes. | No default |

### Request example

```json
{
  "token": "ROOT_TOKEN",
  "new_password": "NEW_PASSWORD"
}
```

### Response and completion

`data.success/sessions_revoked/reauth_required/username/password_changed`. Affected-account sessions are revoked.

### Usage notes

Both the Authorization identity and the JSON token must pass root checks. Both fields have a purpose.

<a id="authchange_password"></a>

## auth.change_password

Change password

`/api/v1/auth/change_password`\
**HTTP**　POST\
**Minimum access**　Body token

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `token` | string | Required | Valid login token in JSON. `session_id` is not a substitute. | No default |
| `old_password` | string | Required | Current password. | No default |
| `new_password` | string | Required | New password, 4-64 bytes. | No default |

### Request example

```json
{
  "token": "YOUR_TOKEN",
  "old_password": "CURRENT_PASSWORD",
  "new_password": "NEW_PASSWORD"
}
```

### Response and completion

`data.success/sessions_revoked/reauth_required`. Log in again after success.

### Usage notes

The account holder chooses when to change the password. The old session is invalidated after success.

<a id="authlogin"></a>

## auth.login

User login

`/api/v1/auth/login`\
**HTTP**　POST\
**Minimum access**　Public

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `username` | string | Required | Configured admin or root account. | No default |
| `password` | string | Required | Current password for that account. | No default |

### Request example

```json
{
  "username": "admin",
  "password": "rm01"
}
```

### Response and completion

Take the token from `data.token`. `session_id` identifies the session. Read `level` for the role and `expires_in` for seconds remaining at login. Also returns `username` and `password_changed`. Five consecutive failures lock login for 300 seconds.

<a id="authlogout"></a>

## auth.logout

User logout

`/api/v1/auth/logout`\
**HTTP**　POST\
**Minimum access**　Session token (header)

### Parameters

No business parameters.

### Request example

```sh
curl -sS -X POST -H "Authorization: Bearer $TS_TOKEN" "$TS_BASE/api/v1/auth/logout"
```

### Response and completion

Pass `Authorization: Bearer <token>` in the header. No body is needed. The dedicated route returns `{"success":true}`. Discard the local token.

<a id="authrootset_password"></a>

## auth.root.set_password

Root sets root password

`/api/v1/auth/root/set_password`\
**HTTP**　POST\
**Minimum access**　ROOT · Send the root token in the header and JSON body

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `token` | string | Required | Valid login token in JSON. `session_id` is not a substitute. | No default |
| `new_password` | string | Required | New password, 4-64 bytes. | No default |

### Request example

```json
{
  "token": "ROOT_TOKEN",
  "new_password": "NEW_PASSWORD"
}
```

### Response and completion

`data.success/sessions_revoked/reauth_required/username/password_changed`. Affected-account sessions are revoked.

### Usage notes

Both the Authorization identity and the JSON token must pass root checks. Both fields have a purpose.

<a id="authstatus"></a>

## auth.status

Check auth status

`/api/v1/auth/status`\
**HTTP**　POST\
**Minimum access**　Body token

### Parameters

| Field | Type | Requirement | Meaning | If omitted |
| --- | --- | --- | --- | --- |
| `token` | string | Required | Valid login token in JSON. `session_id` is not a substitute. | No default |

### Request example

```json
{
  "token": "YOUR_TOKEN"
}
```

### Response and completion

`data.valid` reports validity. Valid sessions include username/level/expires_in/password_changed. `valid=false` can coexist with `code=0`.

[Guide](../README.md) · [Index](README.md) · [Request rules](../conventions.md) · [Troubleshooting](../troubleshooting.md)
