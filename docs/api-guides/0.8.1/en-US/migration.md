# Migrating scripts and versions

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

## Upgrading from 0.7 or earlier

> **Important**: If you still depend on encrypted `.tscfg` packages, migrate them on the old system and verify settings and rules are active before upgrading (`.tslic` files grant licenses and do not restore settings). Plain JSON settings remain usable; follow the target release’s upgrade guide.

### Scripts that need updates

| Earlier integration | 0.8.1 equivalent |
| --- | --- |
| `cert.*` | Legacy enrollment removed; manage HTTPS certificates via [security/https](http.md) |
| `config.pack.*` and `config.pack.validated` | Package APIs and subscription removed; switch sources via `automation.config.preview` / `apply` |
| `import/export` on `automation.actions`, `automation.rules`, `automation.sources`, `ssh.hosts`, or `ssh.commands` | Removed; use each group’s list, get, and edit endpoints with `active_version` |
| List, inspect, or read files | `storage.list` / `info` / `read` and dedicated downloads now require `ADMIN` |
| Manage controller services | `service.start` / `stop` / `restart` require `ROOT` with maintenance lock off |
| Hardcoded HTTP / WS | Support HTTPS and WSS when enabled, signing in and resubscribing after switching |
| Switch USB via GPIO 8 or 48 | Use `device.usb.set` and verify with `device.usb.status` |

`led.color_correction.import` and `led.color_correction.export` remain available for color correction profiles.

## Updating from 0.8.0

Install firmware and WebUI from the same release, confirm direct upload capability via authenticated `ota.partitions`, and adapt SD preparation, partial update handling, and service events using [Storage and updates](transfers.md) and [WebSocket integration](websocket.md). Self-hosted OTA servers should also serve WebUI size and SHA-256.

## Prepare for 0.9.x

Maintenance for 0.8.x continues for three months from the stable release of 0.9.0 (see [Versions and support](versions.md)):

1. Inventory each device’s OS version, management URL, active features, APIs, and scripts, retaining license files and restorable backups.
2. Once 0.9.0 ships, pilot one representative unit to verify login, reads, roles, subscriptions, workloads, cooling, and recovery.
3. Roll out in batches after the pilot passes, checking running versions, matching WebUI, service readiness, and data sources.

Network integrations only need to track API compatibility notes; firmware builders should also switch to the ESP-IDF toolchain specified for the target branch.
