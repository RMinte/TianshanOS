# Is TTI controlling the fan?

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

Check the active cooling mode under **System → Fan control** or with this public request:

```sh
curl -sS "$TS_BASE/api/v1/fan/status"
```

Pick the target fan `id` from `data.fans`. In this example, TTI is enabled and waiting for the host cooling client to take over:

```json
{"code":0,"data":{"fans":[{"id":0,"mode":"auto","tti_enabled":true,"tti_licensed":true,"tti_state":"standby","tti_target_duty":null}]}}
```

| `tti_state` | Meaning and next step |
| --- | --- |
| `disabled` | TTI is off; no action needed if standard Smart mode is intended |
| `unlicensed` | Verify device activation and the TTI license under **Security** |
| `not_ready` | Check temperature source validity, fan enablement, and power protection |
| `standby` | Check that the host cooling client is running with the right URL/certificate and an active lease |
| `active` | TTI is actively controlling the fan; monitor duty output and `rpm` |

`tti_target_duty` is the duty requested by TTI. Protection rules and smoothing can cause `requested_duty`, `target_duty`, and measured `duty` to differ. Display output as unknown whenever `duty_valid=false`.

## Match the web interface modes

Write calls require `ADMIN` access. Read `fan.config` with the target `id` first to record baseline settings:

| Web mode | API | Sample body |
| --- | --- | --- |
| Manual | `fan.set` | `{"id":0,"duty":50}` |
| Smart | `fan.mode` | `{"id":0,"mode":"auto","tti_enabled":false}` |
| TTI | `fan.mode` | `{"id":0,"mode":"auto","tti_enabled":true}` |

Recheck `fan.status` after enabling TTI; on `tti_license_required`, check [licensing](security.md). If HTTPS is enabled on the controller, update the host client’s URL and certificate trust and sign in again.

## Use a temperature curve

Use `fan.curve` to update curve points or `fan.import_config` to import a full profile and switch to curve mode. Verify `applied`, `persisted`, and resulting RPM afterward.

## Integrate an external controller

Monitoring clients only need `fan.status`. External controllers that actively drive fan speed should acquire a time-bounded control lease:

1. Call [fan.target_lease.status](reference/fan.md#fantarget_leasestatus) to read the boot ID, config revision, device clock (`now_ms`), and duty limits.
2. Compute deadlines relative to `now_ms`, send a nonzero `owner` with a monotonically increasing `seq` via [fan.target_lease.set](reference/fan.md#fantarget_leaseset), and refresh identifiers after any reboot or config change.
3. Wait for `pending` to transition to `active`, match `seq`, and renew before expiry; inspect `reason` if protection or stale telemetry blocks control. [fan.tti_horizon.set](reference/fan.md#fantti_horizonset) supplies forecast curves for UI display only.
4. Call [fan.target_lease.release](reference/fan.md#fantarget_leaserelease) when finished (unrenewed leases also expire automatically), and monitor `restore_pending` and `restore_outcome` to confirm handback.
