![TianshanOS](assets/tianshanos-banner-en.png)

# TianshanOS

**Source-available out-of-band management for RM-01**

If the Inference Computer freezes and SSH stops responding, you can still check its power status in your browser as long as the RM-01 management controller has power and is reachable. If you need a hardware reset, use the serial console or the API. Day to day, the same system lets you monitor temperature and power draw, manage cooling, and automate routine tasks.

[User guides](https://www.rminte.com/) · [Firmware downloads](https://github.com/RMinte/TianshanOS/releases/latest) · [简体中文](README.md)

![TianshanOS dashboard showing controller health, power readings, controls for both computers, and a quick action](assets/webui-dashboard-zh.png)

*Dashboard captured on an RM-01, shown in Chinese with the local IP address hidden. The web interface is available in English and Chinese.*

## Manage the hardware when a host stops responding

TianshanOS runs on a dedicated ESP32-S3 inside RM-01. Your browser connects to that controller, which can send power and reset signals to both the Inference Computer and the Application Computer even when a host OS stops responding.

```mermaid
flowchart TD
    Browser["Browser"] --> Controller["ESP32-S3 · TianshanOS"]
    Controller -->|Power and reset| Inference["Inference Computer"]
    Controller -->|Power and reset| Application["Application Computer"]
```

The controller also handles cooling. In Smart mode, it adjusts fan output based on the configured temperature curve and how quickly the temperature is rising. If the temperature readings go stale, it switches to a preset fan setting and flags the problem on the dashboard so you can check the data source.

## Turn a temperature reading into an alert

Suppose you want a warning you can see on the machine itself and look up later. Set up a rule on the **Automation** page:

1. **Choose a data source.** Use a REST or WebSocket feed that reports the Inference Computer's temperature and select the field to watch.
2. **Set a threshold.** Trigger the rule when the temperature exceeds your limit. Add a cooldown to control how often the alert can repeat.
3. **Add actions.** Display a warning on the built-in LED matrix and write an entry to the system log.

Rules can also run saved SSH commands. For example, create a rule called “Start inference service” and turn on **Show on panel** and **Allow manual trigger**. You can then run it from the dashboard and check its run history. [Automation engine documentation (Chinese)](docs/AUTOMATION_ENGINE.md)

## Get connected, back up, and update

Connect your RM-01 to the network. From a device on that same management network, enter the RM-01's IP address in a browser and sign in. The dashboard shows power, network, and cooling status alongside any quick actions you've set up.

- **Use `admin` for everyday tasks and `root` for account management, the browser terminal, or editing automation rules.** When adding an SSH host, verify its fingerprint to confirm you're connecting to the intended machine. [Accounts, SSH, and certificates](docs/guides/security/guide.en.md)
- **Keep a recovery copy of your automation setup.** Save a copy of your SD card's rules, data sources, and SSH settings to the controller's internal storage. If the card is unavailable, TianshanOS can use a valid internal copy. Back up images, fonts, and logs from the SD card separately. [Configuration backup and recovery (Chinese)](docs/AUTOMATION_STORAGE.md)
- **Back up before updating and check your partition layout.** Use the firmware and web UI image from the same release. If your device still uses the older layout, follow the release notes for the USB serial upgrade package. [Firmware downloads and upgrade notes](https://github.com/RMinte/TianshanOS/releases/latest)

## Explore the framework through a status check

TianshanOS is also a configuration-driven embedded framework. The RM-01 board directory describes pins, devices, and services, while dedicated drivers handle hardware operations. A status check gives you a short path through the code:

1. **Start at the interface.** The dashboard calls `device.status` to check the Inference Computer. Run `device --agx --status` at the serial console to reach the same handler. [Console command](components/ts_console/commands/ts_cmd_device.c) · [API implementation](components/ts_api/src/ts_api_device.c)
2. **Follow it to the hardware.** The handler reads the status from the device control driver. Open `devices.json` and `pins.json` in the board directory to see how RM-01 describes its devices and maps their power and reset signals to pins. [Device control driver](components/ts_drivers/src/ts_device_ctrl.c) · [RM-01 board configuration](boards/rm01_esp32s3/)

Use **ESP-IDF v5.5.7** for **ESP32-S3**. Start in a fresh shell. The first two commands install the SDK and its tools in a separate directory. Skip them for subsequent builds.

```bash
git clone --branch v5.5.7 --recursive https://github.com/espressif/esp-idf.git "$HOME/esp/v5.5.7/esp-idf"
IDF_TOOLS_PATH="$HOME/esp/v5.5.7/tools" "$HOME/esp/v5.5.7/esp-idf/install.sh" esp32s3
export IDF_TOOLS_PATH="$HOME/esp/v5.5.7/tools"
source "$HOME/esp/v5.5.7/esp-idf/export.sh"
git clone https://github.com/RMinte/TianshanOS.git
cd TianshanOS
idf.py -B build/local-5.5.7 build
```

The local build uses the tracked `sdkconfig`. Use `TianShanOS.bin` and `www.bin` together from `build/local-5.5.7/`. See the [upgrade notes (Chinese)](docs/ESP_IDF_5_5_7.md) for the CI defaults.

[API reference (Chinese)](docs/API_REFERENCE.md) · [Architecture (Chinese)](docs/ARCHITECTURE_DESIGN.md) · [Runtime regression tests](tests/runtime/README.md) · [CI build workflow](.github/workflows/build.yml)

## License

TianshanOS is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE), supplemented by the [RMinte Hardware & Security Audit Additional Grant](NOTICE).

Source code is published for security auditing and noncommercial use. Individuals and organizations (including commercial entities) that legitimately own or operate genuine RMinte hardware (including RM-01) may audit, build, modify, and run TianshanOS on that hardware, including in commercial or production environments. Commercial use, distribution, or integration outside genuine RMinte hardware requires a separate written commercial license from [RMinte](https://www.rminte.com/).
