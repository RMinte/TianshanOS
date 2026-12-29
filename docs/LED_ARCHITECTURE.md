# 灯光与点阵屏

RM-01 · 天山 OS 0.8.1　[文档中心](README.md)

在「系统 → LED 控制」查看当前检测到的灯具。Board 对应主板灯带，Touch 对应触摸指示灯，Matrix 对应点阵屏。预览会改变实际灯光。要在重启后保留效果，请在对应卡片点「保存配置」。

点阵屏找不到资源时，先检查 SD 卡是否已挂载，再核对 `/sdcard/images` 和 `/sdcard/fonts` 中的文件。仅缺目录时可在「文件」中补齐。自动化配置副本不包含图片和字体。

[灯光实现](../components/ts_led/) · [网页操作](../components/ts_webui/frontend/src/device/led/) · [引脚](GPIO_MAPPING.md)

[查看历史资料](archive/legacy/LED_ARCHITECTURE.md)
