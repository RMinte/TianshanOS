# TianshanOS documentation

RM-01 · 0.8.1　[简体中文](README.md) · [Project home](../README_EN.md)

## Use your device

Use `admin` for everyday tasks. Sign in as `root` to manage accounts, edit automation rules, or use the terminal. [Browse all guides](guides/)

| Task | Start here |
| --- | --- |
| Connect and sign in for the first time | [Quick start](QUICK_START_EN.md) |
| Start a model and check whether it’s ready | [Start a model from the dashboard](releases/v0.8.1.md#starting-a-model-from-the-dashboard) |
| Check free space, add missing folders, or eject a card | [Manage your SD card](releases/v0.8.1.md#managing-your-sd-card) |
| Register a device, set up remote access, or change a certificate | [Security guide](guides/security/guide.en.md) |
| Sign-in issues, slow model startup, or interrupted updates | [Troubleshooting](TROUBLESHOOTING.md) (Chinese) |
| Back up rules before changing cards | [Automation storage](AUTOMATION_STORAGE.md) (Chinese) |
| Update firmware and the web interface | [Upgrade from 0.8.0](releases/v0.8.1.md#upgrading-from-080) · [Serial upgrade](FLASH_VIA_SERIAL.md) (Chinese) |

If you forgot the `admin` password, ask the `root` user to set a new one in **Security → Account security**. If neither account works, ask an on-site operator to check the [recovery firmware requirements](ROOT_PASSWORD_RESET_FIRMWARE.md) (Chinese).

## Development and maintenance

The technical notes below are in Chinese. The linked source and test files are available in the same checkout.

- [Architecture](ARCHITECTURE_DESIGN.md) · [Automation](AUTOMATION_ENGINE.md) · [Lighting](LED_ARCHITECTURE.md)
- [API](API_REFERENCE.md) · [Terminal commands](COMMAND_REFERENCE.md) · [Configuration](CONFIGURATION_GUIDE.md)
- [Board configuration](BOARD_CONFIGURATION.md) · [Pin assignments and power control](GPIO_MAPPING.md)
- [Testing](TEST_PLAN.md) · [Runtime tests](../tests/runtime/README.md) · [Build and release workflow](../.github/workflows/build.yml)

[WebUI design references](macos27/) · [Regression fixtures](repair/)

## Version history

The [archive index](archive/README.md) (Chinese) links earlier designs, test records, and instructions to their current references.

Read the [support plans](../README_EN.md#release-and-support-plans) for 0.8 maintenance and migration timing. [Previous release notes](releases/) describe the system at each release. For upgrades, check the installed version first. Earlier screens and partitions can differ.
