> **Archived** · Original standalone guide. For 0.8.1, see the [current security index](../../guides/security/guide.en.md).

# TianShanOS accounts, SSH and licensing

For initial setup, follow Chapters 1–3 to change passwords and connect over SSH. To register the device or activate TTI, go to Chapter 5.

> HTTP is the default. See Chapter 9 for HTTPS, host encryption and delivery.

## 1. Before you begin

### 1.1 Find the task you need

| Task | Where to go |
|---|---|
| Change the device's root or admin password | Account security; Chapter 2 |
| Connect to a server using an SSH key | Key management and Saved connections; Chapter 3 |
| Copy keys or check a server's identity | Key management and Known host fingerprints; Chapter 4 |
| Register a device or activate TTI | Device identity and licensing, Chapter 5 |

### 1.2 Accounts and device identity

- **admin** can manage SSH and licensing. Only root can see Account security.
- **root** can also set the root and admin passwords or reset admin to its default password. These password-management operations check root authorization.

A visible button does not grant additional permissions. Use the account required by the operation and keep device access within a trusted management network.

### 1.3 Prepare for the operation

1. Check that the browser's IP address belongs to the intended device and that your computer is on a trusted management network.
2. Confirm the SSH address, port, and username with the server administrator.
3. Deploying or revoking a public key through the page requires the remote account's password and password authentication. The server administrator decides whether to leave password authentication enabled afterward.
4. Before revoking access or deleting keys, make sure another management connection works: a server console, another administrator key, or the device's HTTP interface.

## 2. Change device passwords

These controls change TianShanOS login passwords. They do not change the SSH password on a remote server.

### 2.1 The prompt after first sign-in

If an account is still marked as having an unchanged password, a password-change prompt appears after sign-in. Set a long, unique password. Choosing to change it later dismisses the prompt without changing the password.

The prompt is not an account-settings screen that you can reopen at any time. If admin has already changed its password and needs another change, root can set it from Security.

### 2.2 Set a password as root

1. Sign in as root and open Security in the navigation bar.
2. Expand Account security and find the root or admin password controls. Fill in the new password and its confirmation.
3. Select Set root password or Set admin password. The interface accepts 4-64 characters; four characters is a technical minimum. Use a long, unique password.

**Check the result:** changing the password ends all sessions for that account. Sign in again with the new password.

**If sign-in fails:** check the account and device address first. Five consecutive failed attempts trigger a lockout of about five minutes. Avoid repeated guesses.

### 2.3 Reset the admin password

As root, expand Account security, select Restore default password, and confirm. This restores the admin password to `rm01` and clears the login lockout. Sign in as admin in a new session and set a unique password immediately afterward.

> Use the default password only to recover access temporarily. Change it promptly and sign out of any sessions you no longer need.

## 3. Connect to a server with an SSH key

For initial setup, create an RSA key, deploy its public key, review the result, and test the connection. Check the server fingerprint as part of this process. When retiring a key, revoke access on every server first, confirm that the old key no longer works, and only then delete it from the device.

### 3.1 Create a key

1. Expand Remote access and maintenance lock, select Manage remote access, then select Generate new key in Key management.
2. Choose an unused key ID, such as `backup01`. Use a short combination of English letters and numbers, no more than 10 characters, with no commas. The actual limit is 10 UTF-8 bytes; non-ASCII characters can use more than one byte each.
3. Choose RSA 2048 or RSA 4096. RSA 2048 is the default. ECDSA options are shown, but the current SSH workflow does not support them; choose RSA for SSH.
4. Add a comment or alias if useful. You cannot change the Exportable setting on this page after generating the key.
5. Set Hidden if needed, then select Generate. This option affects list display; it does not keep the actual key ID secret.

**Check the result:** after completion, the window closes and the list refreshes. Find the intended ID and RSA type, then open Public key. Check that the complete text starts with `ssh-rsa`.

**While you wait:** do not submit again. Closing the window does not cancel generation on the device.

