# 常用返回模型

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

本页说明各领域接口在 `data` 内返回的常用字段（外层 HTTP 状态与 `code` 处理见[通用调用规则](conventions.md)）。部分字段随硬件状态、初始化进度或账号权限动态返回；缺失字段应保持「未知」，切勿默认补为 `0` 或 `false`。

## temperature

| 字段 | 说明 |
| --- | --- |
| `temperature_c`、`temperature_01c` | 摄氏度与十分之一摄氏度（同一温度读数） |
| `valid` | 读数是否有效，为 `false` 时不应用于告警或调速 |
| `source`、`active_source`、`preferred_source` | 本次来源、当前生效来源、首选来源 |
| `timestamp_ms`、`last_update_ms` | 设备启动后的毫秒数（非 Unix 时间） |
| `stale`、`age_ms` | 是否陈旧与数据年龄（毫秒；`null` 表示尚未更新） |
| `partial_stale`、`valid_count`、`stale_count` | 多源绑定时部分来源失效的明细 |

温度源可能来自本地传感器、算力遥测、变量或手动模拟输入，使用前结合 `source` 与 `valid` 辨别。

## fan

`fan.status` 传入 `id` 时返回单个风扇对象；省略 `id` 时返回包含 `fans` 列表及 `temperature`、`temp_valid`、`temp_source` 的总览对象。

| 字段 | 类型、单位与说明 |
| --- | --- |
| `id` | 风扇编号 |
| `mode` | 控制模式：`off`、`manual`、`auto`、`curve` |
| `duty_valid`、`duty` | 输出有效性及实际占空比（%；未知时 `duty` 为 `null`） |
| `requested_duty`、`target_duty`、`applied_duty_pp` | 请求值、控制目标与精细应用百分比；调速中 `ramp_active` 可为 `true` |
| `rpm` | 实测转速（转/分钟） |
| `enabled`、`running`、`fault` | 启用、运行（未知时可为 `null`）与故障标记 |
| `temperature`、`control_temperature`、`guard_temperature`、`predicted_temperature` | 相关温度、控制温度、保护温度与预测温度（°C） |
| `slope_c_per_min` | 温度变化斜率（°C/分钟） |
| `auto_state`、`guard_active`、`temp_stale` | 自动控制阶段、保护激活状态与温度陈旧标记 |
| `controller_gain`、`cooling_response` | 控制器内部诊断量 |
| `tti_target_duty`、`tti_horizon` | TTI 目标占空比与预测曲线（未接管时可为 `null`，详见[智能温控](cooling.md)） |

写配置返回的 `applied` 与 `persisted` 分别反映已应用与已落盘状态。

## power

`power.status` 聚合外部供电、电源芯片、保护与统计信息；细分查询可使用 `power.voltage`、`power.chip` 与 `power.protection.status`。

| 字段 | 单位与说明 |
| --- | --- |
| `voltage_v`、`current_a`、`power_w` | 电压（V）、电流（A）、功率（W） |
| `voltage_mv` | 电压（mV，与 V 换算后再比较） |
| `valid`、`crc_valid` | 数据有效性与通信 CRC 校验（芯片数据需两项均有效） |
| `timestamp_ms` | 启动后毫秒数 |
| `state`、`countdown_sec` / `countdown_remaining_sec` | 保护阶段与倒计时秒数（`power.status` 内为 `protection.countdown_sec`，`power.protection.status` 内为 `countdown_remaining_sec`） |
| `initialized`、`running` | 保护模块初始化与运行状态 |

`device.power.status` 返回主机电源轨明细（算力监控中的 `power` 也可能采用 mW，以接口标注为准）：

| 字段 | 单位与说明 |
| --- | --- |
| `rails[].voltage_mv`、`current_ma`、`power_mw` | 单轨电压（mV）、电流（mA）、功率（mW） |
| `total_power_mw` | 汇总功率（mW） |

## config-result

配置写入与配置源切换会返回一组状态标志（并非每次都返回全部字段）：

| 字段 | 说明 |
| --- | --- |
| `active_version` | 当前配置版本，下次写入需传入此最新值 |
| `source` | 当前生效的配置来源 |
| `loaded`、`configured`、`enabled`、`paused` | 已加载、已有配置、已启用、已暂停（四项各自独立） |
| `saved`、`uncertain` | 是否落盘成功与结果是否不确定 |
| `load_error`、`internal_error` | 活动配置或内部备份错误详情 |
| `sd_available`、`internal_exists`、`internal_valid` | SD 卡可用性、内部备份是否存在及有效 |
| `comparison_known`、`backup_matches` | 是否可比对及备份是否一致（`comparison_known=false` 时不视为一致） |
| `awaiting_sd_choice` | 等待选择是否切换至 SD 卡配置 |
| `internal_saved_at` | 内部备份保存时间 |
| `collection`、`id`、`dependency`、`impact` | 关联集合、对象、依赖位置及删除/替换影响范围 |

## variable

`automation.variables.get` 返回单变量的 `name` 与 `value`；完整元数据通过 `automation.variables.list` 获取（由 `include_value` 与 `include_meta` 控制返回项，省略 `value` 不代表变量值为 `null`）：

| 字段 | 说明 |
| --- | --- |
| `name`、`type` / `value_type`、`value` | 变量名、数据类型与当前值 |
| `source_id`、`persistent`、`readonly`、`flags` | 来源标识、持久化、只读与标志位 |
| `last_change_ms`、`last_update_ms`、`age_ms`、`stale` | 变更时间、更新时间、数据年龄与陈旧状态 |

## color

RGB 分量范围为 0–255。直接颜色参数支持颜色字符串、`{"r", "g", "b"}` 对象或 `0xRRGGBB` 对应的十进制整数。`led.color.hsv` 中 `h` 为 0–359 度，`s` 与 `v` 为 0–255。

颜色校正对象结构（修改时提交相同嵌套结构；设备亮度 0–255 与校正 `factor` 为不同量纲）：

| 字段 | 说明与范围 |
| --- | --- |
| `enabled` | 颜色校正总开关 |
| `white_point` | `{enabled, red_scale, green_scale, blue_scale}`，比例范围 0–2 |
| `gamma` | `{enabled, gamma}`，范围 0.1–4 |
| `brightness`、`saturation` | `{enabled, factor}`，比例范围 0–2 |

## ota

URL 或 SD 卡升级通过设备全局 `ota.progress` 跟踪进度（无按会话区分的回执）：

| 对象 | 关键字段与完成判断 |
| --- | --- |
| APP 进度 | `state`、`percent`、`total_size`、`received_size`、`message`（`pending_reboot` 表示已写入待重启） |
| WWW 进度 | `state`、`percent`、`total`、`received`、`message`、`running`（完成时 `state=completed` 且 `running=false`） |
| 分区与取消 | `label`、`address`、`size`、可启动状态、`version`、`project`、`can_rollback`、`aborted` |

直传接口采用独立响应格式（HTTP 409 `status=partial`、`flash_written=true`、`backup=failed` 表示写入成功仅备份失败，详见[存储与系统升级](transfers.md)）。

## network

以太网与 DHCP 状态分开上报：

| 字段 | 说明 |
| --- | --- |
| `interface_present`、`link_up` | 接口存在与物理链路状态（物理连通不代表 IP 已配置成功） |
| `config_error`、`config_error_name` | 配置应用错误码与名称 |
| DHCP `running` / `eth` `want_running` | 服务实际运行状态与期望状态 |
| `restore_error`、`apply_error`、`resume_error` | 恢复、应用与重连恢复阶段错误码（`0` 表示无错） |
