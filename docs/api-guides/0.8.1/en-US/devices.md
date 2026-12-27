# Devices and names

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

TianshanOS manages both the out-of-band controller itself and the two host computers inside RM-01. Confirm which target an identifier refers to before calling an API:

| User-facing name | API identifier | Purpose |
| --- | --- | --- |
| Management controller | `system.*` | TianshanOS version, memory, tasks, and controller reboot |
| Inference computer | `device: "agx"` | Power state, power control, and reset (`monitor.*` provides compute telemetry) |
| Application computer | `device: "lpmu"` | Power state, power control, reset, and upstream network setup |
| Cooling fans | `fan.*` with numeric `id` | RPM readings, control modes, curves, and output limits |
| Lights and LED matrix | `touch`, `board`, `matrix` | Colors, animations, images, QR codes, and text |
| Local storage | `/sdcard/...` and supported paths | Files, automation configs, and local update images |
| Remote host | Saved SSH host `id` / `host` | Remote commands or managed background services (not limited to internal hosts) |

`agx` and `lpmu` are stable API identifiers representing the inference and application computers respectively—pass them verbatim in requests (for example, `{"device":"lpmu"}`).

> **Note**: Storage encryption (`vault`) endpoints use separate host names—`host=jetson` for the inference computer and `host=n305` for the application computer—while power control continues to use `device=agx` and `device=lpmu` (see [Licensing and handover](security.md)).

## Key measurements and identifiers

- **Fan duty (`duty`)**: Target drive percentage (0–100), while `rpm` measures actual speed. Unknown duty may be `null`; check `duty_valid`.
- **Temperature source (`source`)**: May come from a local sensor, compute telemetry, a variable, or a manual test value—read alongside `valid` and timestamps.
- **Hardware power (`power_good`)**: Indicates rail power on the target computer; the OS and applications still need time to boot.
- **USB route (`target`)**: Selects the active USB mux endpoint; switching disconnects active traffic on the previous route.
- **Service run (`run_id`)**: Identifies a managed remote service run; retaining the record tracks history, while live state requires checking status.
- **Operation receipt**: Bundles the operation ID and query credentials—keep the full receipt to poll progress.

## Three stages of completion

Confirm to the stage your workflow requires:

1. **Request accepted**: The API acknowledges the call (for example, `started: true`).
2. **Hardware or process active**: The power state updates or the remote process starts.
3. **Application ready**: Your service passes its own health check or emits its readiness marker.