| Message or situation | What to do |
|---|---|
| The ID is already in use | Choose another ID. The new-key workflow now rejects existing IDs rather than overwriting their keys |
| The key count limit has been reached | The SSH key store holds eight keys. Retire an unused key through the revocation process first |
| Storage or memory is insufficient | Resolve the device resource issue before trying again. Do not treat the failure as successful creation |
| The key was generated, but the list could not be refreshed | Refresh manually and check the key; do not generate it again |
| Generation has not been confirmed | The device may still be working. Wait and check the record; do not resubmit the same ID |
| Cleanup did not complete | Check device storage, involve an administrator if needed, and pause further key creation |

Finding a record with the same ID proves only that a record exists. If the result is unconfirmed, check that it is the intended key before treating the operation as complete.

### 3.2 Deploy the public key

Deployment appends the public key to the remote account's `~/.ssh/authorized_keys`, allowing that account to accept the matching private key. It does not change the server password.

1. Select Deploy on the intended key's row.
2. Enter the server address, username, SSH port, and SSH login password.
3. Review the address and account, then select Deploy public key.
4. Read the result and check the corresponding record under Saved connections.

> The new version checks the host fingerprint before password authentication and rejects a changed fingerprint for a known host. However, first-time public-key deployment still automatically saves and trusts an unknown host's fingerprint without asking you to check it first. Use a controlled network for initial deployment and verify the full fingerprint through a trusted channel.

### 3.3 Understand the deployment result

| What the result tells you | What to do next |
|---|---|
| The key was deployed, the host registered, and public-key sign-in verified | Check the host details, then test the actual task you need to run |
| The key was deployed and the host registered, but sign-in is unconfirmed | Select Test. If it fails, check remote authorization and account settings through another management connection |
| The key was deployed, but registration failed or is unconfirmed | Check the local list and remote authorization before deploying again |
| Deployment completed, but the list could not be refreshed | Refresh manually. A failed list refresh does not mean the remote key was not installed |

**Do not repeatedly deploy because the result is incomplete.** Each deployment appends the key and may create duplicate entries. Use another management connection to inspect `authorized_keys` when you need to confirm the remote result.

### 3.4 Test the connection

1. Under Saved connections, check the address, port, username, and key ID, then select Test.
2. If a Host fingerprint confirmation appears, obtain and compare a trusted fingerprint as described in Section 4.3 before choosing Trust & connect.
3. After connecting, the device attempts the fixed echo command `echo "TianshanOS SSH Test OK"`.

**What success means:** the test page still checks whether the request succeeded, not the remote command's exit status or output. Use it as a basic connection check. For an important task, verify the actual output, exit status, and permissions. This test also does not establish that sudo or other application commands will work.

**If it fails:** check connectivity, the SSH service, the account, and remote public-key authorization. Stop retrying if the fingerprint changes or the server's identity is uncertain.

### 3.5 Revoke access before deleting the local key

1. Confirm that another server-management connection works and that the original key remains on the device.
2. Select Revoke on the host row, enter the server password, and select Revoke remote public key. Then choose whether to remove the saved connection. You can also start from the key row and enter the target details.
3. Read the result, then use a trusted connection to check that the public key and any duplicates are gone from `authorized_keys`. Confirm that the old key no longer works.
4. Revocation leaves an `authorized_keys.bak` backup. Handle it under the server's backup policy so old authorization is not restored later.
5. If you chose to remove the saved connection, check that it no longer appears in Saved connections. If remote revocation succeeded but local removal failed, refresh and handle the local cleanup separately.
6. Only after every target server has been handled should you delete the old key and unneeded private-key copies.

**If no matching public key is found:** confirm that the account is correct and the key is absent on the server before choosing to remove only the local record.

**If the host cannot be removed:** a service may be using or protecting the record. Check service status and references under SSH Commands or the relevant automation settings. Finish stopping the service or resolving its references before trying again. Ask an administrator to check an uncertain state.

