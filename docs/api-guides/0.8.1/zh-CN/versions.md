# 版本与支持周期

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

接入现有设备前，可先查询控制器运行的 TianshanOS 版本（公开接口，无需登录；启用 HTTPS 后请改用 `https://` 地址）：

```sh
curl -sS --max-time 15 http://10.10.99.97/api/v1/system/info
```

业务版本位于 `data.app.version`，构建框架版本位于 `data.app.idf_version`。通过浏览器、HTTP 或 WebSocket 管理设备无需安装 ESP-IDF。

| 系列 | 开发框架 | 维护策略 |
| --- | --- | --- |
| 0.8.x | 0.8.1 基于 ESP-IDF 5.5.7 | 通过[维护分支](https://github.com/RMinte/TianshanOS/tree/release/0.8)接收必要的缺陷修复与安全更新 |
| 0.9.x | 正迁移至 ESP-IDF 6.1.1，后续随主线演进 | 承接新功能与性能优化的后续主线 |

**自 TianshanOS 0.9.0 正式发布之日起，0.8.x 将继续维护三个月。** 过渡期内，影响两个版本线的重要问题会同步修复；三个月期满后停止维护，已部署的 0.8.x 仍可继续运行，历史固件与源码也会保留下载。

## 规划建议

- 已部署 0.8.1 的集成可继续稳定运行，建议记录每台设备的版本、访问协议与启用功能。
- 新建集成时将设备根地址与业务逻辑解耦，通过 `ota.partitions` 等接口探测能力，而非硬编码版本号判断。
- 0.9.0 正式发布后，建议在三个月过渡期内完成单机试点并分批迁移（参见[迁移指南](migration.md)与目标版本发行说明）。

[0.8.1 正式版](https://github.com/RMinte/TianshanOS/releases/tag/v0.8.1) · [官方维护计划](https://github.com/RMinte/TianshanOS/blob/139e7e5fd28fdfae1fb4756bd4e168fe09e3a82c/README.md#版本维护计划)
