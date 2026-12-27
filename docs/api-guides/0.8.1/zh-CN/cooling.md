# 如何判断 TTI 正在控制风扇

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

可通过网页「系统 → 风扇控制」或直接调用下方公开接口查看当前温控状态：

```sh
curl -sS "$TS_BASE/api/v1/fan/status"
```

从 `data.fans` 中找到目标风扇 `id`。下面示例表示已开启 TTI，但设备正等待主机温控客户端接管：

```json
{"code":0,"data":{"fans":[{"id":0,"mode":"auto","tti_enabled":true,"tti_licensed":true,"tti_state":"standby","tti_target_duty":null}]}}
```

| `tti_state` | 状态说明与处理 |
| --- | --- |
| `disabled` | 未启用 TTI；只需常规智能温控时无需调整 |
| `unlicensed` | 缺少授权，前往「安全」页核对整机激活与 TTI 授权 |
| `not_ready` | 检查温度源有效性、风扇启用状态及供电保护状态 |
| `standby` | 检查推理主机温控客户端是否运行、地址与证书配置是否正确，或控制租约是否过期 |
| `active` | TTI 正在接管调速，继续观察输出占空比与实际 `rpm` |

`tti_target_duty` 为 TTI 请求的目标值；受保护策略与平滑调速影响，`requested_duty`、`target_duty` 与实际 `duty` 可能存在差异。当 `duty_valid=false` 时，界面应展示为「输出未知」。

## 切换风扇工作模式

以下写入操作需要 `ADMIN` 权限，先调用 `fan.config`（传 `id`）记录原有参数：

| 界面模式 | 接口 | 请求体示例 |
| --- | --- | --- |
| 手动 | `fan.set` | `{"id":0,"duty":50}` |
| 智能 | `fan.mode` | `{"id":0,"mode":"auto","tti_enabled":false}` |
| TTI | `fan.mode` | `{"id":0,"mode":"auto","tti_enabled":true}` |

切换至 TTI 后可复查 `fan.status`；若返回 `tti_license_required`，请先核对[功能授权](security.md)。设备启用 HTTPS 后，主机温控客户端也需同步切换地址、信任新证书并重新登录。

## 使用温度曲线

`fan.curve` 用于修改温控曲线，`fan.import_config` 用于导入完整参数并切换至曲线模式。写入后依次核对 `applied`、`persisted` 与实际转速。

## 接入外部温控程序

仅需读取状态的监控客户端调用 `fan.status` 即可；需要持续接管调速的外部程序应通过租约机制获取限时控制权：

1. 调用 [fan.target_lease.status](reference/fan.md#fantarget_leasestatus) 获取启动标识、配置编号、设备时钟 `now_ms` 与输出范围。
2. 基于 `now_ms` 计算起止时间，携带非零 `owner` 并逐次递增 `seq`，调用 [fan.target_lease.set](reference/fan.md#fantarget_leaseset) 提交（重启或修改配置后需重新读取标识）。
3. 等待状态由 `pending` 进入 `active` 并核对 `seq`，在到期前续期；若因保护触发或输入陈旧被拒，查看 `reason`。[fan.tti_horizon.set](reference/fan.md#fantti_horizonset) 仅用于上传预测曲线供网页展示。
4. 退出时主动调用 [fan.target_lease.release](reference/fan.md#fantarget_leaserelease) 交还控制权（未续期也会自动过期），可通过 `restore_pending` 与 `restore_outcome` 跟踪恢复结果。
