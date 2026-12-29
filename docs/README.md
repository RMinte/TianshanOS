# 天山 OS 文档

RM-01 · 0.8.1　[English](README_EN.md) · [项目首页](../README.md)

## 使用设备

日常操作用 `admin`。管理账号、设置自动化或使用终端时，用 `root` 登录。[查看全部指南](guides/README.md)

| 你想做什么 | 从这里开始 |
| --- | --- |
| 首次登录或查找管理地址 | [快速入门](QUICK_START.md) |
| 启动模型并确认是否就绪 | [启动与切换模型](guides/0.8.1/zh-CN/admin.md#启动与切换模型) |
| 查看 SD 卡空间、补齐目录或安全弹出 | [管理文件与 SD 卡](guides/0.8.1/zh-CN/admin.md#7-管理文件与-sd-卡) |
| 登记设备、配置远程连接或更换证书 | [安全操作](guides/security/guide.zh.md) |
| 登录页打不开、模型启动慢或升级中断 | [常见问题排查](guides/0.8.1/zh-CN/admin.md#10-常见问题排查) · [快速检查](TROUBLESHOOTING.md) |
| 换卡前保留规则和配置 | [备份自动化配置与换卡](guides/0.8.1/zh-CN/root.md#16-自动化配置备份与更换-sd-卡) · [存储说明](AUTOMATION_STORAGE.md) |
| 更新固件、网页或处理旧设备 | [选择升级方式](guides/0.8.1/zh-CN/admin.md#确认当前版本与升级路径) · [串口升级](FLASH_VIA_SERIAL.md) · [0.8.1 发布说明](releases/v0.8.1.md) |

如果忘了 `admin` 密码，请 `root` 用户在「安全 → 账号安全」设置新密码。如果两个账号都无法登录，请现场维护人员先核对[专项恢复固件的适用条件](ROOT_PASSWORD_RESET_FIRMWARE.md)。

## 开发与维护

[API 用户指南](api-guides/README.md) · [快速接入](api-guides/0.8.1/zh-CN/quickstart.md) · [接口索引](api-guides/0.8.1/zh-CN/reference/README.md)

- [架构与服务](ARCHITECTURE_DESIGN.md) · [自动化](AUTOMATION_ENGINE.md) · [灯光与点阵屏](LED_ARCHITECTURE.md)
- [从代码核对接口与权限](API_REFERENCE.md) · [终端命令](COMMAND_REFERENCE.md) · [运行时配置](CONFIGURATION_GUIDE.md)
- [板级配置](BOARD_CONFIGURATION.md) · [引脚与电源控制](GPIO_MAPPING.md)
- [测试入口](TEST_PLAN.md) · [运行时测试](../tests/runtime/README.md) · [构建与发布流程](../.github/workflows/build.yml) · [维护交接](ci/maintainer-handoff.md)

[界面设计资料](design/README.md) · [回归测试样本](../tests/fixtures/repair/) · [测试说明](../tests/ws_subscriptions/README.md)

## 版本与历史

[历史资料索引](archive/README.md)保留了早期设计、测试记录和旧版说明。每一项都能跳转到当前操作说明。

[维护计划](../README.md#版本维护计划)说明 0.8 系列的维护期和迁移安排。[各版本发布说明](releases/)记录当时的变化。升级前请按设备当前版本选择操作，早期界面和分区可能不同。
