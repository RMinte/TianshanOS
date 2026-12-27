# Dedicated HTTP paths

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

The table below lists all 12 dedicated paths (14 method/path pairs; login and logout also appear under [Accounts and sessions](reference/auth.md)). Every endpoint except login requires `Authorization: Bearer <token>`.

| Method | Path | Access | Request | How to verify |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/auth/login` | Public | JSON `username` and `password` | `code=0`, read `data.token` |
| POST | `/api/v1/auth/logout` | Session | Empty body | Top-level `success`, discard local token |
| POST | `/api/v1/file/upload` | ADMIN | Query `path` for SD destination, raw file bytes | Top-level `status=uploaded`, `path`, and `size` |
| GET | `/api/v1/file/download` | ADMIN | Query `path` for full file path | Raw file bytes on success |
| POST | `/api/v1/ota/firmware` | ADMIN | Raw firmware bytes; query `auto_reboot`, `sha256`, `pair` | Check `flash_written` and `reboot_pending` |
| POST | `/api/v1/ota/www` | ADMIN | Raw WebUI bytes; query `sha256`, `pair` | Check `flash_written` and `backup` |
| GET | `/api/v1/security/https` | ADMIN | Empty | `data.enabled/source/expiry/expired/busy/recovered` |
| POST | `/api/v1/security/https` | ROOT | Plain text `self`, `renew`, `off`, or cert payload below | `data.switching/target_scheme/target_port` |
| GET | `/api/v1/security/lock` | ADMIN | Empty | `data.locked/complete` and optional `reason` |
| POST | `/api/v1/security/lock` | ROOT | Plain text `lock` or `unlock:<current root password>` | Recheck lock status |
| GET | `/api/v1/vault/status` | ADMIN | Query `host` | Top-level `ready/encrypted/hardware_id/recovery_confirmed` |
| POST | `/api/v1/vault/enable` | ROOT | Query `host`, empty body | Save one-time `recovery_key` before acknowledging |
| POST | `/api/v1/vault/ack` | ROOT | Query `host`, empty in same session or `hardware_id` later | Top-level `recovery_confirmed=true` |
| POST | `/api/v1/vault/lockdown` | ROOT | Query `host`, empty body, once per host | Top-level `ssh_restricted=true`, verify lock state |

## Formatting and limits

- **Binary uploads**: Send files and OTA images with `Content-Type: application/octet-stream`. Regular files allow up to **16 MiB**, and firmware/WebUI images up to **3 MiB** each (see [Storage and updates](transfers.md) for backups and partial results).
- **Plain text and enterprise certificates**: HTTPS and lock commands take raw plain text (lock body ≤ **80 bytes**). Upload enterprise certificates over HTTPS only by concatenating: PEM chain (server cert first, `< 8192` bytes) + one zero byte (`0x00`) + matching PEM private key (`< 4096` bytes).
- **Storage encryption (`vault`)**: Always pass `?host=jetson` or `?host=n305` on a licensed, paired host; late acknowledgments send only the `hardware_id` text (≤ 127 bytes). See [Licensing, storage encryption and handover](security.md).
- **Response parsing**: Errors may return plain text, and several dedicated endpoints return business fields at the top level rather than inside `data`—follow the table above.
