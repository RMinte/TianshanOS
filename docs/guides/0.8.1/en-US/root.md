# TianshanOS Root Operations Guide

**Firmware** 0.8.1 · **Revised** 27 December 2026 · **Device** RM-01 · **Account** `root`

When you take over an RM-01, check [firmware and power](#check-firmware-and-power), [network settings](#6-connect-to-networks-and-manage-the-hotspot), and [running services](#start-and-monitor-a-background-service). Use `admin` for daily tasks. Sign in as `root` to maintain the system, manage accounts, or hand over the device.

**Quick links** · [Reset a password](#manage-account-passwords) · [Test a connection](#test-a-saved-connection) · [Save a recovery key](#save-a-recovery-key-or-confirm-an-existing-backup) · [Unlock maintenance](#lock-and-unlock-maintenance) · [Hand over a device](#lock-for-delivery-and-verify-handover)

Screens show TianshanOS 0.8.1 with the light Timberline theme. Device details, readings, and tasks are examples.

## About version 0.8.1

**You can keep using 0.8.1.** The 0.8 series now receives only essential bug fixes and security updates. New features and performance improvements will ship with 0.9. If a critical issue affects both versions during the transition, both will receive the fix.

We plan to maintain 0.8 **for three months after the stable release of 0.9.0**. During those three months, follow the official upgrade instructions to move to 0.9 or later. Updates to 0.8 will then stop. You can still run your installed version and download earlier firmware and source code.

You don’t need to install ESP-IDF to use official firmware. The [0.8 maintenance branch](https://github.com/RMinte/TianshanOS/tree/release/0.8) uses ESP-IDF 5.5.7. We plan to use ESP-IDF 6.1.1 for 0.9.0. This guide may still apply after an update. If the screens or steps change, see the [release notes](https://github.com/RMinte/TianshanOS/releases) and [support plans](https://github.com/RMinte/TianshanOS/blob/main/README_EN.md#release-and-support-plans).

## Contents

**Everyday tasks**

1. [Sign in and explore the interface](#1-sign-in-and-explore-the-interface)
2. [Read the System page](#2-read-the-system-page)
3. [Control the computers and start models](#3-control-the-computers-and-start-models)
4. [Adjust cooling and check TTI](#4-adjust-cooling-and-check-tti)
5. [Set up lighting and the LED matrix](#5-set-up-lighting-and-the-led-matrix)
6. [Connect to networks and manage the hotspot](#6-connect-to-networks-and-manage-the-hotspot)
7. [Manage files and the SD card](#7-manage-files-and-the-sd-card)
8. [Update the system and roll back](#8-update-the-system-and-roll-back)
9. [Activate the device and check security](#9-activate-the-device-and-check-security)
10. [Troubleshooting](#10-troubleshooting)

**Maintenance and handover**

11. [Maintain system services, accounts, and the terminal](#11-maintain-system-services-accounts-and-the-terminal)
12. [Set up and manage remote access](#12-set-up-and-manage-remote-access)
13. [Create quick commands and manage background services](#13-create-quick-commands-and-manage-background-services)
14. [Build automation rules](#14-build-automation-rules)
15. [Connect external data sources and check dependencies](#15-connect-external-data-sources-and-check-dependencies)
16. [Back up automation and replace an SD card](#16-back-up-automation-and-replace-an-sd-card)
17. [Verify updates and recover offline](#17-verify-updates-and-recover-offline)
18. [Harden security and hand over a device](#18-harden-security-and-hand-over-a-device)

---

## 1. Sign in and explore the interface

### First sign-in

![The sign-in page suggests admin. Change the username to root for maintenance.](../images/en-US/01-login.png)

*The sign-in page suggests admin. Change the username to root for maintenance.*

1. Connect your computer or phone to a trusted management network and open the address supplied for the **OOB Management Computer** in your browser (the Inference and Application Computers each have their own addresses).
2. Change the username from `admin` to `root`, enter the account password, and select **Sign in**.
3. If prompted to change your password, enter your current password and a new password twice, then select **Change now** and sign in again. Selecting **Later** keeps your current password.
4. If an activation prompt appears, select **Go to activation** to [register the device](#register-the-device-and-import-a-license), or select **Not now** to dismiss the reminder for this session while continuing to use core features.

Use different long passwords for `admin` and `root`. Change them later under [Account security](#manage-account-passwords). Always select **Sign out** before leaving a shared computer.

Five consecutive failed sign-in attempts lock that account for about five minutes. Verify the username and Caps Lock and leave the device powered on until the lock clears (restarting resets the timer). Account lockout and the maintenance lock operate independently.

### Navigation and appearance

On desktop, the navigation bar sits at the top (hover over an icon to see its label). On mobile, it sits at the bottom. High-impact actions such as power cuts or restarts require sliding a confirmation bar to the right—check the target and action before confirming.

| Page | What you can do |
| --- | --- |
| System | Monitor power and health, control both hosts, start models, adjust fans and lights, and update firmware |
| Network | Join Wi-Fi, configure the device hotspot, and inspect network addresses and forwarding |
| Files | Browse LED images, transfer files, and manage the SD card |
| Terminal | Run management commands, interactive SSH, and view system logs |
| Automation | Manage rules, quick commands, background services, external data sources, and config backups |
| Security | Manage accounts, licensing, HTTPS certificates, storage encryption, remote access, and locks |

Switch between English and Simplified Chinese on the sign-in screen or top bar. Appearance can be set to **Light**, **Dark**, or **Auto** (matching your OS), with four themes to choose from. They are Timberline, Suncrest, Alpenglow, and Basalt.

### Notifications and interrupted actions

Operation feedback appears at the bottom of the screen and can be expanded to read or copy details. If the device cannot verify your sign-in state, check your network and select **Retry**. If your session has expired, sign in again. After an unexpected disconnect, check the current state before retrying so you do not duplicate power actions, uploads, or updates. Keep the page open if an [update is interrupted](#reading-the-update-result), and save the key first if a [recovery key window](#save-a-recovery-key-or-confirm-an-existing-backup) is open.

---

## 2. Read the System page

### Three computers inside RM-01

![Check the controller at the top left. The Device panel holds the power controls for both computers.](../images/en-US/02-dashboard-root.png)

*Check the controller at the top left. The Device panel holds the power controls for both computers.*

| Computer | Role | Where to check |
| --- | --- | --- |
| OOB Management Computer | Runs TianshanOS and controls hardware even when a host is unresponsive | CPU, memory, services, and firmware on the System page |
| Inference Computer | Runs models and compute-heavy workloads | Power controls and model cards in the Device panel |
| Application Computer | Runs everyday applications and user services | Online status and power button in the Device panel |

Select **Details** beside **Memory** for free space, or **Services** to inspect OOB Management Computer services. Check the [model card](#start-and-switch-models) for model availability. To [restart a single service](#restart-an-individual-system-service), use **Services**. **Restart** in **System overview** restarts the entire management computer.

### Check firmware and power

Open **System → System overview**. Always check **Firmware** before and after updates, and note the uptime when reporting an issue.

- **Power readings** — **Input voltage** shows the external supply and **Internal voltage** measures the internal rail. Read both alongside current and power to track load.
- **PD power** — Shows reported power in watts. A dash (`—`) means no reading is available yet (wait for the next refresh) and is distinct from `0 W`.
- **Low-voltage protection** — If a low-voltage countdown starts, save your work, stop heavy workloads, and inspect the power supply and cables. Once protection engages, keep power connected until recovery is confirmed and avoid repeated power requests or updates.

### Configure low-voltage protection

1. Open **Shutdown settings** to check or toggle **Protection** (keep the existing settings if you are unsure of your power requirements).
2. **Keep the low-voltage threshold below the recovery threshold.** Dropping below the lower threshold starts the shutdown countdown. Once voltage climbs back to the recovery threshold, the device waits briefly for power to stabilize.
3. **Fan stop delay** keeps cooling running briefly after shutdown.

### Set the clock

**Network and time** displays IP address, time, and sync status. If the clock is off by whole hours, check **Time and time zone** first. Once your browser device’s clock is accurate, select **Sync time** to sync it to the RM-01. Verify the clock before relying on scheduled rules.

### Restart the management computer or switch USB

- **Restart** — Interrupts the web interface and active management tasks. Once uploads, updates, and SD writes finish, select **Restart** under **System overview**, slide to confirm, and sign back in when the page returns.
- **Switch USB** — Disconnects the current USB target—finish active transfers first. Each press in **System overview** advances to the next target, typically Management Computer (ESP) → Inference Computer → Application Computer. Switching to ESP is blocked under maintenance lock.

---

## 3. Control the computers and start models

### Power a host on or off

Locate the target computer under **System → Device panel**.

> Save your work and shut down the host operating system cleanly before cutting power. A direct power cut can cause data loss.

- **Inference Computer** — Select the power button to supply power, or slide to confirm a power cut. After power comes on, the OS and model services need time to boot.
- **Application Computer** — Sliding to confirm acts like a short press of the physical power button. **Online** confirms the host responds, while **Offline** can also reflect a network drop—check both host and network before pressing again.

### Start and switch models

1. Select **Start** (the triangle) on the model card. Once the device confirms your request, wait for the model to load. Don’t press **Start** again.
2. If the service checks for readiness, wait for a green light and **Ready**. If you see only **Process running**, try the model in your application to check that it responds.
3. Select **View log** to follow startup. If you see several runs, check the host and task name. Closing the log leaves the task running.
4. To switch models, select **Stop** on the active model and wait for **Stopped** before starting the next one.

After a confirmed manual stop, the rule will not immediately restart the same service while its trigger condition remains true. Automatic starts resume once the condition clears and re-triggers, or after a restart. If a card is missing or startup fails, inspect [rules](#14-build-automation-rules) and [service runs](#start-and-monitor-a-background-service). Under the [maintenance lock](#lock-and-unlock-maintenance), approved actions continue to work while remote logs and live checks are restricted.

### Pin live readings to the dashboard

1. Open **Device panel → Widget manager** and pick a preset or add a widget (for example, a thermometer for temperature or a progress bar for free space).
2. Bind the variable, verify its unit and range, and give it a clear label such as “Inference Computer GPU temperature”.
3. Save, then adjust refresh interval and order under **Panel settings**.

For log stream widgets, select **Read** or **Refresh now**. If a widget stays blank, verify that its source is producing fresh readings and check the bound variable.

---

## 4. Adjust cooling and check TTI

### Choose a fan mode

Open **System → Fan control** to manage the RM-01 main fan. Percentage indicates current drive output (the arrow points to the target), and RPM shows measured speed. **Temp Source** drives fan control, while **45 s forecast** estimates the short-term temperature trend (rely on live temperature and RPM if the forecast line is absent).

| Goal | Mode | Behavior |
| --- | --- | --- |
| Automatic temperature-based cooling | Smart | Smoothly adjusts fan speed from temperature and rate of change |
| Constant fan output | Manual → Fixed | Hold a fixed drive percentage with the slider |
| Custom temperature response | Manual → Curve | Follow your custom temperature-to-output points |
| Predictive cooling for inference loads | TTI | Requires a TTI license and host companion service |

> Setting output to **0%** stops the fan and requires slide confirmation. Keep cooling active under load, and watch temperatures whenever you lower fan speed—if they continue to rise, reduce load and switch back to **Smart**.

### Check TTI status

![The fan is at 46% with a target of 48%. The status at the bottom shows that TTI is active.](../images/en-US/03-fan-tti.png)

*The fan is at 46% with a target of 48%. The status at the bottom shows that TTI is active.*

| Status | Active controller | What to do |
| --- | --- | --- |
| TTI active | TTI uses data from the inference engine to adjust fan speed | Monitor temperature and RPM |
| TTI on standby | Smart mode | Verify the inference engine is running and sending data if you expect TTI |
| TTI unavailable | Smart mode | Check that the Inference Computer is powered on and its companion service can reach the controller (verify certificate trust if HTTPS changed) |
| Device not activated / TTI not enabled | Smart and Manual remain available | Select **View feature licenses** to [check registration and the TTI license](#register-the-device-and-import-a-license) |
| We couldn’t check the TTI license | Previous mode remains active | Reconnect and select **Check again** |

### Configure temperature sources and limits

1. Open **Fan control → Settings**. Wait for the saved settings. If you see only a draft, close and reopen the panel. Add one or more live sensors under **Temp Source**. Use weight `1` for a single sensor. For multiple sensors, aim for a total of `1` (for example, GPU at 60 °C with weight `0.7` and CPU at 40 °C with weight `0.3` yields 54 °C).
2. Set minimum and maximum output percentages (minimum cannot exceed maximum). **Hysteresis** (0–20 °C) prevents frequent speed changes from small fluctuations, and **Interval** ranges from 100 to 60,000 ms.
3. Select **Save settings** and check temperature and RPM. If the device saved only some settings, reopen them. Unsaved changes may revert after a restart. If **Temperature reading out of date** appears, verify that each source is still updating.

### Edit a fan curve and back up settings

Under **Manual → Curve**, define 2–10 points in ascending temperature order with fan percentages and select **Apply curve**.

In **Settings**, select **Export settings** to save a JSON backup. Selecting **Import settings** previews the curve, limits, hysteresis, and interval. **applying an import switches to Curve mode and exits TTI**, so switch back to Smart or TTI afterward if desired.

### Test cooling response

Under **Settings**, expand **Test with a simulated temperature**, enter 0–100 °C, and select **Test**. **The simulated temperature drives the real fan** and is not saved permanently. Select **Clear test** once finished to confirm live readings return.

---

## 5. Set up lighting and the LED matrix

### Adjust and save lighting

1. Open **System → LED control**. The page shows the lights it detects. Look for **Board** (mainboard strip), **Touch** (touch indicator), and **Matrix** (LED display).
2. Tune color and brightness in solid mode while watching the lights, or select **More** to choose an animation and speed and click **Start**.
3. Previews update the hardware live—select **Save settings** on that card once satisfied so the look persists across restarts.

**Stop effect** halts the active animation. **Turn all lights off** turns off every light. If colors appear off, stop filters and animations first and compare solid colors.

### Display content on the PT-18 matrix

| Goal | Steps on the Matrix card |
| --- | --- |
| Show an image | Upload the image to **Files → LED images**, open **Image or QR code**, pick the file, and select **Display** |
| Show a QR code | In **Image or QR code**, choose QR code, enter text or a URL, set foreground and background colors, select **Generate QR code**, and test-scan with a phone |
| Show text | Open **Text display**, enter text, pick font, alignment, and scroll direction, and select **Display**. Refresh the font list after adding fonts to `/sdcard/fonts` |
| Apply a filter | Display content first, then open **Filter effect**, pick a filter, and tune parameters. Stop the filter if legibility drops |

Because the matrix is visible to anyone nearby, keep passwords and private links out of QR codes. If images or fonts fail to load, check that the SD card is mounted and the [source files](#browse-folders) are intact.

### Color correction

Open **Color correction** to adjust **White balance (RGB)** (color cast) and **Gamma correction** (tonal balance). Record or export your original settings first and compare one change at a time on the same image. Global changes affect multiple lights—confirm the scope before saving.

---

## 6. Connect to networks and manage the hotspot

> Write down your current management address and keep a fallback link (such as Ethernet before changing Wi-Fi), and confirm sign-in at the new address before disconnecting the old link.

### Join an existing Wi-Fi network

1. Open **Network** to inspect Ethernet, Wi-Fi client, and hotspot status, then open **Interface settings → Wi-Fi**.
2. Set **Mode** to **Wi-Fi client (STA)**—or **Client + hotspot (STA + AP)** to keep the device hotspot active—and apply.
3. In the client section, select **Scan**, choose your network, enter its password, and select **Connect**.
4. Once the Wi-Fi client connects and gets an IP address, open that address in your browser and verify sign-in.

**Disconnect** drops the active Wi-Fi link. Setting **Mode** to **Off** disables both client Wi-Fi and the device hotspot.

### Configure the device hotspot

Choose **Hotspot (AP)** or **Client + hotspot (STA + AP)**, open hotspot **Settings**, and configure a network name, a password of at least eight characters, and a channel (**a blank password creates an open hotspot**). Apply the settings, join from your phone, and confirm it appears in the connected devices list.

### Check addresses and traffic forwarding

- **Ethernet** — Open **Interface settings → Ethernet** for link status, IP address, gateway, and DNS. If a wired connection cannot open the page, check the link and browser URL first.
- **Hostname** — Enter a new name under **Network services → Hostname** and select **Set hostname**.
- **DHCP clients** — Open **DHCP server → Clients**, choose an interface, and refresh. A device with an IP lease may already be offline. Check the hotspot’s connected devices list for currently associated clients.
- **NAT gateway** — Enables traffic forwarding between interfaces. Turn on and save only when sharing a connection, then test from a connected device (check the upstream link first if internet access fails).

### Connect upstream via the Application Computer

This changes network settings on the Application Computer. Connect Ethernet, switch USB to the Application Computer on **System**, and verify its [key connection and full fingerprint](#deploy-a-public-key-and-verify-the-host). [Unlock maintenance](#lock-and-unlock-maintenance) first if locked.

1. Under **Network → Upstream network access**, select **Connect via the Application Computer**.
2. Enter the `sudo` password for the Application Computer account to authorize the network change. This password may differ from your TianshanOS password. Submit the request. Wait for both **Internet connection** and **Network configuration** to succeed.
3. Select **View result** for details. After an interruption, select **Refresh status** to inspect the failed stage and log. If a host fingerprint change appears, stop and verify the host identity.

---

## 7. Manage files and the SD card

### Browse folders

**Files** opens `/sdcard/images` in gallery view by default. Switch to **List** or use the sidebar shortcuts to browse other locations.

| Location | Purpose |
| --- | --- |
| `/sdcard/images`, `/sdcard/fonts` | LED matrix images and bitmap fonts |
| `/sdcard/config`, `/sdcard/logs` | System configuration and logs (edit protected settings from their respective UI pages) |
| `/sdcard/backups` | Latest complete firmware and WebUI backup pair. Skipped during startup |
| `/sdcard/recovery` | Offline recovery folder. **Files placed here can trigger recovery on the next boot**—do not use for everyday transfers |
| System storage (SPIFFS) | Internal web assets. Read-only (browse, preview, and download) |

### Upload, download, and delete

1. Open the target folder and select **Upload files** or drag files into the drop area. Each file must contain data and be no larger than 16 MB.
2. At the SD card root, you can accept or undo the suggested destination folder. Download a backup before replacing an existing file.
3. Verify the path and select **Upload**. Leaving **Files** or switching accounts cancels queued uploads.
4. Preview images, plain text, JSON, and SVG directly, or download larger files. Edit automation-managed files under **Automation**.

Use **Download**, **New folder**, and **Rename** to organize files. Multi-select supports **Download selected** (selected files only, excluding subfolder contents) and **Delete selected**.

> Deleting a folder permanently removes everything inside it and cannot be undone on the page. Verify the path and backup first.

### Add missing system folders

![Open ··· next to SD card. For missing folders, choose Add missing folders.](../images/en-US/04-sd-card-root.png)

*Open ··· next to SD card. For missing folders, choose Add missing folders.*

In **Files**, open `···` beside **SD card** and select **Manage SD card** to view capacity, free space, and mount status (mount a recognized card first if unmounted).

If only system folders are missing, select **Add missing folders**, review the list, and select **Fill missing**. Existing files and folders remain untouched. If a same-named file blocks creation, back it up and rename it first.

**Formatting erases the entire card.** If a card is unreadable, recover readable data on a computer first. Follow [the replacement and formatting steps](#replace-or-format-an-sd-card) when intentionally erasing a card.

### Eject the SD card safely

If automation uses settings on the card, check the [internal backup](#check-which-configuration-is-active) and [unlock maintenance](#lock-and-unlock-maintenance) first. Some rules may pause or change behavior. Reselect the configuration source after reinserting the card.

Wait for uploads, log writes, backups, and updates to finish, then select **Eject SD card** (resolve any busy tasks listed). **Wait for the safe-to-remove message before pulling the card out.** After reinserting it, manually select **Mount SD card** or **Mount**.

---

## 8. Update the system and roll back

### Check your current version and upgrade path

Check **Firmware** in **System → System overview** and download official files from the [v0.8.1 release page](https://github.com/RMinte/TianshanOS/releases/tag/v0.8.1). The table below covers standard RM-01 devices moving to 0.8.1. Because the update UI comes from your installed version, earlier builds may lack SD card backup or WebUI-only retry options.

| Installed version or state | Upgrade path |
| --- | --- |
| 0.8.0 | Update via browser OTA (firmware and WebUI together) |
| 0.6.3 through 0.7.3 (standard layout) | Built-in OTA. Follow on-screen prompts for an SD card and matched files |
| 0.4.2 through 0.6.2 | Update via USB serial using `tianshanos-serial-v0.8.1.zip` and its included guide |
| 0.4.0, unknown version, custom layout, or partition mismatch | Stop before writing and contact RMinte Support to confirm the upgrade route |

**Before you update**

- Pick a window when services can pause, back up settings, automation rules, original licenses, and SD card data, and confirm you have the offline recovery keys for any encrypted computers. If you still rely on a legacy `.tscfg` package, migrate it on the old system first (removed in 0.7.3).
- [Unlock maintenance](#lock-and-unlock-maintenance) first if locked. If a pending recovery notice appears, inspect `/sdcard/recovery` before restarting, and archive [your current release pair](#back-up-before-updating-and-verify-after-restart).
- Ensure `TianshanOS.bin` and `www.bin` come from the same release. **Keep power connected, stay online, and leave the page open throughout the update.**

### Update from a server

1. Open **System → OTA Update** and verify your installed version and server address (if using an internal server, verify the URL before saving).
2. Select **Check for updates** and verify the target version (exit if the server offers an older version to avoid a downgrade).
3. Back up the incoming update pair to the SD card if prompted. Where direct updates without a card are supported, **Continue update** proceeds without a card backup. If a card is required, mount it and select **Check SD card again**.
4. Select **Update now** and confirm. Wait for both firmware and WebUI writes to finish, then follow the restart prompt and check the version.

### Update from an SD card or a direct URL

Open **System → OTA Update → Manual update** and choose a source.

- **Update from file** — Place matching `TianshanOS.bin` and `www.bin` in the same SD card folder (such as `/sdcard/update/`) and enter `/sdcard/update/TianshanOS.bin`.
- **Update from URL** — Enter a trusted direct link to `TianshanOS.bin` with its matching `www.bin` in the same directory, keeping certificate verification enabled. For certificate errors, check the device clock, URL, and certificate.

Select **Also update WebUI** (called “www” on older builds), then **Update**.

### Reading the update result

| Status shown | Next step |
| --- | --- |
| Firmware written, waiting for restart | Check WebUI progress and next boot version. Do not rewrite the firmware |
| Device not responding | A write may still be in progress. Keep power connected and select **Check update status** |
| WebUI write interrupted | **Keep power connected—do not refresh, close the tab, or restart.** Select **Retry WebUI only** if available. Otherwise keep the page open and inspect error details |
| Updated, backup incomplete | No reinstall needed. Check card space, archive a copy of the release files separately, and reload when prompted |
| Version mismatch after restart | Record the running version, target version, and next boot partition, and investigate before retrying |
| Firmware and WebUI complete | After restart and reconnection, verify firmware version, UI, networking, licenses, automation, and cooling |

Complete the [post-update verification steps](#back-up-before-updating-and-verify-after-restart) for connections, tasks, and lock status.

### Partition management and rollback

Under **Partition management**, **Running** marks the active firmware and **Target for the next write** shows where future updates install. **Mark as valid** cancels automatic rollback protection—confirm the new version is stable first.

> Rollback restarts the device, and the older firmware requires its matching WebUI image. Prepare that image and a configuration backup first. On registered or licensed devices, also confirm the older release recognizes existing licenses so records are not lost.

When rollback is necessary, verify the older bootable version, select **Roll back to this version**, and slide to confirm. Restore the matching WebUI afterward and verify sign-in and controls.

---

## 9. Activate the device and check security

### Register the device and import a license

![Check the device details above the list of feature licenses.](../images/en-US/07-license.png)

*Check the device details above the list of feature licenses.*

**Activated** indicates the device is registered. TTI and storage encryption for each host are licensed separately. Passwordless SSH and the maintenance lock require no additional license.

1. Open **Security → Device identity and licensing** and select **Copy device info** to send to RMinte Support (the icon beside the binding code copies only the code).
2. On the same RM-01, select **Import license** and choose, drop in, or paste the full contents of the official `.tslic` file. The device can verify files up to 8 KB offline.
3. Check **Review license** — first registration binds the license to this device (verify model and serial number). Corrections compare old and new serial numbers. Add-ons list the feature and target computer. Cancel if anything does not match.
4. Select **Confirm import** and verify activation status and **Feature licenses**. Import multiple files one by one and keep the originals.

| What you see | Next step |
| --- | --- |
| Activated | Verify model and SN. Activation date reflects the first registration issue date (`—` on older devices means unknown) |
| Active · Permanent | Check [TTI status](#check-tti-status) on **System**, or verify data encryption under **Storage encryption** |
| A newer version is required | License is saved—[update the system](#8-update-the-system-and-roll-back) and recheck without reimporting |
| Already licensed or no changes | Verify active features. Add-ons and corrections preserve existing licenses and activation date |
| Device mismatch or expired device details | Confirm the device, copy device info again, and contact Support |

### Security page permissions

![When you sign in as root, Account security appears at the bottom.](../images/en-US/06-security-root.png)

*When you sign in as root, Account security appears at the bottom.*

The first two sections on **Security** open by default. Scroll down and select a heading to expand the rest. Save work before switching accounts.

| Section | What `admin` can do | Actions requiring `root` |
| --- | --- | --- |
| Device identity and licensing | View device details and import licenses | Either account can do this |
| Storage encryption | Check both computers | [Enable encryption](#enable-storage-encryption-on-a-computer), [confirm key backup](#save-a-recovery-key-or-confirm-an-existing-backup), or [lock for delivery](#lock-for-delivery-and-verify-handover) |
| Secure access (HTTPS) | View connection and certificate status | [Switch protocols or replace a certificate](#enable-https-and-replace-certificates) |
| Remote access and maintenance lock | Manage connections, generate keys, and deploy public keys while unlocked | [Test a connection](#test-a-saved-connection), [lock, or unlock](#lock-and-unlock-maintenance) |
| Account security | Visible to `root` only | [Set passwords or reset the admin password](#manage-account-passwords) |

### What still works under the maintenance lock

The maintenance lock restricts `root` as well, while existing rules and approved dashboard actions keep running. [Unlock maintenance](#lock-and-unlock-maintenance) before editing connections, updating, or rolling back. Before handover, review [how locking for delivery affects sign-in](#lock-for-delivery-and-verify-handover).

---

## 10. Troubleshooting

### Sign-in, licensing, and remote access

| Problem | First check |
| --- | --- |
| Management page will not open | Verify network reachability, address, HTTP vs. HTTPS, and port. Use the [new address](#join-an-existing-wi-fi-network) after a Wi-Fi change |
| Missing action or button | Check your account, expand the section, and review [permissions and lock status](#security-page-permissions). On mobile, check the bottom bar |
| Account security is missing | Visible to `root` only at the bottom of **Security**. Reset `admin` from `root` if forgotten |
| Activated but cannot encrypt a computer | Check the computer name under [Feature licenses](#register-the-device-and-import-a-license) along with its power, pairing, and encryption status |
| Test is missing or access denied | Look beside **Edit** under [Saved connections](#test-a-saved-connection) (an empty list has no button). Sign in to TianshanOS as `root` |
| Page will not open after replacing a certificate | Verify the [certificate](#enable-https-and-replace-certificates), device clock, and port. Contact on-site staff or Support if unreachable |
| Disconnected during encryption or no key received | Keep the window open and follow [your backup state](#save-a-recovery-key-or-confirm-an-existing-backup). Never confirm before verifying the backup |
| Copy button does not respond | Browsers may block clipboard access over HTTP. Select the text manually or download recovery keys directly without lowering browser security settings |
| SSH times out or refuses access | Verify host power, address, port, and SSH service. If auth fails, verify remote username and public key authorization |

### Operation and updates

| Problem | First check |
| --- | --- |
| Application Computer shows offline | Check network connectivity and actual power state before using the [power button](#power-a-host-on-or-off) again |
| Model takes too long to become ready | Inspect the [existing task](#start-and-switch-models) log and verify the previous model stopped. A locked device may show the last confirmed state |
| Temperature or power is blank | Check the data source. Reduce load if temperature fails under heavy use. A [blank power reading](#check-firmware-and-power) does not mean zero watts |
| Matrix cannot find images or fonts | Confirm the SD card is mounted and check the [folders](#browse-folders) and files |
| Firmware succeeded but WebUI failed | Keep power connected and the browser tab open and follow [Reading the update result](#reading-the-update-result) |
| No feedback after an action | Check bottom notifications and the relevant list to confirm the result before retrying |

If you suspect a password or private key leak, stop using the connection, change affected passwords via a trusted channel, and ask the host administrator to revoke the old public key on every host and review sign-in logs.

When contacting Support, include the device model, firmware version, time, steps taken, and message shown. Redact passwords, private keys, recovery keys, and internal addresses before sharing screenshots or logs.

---

## 11. Maintain system services, accounts, and the terminal

### Restart an individual system service

This section covers services running on the **OOB Management Computer** (for model services on remote hosts, see [background services](#start-and-monitor-a-background-service)).

1. Open **System → Services**, note the affected service and state, and inspect recent errors by name under **Terminal → System logs**.
2. Wait for uploads, SD writes, and updates to finish, and [unlock maintenance](#lock-and-unlock-maintenance) if locked.
3. Return to the service list and select **Restart** beside the affected service only (reconnect at the same address if restarting network or web services).
4. Verify the service and affected feature. If errors return, keep the logs and check the cause before restarting again.

### Manage account passwords

**Changing a password signs that account out on every device**, so finish work and updates first. This changes TianshanOS passwords only and leaves remote host SSH passwords untouched.

1. Sign in as `root`, open **Security → Account security**, and select the account.
2. Use a different long password for each account. Enter the new password twice. Use 4–64 ASCII characters. Other characters can take more space.
3. Select **Set admin password** or **Set root password**, then sign back in with the new password.

If you forget the `admin` password, follow the steps above to set a new one. If you must reset it to default, select **Restore default password**, confirm, and immediately sign in as `admin` on a trusted network to set a unique long password.

### Use the web Terminal

Open **Terminal** and wait for the connection and prompt, noting whether you are on the management computer or a remote host. Use these read-only commands on the management computer.

| Goal | Command |
| --- | --- |
| List commands or view help for one | `help`, `help fan` |
| Management system info and uptime | `uname`, `uptime` |
| Active tasks and free storage | `ps`, `df -h` |
| Network interfaces and IP addresses | `ifconfig` |
| Active automation source and internal backup state | `auto --config status` |

Use `Tab` for completion, `↑`/`↓` for history, `Ctrl+L` to clear the screen, and `Ctrl+C` to interrupt a running command (completed actions remain in effect). After switching the web UI language, run `help` again to see the updated language.

### Filter system logs

Open **System logs** and start around the incident timestamp with `WARN` and `ERROR`. Narrow results by `TAG` or search for the task name. Clear filters and include `INFO` if nothing matches. Turn off auto-scroll to inspect a section, refresh to reload history, and note that Clear only empties the display. Redact accounts, private keys, and internal addresses before sharing logs.

---

## 12. Set up and manage remote access

SSH lets the OOB Management Computer run tasks on remote hosts—**the fingerprint verifies the host, while your key proves your identity**. Keep an alternate sign-in method to the target host available before making changes. [Unlock maintenance](#lock-and-unlock-maintenance) if needed, open **Security → Remote access and maintenance lock → Manage remote access**, and [enable HTTPS](#enable-https-and-replace-certificates) before entering remote passwords.

### Generate a sign-in key

1. Under **Key management**, select **Generate new key** and enter a clear name (such as “Inference Computer”) with an optional single-line comment. Each field holds up to 72 bytes (72 ASCII characters or about 24 common Chinese characters).
2. Keep the auto-generated ID used by commands and rules. Custom IDs are limited to 10 bytes with no commas (up to 10 English letters or digits is simplest). Select **Regenerate ID** if already taken.
3. Choose **RSA 2048** or **RSA 4096** for passwordless SSH. This version does not support ECDSA for SSH sign-in. Leave **Exportable** off. You can’t change it here after generating the key. **Hide key** only affects the list. Both `admin` and `root` can still see the key. Existing sign-in permissions stay the same.
4. Select **Generate**, verify the entry in the list, and use **Public key** to copy or download the public key. **Keep the private key confidential.**

The controller can store **eight keys**. If you reach the limit, [retire an unused key](#replace-a-key-or-retire-a-connection) first.

### Deploy a public key and verify the host

> On first deployment to a new host, the controller automatically trusts and saves its fingerprint. Work on a trusted network and verify the host, address, port, account, and full fingerprint with the host administrator via a separate channel before entering a password.

1. Select **Deploy** beside the key, then enter the host address, port (default 22), remote username, and **SSH password** (if password sign-in is disabled on the host, ask the host administrator to install the public key via an existing path).
2. Verify the target and select **Deploy public key** to authorize the key for that account (its existing password remains unchanged).
3. Under **Known host fingerprints**, locate the address and port and select **View** (the list displays only the first 10 characters) to compare the full fingerprint in the same format. Stop connecting and check with the administrator if it does not match.
4. Confirm the entry under **Saved connections**, then test it as described below.

### Test a saved connection

![Under Saved connections, find the computer and select Test beside Edit.](../images/en-US/08-connections.png)

*Under Saved connections, find the computer and select Test beside Edit.*

1. Sign in to TianshanOS as `root`. Open **Manage remote access** and find **Saved connections**. Check the address, port, username and key. Select **Test** beside **Edit**. An empty list has no test button.
2. For a new host, compare the full fingerprint before selecting **Trust & connect**. If **SSH host key has changed** appears, cancel and confirm with the administrator whether the host was rebuilt, rekeyed, or reassigned—verify both the cause and the new fingerprint before selecting **Update host key** (never delete the old fingerprint just to silence the warning).
3. Once connected, run a [read-only command](#run-a-read-only-quick-command) and verify your actual task (host-side file and execution permissions still apply). Retest after any change made via **Edit**.

Although `admin` can see **Test**, the check executes a short remote command and requires `root` in TianshanOS (the remote username stays the same).

### Interactive SSH, SCP, and SFTP

Enter `help ssh` in **Terminal** for syntax, and connect to a verified host with `ssh user@host` (replace `user` and `host` with the remote username and address), adding `-p` for a custom port and `-i <key-id>` for a saved key (never pass passwords on the command line).

Switching the web UI language keeps remote sessions open. Enter `exit` or press `Ctrl+\` to return to the management prompt. See `help scp` for single-file transfers (verify direction and overwrites) and `help sftp` for browsing remote directories. Maintenance lock restricts these direct remote actions.

### Replace a key or retire a connection

**Verify an alternate way to sign in first.** Deleting local entries leaves remote jobs running and can prevent you from checking or stopping them—handle active services and check [dependent commands and rules](#check-dependencies-before-deleting) first. When rotating keys, deploy the new key, migrate tasks, and test before retiring the old one.

| Action | Impact |
| --- | --- |
| **Revoke** beside a connection | Removes public key authorization on the remote account, then lets you keep or remove the local entry |
| **Remove** beside a connection | Deletes only the local entry. Remote authorization remains |
| **Delete** beside a key | Removes the key from the controller. Public keys on hosts must be revoked separately |
| **Delete** beside a fingerprint | Clears the saved host identity. Connection and authorization remain, requiring re-verification next time |

Under **Saved connections**, select **Revoke**, enter the remote password, and select **Revoke remote public key** (ask the host administrator if password sign-in is disabled). Confirm on every host that the old public key and any duplicates are gone and cannot sign in, then delete the old key and unused private key copies—and avoid reintroducing revoked access when restoring backups.

---

## 13. Create quick commands and manage background services

### Run a read-only quick command

1. [Test the key connection](#test-a-saved-connection) first, then open **Automation → Quick commands**, select your Linux host, and choose **New command** (or **Create your first command**).
2. Name it “Check host uptime”, enter `uptime`, keep foreground execution, and save.
3. Expand **Show command** to review the text, then select **Run** and confirm it returns the remote host’s uptime (running `uptime` in Terminal reports the management computer instead).
4. To expose results to rules, set a unique **Output variable prefix** (such as `hostcheck`), run again, and check the variable values and update timestamps.

Each command and rule receives a system-assigned **ID**. When renaming a command or changing its host, double-check command paths, user permissions, and rule references.

### Parse foreground output

- **Exit code** — `0` typically indicates normal completion. If output is incomplete, verify the actual host result. **Clear** affects the UI display only.
- **Keyword matching** — Set **Success text** and **Failure text** to distinct phrases that clearly separate outcomes.
- **Text extraction** — Mark the captured portion with `()`—for `temp=54C`, enter `temp=()C`. With prefix `hostcheck`, rules can read `hostcheck.status` and `hostcheck.extracted`.
- **Stop waiting on match** — Ends log waiting once matched, while the remote command may continue running.

### Start and monitor a background service

Confirm the executable path, account, startup command, and healthy log output on the target host first, using key-based sign-in and avoiding duplicate instances.

1. Create or edit a quick command for the host with your verified startup command.
2. Enable **Run in the background (nohup)**. To detect when a model is ready to serve, also enable **Service readiness check** and set a unique output variable prefix.
3. Choose readiness and failure phrases from real startup logs, setting the readiness timeout (seconds) and check interval (milliseconds) to match model load time.
4. Save and run once, then inspect **Automation → Service runs**. Use **Check status** as needed, or read the last 100 log lines / follow live output.

| Service state | Recommended action |
| --- | --- |
| Operation queued / Starting | Wait for the request or retry countdown to finish |
| Process running / Checking the log for readiness | Inspect startup logs to ensure readiness text matches actual output |
| Ready | Test the model from your application to confirm responsiveness |
| Readiness timed out / Remote status unknown | Check host processes and logs before stopping or restarting (the process may still be running) |
| Stopped | Verify host and job name before launching another model |

To stop a service, select **Stop** on its record and confirm. Ending live log viewing only closes the stream. Closing the browser, deleting a rule, editing a command, or restarting the controller does not guarantee the remote service has stopped. Check [automatic startup rules](#start-a-model-after-the-host-is-ready) to keep it stopped. Under the [maintenance lock](#lock-and-unlock-maintenance), records may display only the last confirmed state.

---

## 14. Build automation rules

Open **Automation → Rules** to toggle the **Enable automation** master switch or individual rules. Turning automation off prevents future automatic triggers while leaving completed actions and running services intact. [Unlock maintenance](#lock-and-unlock-maintenance) before editing if needed.

### Add a dashboard button to light the matrix

1. Select **New rule**, name it “Light the matrix”, and enable **Manual only** and **Show on the System page**.
2. Expand **Icon and trigger settings**, ensure **Allow manual runs** is on, and enable **Enable immediately** if you want to test right away.
3. Under **Steps**, keep one **LED control** step set to **LED matrix → Solid color** with your chosen color.
4. Save, open **System → Device panel**, and trigger the new card to confirm the matrix lights up.

**Show on the System page** controls visibility while **Allow manual runs** controls execution. Manual runs skip automatic trigger conditions, boot delay, and cooldown, while per-step conditions, delays, and repeats still execute. Before locking for handover, verify that every exposed dashboard button performs only intended actions.

![Set visibility and manual access on the left. Choose the lighting action on the right.](../images/en-US/05-rule-editor.png)

*Set visibility and manual access on the left. Choose the lighting action on the right.*

### Start a model after the host is ready

Verify your [background command](#start-and-monitor-a-background-service), stop the test instance, and ensure no other startup script launches the same model.

1. Create a rule with **Manual only** and **Enable immediately** turned off, and add a live variable condition indicating host readiness (if using network status alone, also verify the target service).
2. Under **Icon and trigger settings**, set **Delay after boot**. For example, `60` blocks automatic runs for 60 seconds after startup. Conditions must still hold afterward. Set **Cooldown** in milliseconds to limit repeated triggers.
3. Add a single-run **SSH command** step pointing to the startup command and remove unused steps. Enable visibility and manual runs if you also want a dashboard button.
4. Save, review host and steps, enable at an appropriate time, and verify logs, service runs, and model response on the next planned startup.

### Change the light and log a temperature alert

1. Create an automatic rule (turn off **Manual only**), select a live °C temperature variable, and trigger above your alert threshold (`AND` requires all conditions. `OR` requires any one).
2. Add **LED control** for the alert color, followed by **Log message** at level `WARN` with “Check temperature”.
3. To reset the light after cooling, create a separate rule below a lower recovery threshold so the light does not rapidly toggle around the boundary.

> Before going live, swap in a temporary variable and step it across the threshold to confirm the LED and **Terminal → System logs**, then restore the real sensor.

### Send an alert through a webhook

Add a **Webhook** step with the receiver’s full HTTPS address and required method (such as `POST`). If it accepts JSON, test once with `{"event":"temperature_notice"}` and verify arrival and timestamp at the receiver before wiring it into a live rule. **Never place passwords, private keys, or recovery keys in URLs or payloads.**

### Adjust steps and reuse rules

- **Ordering and step control** — Reorder steps with up/down controls. **Conditions and timing** applies to a single step—verify one run before adding repeats. Because background commands return before a model is ready, use readiness as a condition for dependent steps.
- **Local command and Set variable** — **Local command** runs on the management computer—test in Terminal first (this firmware stores the timeout value without forcibly stopping the command). **Set variable** lists writable targets only and requires a matching value type.
- **Copying and repairing** — Copied rules start disabled and hidden—review name, target, and conditions before enabling. For missing references, identify the original template or command, use **Repair step** to rebind it, and check original delays and repeats.

---

## 15. Connect external data sources and check dependencies

### Add a data source

Open **Automation → Data sources**, select **Add source**, choose a clear name, and select the matching type.

| Type | Key fields and behavior |
| --- | --- |
| REST API | Request URL and polling interval. Test expects HTTP 200 and JSON up to 4,095 bytes |
| WebSocket | Connection URL and reconnect interval. Wait for a live message when testing |
| Socket.IO | Server URL and event name. Leave event blank during testing to discover incoming events |
| SSH variables | Bind a saved host and a command with an output variable prefix. Reads existing results only and never schedules SSH |

1. For network sources, select **Test**—for example, if `{"room":24}` is returned, pick `room` and include its unit in the name.
2. Configure up to four **Field mappings** per source. Disable automatic detection if you only want mapped fields, and check whether each interval uses seconds or milliseconds.
3. Save and enable, verify values, types, and update timestamps, then wire them into widgets or rules. If no data arrives, check address, network, credentials, event name, field, or whether the underlying SSH command has run—**never substitute `0` for a missing reading**.

### Live readings and user variables

**Data sources → User variables** shows variable definitions and initial values. Open the source or variable picker for live values. **Set variable** lists writable targets only—match types (numbers for temperatures, booleans for switches) before building conditions.

### Check dependencies before deleting

1. Under **Settings and recovery**, select **Check** to identify missing or disabled references across rules, legacy action templates, quick commands, and data sources.
2. Review linked items before deleting and swap to a tested replacement where possible. After **Unlink & disable rules**, fix references before re-enabling them.
3. **Force deletion pauses all automation.** [Back up settings](#what-each-backup-contains) first and arrange coverage for cooling, alerts, and remote tasks, then re-check dependencies and test affected tasks before resuming automation.

---

## 16. Back up automation and replace an SD card

### What each backup contains

| What to back up | Where to keep it |
| --- | --- |
| Rules, legacy action templates, quick commands, host records, data sources, and user variable definitions | Internal backup under **Automation → Settings and recovery** |
| Firmware and matching web interface | **Files → Firmware backups** (read [offline recovery](#offline-recovery-when-the-web-ui-is-unavailable) before using) |
| Images, fonts, logs, and original license files | Save separate copies in controlled storage. Store recovery keys separately [by device and computer](#save-a-recovery-key-or-confirm-an-existing-backup) |

**Host records reference SSH keys but never include private keys**, and restoring automation does not revert network/fan settings or remote job states—verify keys and record critical settings separately.

### Check which configuration is active

Open **Automation → Settings and recovery** to check active location, internal save time, and backup status.

- **Using the SD card configuration** — Changes write to the card. Select **Back up** to update the internal copy (verify **Matches current settings**).
- **Using the configuration in internal storage** — Changes write directly to internal storage. Without an SD card, rules using card images or fonts may only run in part.
- **Configuration not loaded / Read-only** — Check the SD card, maintenance lock, and system logs, and avoid overwriting valid settings with an empty set.

### Check which copy will be overwritten

| Button | Active after action | What gets overwritten |
| --- | --- | --- |
| Back up | SD card | Card settings overwrite the internal backup |
| Restore | SD card | Internal backup overwrites the SD card |
| Use SD card | SD card | Nothing (internal copy kept) |
| Save & switch | SD card | Internal settings overwrite the SD card |

> When restoring an older internal backup, **do not select Back up first**, or you will overwrite the copy you need. Back up any card data you want to keep, inspect the preview for additions, edits, removals, and enablement changes, then verify active location, automation switch, and everyday rules afterward.

### Replace or format an SD card

1. Back up card files and required automation settings, plan for card-dependent services and rules, and [unlock maintenance](#lock-and-unlock-maintenance).
2. [Eject the card safely](#eject-the-sd-card-safely) and insert the replacement. If it only lacks system folders, [add missing folders](#add-missing-system-folders) to preserve existing data.
3. **Formatting erases the entire card, including all partitions.** To intentionally erase it, open `···` beside **SD card** in **Files** and select **Manage SD card → Format & initialize** (or **Check & initialize** if unreadable), verify capacity and card ID, check the acknowledgment box, and select **Erase & initialize**.
4. **Keep power connected and the card inserted throughout formatting.** The device creates one FAT32 partition and system folders. After a disconnect, select **Check status**. If formatting succeeded but mounting failed, mount the card again and add missing folders.
5. In **Settings and recovery**, select **Refresh** — choose **Use SD card** to adopt the card’s rules or **Save & switch** to write internal settings to the new card. Restore images and fonts, then verify [dependencies](#check-dependencies-before-deleting) and dashboard cards.

---

## 17. Verify updates and recover offline

### Back up before updating and verify after restart

Choose the [update path in section 8](#8-update-the-system-and-roll-back), archive your **currently installed release** and matching WebUI elsewhere, and back up network details, automation settings, and original licenses (devices with Secure Boot or Flash Encryption must follow the manufacturer’s update procedure). Browser OTA card backups save only the latest pair of **incoming files**.

If running a custom OTA server, verify exact file sizes and SHA-256 checksums in the release manifest, especially for `www.bin`, and fix mismatches at the source while keeping certificate checks enabled.

If firmware succeeds while WebUI stops, keep power and the page open and follow [Reading the update result](#reading-the-update-result). Check the following after restart.

1. Firmware version, WebUI, management address, certificate, sign-in, device registration, feature licenses, encryption, and lock state.
2. Temperature, fans, TTI, everyday rules, active config source, and running background services.
3. When remote maintenance is permitted, [test the connection](#test-a-saved-connection) and run a [read-only command](#run-a-read-only-quick-command). If you unlocked maintenance for the update, restore the agreed lock state and verify dashboard actions with the everyday account.

### Offline recovery when the web UI is unavailable

Use this procedure only after an update has finished, browser access is unavailable, and you hold a complete backup pair. **Never disconnect power or remove the card while a write is active or its status is unknown.**

1. Confirm writes have finished, power off cleanly, insert the SD card into a computer, and open `backups` at the card root.
2. Read `READY.txt`, confirming both `TianShanOS.bin` and `www.bin` are present and match their listed checksums (capitalization differs from release downloads—keep the card filenames). Stop and contact Support if anything is missing or mismatches.
3. Move any old images and `manifest.json` out of `recovery` to a backup on your computer, then copy only the two files listed in `READY.txt` into `recovery`.
4. Safely eject the card, insert it into the RM-01, and power on. **Keep power steady throughout recovery.** Once recovery and card writes finish, power off, remove the card, and read `recovery/RESULT.txt` on your computer.
5. Confirm recovery succeeded with no pending recovery files remaining, insert the card, boot normally, and run the [post-update checks](#back-up-before-updating-and-verify-after-restart). Keep `RESULT.txt` for Support if recovery fails.

### Prepare to move to 0.9

Track hardware, firmware, networking, matching WebUI, licenses, and critical workloads per device. For custom builds, keep the 0.8 (ESP-IDF 5.5.7) and planned 0.9 (ESP-IDF 6.1.1) environments separate and organize release packages by series.

Once 0.9.0 ships, review its migration instructions for partitions, configuration, and rollback requirements, and pilot sign-in, model launch, cooling, licensing, and recovery on one representative unit before rolling out in batches. The update paths in [section 8](#8-update-the-system-and-roll-back) apply to 0.8.1.

---

## 18. Harden security and hand over a device

Sign in as `root`. Choose the controls you need. [HTTPS](#enable-https-and-replace-certificates) protects browser traffic, [storage encryption](#enable-storage-encryption-on-a-computer) protects host data, and the [maintenance lock](#lock-and-unlock-maintenance) restricts routine changes on its own. Before delivery, confirm [how the recipient will sign in](#lock-for-delivery-and-verify-handover).

### Enable HTTPS and replace certificates

HTTP transmits passwords and recovery keys in plain text—we recommend using a trusted HTTPS connection before entering remote passwords or enabling encryption.

**Switching protocols signs everyone out across all browsers.** Save work, note the address and port, and verify the device clock first. If you use TTI or custom tools, confirm they support HTTPS and can trust the new certificate (upgrade HTTP-only tools beforehand).

1. Open **Security → Secure access (HTTPS)**, select **Self-signed certificate**, and turn on **Enable HTTPS** (the device closes the HTTP entry point).
2. Wait for the redirect—or change `http://` to `https://` manually (default port changes from 80 to 443. Use the port shown by the device if different).
3. If your browser warns about an untrusted certificate, verify the address and certificate with your administrator before proceeding.
4. Sign back in, verify status, update bookmarks, refresh certificate trust on other browsers and companion services, and recheck [TTI status](#check-tti-status) and remote operations.

To switch back to HTTP, turn off the same switch and sign in at the new address (use HTTP only on a trusted management network without sending sensitive data).

| Certificate | Replacement steps |
| --- | --- |
| Self-signed certificate | Select **Regenerate**, verify the new certificate after reload, and update trust on browsers and services |
| Custom certificate | Sign in over HTTPS, select **Custom certificate**, then **Select certificate**, **Select private key**, and **Apply certificate**. Verify certificate and expiry after reload |

Custom certificates must use PEM format (`.crt` or `.pem`, under 8 KB) with the server certificate first in the chain, valid dates, and server authentication + digital signature usage. Matching private keys use `.key` or `.pem` (under 4 KB) with **ECDSA P-256** or **RSA ≥ 2048 bits**—keep them confidential. If upload validation fails, the existing certificate remains active. However, a damaged custom certificate will not automatically fall back to HTTP, so contact on-site staff or RMinte Support if the page becomes unreachable.

### Enable storage encryption on a computer

> Back up important data and prepare secure offline storage beforehand. The recovery key is provided **only once** in the setup window—the controller keeps no copy and lost keys cannot be reissued. Verify backups and keys before replacing hardware as well.

1. Open **Security → Storage encryption** and verify the device serial number and computer name. [Import the license](#register-the-device-and-import-a-license) or [update the system](#8-update-the-system-and-roll-back) if prompted (if already encrypted, verify the key backup).
2. Confirm the computer is powered on, runs the compatible OS image, and is paired (contact Support if unpaired. If unlock hardware is reported unavailable, preserve data and have the administrator inspect the hardware).
3. Keep power and network stable, select **Enable encryption** for the target computer, confirm the prompt, and follow the next section to save the key. Finish one computer before starting the other.

### Save a recovery key or confirm an existing backup

**Keep the setup window open until the key is saved—do not refresh, switch languages, or sign out** (save the key even if the network drops).

1. Verify the computer name and select **Download recovery key** (if using **Copy**, immediately save the full text offline so the clipboard cannot be overwritten).
2. Open the saved file offline to verify serial number, computer name, and key, label it by device and computer, and store it securely away from the RM-01.
3. Once verified, check the offline storage acknowledgment and slide right to confirm (by keyboard, press `Tab` to focus the slider, then `End`).
4. Return to **Storage encryption** to confirm **Encrypted** with the backup prompt cleared, then remove extra downloads and clear the clipboard.

| Situation | What to do |
| --- | --- |
| Key disappears after five minutes | It auto-hid—select **Show** in the original window |
| File saved, but slide confirmation failed | Keep the window open, reconnect, and slide again |
| Window closed, but you have a complete backup | Select **Confirm recovery key backup** under the matching computer, verify your offline file, and slide (**records confirmation only—cannot recover the key**) |
| Encrypted without receiving a key, backup missing, or computer unclear | Cancel confirmation, preserve all data and files, and contact Support without sending keys. Do not re-enable encryption or wipe data |

### Lock and unlock maintenance

You can engage the maintenance lock without enabling storage encryption. Before locking, enable the rules you want to keep in **Automation → Rules**. For dashboard model controls, turn on **Show on the System page** and **Allow manual runs**, save, and [test the buttons](#add-a-dashboard-button-to-light-the-matrix) using the handover account.

| Scope | Behavior while locked |
| --- | --- |
| Everyday controls | Temperatures, fans, lights, and LED matrix remain accessible |
| Models and rules | Running services continue. Enabled rules and permitted manual buttons (including SSH steps) keep working, though run records may show only the last confirmed state |
| Remote maintenance | Direct SSH, remote logs, SCP/SFTP, and key edits or exports are blocked |
| System and SD card | Unlock before editing automation, maintaining system services, updating, rolling back, resetting settings, formatting the card, or ejecting an SD card used by automation |
| USB serial access | C3 still reaches the Inference and Application Computers, while switching to the OOB Management Computer is blocked |

- **Lock** — Open **Security → Remote access and maintenance lock**, turn on **Maintenance lock**, and wait for **Locked**. If locking is reported incomplete, follow the prompt to verify USB and saved settings and select **Retry** so the lock persists across restarts.
- **Unlock** — Turn off the same switch, enter your current TianshanOS `root` password, select **Unlock**, and wait for **Unlocked** before making changes.

### Lock for delivery and verify handover

Confirm with the recipient whether host SSH password sign-in should be disabled. For routine maintenance restrictions alone, use the [maintenance lock](#lock-and-unlock-maintenance).

> **Lock for delivery** engages the maintenance lock first, then restricts **every encryption-licensed computer** to SSH public-key sign-in from this controller only (if both are licensed, both are locked together). **Unlocking maintenance afterward will not restore host SSH password sign-in.**

Check each item before you proceed.

- [ ] Firmware and WebUI match. Power, networking, clock, and cooling are healthy, with temperature simulation cleared.
- [ ] [Active automation settings and backup](#check-which-configuration-is-active) and SD card resources are verified, with no pending files in `/sdcard/recovery`.
- [ ] Every licensed computer is on, shows **Encrypted**, and has a confirmed recovery key backup. Data is backed up and keys have been delivered to the custodian via a separate secure channel.
- [ ] Every licensed computer has an enabled saved connection with its key intact, its address matches the internal address under **Remote access and maintenance lock**, and SSH runs on **port 22**.
- [ ] As `root`, you have [tested each connection](#test-a-saved-connection), everyday tasks, and dashboard buttons (**Passwordless sign-in set up** confirms only that a config exists).
- [ ] Sign-in methods, on-site maintenance access, and ongoing ownership are agreed.

1. Open **Security → Storage encryption** and select **Lock for delivery** (if disabled, check licenses, encryption, key backup confirmations, and lock state).
2. Confirm the listed computers and complete **Slide to lock for delivery**, waiting until **Storage encryption** displays **Locked for delivery** (**Locked** alone indicates only the maintenance lock).
3. Have the recipient sign in as `admin` to verify dashboard actions, service status, and sign-out, and record maintenance contacts, open items, and planned updates.

![After handover locking, look for Locked for delivery at the top right of Storage encryption.](../images/en-US/09-storage.png)

*After handover locking, look for Locked for delivery at the top right of Storage encryption.*

**If only one computer succeeds, pause handover.** Record both outcomes. The successful host may already restrict sign-in, so check power and connectivity on the other, refresh status, resolve the issue, and retry (contact Support if the outcome remains unclear).
