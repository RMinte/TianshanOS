# SD cards, file transfers and system updates

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

## Add missing SD folders or format a card

If only system folders are missing, you can create them without erasing data. [Sign in](quickstart.md) as `admin` and inspect the card first:

```sh
curl -sS -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/storage/sd/inspect"
```

1. Read `mounted`, `media_state`, `free_bytes`, and `card_id` (pass `?probe=1` to probe an unmounted card; if `mountable`, call `storage.mount` and re-inspect).
2. When `actions.fill=true`, send the current `card_id` to `POST /api/v1/storage/sd/prepare` to create missing folders synchronously (resolve any same-named file conflicts separately):

```json
{"mode":"fill","card_id":"CARD_ID_1"}
```

3. **Format only when you intend to erase the entire card**: back up data first, sign in as `root` with maintenance lock off, confirm `actions.format=true`, and POST `mode="format"`, `confirm_erase=true`, and the current `card_id` to the same endpoint (creates a FAT32 partition and initializes system folders).
4. Formatting runs asynchronously. Retain `operation.seq` and poll `GET /api/v1/storage/sd/inspect?status=1` until `running=false` for that card and sequence: `success` confirms completion, while `partial` or `failed` reports `reason` and the failed phase.

Before removing a card, finish active transfers and call `storage.unmount` (`root` with maintenance lock off if automation uses the card), then wait for `status=unmounted`. For busy errors, see [storage.unmount](reference/storage.md#storageunmount).

## Upload and verify a file

The web gallery opens `/sdcard/images`, while `storage.list` defaults to `/sdcard`. Uploads require `ADMIN` access and overwrite existing files with the same name:

```sh
curl -sS --max-time 320 -H "Authorization: Bearer $TS_TOKEN" \
  -H 'Content-Type: application/octet-stream' --data-binary @example.png \
  "$TS_BASE/api/v1/file/upload?path=%2Fsdcard%2Fimages%2Fexample.png"
```

Verify top-level `status=uploaded`, `path`, and `size`, then download and compare bytes (`path` must include the filename and be URL-encoded once):

```sh
curl -fsS -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/file/download?path=%2Fsdcard%2Fimages%2Fexample.png" \
  -o received.png && cmp example.png received.png
```

Uploads target writable paths under `/sdcard/` up to **16 MiB** (300-second receive deadline). Use `storage.read` for small text files up to 8192 bytes, and [configuration APIs](configuration-models.md) for automation-managed files. On `storage_busy`, wait for the active operation to clear.

## Choose an update method

Back up settings, original licenses, and SD card files beforehand, disable maintenance lock, and keep power steady. Always pair `TianshanOS.bin` and `www.bin` from the same release.

| Image source | Firmware API | WebUI API | Verification |
| --- | --- | --- | --- |
| Update server | `ota.start_url` | `ota.www.start` | Poll both progress endpoints |
| Mounted SD card | `ota.start_file` | `ota.www.start_sdcard` | Verify full device-side paths |
| Direct upload | `POST /api/v1/ota/firmware` | `POST /api/v1/ota/www` | Check flash write and backup status separately |

See [Updates and recovery](reference/ota.md) for server and SD parameters, and monitor `ota.progress` and `ota.www.progress` (web downloads can be canceled only while `can_abort=true`). Custom OTA servers should publish both `www_size` and `www_sha256`.

## Upload both images directly

1. Query `GET /api/v1/ota/partitions` as `ADMIN` (anonymous calls return only running image identity) and confirm `direct_upload=true`, `reboot_pending=false`, and `recovery_pending=false` (resolve any pending recovery state first).
2. Each image is capped at **3 MiB** (300-second receive deadline), and the web image size must match `www_capacity` exactly. Verify sizes and SHA-256 digests against the release; supported devices do not require an SD card for direct upload.
3. Upload the firmware first with `auto_reboot=false` (otherwise firmware triggers an automatic reboot) and its 64-character lowercase `sha256`. Once confirmed, upload the web image with its own `sha256`.
4. To write an SD backup, confirm `sd_mounted=true` and pass the same `pair` (the firmware SHA-256) on both requests. Firmware reports `backup=staged`, and the web upload completes with `backup=saved` (`skipped` indicates no backup). Backups live in `/sdcard/backups` (latest pair only, separate from offline recovery).
5. After both writes complete, verify the next boot partition and version, reboot the controller, sign back in, and verify `system.info`, `ota.partitions`, the web UI, models, and automation.

## Handling partial results and retries

```json
{"status":"partial","flash_written":true,"backup":"failed","error":"backup_failed"}
```

- HTTP 409 with these fields means the image was written to flash and only the SD backup failed—no reflash is needed; inspect backup and reboot status.
- If firmware succeeded but the WebUI upload failed, keep power on and retry the WebUI upload only.
- On disconnect or `ota_pending_reboot`, reread `ota.partitions` first; on `status=failed`, record `stage` and `error`. For a local preflight script, see [Run the examples](examples.md).
