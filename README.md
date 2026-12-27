# TianshanOS

**RM-01 的源码公开带外管理系统**

推理计算机无响应，SSH 也连不上？只要 RM-01 的管理控制器仍有供电、管理网络仍可达，你就能打开浏览器查看电源状态，必要时从控制台或 API 执行硬件复位。平时，同一套系统也让你查看温度和功耗、管理风扇，并按自己的规则自动执行操作。

[Admin 日常使用指南](docs/guides/0.8.1/zh-CN/admin.md) · [Root 运维指南](docs/guides/0.8.1/zh-CN/root.md) · [API 用户指南](docs/api-guides/README.md) · [文档中心](docs/README.md) · [下载固件](https://github.com/RMinte/TianshanOS/releases/latest) · [English](README_EN.md)

![RM-01 的 TianshanOS 首页，显示控制器状态、供电数据、两台计算机的电源入口和快捷操作](docs/guides/0.8.1/images/zh-CN/02-dashboard-admin.png)

*天山 OS 0.8.1 的 Admin 首页。设备信息、读数和任务均为示例。*

## 版本维护计划

如果你的 RM-01 需要继续使用 ESP-IDF 5.5.x，可以沿用 [TianshanOS 0.8.1](https://github.com/RMinte/TianshanOS/releases/tag/v0.8.1)。**0.8.x 已进入维护期**，[`release/0.8`](https://github.com/RMinte/TianshanOS/tree/release/0.8) 分支只接收必要的缺陷修复和安全更新。

**0.9.x 是当前开发主线**，新功能和性能优化都在这个系列中推进。[0.9.0 版本说明](docs/releases/v0.9.0.md)介绍了模型启动、日志监测和有线管理的变化。

0.9.0 正式发布后，我们计划再维护 0.8.x 三个月。维护结束后，你仍可继续使用已安装的版本，也可以下载 0.8.x 的固件和源码。

## 主机无响应时，你还能管理硬件

TianshanOS 运行在 RM-01 内独立的 ESP32-S3 控制器上。浏览器连接的是这颗控制器，它通过硬件信号控制推理计算机和应用计算机的电源与复位。即使主机系统没有响应，控制器仍可以发出这些信号。

```mermaid
flowchart TD
    Browser["浏览器"] --> Controller["ESP32-S3 · TianshanOS"]
    Controller -->|电源与复位| Inference["推理计算机"]
    Controller -->|电源与复位| Application["应用计算机"]
```

这颗控制器也负责日常散热。风扇的智能模式以温度曲线为基础，参考升温趋势调整输出。温度数据失效时，风扇会按预设的调速值运行，页面会显示「温度失效」，方便你检查数据源。

## 设一条规则，让设备自己动手

假设你希望推理计算机温度过高时，站在机器旁就能看见告警，事后也能查到记录。可以在「自动化」里设一条规则。

1. **选数据。** 接入提供主机温度的 REST 或 WebSocket 数据源，选择要监测的温度字段。
2. **定条件。** 设定高温阈值，用规则的冷却时间限制重复告警的频率。
3. **加动作。** 让机身 LED 矩阵显示告警，同时写一条日志。

规则也能调用已配置的 SSH 指令。比如，在「启动推理服务」规则中打开「在首页显示为快捷操作」和「允许手动触发」，保存并启用规则。现在就能从首页启动服务、查看运行记录。[设置自动规则](docs/guides/0.8.1/zh-CN/root.md#14-编排自动化规则)

## 日常使用、备份和升级

把 RM-01 接入网络，在同一管理网络中用浏览器打开设备 IP，再用设备账号登录。首页集中显示供电、网络和散热状态，以及已配置的快捷操作。

- **日常操作用 admin，需要管理账号、网页终端或编辑自动化时用 root。** 配置 SSH 主机时核对主机指纹，确认连接的是预期设备。[账号、SSH 与证书指南](docs/guides/security/guide.zh.md)
- **给自动化留一份应急副本。** 可以把 SD 卡上的规则、数据源和 SSH 配置保存到控制器内部。SD 卡不可用时，系统可以使用有效的内部配置。副本不含 SSH 私钥。卡上的图片、字体和日志需要另行备份。[配置保存与恢复](docs/guides/0.8.1/zh-CN/root.md#16-自动化配置备份与更换-sd-卡)
- **升级前先备份，并按当前分区布局选择升级方式。** 固件与 Web 界面资源请使用同一 Release 的配套文件。旧分区布局的设备按发布说明使用 USB／串口升级包。[固件下载与升级说明](https://github.com/RMinte/TianshanOS/releases/latest)

## 给开发者，从一次状态查询读懂框架

TianshanOS 也是一套配置驱动的嵌入式框架。RM-01 的板级目录集中描述引脚、设备和服务，硬件操作由独立的驱动实现。想顺着代码看一遍，可以从查询推理计算机的状态开始。

- **查什么。** Web 界面读取推理计算机的状态。你也可以在串口输入 `device --agx --status`。两者调用同一个 `device.status` 处理函数。[串口命令](components/ts_console/commands/ts_cmd_device.c) · [API 实现](components/ts_api/src/ts_api_device.c)
- **怎么取到。** 处理函数向设备控制驱动读取状态。要看 RM-01 如何定义逻辑设备，以及电源和复位信号如何对应引脚，可以从板级目录里的 `devices.json` 和 `pins.json` 开始。[设备控制驱动](components/ts_drivers/src/ts_device_ctrl.c) · [RM-01 板级配置](boards/rm01_esp32s3/)

构建 0.9.0 前，请先启用 **ESP-IDF v6.1.1**。以下命令与 CI 一样，使用仓库中的 RM-01 `sdkconfig` 构建 **ESP32-S3** 固件。请跳过 `set-target`，以免重置风扇和性能配置。

```bash
git clone https://github.com/RMinte/TianshanOS.git
cd TianshanOS
idf.py -B build/local -D IDF_TARGET=esp32s3 build
```

[API 参考](docs/API_REFERENCE.md) · [架构设计](docs/ARCHITECTURE_DESIGN.md) · [运行时回归测试](tests/runtime/README.md) · [CI 构建流程](.github/workflows/build.yml)

## 许可证

TianshanOS 采用 [PolyForm Noncommercial License 1.0.0](LICENSE) 许可证，并附带 [RMinte 硬件与安全审计补充授权](NOTICE)。

源码公开仅用于安全审计与非商业用途。合法拥有或运营正版 RMinte 硬件（含 RM-01）的个人或企业客户，可在该正版硬件上（含商业与生产环境）进行审计、编译、修改与运行。未经 [RMinte](https://www.rminte.com/) 另行书面商业授权，禁止在非 RMinte 硬件上用于任何商业使用、分发或集成。
