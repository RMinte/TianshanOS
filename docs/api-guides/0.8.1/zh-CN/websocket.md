# WebSocket 实时接入

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

HTTP 设备连接 `ws://10.10.99.97/ws`，HTTPS 设备连接 `wss://10.10.99.97/ws`。遥测数据、事件推送、系统日志与交互终端均复用此入口。

## 认证与首次订阅

先经由 HTTP 登录获取令牌，再发送认证消息：

```json
{"type":"auth","token":"YOUR_TOKEN"}
```

收到 `{"type":"auth_ok"}` 后即可订阅主题（认证失败返回 `auth_error`）。普通遥测主题当前允许匿名订阅，但建议统一完成认证以便使用受保护能力（认证沿用原令牌角色，不会提权）。

```json
{"type":"subscribe","topic":"fan.status","params":{"interval":5000}}
```

订阅确认：

```json
{"type":"subscribed","topic":"fan.status","success":true}
```

数据推送示例：

```json
{"type":"data","topic":"fan.status","timestamp":123,"data":{"fans":[]}}
```

注意：`timestamp` 为设备启动后的**秒**（HTTP 温度与日志可能使用毫秒，切勿直接混算）。

## 可订阅主题

| topic | 默认 / 最低推送间隔 | 说明 |
| --- | --- | --- |
| system.dashboard | 1000 ms | 聚合 `cpu`、`memory`、`info`、`network`、`power`、`fan` 与 `services`（不可用项可能省略） |
| system.info | 5000 ms | 控制器基本信息 |
| system.memory | 5000 ms | 控制器内存状态 |
| system.cpu | 1000 ms | 控制器 CPU 占用 |
| network.status | 5000 ms | 网络状态 |
| power.status | 5000 ms | 供电状态 |
| fan.status | 5000 ms | 风扇状态 |
| service.list | 5000 ms | 控制器内部服务 |
| device.status | 事件触发（默认 2000 ms） | 主机状态变化事件 |
| ota.progress | 事件触发（默认 1000 ms） | 全局升级进度提示，最终结果以 HTTP 查询与重启后版本为准 |
| security.lock | 事件触发（默认 0） | 返回 `locked`、`complete` 与 `reason` |
| automation.services.changed | 事件触发（默认 0） | 需 `READ` 认证；收到后重新拉取 `automation.services.list` |

`params.interval` 为非负整数毫秒：前 8 个周期主题不能为 `0`，低于最低值时自动上调至下限；后 4 个事件主题不会因设置 `interval` 转为轮询。同一连接重复订阅同一主题会更新订阅参数，不产生积压队列。

取消订阅发送 `{"type":"unsubscribe","topic":"fan.status"}`（响应 `type=unsubscribed`），心跳发送 `{"type":"ping"}`（响应 `type=pong`）。

## 跟踪模型服务变化

完成认证并订阅 `automation.services.changed` 后，立即拉取一次 `automation.services.list` 作为基线快照。事件的 `data` 可能为空对象且多次变更可能合并，收到通知后重新拉取列表并按 `run_id` 匹配；重连后同样重新拉取一次基线。

```json
{"type":"subscribe","topic":"automation.services.changed"}
```

## 系统日志流

需要 `ADMIN` 及以上权限，先认证再订阅：

| 发送 `type` | 参数 | 返回与行为 |
| --- | --- | --- |
| `log_subscribe` | `minLevel`（默认 `VERBOSE`） | 返回 `log_subscribed`，随后推送 `type=log` |
| `log_set_level` | `minLevel` | 仅调整当前连接的日志过滤级别，不影响系统全局输出级别 |
| `log_get_history` | `limit`（默认 500）、`minLevel`（默认 `ERROR`）、`maxLevel`（默认 `VERBOSE`） | 返回 `log_history`（含 `logs` 与 `total`，受设备缓冲容量限制） |
| `log_unsubscribe` | 无 | 停止当前连接的日志流 |

单条日志包含 `timestamp`（启动后毫秒）、`level`（0–5 依次对应 `NONE`/`ERROR`/`WARN`/`INFO`/`DEBUG`/`VERBOSE`）、`levelName`、`tag`、`message` 与 `task`。日志缓冲容量有限，重连不会自动补发离线日志。