**If revocation reports failure:** identify which step failed. The remote key may already be gone even though local cleanup failed. Use the server's authorization and an actual sign-in check to establish the remote result. Keep the local key until this is resolved.

## 4. Manage keys, hosts, and fingerprints

### 4.1 Copy a public key

**Public key:** select Public key and copy the complete, single-line value for the server administrator. This is public material; sending it to the wrong person does not expose the private key. Access is granted when an administrator adds it to an account's authorization list.

Key management lets you copy the public key only. Never paste a private key into chats, tickets, or logs.

**If Copy does nothing:** browsers may restrict clipboard access on an HTTP page. Select and copy the text manually, then check its boundary markers and completeness. Do not weaken browser security settings to enable copying.

### 4.2 Revoke, Remove, and Delete

| Action | Effect |
|---|---|
| Revoke a public key | Attempts to remove server authorization; requires the remote password |
| Remove a host | Deletes a local connection record without revoking server access |
| Delete a key | Deletes local key material without contacting the server or revoking access |
| Remove a host fingerprint | Deletes a saved server-identity record, not its connection record or remote authorization |

The Saved connections list shows local records. It does not track authorization changes on the server. An empty list does not prove that access has been removed, and a listed host is not guaranteed to be reachable.

### 4.3 Check the SSH server fingerprint

A fingerprint identifies the server you are connecting to. This page stores a SHA-256 digest as 64 hexadecimal characters. OpenSSH tools commonly display `SHA256:base64`. Ask the administrator for the same format before comparing; the strings cannot be compared directly.

**After initial deployment:** select View under Known host fingerprints and compare the full value with one obtained from a server console, asset inventory, or another trusted channel. The table shows only the first 32 characters, which is not enough for a complete check.

**When Test asks for confirmation:** the dialog shows the current full fingerprint. Verify it independently before selecting Trust & connect. If it has changed, also check the server identity, IP, port, and maintenance record. Do not approve simply because the dialog appeared.

**If the fingerprint differs or its source is unclear:** cancel the connection and investigate. If you previously used a password over an untrusted connection, treat it as potentially exposed. Change it through a trusted connection, review sign-in logs, and remove unwanted authorization. Do not send a password through the suspicious connection to revoke access.

**After an authorized rebuild or host-key change:** check the new full fingerprint and maintenance record first. Once verified, accept it in the Test confirmation dialog. Alternatively, remove the old entry, test again, and confirm the verified fingerprint. The Test path now requires explicit confirmation; do not assume reconnecting will automatically trust the new key.

**Protect the SD card:** known-host fingerprints are synchronized to plaintext JSON on the card. At startup, available SD fingerprint configurations replace the corresponding local records. These files are not signed; do not allow untrusted changes to them.

## 5. Register the device and activate TTI

1. Open Security → Device identity and licensing. Select Copy device info and send the details to the issuer.
2. When you receive the .tslic file, select Import license. Choose the file or paste its contents. Review the device or feature details before confirming. Verification works offline.
3. Check activation and feature licenses separately. Registering the device alone does not grant access to TTI.

Activation date shows when the original registration file was issued. Importing the file later, adding licenses or correcting device details leaves this date unchanged. Older devices show “—” when the original issue date is unknown.

## 6. Check whether TTI is active

Check the TTI 1.0 entitlement and minimum system version. If needed, update the system and check again. If the license is active but the home page shows that TTI is not ready, check the companion service on the host. Smart mode controls the fan until the host takes over. Manual and smart modes work without a TTI license.

## 7. Troubleshooting and incident response

### 7.1 Common problems

| Symptom | What to do |
|---|---|
| Account security is missing | It is shown only to root |
| A key ID is taken or too long | Choose a short, unused ID; see Section 3.1 |
| Key generation is unconfirmed | Wait and inspect the record; do not resubmit the same ID |
| Deployment completes, but a record is missing or Test fails | Check remote authorization, the local record, and sign-in separately; see Section 3.3 |
| A fingerprint confirmation or change appears | Verify through a trusted channel before deciding to trust it; see Section 4.3 |
| A local record remains after revocation | Check the remote result, then handle local removal failure and service references |
| Access still works after removing a host | Remove affects only the local record; revoke the remote public key separately |
| License belongs to another device | Copy the device information again and ask the issuer to check the binding ID |

