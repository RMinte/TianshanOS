# WebSocket integration

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

Connect to `ws://10.10.99.97/ws` over HTTP or `wss://10.10.99.97/ws` over HTTPS. Telemetry, events, logs, and interactive shells all share this endpoint.

## Authenticate and subscribe

Obtain a token via HTTP login, then authenticate the socket:

```json
{"type":"auth","token":"YOUR_TOKEN"}
```

Wait for `{"type":"auth_ok"}` before subscribing (failures return `auth_error`). Ordinary telemetry topics currently allow anonymous subscriptions, though authenticating up front prepares the socket for protected features (authentication preserves the token’s role without elevating privileges).

```json
{"type":"subscribe","topic":"fan.status","params":{"interval":5000}}
```

Subscription confirmation:

```json
{"type":"subscribed","topic":"fan.status","success":true}
```

Sample data envelope:

```json
{"type":"data","topic":"fan.status","timestamp":123,"data":{"fans":[]}}
```

Note that `timestamp` is in **seconds since boot** (whereas HTTP temperature and log timestamps may use milliseconds—do not mix units).

## Topics

| Topic | Default / minimum interval | Content |
| --- | --- | --- |
| system.dashboard | 1000 ms | Combined `cpu`, `memory`, `info`, `network`, `power`, `fan`, and `services` (unavailable sections may be omitted) |
| system.info | 5000 ms | Controller metadata |
| system.memory | 5000 ms | Controller memory |
| system.cpu | 1000 ms | Controller CPU usage |
| network.status | 5000 ms | Network status |
| power.status | 5000 ms | Power telemetry |
| fan.status | 5000 ms | Fan status |
| service.list | 5000 ms | Controller services |
| device.status | Event-driven (default 2000 ms) | Host power/state change events |
| ota.progress | Event-driven (default 1000 ms) | Device-wide update progress; confirm final state via HTTP and post-reboot version |
| security.lock | Event-driven (default 0) | Reports `locked`, `complete`, and `reason` |
| automation.services.changed | Event-driven (default 0) | Requires `READ` auth; refresh `automation.services.list` on receipt |

`params.interval` is a nonnegative integer in milliseconds. The first eight periodic topics reject `0` and clamp smaller values up to their minimum; the last four event topics never become periodic polls. Re-subscribing to the same topic on a socket updates its settings without queuing history.

Unsubscribe with `{"type":"unsubscribe","topic":"fan.status"}` (`type=unsubscribed`), and send heartbeats with `{"type":"ping"}` (`type=pong`).

## Track a model service

Authenticate, subscribe to `automation.services.changed`, and fetch `automation.services.list` immediately for a baseline snapshot. Events may carry an empty `data` object and coalesce rapid changes—refresh the list on each event (and after reconnecting) and match by `run_id`.

```json
{"type":"subscribe","topic":"automation.services.changed"}
```

## Logs

Requires `ADMIN` or higher. Authenticate, then manage the stream:

| Outgoing `type` | Fields | Behavior |
| --- | --- | --- |
| `log_subscribe` | `minLevel` (default `VERBOSE`) | Replies `log_subscribed`, then streams `type=log` |
| `log_set_level` | `minLevel` | Adjusts this socket’s filter only without changing global log output |
| `log_get_history` | `limit` (default `500`), `minLevel` (`ERROR`), `maxLevel` (`VERBOSE`) | Returns `log_history` (`logs`, `total`), bounded by buffer size |
| `log_unsubscribe` | None | Stops log streaming on this socket |

Log entries carry `timestamp` (milliseconds since boot), `level` (0–5 for `NONE`/`ERROR`/`WARN`/`INFO`/`DEBUG`/`VERBOSE`), `levelName`, `tag`, `message`, and `task`. Buffer retention is finite and missed logs are not replayed on reconnect.

## Controller command terminal

Controls the management controller itself (not the Linux OS on either host). Requires `ROOT` access and allows only one active owner at a time.

| Outgoing `type` | Fields | Behavior |
| --- | --- | --- |
| `terminal_start` | `token` | Claims the terminal; replies `connected` (with `prompt`) or `terminal_busy` with `retry_after` |
| `terminal_input` | `data` (complete command string) | Streams `type=output`, followed by `type=done` (`code`, `output_incomplete`, `stopped`) |
| `terminal_interrupt` | None | Requests interruption (`command_stopping` may precede `done`) |
| `terminal_stop` | None | Releases terminal ownership |

Prefer structured HTTP APIs over parsing terminal text for automated status polling.

## Interactive SSH shell

Requires `ROOT` access and a pre-verified remote host fingerprint (unknown fingerprints are never auto-accepted here):

| Outgoing `type` | Fields | Behavior |
| --- | --- | --- |
| `ssh_connect` | Required `token`, `host`, `user`; `port` default `22`; `keyid`, `keypath`, or `password`; optional `timeout_ms` 1–300000 (default `10000`) | Reports `ssh_status` (`connecting`, `connected`, `error`); unavailable under maintenance lock |
| `ssh_input` | `data` | Sends input to the remote PTY (include newlines explicitly) |
| `ssh_resize` | `width`, `height` | Terminal columns/rows (1–65535) |
| `ssh_signal` | `signal` | Sends a supported SSH signal |
| `ssh_disconnect` | None | Closes this socket’s shell |

Remote output arrives as `{"type":"ssh_output","data":"…"}`, and lifecycle updates arrive as `ssh_status`. Avoid automatically replaying `ssh_input` after a disconnect, as the remote side may already have received it.

## HTTP-started streaming SSH

`ssh.exec_stream` launches over HTTP and returns `session_id`, `boot_id`, and `result_key` (separate from the interactive shell). Authenticate WebSocket before starting so you do not miss initial output; events are delivered only to sockets authenticated under the initiating session.

| Incoming `type` | Key fields and meaning |
| --- | --- |
| `ssh_exec_start` | `session_id`, `command`, and configured patterns (execution started) |
| `ssh_exec_output` | `session_id`, `output_offset`, `output_length`, `is_stderr`, `data_b64` |
| `ssh_exec_match` | `session_id`, `expect_matched` / `fail_matched`, optional `extracted` / `is_final` |
| `ssh_exec_running` | In-progress response from an HTTP status poll |
| `ssh_exec_done` | `session_id`, `execution_status`, `exit_code`, `status` / `success`, and match flags |
| `ssh_exec_cancelled` | `session_id`, `execution_status` (cancellation requested; confirm remote exit separately) |
| `ssh_exec_error` | `session_id`, `error` (optional `stage` / `detail`) |

Base64-decode `data_b64`, verify `output_length`, and reassemble bytes using `output_offset`. Because multi-byte UTF-8 sequences can span frames, use a streaming UTF-8 decoder.

Final events may include `output_bytes`, `output_incomplete`, `collection_truncated`, and `conditions_complete`—evaluate exit code, pattern matching, and output completeness independently. After a disconnect, poll `ssh.exec_status` with the full receipt (read-only; does not rerun the command).

## Capacity and reconnection

This build supports up to **8 concurrent WebSocket clients** and **32 topic subscriptions** service-wide. Incoming frames must be valid JSON text up to **64 KiB**.

On disconnect, reconnect with backoff, reauthenticate, and resubscribe—never auto-replay `terminal_input`, `ssh_input`, or write requests. Display last-update timestamps alongside connection state so stale readings are clearly marked. See [Run the examples](examples.md) for a working browser subscriber.
