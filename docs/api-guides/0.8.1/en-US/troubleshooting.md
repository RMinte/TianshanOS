# Troubleshooting by symptom

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

Start by capturing the HTTP method, path, status code, and any `code`, `error`, or `message` (redacting passwords, tokens, private keys, and recovery keys). If a write may already have executed, inspect current state before retrying.

## Cannot connect

1. Confirm the management controller’s address in a browser (the inference computer’s SSH address reaches a different host).
2. Check scheme and certificate: HTTP uses port 80 by default, while HTTPS switches to port 443 and WSS and invalidates prior sessions.
3. Probe `system.info`; if a browser succeeds while a script fails, check for an HTTP-only URL or an untrusted device certificate.

If `curl` works while a custom web app fails, inspect the page origin, certificate, and browser console—local HTML files and cross-origin pages are blocked by default `Origin` checks (see [Connecting a browser application](conventions.md)).

## Connected, but the request failed

| Symptom | Check | Next step |
| --- | --- | --- |
| HTTP 400 | JSON syntax, path encoding, duplicate keys | URL-encode once and avoid duplicate query/body params |
| HTTP 401 | Token expiry, reboot, or password change | Sign in again and use `data.token` |
| HTTP 403 / `code=3` | Role, maintenance lock, license, or resource policy | Check the endpoint’s access requirements |
| HTTP 404 / 405 | Path case, HTTP method, or removed endpoint | Check the [API index](reference/README.md) and [migration guide](migration.md) |
| HTTP 409 / `code=4` | Busy slot, version conflict, or failed backup | Read the body first; do not reflash an already-written image |
| HTTP 413 | Payload size or route mismatch | Respect limits for JSON (1 MiB), files (16 MiB), and images (3 MiB) |
| HTTP 200 with business error | `code`, `result`, and task state | Follow the [result rules](conventions.md) |
| Disconnect / `result_unknown` | Target state and run history | Inspect current state before resending |

## Accepted, but no visible effect

- **Model not ready**: Match `run_id` and phase, refresh on change events, and check the model’s health endpoint ([Automation](automation.md)).
- **Fan remains on standby**: Check `tti_state`, temperature inputs, and lease renewal—especially after enabling HTTPS ([Cooling](cooling.md)).
- **File write rejected**: Check SD mount, busy state, and ownership; `automation_configuration_managed` requires using the configuration APIs ([Transfers](transfers.md)).
- **Saved without visible change**: Inspect `applied`, `persisted`, and `active_version`, then read back the active object ([Configuration models](configuration-models.md)).
- **Partial update**: Check `flash_written`, `backup`, and `reboot_pending` to handle WebUI or backup separately ([Transfers](transfers.md)).
- **License installed, feature unavailable**: Check `features[].state` and `min_os_version`, verifying activation, feature license, and runtime state ([Licensing](security.md)).
