# 从管理平台启动模型并确认就绪

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

点击启动后，模型加载仍需一定时间。建议在管理平台中将启动过程拆为三个阶段展示：**请求已接收 → 服务运行中 → 应用已就绪**。

## 选择调用入口

| 目标场景 | 接口 | 前置条件 |
| --- | --- | --- |
| 执行已保存的多步规则 | `automation.rules.trigger` | 规则已启用且允许手动触发 |
| 启动配置为服务的快捷指令 | `ssh.services.start` | 命令开启了 `service_mode`，且运维锁定已关闭 |
| 执行单次远端命令 | `ssh.exec` / `ssh.exec_stream` | `root` 身份、关闭运维锁定并核对主机指纹 |
| 查看控制器自身系统服务 | `service.list` | 启停或重启需 `root`，可能短暂中断管理连接 |

## 触发已配置的规则

1. 登录 `admin`，先查 `automation.config.status` 确认 `loaded`、`enabled`、`paused` 与 `active_version`，再列出可用规则：

```sh
curl -sS -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/automation/rules/list"
```

2. 记录 `data.active_version` 与目标规则 `id`，用 `automation.rules.get` 确认其步骤与目标主机，并读取 `automation.services.list` 了解当前已有任务（如需实时跟踪，可先[订阅服务变化事件](websocket.md)）。
3. 携带同一次查询获得的 `active_version` 调用 `POST /api/v1/automation/rules/trigger`：

```json
{"id":"example-rule","active_version":"CURRENT_VERSION"}
```

4. 返回 `code=0` 表示已受理。收到 `automation.services.changed` 事件（或间隔数秒有限次轮询）后重新读取 `automation.services.list`，按 `rule_id`、`command_id` 与 `current` 找到对应 `run_id`（仅操作灯光或日志的规则不会生成服务记录）。
5. 调用 `POST /api/v1/automation/services/status` 传入 `{"run_id":"YOUR_RUN_ID"}`，查看 `state`、`busy`、`operation_phase` 与 `last_known`。未处于运维锁定时，可加 `"verify":true` 向远端主机实测核验——接口会返回操作编号，保存后去掉 `verify` 继续查进度。最后通过模型自身的健康接口或轻量请求确认可用。

需要停止服务时，确认 `can_stop=true` 后向 `POST /api/v1/automation/services/stop` 传入该 `run_id`，并跟踪状态直至进程退出。

## 直接启动已保存的后台服务

通过 `ssh.commands.list` 与 `ssh.commands.get` 确认目标命令已启用 `service_mode`，随后向 `POST /api/v1/ssh/services/start` 提交下方请求，保存返回的运行编号与操作编号，再沿用上节的状态查询流程：

```json
{"command_id":"YOUR_SERVICE_COMMAND_ID","active_version":"CURRENT_VERSION"}
```

## 编辑配置与运维锁定

- 编辑规则与快捷指令需要 `root`，管理 SSH 主机记录需要 `ADMIN`。修改前先读取完整对象，保留未改动的字段；详见[配置数据模型](configuration-models.md)。
- `show_on_dashboard` 控制首页显示，`allow_manual_trigger` 控制手动触发权限，`manual_trigger` 表示仅手动触发，`boot_delay_s` 仅延迟开机后的自动触发。
- 切换 SD 卡与内部备份来源时，先调用 `automation.config.preview` 再调用 `automation.config.apply`，并核对 `active_version`、`target_version` 与 `operation`。
- 开启运维锁定后，已保存且获准的规则仍可执行（含其中的 SSH 步骤），但直接 SSH、SFTP 与编辑自动化配置会被限制。

## 单次 SSH、交互终端与远端文件

首次连接远端主机前先用 `ssh.test` 核对指纹。注意时间单位差异：`ssh.test` 的 `timeout_ms` 为毫秒，SFTP 的 `timeout` 为整秒。`sftp.get` 将远端文件拉取至控制器，`sftp.put` 方向相反；浏览器与控制器之间的文件传输请使用[专用文件接口](transfers.md)。

需要流式读取命令输出时，先认证 WebSocket 再调用 `ssh.exec_stream`，保存返回的 `session_id`、`boot_id` 与 `result_key`，断流后可用 `ssh.exec_status` 查询结果；交互式会话详见[WebSocket 实时接入](websocket.md)。
