# RM-01 板级配置

RM-01 · 天山 OS 0.8.1　[文档中心](README.md)

板级资料在 [boards/rm01_esp32s3](../boards/rm01_esp32s3/)。四份 JSON 各有用途。

| 文件 | 主要内容 |
| --- | --- |
| [board.json](../boards/rm01_esp32s3/board.json) | 板型、功能和外设 |
| [pins.json](../boards/rm01_esp32s3/pins.json) | 引脚名称、编号和说明 |
| [devices.json](../boards/rm01_esp32s3/devices.json) | 设备及信号引用 |
| [services.json](../boards/rm01_esp32s3/services.json) | 服务配置 |

核对[实际 GPIO 行为](GPIO_MAPPING.md)时，一起查看引脚管理器和目标驱动。部分板级字段沿用旧名，不能按名称推断电源操作。改动 JSON 后还需要核对实际构建使用的定义。

在项目根目录可用 `python3 -m json.tool boards/rm01_esp32s3/pins.json` 检查语法。该检查不验证硬件接线。

[查看历史资料](archive/legacy/BOARD_CONFIGURATION.md)
