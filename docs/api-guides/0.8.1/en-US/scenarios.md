# Monitoring, computer power and the LED matrix

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

After completing [Quick start](quickstart.md), use the workflows below. Monitoring requires only GET calls; write operations require `ADMIN` access and act directly on the hardware.

## Add RM-01 to a monitoring platform

`system.cpu` and `system.memory` report resource usage on the management controller itself. For inference computer metrics, use the [compute monitor APIs](reference/monitor.md).

| Question | First query | Ongoing check |
| --- | --- | --- |
| Did the controller restart? | `system.info` | Compare `uptime_ms` and version |
| Is power healthy? | `power.status` | Check `power.protection.status` for protection mode |
| Is temperature valid for alerting? | `temp.read` | Verify `valid`, source, and freshness |
| Is the fan delivering output? | `fan.status` | Compare `duty_valid`, `rpm`, and `fault` |
| Is the model service usable? | `automation.services.list` | Pair with the application’s own health check |

Subscribe to individual topics for single metrics, or `system.dashboard` for a combined view (see [WebSocket integration](websocket.md)). Render invalid, stale, or missing readings as unavailable so a disconnected sensor is never mistaken for zero.

## Check and control computer power

Inspect current state first (substitute `lpmu` for `agx` to target the application computer):

```sh
curl -sS "$TS_BASE/api/v1/device/status?device=agx"
```

Check `data.state` and `data.power_good` before powering on (if power is already on while the model is unreachable, inspect the [model service](automation.md) first):

```sh
curl -sS -H "Authorization: Bearer $TS_TOKEN" \
  -H 'Content-Type: application/json' \
  --data-binary '{"device":"agx","action":"on"}' \
  "$TS_BASE/api/v1/device/power"
```

Recheck `device.status`, allow the host OS to boot, then verify the application. Prefer explicit `on`/`off` actions over `toggle` to avoid reversing state on retry; forced shutdowns and resets can lose unsaved data, while `system.reboot` restarts the management controller itself.

To switch the USB mux, inspect `device.usb.status`, then call `device.usb.set` with `target` set to `esp32`, `agx`, `lpmu`, or `disconnect`. Switching drops traffic on the previous route, and maintenance lock blocks switching back to `esp32`.

## Display an image on the PT-18

1. Confirm `matrix` is present via `led.list`, then [upload a supported image](transfers.md) to `/sdcard/images/`.
2. Call `POST /api/v1/led/image` (`center` accepts `content` to center visible pixels or `image` to center the full frame):

```json
{"device":"matrix","path":"/sdcard/images/example.png","center":"content"}
```

3. Verify `displayed`, dimensions, and physical output. For color tuning, read `led.color_correction.get`, preview via `led.color_correction.set` with `preview: true`, then resend with `preview: false` to persist.
4. To save the current view as the boot default, call `led.save` and confirm via `led.boot.config` (see [Lights and matrix](reference/led.md)).
