# 监控、计算机电源和点阵屏

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

完成[快速接入](quickstart.md)后即可执行以下场景。只读监控仅需 GET 请求；写入操作需要 `ADMIN` 权限并会直接作用于硬件。

## 接入监控平台

`system.cpu` 与 `system.memory` 反映的是带外管理控制器自身的资源占用；如需读取推理计算机的算力与资源遥测，请使用[算力监控接口](reference/monitor.md)。

| 监控目标 | 首次查询 | 持续观察 |
| --- | --- | --- |
| 控制器是否重启 | `system.info` | 对比 `uptime_ms` 与版本号 |
| 供电是否正常 | `power.status` | 结合 `power.protection.status` 检查保护状态 |
| 温度是否可用于告警 | `temp.read` | 核对 `valid`、来源与数据新鲜度 |
| 风扇是否正常输出 | `fan.status` | 对照 `duty_valid`、`rpm` 与 `fault` |
| 模型服务是否可用 | `automation.services.list` | 结合应用自身的健康检查 |

单项指标可按需订阅对应主题，综合面板可订阅 `system.dashboard`（见[WebSocket 实时接入](websocket.md)）。对无效、过期或缺失的数据应展示为「暂无读数」，避免与零值混淆。

## 查询并控制计算机电源

先读取目标状态（控制应用计算机时将 `agx` 替换为 `lpmu`）：

```sh
curl -sS "$TS_BASE/api/v1/device/status?device=agx"
```

根据 `data.state` 与 `data.power_good` 判断是否需要上电（若已通电但模型不可达，请先检查[模型服务](automation.md)）：

```sh
curl -sS -H "Authorization: Bearer $TS_TOKEN" \
  -H 'Content-Type: application/json' \
  --data-binary '{"device":"agx","action":"on"}' \
  "$TS_BASE/api/v1/device/power"
```

随后复查 `device.status`，待操作系统启动后再验证应用。建议优先使用明确的 `on`/`off` 而非 `toggle`（避免超时重发导致反向切换）；强制关机与复位可能丢失未保存的数据，`system.reboot` 则用于重启管理控制器本身。

切换 USB 通道前先读 `device.usb.status`，再通过 `device.usb.set` 设置 `target`（可选 `esp32`、`agx`、`lpmu`、`disconnect`）。切换会断开原通道，运维锁定时无法切回 `esp32`。

## 在 PT-18 点阵屏显示图片

1. 用 `led.list` 确认存在 `matrix` 设备，并按[文件上传](transfers.md)将图片上传至 `/sdcard/images/`。
2. 调用 `POST /api/v1/led/image` 显示图片（`center` 支持 `content` 按有效内容居中，或 `image` 按整图居中）：

```json
{"device":"matrix","path":"/sdcard/images/example.png","center":"content"}
```

3. 核对 `displayed`、尺寸及实物效果。如需校色，先读 `led.color_correction.get`，用 `led.color_correction.set` 设 `preview: true` 预览，满意后改为 `preview: false` 落盘。
4. 如需将当前画面保存为开机默认显示，调用 `led.save` 并通过 `led.boot.config` 确认（详见[灯光与矩阵接口](reference/led.md)）。
