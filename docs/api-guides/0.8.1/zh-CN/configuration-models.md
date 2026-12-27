# 配置数据模型

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

本页描述主机、命令、数据源、动作模板与自动化规则的持久化数据结构。首次接入建议先以 `enabled: false` 创建并回读验证。

## 先读取版本，再修改

写入前用具备 `READ` 权限的会话读取 `automation.config.status` 获取 `active_version`，放在写入请求的顶层；每次成功写入后沿用返回的新版本号继续操作（更新规则时建议同时传入读取到的 `revision` 作为 `expected_revision`）。遇版本冲突时需重新读取并合并修改。

以下示例字段均置于请求顶层（除明确标注的子对象外，不包一层 `config`）。权限不足时列表可能返回 `restricted: true` 的摘要（完整查看 SSH 主机/命令、规则与动作需 `ADMIN`，`automation.sources.list` 敏感字段需 `ROOT`），请勿将省略字段按空值写回。更新策略因对象而异：主机与数据源支持与原对象合并，命令与动作模板应提交完整定义，规则采用独立的合并与修订号校验。

## SSH 主机

对应 `ssh.hosts.add` / `update`，记录目标主机、账号与所用密钥（主机指纹另存由 `hosts.*` 管理），最多保存 **16 个主机**。

```json
{
  "id":"example-host", "active_version":"CURRENT_VERSION",
  "host":"192.0.2.20", "port":22, "username":"YOUR_USER",
  "auth_type":"key", "keyid":"example-key", "enabled":true
}
```

| 字段 | 类型、范围与说明 |
| --- | --- |
| `id` | 稳定标识，≤ 31 字节（新增须唯一，更新须已存在） |
| `host` | 主机地址，≤ 63 字节 |
| `port` | SSH 端口，1–65535（通常为 22） |
| `username` | 远端用户名，≤ 31 字节 |
| `auth_type` | `key` / `password`（持久配置推荐 `key`） |
| `keyid` | 控制器保存的 SSH 密钥 ID，≤ 31 字节 |
| `enabled` | 布尔值，默认 `true` |
| `created_time` | 可选无符号 32 位时间戳，通常保留原值 |

持久化主机对象不保存远端密码；即席密码登录在具体调用中提供。

## SSH 命令

对应 `ssh.commands.add` / `update`，最多保存 **64 条命令**。短命令设 `service_mode: false`；长期运行的托管服务设 `service_mode: true` 并通过 `ssh.services.start` 启动。

```json
{
  "id":"example-command", "active_version":"CURRENT_VERSION",
  "host_id":"example-host", "name":"Read OS", "command":"uname -a",
  "timeout_sec":30, "enabled":true, "service_mode":false
}
```

| 字段 | 类型、范围与说明 |
| --- | --- |
| `id` / `host_id` | 字符串，各 ≤ 31 字节（`host_id` 须指向已有主机） |
| `name` / `command` | 字符串，分别 ≤ 63 / 1023 字节 |
| `desc` / `icon` | 可选字符串，分别 ≤ 127 / 63 字节 |
| `expect_pattern` / `fail_pattern` / `extract_pattern` | 可选输出匹配与提取模式，各 ≤ 127 字节 |
| `var_name` | 可选输出变量前缀，≤ 31 字节 |
| `timeout_sec` | 0–65535 秒（默认 30，单位为秒） |
| `stop_on_match` / `nohup` / `enabled` / `service_mode` | 布尔值（`enabled` 默认 `true`，其余默认 `false`） |
| `ready_pattern` / `service_fail_pattern` | 后台服务就绪 / 失败匹配模式，各 ≤ 127 字节 |
| `ready_timeout_sec` / `ready_check_interval_ms` | 0–65535，分别为秒 / 毫秒 |
| `created_time` | 可选无符号 32 位时间戳 |

兼容旧字段名：`timeout`、`expectPattern`、`failPattern`、`extractPattern`、`varName`、`stopOnMatch`、`serviceMode`、`readyPattern`、`serviceFailPattern`、`readyTimeout`、`readyInterval`（新集成统一用表中规范名，勿混传）。`_object_id` 与 `runtime_instance` 为系统维护的身份标识，原样保留即可。

## 数据源

对应 `automation.sources.add` / `update`，采集外部或设备数据并映射为自动化变量。

```json
{
  "id":"example-source", "active_version":"CURRENT_VERSION", "label":"Temperature",
  "type":"rest", "enabled":false, "poll_interval_ms":5000, "auto_discover":false,
  "rest_url":"https://example.com/status", "rest_method":"GET",
  "mappings":[{"path":"temperature","var":"compute.temperature"}]
}
```

