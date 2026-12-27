# TianshanOS API User Guide

**For TianshanOS 0.8.1 on RM-01** · Integration and operations

Integrating RM-01 into your monitoring stack or automation pipeline? Start with [Quick start](quickstart.md) to read the firmware version and temperature. As long as the management controller has power and network reachability, it answers requests even while the inference computer is powered off.

> **Support window**: The 0.8.x series is in maintenance and will remain supported for three months from the stable release of 0.9.0. Review [Versions and support](versions.md) when planning deployments or upgrades.

## Choose a task

| Goal | Start here | How to verify |
| --- | --- | --- |
| Connect to a new or existing device | [Devices and names](devices.md) · [Quick start](quickstart.md) | Read the running version and identify each target computer |
| Monitor health, control power, or display an image | [Monitoring, power, and LED matrix](scenarios.md) | Distinguish hardware power, app readiness, and saved config |
| Check whether TTI is controlling the fan | [Cooling and TTI](cooling.md) | Confirm the active control mode and measured output |
| Start a model from your platform | [Automation and remote execution](automation.md) | Track the service run record and verify app readiness |
| Manage licenses, enable HTTPS, or hand over a device | [Licensing, encryption, and handover](security.md) | Confirm licenses, key backup receipts, and lock status |
| Repair SD folders, transfer files, or update firmware | [Storage and system updates](transfers.md) | Verify SD state, file integrity, firmware, WebUI, and backup |
| Stream live telemetry and events | [WebSocket integration](websocket.md) | Receive updates and resync state after reconnect |
| Run end-to-end sample code | [Run the examples](examples.md) | Start with read-only checks before integrating writes |

## Reference

- [Common calling rules](conventions.md) · [Common response models](response-models.md) · [Configuration models](configuration-models.md)
- [All 262 registered APIs](reference/README.md) · [12 dedicated HTTP paths](http.md) · [12 WebSocket topics](websocket.md)
- [Keep an integration running](operations.md) · [Troubleshooting](troubleshooting.md) · [Migrating scripts and versions](migration.md)

IP addresses, readings, filenames, run IDs, and response excerpts throughout this guide are illustrative—substitute values for your device, and review side effects before executing writes, power cuts, card formatting, or locks.