### 7.2 Suspected key or password exposure

1. Restrict access to the device and affected material; keep the records needed for investigation.
2. For an exposed SSH private key, revoke its public key on every affected server through trusted connections. Check backups and confirm that the old key no longer works.
3. Create and deploy a new RSA key under a new ID. Verify it, then remove the old key and exported copies.
4. For an exposed SSH password, change it through a trusted management connection and review sign-in records.

The local host list may not cover every server that granted access; also check server and asset records. Before sharing logs, review them for passwords, keys, or other sensitive content entered by users.

### 7.3 Current operating limits

Hiding a key name only changes its display. Verify the host and network before initial deployment.

Check storage and boot protection against the firmware and hardware settings on your device.

## 8. Version notes and glossary

### 8.1 Scope of this edition

Chapters 5 and 6 cover [TianshanOS 0.7.3](../../releases/v0.7.3.md). Earlier versions may lack licensing controls.

### 8.2 Terms used in this guide

- **Public key / private key:** share the public key with the administrator who grants access; keep the private key secret. Authentication uses the matching pair.
- **Host fingerprint** identifies the SSH server key.
- **Binding ID** identifies the target device for a device-bound license.
- **NVS:** a Flash storage area for device settings and keys; its name does not imply encryption.

## 9. Secure access and delivery

### 9.1 Enable HTTPS

Sign in as root on a trusted management network, open Security and enable HTTPS. The controller closes port 80 and starts serving on port 443. Verify the certificate at the new address and sign in again. To install an enterprise certificate, select the custom option over HTTPS and upload a PEM certificate chain and its matching key. Renewing a self-signed certificate requires clients to trust the new certificate.

Before switching, check that the TTI client supports HTTPS and trusts the controller certificate. Check the target temperature lease renewal after switching. HTTP-only clients cannot renew it.

### 9.2 Protect each computer

1. On TianshanOS 0.7.3 or later, import the license for Inference Computer Encryption or Application Computer Encryption under Device identity and licensing. Import additional licenses here to retain existing grants.
2. Back up the data. Sign in as root and enable encryption on the licensed computer. HTTP sends the recovery key in plain text. Use HTTPS to protect it in transit.
3. Each recovery key is available only in this dialog and works only for its computer. Verify the computer name and device serial number, then download the recovery card to offline media.
4. Select the checkbox and slide to confirm you saved the recovery key. If the request fails, reconnect and slide again. After 5 minutes, select Show to see the hidden key again. If you closed the dialog after saving a copy, sign in as root and select Confirm recovery key backup on that computer’s card. Check the backup and slide to confirm. This cannot recover a lost key. Keyboard users can focus the slider and press End. If interrupted, check the encryption status before taking any further action.

### 9.3 Maintenance lock and delivery

Passwordless sign-in and maintenance lock require no commercial license. Open Remote access and maintenance lock and select Manage remote access for the tasks in Chapters 3 and 4. Fingerprints show the first ten characters. Choose View to compare the full fingerprint.

Only root can turn on maintenance lock. It restricts interactive SSH, SFTP, console SSH, key changes and exports, edits to commands and automation settings, and routing C3 to the controller. Saved automation, temperature monitoring and direct C3 connections to the computers remain available. Unlock with the root password.

Before delivery, verify saved automation using the controller's public key on each licensed computer. After you encrypt each licensed computer and confirm you saved its recovery key, select Lock for delivery as root. Check the list and slide to enable the maintenance lock and restrict SSH access on licensed computers. SSH stays running and accepts only public-key sign-in from the controller. If only one computer is licensed, these steps apply only to that computer. Unlocking the controller does not restore password sign-in on the computers.
