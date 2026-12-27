# Keep an integration running

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

## Manage sessions

Maintain one shared session per client process, refresh before `expires_in` (default **86400 seconds** in this build), and reauthenticate only on auth failure rather than per poll. The controller shares **8 session slots** across scripts and browsers; when full, a new login for the same account evicts an older session. Rebooting, logging out, changing passwords, or revoking sessions requires signing back in.

## Polling vs. WebSocket

Use HTTP for occasional reads and WebSocket for live dashboards, unsubscribing when views close. Subscription intervals control display push cadence only and do not alter hardware sampling or cooling loops. On reconnect, reauthenticate and restore subscriptions—never auto-replay power actions, SSH commands, or updates.

## Track asynchronous operations

- **Streaming SSH**: Keep the full receipt (`session_id`, `boot_id`, `result_key`); the execution `session_id` is separate from the login `session_id`. Status queries require the initiating login plus full receipt, while cancellation takes the execution `session_id` from the same login. After a reboot or retention eviction, check the remote host directly.
- **OTA updates**: Device-wide state with no per-session receipt—coordinate start, cancel, and progress tracking through a single maintenance workflow.

## Timeouts and retries

Configure connection and execution timeouts separately—scans, network diagnostics, remote commands, and updates take much longer than status reads, and an HTTP client timeout does not cancel work already underway on the device.

Retry read-only calls with bounded concurrency and backoff. For uncertain writes, inspect current state first, retry only when the action did not run, and prefer explicit target states (`on`/`off`) over `toggle`.

## Configuration versions and upgrades

Read `active_version` before modifying automation definitions (plus `expected_revision` for rule updates), and reread-and-merge on version conflict. Never overwrite full objects from a `restricted: true` summary view. Record each device’s OS version and required capabilities, reviewing release notes before upgrading.

## Operational logging

Log timestamps, targets, actions, business `code`, brief reasons, and non-secret operation IDs. Store query receipts in controlled storage if retained, and keep `Authorization` headers, login payloads, private keys, and recovery keys out of ordinary logs.