| 共用字段 | 类型与说明 |
| --- | --- |
| `id` / `label` | 字符串，分别 ≤ 63 / 47 字节 |
| `type` | `builtin` / `websocket` / `socketio` / `rest` / `variable`（也接受整数 0–4） |
| `enabled` / `auto_discover` | 布尔值（`auto_discover` 默认 `true`，仅需指定字段时显式设为 `false`） |
| `poll_interval_ms` | 0–4294967295 毫秒（实际触发方式随类型而定） |
| `mappings` | 最多 4 项：数据路径 `path`（≤ 95 字节，如 `cpu.cores[0].freq`）、目标变量 `var`（≤ 63 字节）、可选 `transform`（≤ 63 字节）；亦兼容 `json_path` / `var_name` |

| `type` | 类型专属字段 |
| --- | --- |
| `websocket` | `ws_uri`（≤ 95 字节）、`ws_path`（旧单字段路径，≤ 63 字节）、`reconnect_ms`（0–65535 毫秒） |
| `socketio` | `sio_url`（≤ 95 字节）、`sio_event`（≤ 63 字节） |
| `rest` | `rest_url`（≤ 95 字节）、`rest_method`（≤ 7 字节）、`rest_auth`（≤ 47 字节）、`rest_path`（旧单字段路径，≤ 63 字节） |
| `variable` | `var_name`、`var_prefix`、`var_watch_all`；SSH 流程另含 `ssh_host_id`、`ssh_command`（≤ 95 字节）、`expect_pattern`、`fail_pattern`、`extract_pattern`、`timeout_sec`（0–65535 秒） |
| `builtin` | `builtin` 子对象：`type` 选择内置采样项（GPIO 用 `pin`，ADC 用 `channel`/`atten`，主机状态可用 `device_index`；建议从已有定义参考编号） |

便捷别名（推荐优先使用上表规范名）：WebSocket 支持 `uri`/`json_path`，Socket.IO 支持 `url`/`event`，REST 支持 `url`/`method`/`auth_header`/`json_path`。变量源字符串字段一般 ≤ 63 字节。

## 用户变量

通过 `automation.variables.set` 写入，使用 `.get` / `.list` 读取：

```json
{"name":"example.temperature","value":42.5,"active_version":"CURRENT_VERSION"}
```

`value` 支持 `null`、布尔、有限数字（整数为有符号 32 位，其余为浮点）或 ≤ 63 字节的字符串。通常省略 `value_type` 自动推导；显式指定时 `0=null`、`1=bool`、`2=int`、`3=float`、`4=string` 须与值一致。

`source_id` 默认 `user`；`create_only: true` 仅在变量不存在时创建，已存在时保留原值。系统来源与只读变量会拒绝覆写；用于温度绑定的变量须为数值类型。

## 动作模板

对应 `automation.actions.add` / `update`，可被多条规则复用：

```json
{
  "id":"example-action","active_version":"CURRENT_VERSION","name":"Record a message",
  "enabled":true,"type":"log","async":false,"delay_ms":0,
  "log":{"level":3,"message":"Example action"}
}
```

共用字段：`id` ≤ 63 字节，`name` ≤ 47 字节，`description` ≤ 63 字节，`enabled` 默认 `true`，`async` 默认 `false`，`delay_ms` 范围 0–65535 毫秒，`created_at` 为可选非负时间戳。

| `type` | 对应子对象与字段 |
| --- | --- |
| `log` | `log`: `level`、`message`（≤ 47 字节） |
| `set_var` | `set_var`: `variable`、`value`、可选 `value_type` |
| `ssh_cmd` | `ssh`: `host_ref`、`command`、`timeout_ms`、`async` |
| `ssh_cmd_ref` | `ssh_ref`: `cmd_id`（引用已保存的 SSH 命令） |
| `gpio` | `gpio`: `pin`、`level`（**布尔值**）、`pulse_ms` |
| `device_ctrl` | `device`: `device`、`action` |
| `cli` | `cli`: `command`、`var_name`、`timeout_ms` |
| `webhook` | `webhook`: `url`、`method`、`body_template` |
| `led` | `led`: `device`、`ctrl_type` 及下述显示字段 |

引用类字符串一般 ≤ 63 字节；内联 SSH/CLI 命令与 Webhook URL ≤ 95 字节（低于 `ssh.commands` 的 1023 字节），`method` ≤ 7 字节，`body_template` ≤ 63 字节，超长将被拒绝。

### LED 动作字段

`led.ctrl_type` 取字符串：`fill` / `effect` / `brightness` / `off` / `text` / `image` / `qrcode` / `filter` / `filter_stop` / `text_stop`。

