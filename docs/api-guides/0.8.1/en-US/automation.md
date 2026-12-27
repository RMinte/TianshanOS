# Start a model and confirm readiness

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

Launching a model takes time after the controller accepts the request. Model your client UI around three clear stages: **request accepted → service running → application ready**.

## Choose the right entry point

| Goal | API | Prerequisites |
| --- | --- | --- |
| Trigger a saved multi-step rule | `automation.rules.trigger` | Rule is enabled and permits manual runs |
| Start a saved service command | `ssh.services.start` | `service_mode` enabled and maintenance lock off |
| Run a one-off remote command | `ssh.exec` / `ssh.exec_stream` | `root` session, maintenance lock off, verified host |
| Inspect controller services | `service.list` | Starting, stopping, or restarting requires `root` and may drop connections |

## Run an existing rule

1. Sign in as `admin`, check `loaded`, `enabled`, `paused`, and `active_version` via `automation.config.status`, then list rules:

```sh
curl -sS -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/automation/rules/list"
```

2. Record `data.active_version` and the target rule `id`, inspect its steps via `automation.rules.get`, and read `automation.services.list` to baseline existing runs (for instant updates, [subscribe to service events](websocket.md) first).
3. Call `POST /api/v1/automation/rules/trigger` using the `active_version` from that snapshot:

```json
{"id":"example-rule","active_version":"CURRENT_VERSION"}
```

4. `code=0` confirms acceptance. When `automation.services.changed` arrives (or via bounded polling every few seconds), refresh `automation.services.list` and match `rule_id`, `command_id`, and `current` to obtain `run_id` (rules that only control LEDs or logs produce no service record).
5. Post `{"run_id":"YOUR_RUN_ID"}` to `POST /api/v1/automation/services/status` to inspect `state`, `busy`, `operation_phase`, and `last_known`. With maintenance lock off, add `"verify":true` to probe the remote host live—save the returned operation ID and poll again without `verify`. Finally, check your model’s own health endpoint or send a lightweight inference request.

To stop a running service, confirm `can_stop=true`, post its `run_id` to `POST /api/v1/automation/services/stop`, and follow status until exit is confirmed.

## Launch a saved service directly

Verify the target command has `service_mode` enabled via `ssh.commands.list` and `ssh.commands.get`, then post to `POST /api/v1/ssh/services/start`, save the returned run and operation IDs, and continue with the status checks above:

```json
{"command_id":"YOUR_SERVICE_COMMAND_ID","active_version":"CURRENT_VERSION"}
```

## Edit configs and maintenance lock

- Editing rules or saved commands requires `root`; managing SSH host records requires `ADMIN`. Read the full object before updating and preserve untouched fields (see [Configuration models](configuration-models.md)).
- `show_on_dashboard` controls dashboard visibility, `allow_manual_trigger` permits manual runs, `manual_trigger` restricts a rule to manual execution, and `boot_delay_s` delays automatic runs after boot.
- To switch between SD card and internal backup sources, call `automation.config.preview` before `automation.config.apply`, matching `active_version`, `target_version`, and `operation`.
- Under maintenance lock, permitted saved rules continue to execute (including their configured SSH steps), while direct SSH, SFTP, and automation edits are restricted.

## One-off SSH, interactive shells, and file transfers

Verify new or changed host fingerprints via `ssh.test` first. Note the unit difference: `ssh.test` takes `timeout_ms` in milliseconds, whereas SFTP takes `timeout` in whole seconds. `sftp.get` downloads from the remote host to the controller and `sftp.put` uploads the other way; for browser-to-controller transfers, use the [dedicated file routes](transfers.md).

For streamed output, authenticate WebSocket before calling `ssh.exec_stream`, save `session_id`, `boot_id`, and `result_key`, and query `ssh.exec_status` after any disconnect. For interactive shells, see [WebSocket integration](websocket.md).
