# 从代码核对接口与权限

RM-01 · 天山 OS 0.8.1　[文档中心](README.md)

接入设备请阅读 [API 用户指南](api-guides/README.md) 或 [English API User Guide](api-guides/README_EN.md)。按名称查找请求示例和最低权限，请打开[接口索引](api-guides/0.8.1/zh-CN/reference/README.md)。

`admin` 能补齐 SD 卡上的目录。要格式化整张卡，必须使用 `root`，并先解除运维锁定。

| 任务 | 接口 | 注意事项 |
| --- | --- | --- |
| 查询设备状态 | `device.status` | [设备接口](../components/ts_api/src/ts_api_device.c) |
| 查看存储状态 | `storage.status` | [存储接口](../components/ts_api/src/ts_api_storage.c) |
| 检查 SD 卡与目录 | `storage.sd.inspect` | admin 或 root 读取卡和目录状态 |
| 补齐目录或格式化 SD 卡 | `storage.sd.prepare` | 使用 POST。先检查卡片状态和可用操作 |
| 核对自动化配置 | `automation.config.status` | [配置接口](../components/ts_api/src/ts_api_automation.c) |

**格式化会清空整张卡，请先备份。** 如果只是缺少目录，选择「补齐系统目录」即可。挂载失败时先保留数据，不要直接初始化。

开发时可从[网页调用入口](../components/ts_webui/web/js/api.js)找到[接口注册表](../components/ts_api/src/)，再核对[请求方法与权限](../components/ts_api/include/ts_api_policy.h)。具体操作的权限检查见 [SD 卡管理](../components/ts_api/src/ts_api_sd.c)。

本页提供当前实现的查找入口。旧接口示例仅用于历史排查。

[查看历史资料](archive/legacy/API_REFERENCE.md)
