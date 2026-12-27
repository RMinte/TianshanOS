# 旧脚本与版本迁移

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

## 从 0.7 系列或更早版本升级

> **重要**：若仍依赖 `.tscfg` 加密配置包，请先在旧系统中完成迁移并确认配置与规则生效后再升级（`.tslic` 仅用于功能授权，不能恢复旧配置）。普通 JSON 配置可继续使用，升级路径以目标版本发行说明为准。

### 需要调整的脚本调用

| 旧版调用或习惯 | 0.8.1 对应方式 |
| --- | --- |
| `cert.*` | 旧证书接口已移除，HTTPS 证书统一通过 [security/https](http.md) 管理 |
| `config.pack.*`、`config.pack.validated` | 旧配置包接口与订阅已移除；配置源切换改用 `automation.config.preview` / `apply` |
| `automation.actions`、`automation.rules`、`automation.sources`、`ssh.hosts`、`ssh.commands` 的 `import/export` | 单独导入导出已移除，改用各自的列表、详情与编辑接口并携带 `active_version` |
| 列目录、查属性或读小文件 | `storage.list` / `info` / `read` 与文件下载均提升为 `ADMIN` |
| 启停控制器服务 | `service.start` / `stop` / `restart` 均需 `ROOT` 且关闭运维锁定 |
| 硬编码 HTTP / WS | 同时兼容 HTTPS 与 WSS，协议切换后重新登录并恢复订阅 |
| 通过 GPIO 8 或 48 切换 USB | 改用 `device.usb.set`，并用 `device.usb.status` 确认 |

`led.color_correction.import` 与 `led.color_correction.export` 仍保留用于颜色校正配置。

## 从 0.8.0 更新

使用同一发行版本的主固件与网页镜像，先通过已认证的 `ota.partitions` 确认直传支持，再参照[存储与系统升级](transfers.md)及[WebSocket 实时接入](websocket.md)适配 SD 卡准备、部分成功状态与服务变化事件。自建升级服务器需同时提供网页镜像大小与 SHA-256。

## 为 0.9.x 做好准备

自 0.9.0 正式发布之日起，0.8.x 继续维护三个月（详见[版本与支持周期](versions.md)）：

1. 梳理每台设备的系统版本、管理地址、启用功能、所用接口与部署脚本，妥善留存授权文件与配置备份。
2. 0.9.0 正式发布后，先选一台代表性设备按官方说明验证登录、只读查询、权限、订阅、业务任务、温控与异常恢复。
3. 试点通过后再分批迁移，每批核对运行版本、配套网页、服务就绪与数据源，为异常设备保留现场并按目标版本说明恢复。

网络集成应用只需关注目标版本的 API 变更说明；自行编译固件的开发者需同步切换至对应分支要求的 ESP-IDF 工具链。