- **通用字段**：`device`、`index`（`255` 表示整灯）、`color`（颜色字符串）或 `r`/`g`/`b`、`brightness`（0–255）、`effect`、`speed`、`duration_ms`（0–65535 毫秒）。
- **矩阵屏字段**：`text`（≤ 127 字节）、`font`（≤ 31 字节）、`image_path`（≤ 127 字节）、`qr_text`（≤ 255 字节）、`qr_ecc`（`L`/`M`/`Q`/`H`）、`qr_fg`（前景色）、`qr_bg_image`（背景图路径）、`filter`（≤ 31 字节）、`filter_params`、`center`、`loop`、`scroll`（`none`/`left`/`right`/`up`/`down`）、`align`（`left`/`center`/`right`）、`x`/`y`（有符号 16 位坐标）、`auto_pos`（自动定位布尔值）。

## 自动化规则

对应 `automation.rules.add` / `update`：

```json
{
  "id":"example-rule","active_version":"CURRENT_VERSION","name":"Temperature example",
  "enabled":false,"logic":"and","cooldown_ms":10000,
  "conditions":[{"variable":"example.temperature","operator":"gt","value":50}],
  "actions":[{"type":"log","level":3,"message":"Temperature high"}]
}
```

| 字段 | 类型与说明 |
| --- | --- |
| `id` / `name` / `icon` | 字符串，分别 ≤ 63 / 47 / 63 字节（`id` 不得含路径分隔符或控制字符） |
| `enabled` | 布尔值，默认 `true` |
| `manual_trigger` / `show_on_dashboard` / `allow_manual_trigger` | 触发与首页展示开关（详见[自动化](automation.md)） |
| `boot_delay_s` | 开机后延迟自动触发的秒数（默认 `0`；不影响手动触发） |
| `cooldown_ms` | 无符号 32 位冷却毫秒数 |
| `revision` | 规则修订号，更新时传入 `expected_revision` 做并发校验 |
| `logic` / `conditions` | `and` / `or`（默认 `and`），最多 255 条条件 |
| `actions` | 最多 255 项（启用规则至少需 1 个动作） |

单条条件格式为 `{variable, operator, value}`，运算符支持 `eq` / `ne` / `lt` / `le` / `gt` / `ge` / `contains`（也接受 `conditions: {logic, items: [...]}` 写法）。

规则内联动作采用**平铺字段**（区别于动作模板的子对象结构），且 SSH 类型名为 `ssh`（模板为 `ssh_cmd`）。引用动作模板只需传 `template_id`（优先于缓存的内联字段）。动作共用字段包括 `delay_ms`、`async`、`repeat_mode`（`once`/`while_true`/`count`）、`repeat_count`（0–255）、`repeat_interval_ms`（0–65535 毫秒）以及可选 `condition`（`null` 表示清除）。

| 规则内 `type` | 平铺字段 |
| --- | --- |
| `log` / `set_var` | `level`、`message` / `variable`、`value`、`value_type` |
| `ssh` / `ssh_cmd_ref` | `host_ref`、`command`、`ssh_async`、`timeout_ms` / `cmd_id` |
| `gpio` / `device_ctrl` | `pin`、`level`（布尔）、`pulse_ms` / `device`、`action` |
| `webhook` / `cli` | `url`、`method`、`body_template` / `command`、`var_name`、`timeout_ms` |
| `led` | 直接平铺显示字段（如 `device`、`ctrl_type`、`r`/`g`/`b`），其中 `ctrl_type` 为整数枚举 |

复杂 LED 步骤建议直接引用动作模板；如需内联，采用以下映射：`ctrl_type` 为 `0=fill`、`1=effect`、`2=brightness`、`3=off`、`4=text`、`5=image`、`6=qrcode`、`7=filter`、`8=filter_stop`、`9=text_stop`；`qr_ecc` 为字符 ASCII 码（`L=76`、`M=77`、`Q=81`、`H=72`）；`filter_params` 仍为对象，整数范围为 `speed` 1–100、`intensity`/`density`/`decay`/`amplitude` 0–255、`scale` 1–100、`levels` 2–16、`amount`/`saturation`/`frequency` 0–100、`angle` 0–360、`width` 1–16、`wavelength` 1–32。

## 模块配置

先通过 `config.module.show` 读取模块对象，再以 `config.module.set` 修改单个键（保持原值类型）。支持的模块：`net`、`dhcp`、`wifi`、`nat`、`led`、`fan`、`device`、`system`。模块配置独立于 `active_version`，通过 `config.module.save` 按脏标记保存；低于 `ADMIN` 权限查看 Wi-Fi 时省略密码字段。

## 监控组件

`ui.widgets` 保存前端面板布局 JSON（整体序列化上限 **4000 字节**，`refresh_interval` 默认 `5000` ms）。修改时请基于 `ui.widgets.get` 的结果保留已有字段与组件 ID。

## 删除和切换配置

删除对象前可先传 `preview: true` 查看 `impact` 依赖影响（删除定义不会自动停止远端进程或撤销远端公钥）。切换 SD 卡与内部应急备份请使用 `automation.config.preview` / `apply`，切勿直接上传文件覆盖受管目录。旧版加密配置迁移参见[版本迁移](migration.md)。
