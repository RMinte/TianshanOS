# 系统组成与代码入口

RM-01 · 天山 OS 0.8.1　[文档中心](README.md)

带外管理计算机运行天山 OS。推理计算机和应用计算机是独立主机。即使主机系统没有响应，只要管理端仍然通电且网络可达，你仍可以在浏览器中查看状态和管理硬件。

| 要查的行为 | 首先查看 |
| --- | --- |
| 服务如何启动、终端命令在哪里注册 | [管理端服务](../main/ts_services.c) |
| 网页如何发出请求 | [WebUI](../components/ts_webui/frontend/src/device/connect.ts) 和 [调用入口](../components/ts_webui/web/js/api.js) |
| 请求如何判断权限 | [API 访问策略](../components/ts_api/include/ts_api_policy.h) 和[对应接口](../components/ts_api/src/) |
| 设备电源状态从哪里来 | [设备接口](../components/ts_api/src/ts_api_device.c) 和[电源控制驱动](../components/ts_drivers/src/ts_device_ctrl.c) |
| 规则、主机记录和备份如何协作 | [自动化](AUTOMATION_ENGINE.md) |

排查时先区分管理端、目标计算机和远端服务。能连接其中一台，不代表另一台主机或模型已经就绪。

[全部历史资料](archive/README.md) · [早期架构设计](archive/legacy/ARCHITECTURE_DESIGN.md)
