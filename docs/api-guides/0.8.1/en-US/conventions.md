# Common calling rules

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

Establish your base URL via [Quick start](quickstart.md) (switching to `https://` when HTTPS is enabled), and verify each endpoint’s required role along with [licensing and maintenance lock](security.md) before calling.

## Paths and HTTP methods

Standard endpoints follow `http://<device>/api/v1/...`, mapping dots in logical names to path segments (`fan.status` → `/api/v1/fan/status`). Paths are case-sensitive (`key.exportPrivate`, `log.setLevel`).

Follow the methods listed per endpoint: reads typically allow `GET` / `POST`, while writes allow `POST` / `PUT` / `DELETE` (some are `POST`-only), returning HTTP `405` otherwise. Examples in this guide use `GET` for queries and `POST` for actions; exact behavior is defined by the endpoint name and parameters rather than the HTTP verb.

## Connecting a browser application

Default firmware enforces browser `Origin` checks on both HTTP and WebSocket—serve browser UIs from the same scheme, host, and port as the management endpoint. For platforms hosted on a separate domain, proxy requests through your backend. Command-line scripts are unaffected by browser CORS rules.

## Sessions and roles

Authenticated HTTP calls require `Authorization: Bearer <token>` (never put tokens in URLs; passing a role or `session_id` inside JSON bodies does not grant identity).

| Access label | Meaning |
| --- | --- |
| Public | Callable without login (resource conditions still apply) |
| `READ` | Read access; satisfied by logged-in `admin` or `root` |
| `ADMIN` | Routine device control; requires `admin` or `root` |
| `ROOT` | Raw command execution, automation definitions, and account management; requires `root` |
| Body token | Auth endpoints that validate `token` in the JSON body (session check, self password change) |
| Session token (header) | Logout validates the header token with an empty body |

Built-in accounts are `admin` and `root` (initial password `rm01`); no endpoint in 0.8.1 has `WRITE` as its minimum role.

Fine-grained checks apply on several endpoints: file listing, inspection, reading, and downloading require `ADMIN`; `config.get` exposes only `system.language` publicly (other keys require `ADMIN`); full SSH host/command, rule, and action payloads generally require `ADMIN`, while sensitive source fields in `automation.sources.list` require `ROOT`; `temp.bind` uses `ADMIN` for reads and `ROOT` for edits; `automation.proxy.fetch` inherits local endpoint checks and requires `ROOT` for external URLs. On `restricted: true` summaries, never write the redacted view back over the full record.

## How to read an entry

For example, [fan.config](reference/fan.md#fanconfig) lists `GET / POST`, `READ`, and a required `id` (from `fan.status`). Pass it as a `GET` query parameter or as the shown `POST` JSON body:

```sh
curl -sS -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/fan/config?id=0"
```

Sample reply (slashes in reference pages list sibling keys, e.g., `data.id/mode` means `data.id` and `data.mode`):

```json
{"code":0,"data":{"id":0,"mode":"auto","min_duty":20,"max_duty":100}}
```

## Parameters

Send JSON bodies with `Content-Type: application/json` and a top-level JSON object (place arrays inside named fields). Avoid duplicate keys and do not send the same parameter in both query and body.

Query strings are URL-decoded once and parsed for integers and booleans; use JSON bodies for nested objects, arrays, floats, `null`, or leading-zero strings. “Optional” means a field may be omitted—check each endpoint before sending `null` (some unbind endpoints treat `null` explicitly). Time units are noted per field (ms, s, or Unix seconds).

## Determine the result

Standard success response:

```json
{"code":0,"data":{"example":"value"}}
```

Business errors may still arrive with HTTP 200:

```json
{"code":1,"error":"invalid_request"}
```

Evaluate responses in four steps:

1. **HTTP status**: Handle non-2xx codes as transport, auth, permission, format, or service errors.
2. **Business `code`**: Nonzero indicates a business failure, with details in `error` or `message`.
3. **Domain fields**: Check endpoint-specific fields such as `valid`, `success`, `exit_code`, `persisted`, or task state.
4. **Async completion**: Retain operation receipts and poll to terminal state; after a disconnect or `result_unknown`, check state before retrying.

Login, logout, binary uploads, and file downloads use dedicated response formats (downloads return raw file bytes; see [Dedicated HTTP paths](http.md)).

## Error codes

| `code` | Name | Suggested action |
| ---: | --- | --- |
| 0 | `OK` | Accepted; check domain completion fields |
| 1 | `INVALID_ARG` | Check field names, types, ranges, and version preconditions |
| 2 | `NOT_FOUND` | Refresh object or run lists rather than reusing stale IDs |
| 3 | `NO_PERMISSION` | Check role, maintenance lock, resource policy, or key exportability |
| 4 | `BUSY` | Inspect the active operation and wait before retrying |
| 5 | `TIMEOUT` | Check whether the operation took effect before retrying a write |
| 6 | `NO_MEM` | Reduce payload size or concurrency |
| 7 | `INTERNAL` | Log details; inspect device state if `result_unknown` |
| 8 | `NOT_SUPPORTED` | Use a supported endpoint |
| 9 | `HARDWARE` | Check hardware, sensors, and power configuration |
| 10 | `CONNECTION` | Check network, host address, fingerprint, and service |
| 11 | `AUTH` | Sign in again or complete required verification |

SSH trust endpoints also use `1001` (unknown host fingerprint) and `1002` (changed host fingerprint) with fingerprint metadata—verify via a trusted channel before accepting.

## Effects and persistence

Configuration responses may report `applied` and `persisted` / `saved` separately. After a write timeout, check object state or operation receipts before repeating non-idempotent actions such as `toggle`, rule triggers, or updates.

## Limits and background dispatch

- **Payload limits**: General JSON requests allow up to **1 MiB** (30 s deadline); login and logout allow **16 KiB** (10 s). Maximum JSON depth is **32** (duplicate keys, embedded NUL, and trailing bytes are rejected). See [Dedicated HTTP paths](http.md) for file and image limits.
- **Background dispatch**: `POST /api/v1/ssh/exec` and `POST /api/v1/automation/rules/trigger` accept an optional `X-TS-Dispatch: background` header (the client still awaits the same HTTP response), with 1 slot for SSH and 2 for rule triggers. On HTTP `409` `busy`, inspect running tasks first.
