# Licensing, storage encryption and handover

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

To verify whether a protected feature is usable, check three layers in order: **account role → feature license → maintenance lock and target host state**.

## Check or install a license

1. As `admin` or `root`, call `GET /api/v1/license/status` and inspect `data.result` and `identity.status` (`registered` means the device is activated). Check individual features under `features[].id` (`state=active` means licensed and active on this OS).
2. Preview any `.tslic` file first by encoding its full contents as a JSON string (not a file path):

```sh
python3 -c 'import pathlib,json; print(json.dumps({"file":pathlib.Path("device.tslic").read_text(encoding="utf-8")}))' \
  | curl -sS -H "Authorization: Bearer $TS_TOKEN" \
    -H 'Content-Type: application/json' --data-binary @- \
    "$TS_BASE/api/v1/license/preview"
```

3. Verify the device model, serial number, and `changes`, then send the exact same body to `POST /api/v1/license/import`.
4. Recheck `license.status` and act on `data.result`:

| `result` | Next step |
| --- | --- |
| `TS_LIC_OK` | Confirm newly enabled features and device registration |
| `TS_LIC_OK_ALREADY_OWNED` | Already installed; no repeat import needed |
| `TS_LIC_OK_PENDING_UPGRADE` | License saved; read `min_os_version` on pending features and plan an OS update |
| Other results | Retain the error code and verify file source, target device, and version |

## Switch to HTTPS

1. Inspect the active protocol via `GET /api/v1/security/https` and confirm your workstation, scripts, and TTI client all support HTTPS.
2. As `root`, post plain text (no quotes or trailing newline) to `POST /api/v1/security/https`: `self` (device self-signed certificate), `renew` (regenerate device certificate), or `off` (return to HTTP). For enterprise certificate uploads, see [Dedicated HTTP paths](http.md).
3. On `switching=true`, reconnect using `target_scheme` and `target_port` (HTTPS on port 443 replaces HTTP on port 80), verify the certificate, sign in again, and restore subscriptions over WSS.

## Enable storage encryption per computer

> **Important**: Back up data and prepare secure offline storage beforehand, and perform these steps over verified HTTPS. Each host is licensed and acknowledged separately: use `host=jetson` for the inference computer and `host=n305` for the application computer.

1. Call `GET /api/v1/vault/status?host=jetson` and inspect `hardware_id`, `ready`, `tpm_or_hw_available`, and `encrypted` (skip to receipt confirmation if already encrypted).
2. As `root`, POST an empty body to `/api/v1/vault/enable?host=jetson`. **The response returns `recovery_key` only once**—label it by host, store it offline, and keep it out of logs or shared terminals.
3. Once backed up offline, POST an empty body to `/api/v1/vault/ack?host=jetson` in the same session (for a later confirmation, match the saved backup to the device first and send the current `hardware_id` as plain text) and verify `recovery_confirmed=true`. Acknowledgment never reissues the key.
4. Repeat independently for the second licensed computer if applicable. If a key cannot be verified, leave the receipt unconfirmed and contact support.

## Maintenance lock and handover

- **Maintenance lock**: Managed via `security/lock`. Monitoring and permitted automation continue while direct remote commands, automation edits, and updates are restricted. Always check both `locked` and `complete` (if `complete` is `false`, resolve `reason` and recheck).
- **Handover lockdown**: Engages maintenance lock and restricts host SSH access. Once every licensed host is encrypted, acknowledged, and reachable via controller public-key SSH, call `vault/lockdown` per host as `root`, confirm `ssh_restricted=true` on each, and verify overall maintenance lock. **Unlocking maintenance afterward will not automatically restore host SSH password login.**
