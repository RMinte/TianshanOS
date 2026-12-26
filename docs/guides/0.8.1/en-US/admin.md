# TianshanOS Admin User Guide

**Firmware** 0.8.1 · **Revised** 27 December 2026 · **Device** RM-01 · **Account** `admin`

Sign in to your RM-01 as `admin` to check device status, start and stop models, adjust cooling and lighting, manage networks and files, and update the system. Only `root` can open **Terminal** and **Automation**. Ask your `root` operator to edit rules, maintain system services, or unlock maintenance.

**Quick links** · [Start a model](#start-and-switch-models) · [Check TTI](#check-tti-status) · [Import a license](#register-the-device-and-import-a-license) · [Manage remote access](#manage-remote-access) · [Troubleshooting](#10-troubleshooting)

Screens show TianshanOS 0.8.1 with the light Timberline theme. Device details, readings, and tasks are examples.

## About version 0.8.1

**You can keep using 0.8.1.** The 0.8 series now receives only essential bug fixes and security updates. New features and performance improvements will ship with 0.9. If a critical issue affects both versions during the transition, both will receive the fix.

We plan to maintain 0.8 **for three months after the stable release of 0.9.0**. During those three months, follow the official upgrade instructions to move to 0.9 or later. Updates to 0.8 will then stop. You can still run your installed version and download earlier firmware and source code.

You don’t need to install ESP-IDF to use official firmware. The [0.8 maintenance branch](https://github.com/RMinte/TianshanOS/tree/release/0.8) uses ESP-IDF 5.5.7. We plan to use ESP-IDF 6.1.1 for 0.9.0. This guide may still apply after an update. If the screens or steps change, see the [release notes](https://github.com/RMinte/TianshanOS/releases) and [support plans](https://github.com/RMinte/TianshanOS/blob/main/README_EN.md#release-and-support-plans).

## Contents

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

---

## 1. Sign in and explore the interface

### First sign-in

![The sign-in page suggests admin. Enter the password for this account.](../images/en-US/01-login.png)

*The sign-in page suggests admin. Enter the password for this account.*

1. Connect your computer or phone to a trusted management network and open the address supplied for the **OOB Management Computer** in your browser (the Inference and Application Computers each have their own addresses).
2. Leave the username as `admin`, enter the account password, and select **Sign in**.
3. If prompted to change your password, enter your current password and a new password twice, then select **Change now** and sign in again. Selecting **Later** keeps your current password.
4. If an activation prompt appears, select **Go to activation** to [register the device](#register-the-device-and-import-a-license), or select **Not now** to dismiss the reminder for this session while continuing to use core features.

Use a long, unique password. You can enter 4–64 ASCII characters, including letters, numbers, and symbols. Other characters can take more space. Ask your `root` operator for future password changes, and always select **Sign out** before leaving a shared computer.

Five consecutive failed sign-in attempts lock that account for about five minutes. Verify the username and Caps Lock and leave the device powered on until the lock clears (restarting resets the timer). Account lockout and the maintenance lock operate independently.

### Navigation and appearance

On desktop, the navigation bar sits at the top (hover over an icon to see its label). On mobile, it sits at the bottom. High-impact actions such as power cuts or restarts require sliding a confirmation bar to the right—check the target and action before confirming.

| Page | What you can do |
| --- | --- |
| System | Monitor power and health, control both hosts, start models, adjust fans and lights, and update firmware |
| Network | Join Wi-Fi, configure the device hotspot, and inspect network addresses and forwarding |
| Files | Browse LED images, transfer files, and manage the SD card |
| Security | Import licenses, inspect encryption and lock status, and manage remote connections |

Switch between English and Simplified Chinese on the sign-in screen or top bar. Appearance can be set to **Light**, **Dark**, or **Auto** (matching your OS), with four themes to choose from. They are Timberline, Suncrest, Alpenglow, and Basalt.

### Notifications and interrupted actions

Operation feedback appears at the bottom of the screen and can be expanded to read or copy details. If the device cannot verify your sign-in state, check your network and select **Retry**. If your session has expired, sign in again. After an unexpected disconnect, check the current state before retrying so you do not duplicate power actions, uploads, or updates—and keep the page open if an [update is interrupted](#reading-the-update-result).

---

## 2. Read the System page

### Three computers inside RM-01

![Check the controller at the top left. The Device panel holds the power controls for both computers.](../images/en-US/02-dashboard-admin.png)

*Check the controller at the top left. The Device panel holds the power controls for both computers.*

| Computer | Role | Where to check |
| --- | --- | --- |
| OOB Management Computer | Runs TianshanOS and controls hardware even when a host is unresponsive | CPU, memory, services, and firmware on the System page |
| Inference Computer | Runs models and compute-heavy workloads | Power controls and model cards in the Device panel |
| Application Computer | Runs everyday applications and user services | Online status and power button in the Device panel |

Select **Details** beside **Memory** for free space, or **Services** to inspect OOB Management Computer services. Check the [model card](#start-and-switch-models) for model availability. If a system service remains in error, share its name and status with your operator.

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

After a confirmed manual stop, the rule will not immediately restart the same service while its trigger condition remains true. Automatic starts resume once the condition clears and re-triggers, or after a restart. If a card or start button is missing, ask your operator to check the rule. Under the [maintenance lock](#what-still-works-under-the-maintenance-lock), approved actions continue to work while remote logs and live checks are restricted.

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

This changes network settings on the Application Computer. Connect Ethernet, switch USB to the Application Computer on **System**, and verify its [key connection and full fingerprint](#manage-remote-access). If maintenance is locked, ask the `root` user to unlock it first.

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
4. Preview images, plain text, JSON, and SVG directly, or download larger files. Ask the `root` user to edit automation-managed files under **Automation**.

Use **Download**, **New folder**, and **Rename** to organize files. Multi-select supports **Download selected** (selected files only, excluding subfolder contents) and **Delete selected**.

> Deleting a folder permanently removes everything inside it and cannot be undone on the page. Verify the path and backup first.

### Add missing system folders

![Open ··· next to SD card. For missing folders, choose Add missing folders.](../images/en-US/04-sd-card-admin.png)

*Open ··· next to SD card. For missing folders, choose Add missing folders.*

In **Files**, open `···` beside **SD card** and select **Manage SD card** to view capacity, free space, and mount status (mount a recognized card first if unmounted).

If only system folders are missing, select **Add missing folders**, review the list, and select **Fill missing**. Existing files and folders remain untouched. If a same-named file blocks creation, back it up and rename it first.

**Formatting erases the entire card.** If a card is unreadable, recover readable data on a computer first and ask your operator for help.

### Eject the SD card safely

If automation uses settings on the card, ask the `root` user to prepare for removal so rules do not unexpectedly pause or change behavior.

Wait for uploads, log writes, backups, and updates to finish, then select **Eject SD card** (resolve any busy tasks listed). **Wait for the safe-to-remove message before pulling the card out.** After reinserting it, manually select **Mount SD card** or **Mount**.

---

## 8. Update the system and roll back

### Check your current version and upgrade path

Check **Firmware** in **System → System overview** and download official files from the [v0.8.1 release page](https://github.com/RMinte/TianshanOS/releases/tag/v0.8.1). The table below covers standard RM-01 devices moving to 0.8.1. Because the update UI comes from your installed version, earlier builds may lack SD card backup or WebUI-only retry options.

| Installed version or state | Upgrade path |
| --- | --- |
| 0.8.0 | Update via browser OTA (firmware and WebUI together) |
| 0.6.3 through 0.7.3 (standard layout) | Built-in OTA. Follow on-screen prompts for an SD card and matched files |
| 0.4.2 through 0.6.2 | Update via USB serial using `tianshanos-serial-v0.8.1.zip` and its included guide (ask an operator if needed) |
| 0.4.0, unknown version, custom layout, or partition mismatch | Stop before writing and contact RMinte Support to confirm the upgrade route |

**Before you update**

- Pick a window when services can pause, back up settings, automation rules, original licenses, and SD card data, and confirm you have the offline recovery keys for any encrypted computers. If you still rely on a legacy `.tscfg` package, migrate it on the old system first (removed in 0.7.3).
- Ask the `root` user to unlock maintenance if locked. If a pending recovery notice appears, have your operator inspect `/sdcard/recovery` before restarting.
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
| WebUI write interrupted | **Keep power connected—do not refresh, close the tab, or restart.** Select **Retry WebUI only** if available. Otherwise keep the page open and contact your operator |
| Updated, backup incomplete | No reinstall needed. Check card space, archive a copy of the release files separately, and reload when prompted |
| Version mismatch after restart | Record the running version, target version, and next boot partition, and investigate before retrying |
| Firmware and WebUI complete | After restart and reconnection, verify firmware version, UI, networking, licenses, automation, and cooling |

After updating, check licenses, encryption, and lock status under **Security**. If maintenance was unlocked, ask your operator whether to re-enable the lock.

### Partition management and rollback

Under **Partition management**, **Running** marks the active firmware and **Target for the next write** shows where future updates install. **Mark as valid** cancels automatic rollback protection—confirm the new version is stable first.

> Rollback restarts the device, and the older firmware requires its matching WebUI image. Prepare that image and a configuration backup first. On registered or licensed devices, also confirm the older release recognizes existing licenses so records are not lost.

When rollback is necessary, have an experienced operator confirm the older bootable version, select **Roll back to this version**, and slide to confirm. Restore the matching WebUI afterward and verify sign-in and controls.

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

![The first two sections are open. Select a heading below to expand it.](../images/en-US/06-security-admin.png)

*The first two sections are open. Select a heading below to expand it.*

The first two sections on **Security** open by default. Scroll down and select a heading to expand the rest. Save work before switching accounts.

| Section | What `admin` can do | When to ask `root` |
| --- | --- | --- |
| Device identity and licensing | View device details and import licenses | Either account can do this |
| Storage encryption | Check both computers | Enable encryption, confirm recovery key backup, or lock for delivery |
| Secure access (HTTPS) | View connection and certificate status | Switch protocols or replace a certificate |
| Remote access and maintenance lock | Manage connections, generate keys, and deploy public keys while unlocked | Test a connection, lock, or unlock maintenance |
| Account security | Visible to `root` only | Set passwords or reset the `admin` password |

### Manage remote access

To let the RM-01 sign in to another computer, confirm maintenance is unlocked and open **Security → Remote access and maintenance lock → Manage remote access**.

> First deployment automatically trusts and saves the host fingerprint. Before entering an SSH password, verify the computer, address, port, and username with its administrator through a separate trusted channel. Because HTTP transmits passwords in plain text, prefer a trusted HTTPS connection and ask your administrator to check any certificate warning first.

1. Under **Key management**, select **Generate new key**, enter a clear name, keep the suggested ID and recommended RSA 2048, leave **Exportable** off, and select **Generate**.
2. Select **Deploy** beside the key, enter the address, port (usually 22), remote username, and **SSH password**, and select **Deploy public key**. If password sign-in is disabled on the host, ask the host administrator to install the public key (never share private keys).
3. Under **Known host fingerprints**, locate the address and port, select **View**, and compare the full fingerprint with the administrator. Stop connecting and preserve the record if it differs or changes unexpectedly.
4. Check the entry under **Saved connections**. You can see **Test** as `admin`, but only a TianshanOS `root` user can run the test. Keep the same remote username.

**Remove** deletes only the local entry. To revoke remote access, ensure another sign-in method works first, then ask the host administrator to remove the public key on the host.

![Ask the operator to sign in as root and select Test under Saved connections.](../images/en-US/08-connections.png)

*Ask the operator to sign in as root and select Test under Saved connections.*

### What still works under the maintenance lock

With maintenance locked, enabled rules and running models keep working. You can adjust fans and lights and use approved dashboard actions. Before switching models, [stop the current model](#start-and-switch-models).

Ask `root` to unlock maintenance before editing connections, updating, or rolling back. **Unlocking does not restore SSH password sign-in disabled at handover.**

If **Storage encryption** shows an unconfirmed recovery key backup, contact the person who enabled encryption. **If the recovery key is still on screen, leave the window open.** This is the only place to get the key. Save it offline. A lost key cannot be reissued.

---

## 10. Troubleshooting

### Sign-in, licensing, and remote access

| Problem | First check |
| --- | --- |
| Management page will not open | Verify network reachability, address, HTTP vs. HTTPS, and port. Use the [new address](#join-an-existing-wi-fi-network) after a Wi-Fi change |
| Missing action or button | Check your account, expand the section, and review [permissions and lock status](#security-page-permissions). On mobile, check the bottom bar |
| Account security is missing | Visible to `root` only at the bottom of **Security**. Ask `root` to set a new password if you forgot `admin` |
| Activated but cannot encrypt a computer | Check the computer name under [Feature licenses](#register-the-device-and-import-a-license) along with its power, pairing, and encryption status |
| Test is missing or access denied | Requires a saved connection under [Manage remote access](#manage-remote-access). Visible to `admin`, but must be run as `root` in TianshanOS |
| Browser reports a certificate change | Pause before entering passwords and verify address and certificate with your administrator—do not bypass the warning |
| Copy button does not respond | Browsers may block clipboard access over HTTP. Select the text manually without lowering browser security settings |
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
