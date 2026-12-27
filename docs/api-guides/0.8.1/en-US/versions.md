# Versions and support

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

Start by reading the controller’s TianshanOS version with this public request (switch to `https://` if HTTPS is enabled):

```sh
curl -sS --max-time 15 http://10.10.99.97/api/v1/system/info
```

Check `data.app.version` for the OS version and `data.app.idf_version` for the firmware build framework. Browser, HTTP, and WebSocket clients do not need ESP-IDF installed.

| Series | Framework | Maintenance policy |
| --- | --- | --- |
| 0.8.x | 0.8.1 builds on ESP-IDF 5.5.7 | Receives essential bug fixes and security updates on the [maintenance branch](https://github.com/RMinte/TianshanOS/tree/release/0.8) |
| 0.9.x | Migrating to ESP-IDF 6.1.1 on mainline | Mainline series for new features and performance improvements |

**TianshanOS 0.8.x will be maintained for three months from the stable release of 0.9.0.** During that overlap, critical fixes affecting both lines ship to both branches. Once support ends, deployed 0.8.x systems keep running and historical firmware and source remain downloadable.

## Planning ahead

- Existing 0.8.1 integrations can stay in service; keep an inventory of each device’s version, protocol, and active features.
- Keep base URLs separate from application logic and probe capabilities via APIs such as `ota.partitions` instead of branching strictly on version strings.
- Plan a single-device pilot and phased rollout within the three months after 0.9.0 ships, following the [migration guide](migration.md) and the target release notes.

[0.8.1 release](https://github.com/RMinte/TianshanOS/releases/tag/v0.8.1) · [Official support plan](https://github.com/RMinte/TianshanOS/blob/139e7e5fd28fdfae1fb4756bd4e168fe09e3a82c/README_EN.md#release-and-support-plans)