## 控制器命令终端

此终端直接操作带外管理控制器（非主机 Linux Shell），需要 `ROOT` 权限。同一时间仅允许一个活跃所有者。

| 发送 `type` | 参数 | 返回与行为 |
| --- | --- | --- |
| `terminal_start` | `token` | 申请并绑定终端，成功返回 `connected`（含 `prompt`），被占用返回 `terminal_busy` 与 `retry_after` |
| `terminal_input` | `data`（完整命令字符串） | 依次推送 `type=output`，结束后返回 `type=done`（含 `code`、`output_incomplete`、`stopped`） |
| `terminal_interrupt` | 无 | 请求中断当前命令，可能先返回 `command_stopping`，再等待 `done` |
| `terminal_stop` | 无 | 释放终端占用 |

集成查询状态时优先使用结构化 HTTP 接口，避免解析终端纯文本输出。

## 交互式 SSH Shell

需要 `ROOT` 权限，且目标主机指纹必须已预先核验（不提供自动接受未知指纹的开关）：

| 发送 `type` | 参数 | 返回与行为 |
| --- | --- | --- |
| `ssh_connect` | 必填 `token`、`host`、`user`；`port` 默认 `22`；按需传 `keyid`、`keypath` 或 `password`；`timeout_ms` 范围 1–300000（默认 `10000`） | 通过 `ssh_status` 跟踪 `connecting` / `connected` / `error`（运维锁定期间不可用） |
| `ssh_input` | `data` | 向远端发送输入文本，换行符需显式包含 |
| `ssh_resize` | `width`、`height` | 终端列数与行数（1–65535） |
| `ssh_signal` | `signal` | 向远端发送支持的信号 |
| `ssh_disconnect` | 无 | 断开当前连接拥有的 Shell |

远端输出为 `{"type":"ssh_output","data":"…"}`，连接状态通过 `ssh_status` 上报。断线后请勿自动重发上一段 `ssh_input`，以免远端重复执行。

## HTTP 启动的流式 SSH

`ssh.exec_stream` 通过 HTTP 启动并返回 `session_id`、`boot_id` 与 `result_key`（独立于交互式 Shell）。先建立并认证 WebSocket 再启动任务，以免漏收开头输出；事件仅推送给发起会话所属的已认证连接。

| 接收 `type` | 关键字段与含义 |
| --- | --- |
| `ssh_exec_start` | `session_id`、`command` 与匹配模式，表示命令已启动 |
| `ssh_exec_output` | `session_id`、`output_offset`、`output_length`、`is_stderr`、`data_b64` |
| `ssh_exec_match` | `session_id`、`expect_matched` / `fail_matched`、可选 `extracted` / `is_final` |
| `ssh_exec_running` | HTTP 状态查询返回的进行中结果 |
| `ssh_exec_done` | `session_id`、`execution_status`、`exit_code`、`status` / `success` 与匹配结果 |
| `ssh_exec_cancelled` | `session_id`、`execution_status`（已请求取消，远端进程状态需另行核对） |
| `ssh_exec_error` | `session_id`、`error`（可选 `stage` / `detail`） |

拼接输出时先对 `data_b64` 做 Base64 解码，核对 `output_length` 并依据 `output_offset` 处理乱序或缺失；因 UTF-8 多字节字符可能跨帧，应使用流式解码器而非逐帧转字符串。

终态还可能附带 `output_bytes`、`output_incomplete`、`collection_truncated` 与 `conditions_complete`，需分别判断执行退出码、条件匹配与输出完整性。断线后可使用完整回执调用 `ssh.exec_status` 查询结果（不会重新执行命令）。

## 连接容量与重连策略

当前构建支持最多 **8 个并发 WebSocket 客户端**与全服务 **32 项订阅**；单条输入仅接受合法 JSON 文本帧，上限 **64 KiB**。

断线后建议采用指数退避重连，重新 `auth` 并恢复订阅，但切勿自动重发 `terminal_input`、`ssh_input` 或写操作请求。监控面板应结合最后更新时间展示连接状态，避免在断流后继续将旧值当作实时读数。实时浏览器示例见[运行示例程序](examples.md)。
