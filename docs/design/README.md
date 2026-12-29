# 界面设计资料

## 0.8.1 界面与截图

查看 [0.8.1 使用指南](../guides/README.md)了解实际操作。更新指南配图时，请用[截图工具](../../tests/guide-screenshots/README.md)打开对应版本的网页。对比两张图前，先核对固件、账号、语言、主题、外观和窗口大小。

[网页](../../components/ts_webui/frontend/index.html)内置雪岭主题，还可选[晴峰、晨霞和玄岩](../../components/ts_webui/web/themes/)。[外观](../../components/ts_webui/web/css/)可选浅色、深色或跟随系统。

## 历史设计稿

[早期设计稿、画板和静态演示](https://github.com/RMinte/TianshanOS/tree/162168b518f011e83e4efad49fb1f0498cc8efa1/docs/design/macos27)与[第一轮检查](https://github.com/RMinte/TianshanOS/tree/162168b518f011e83e4efad49fb1f0498cc8efa1/tests/macos27)、[第二轮检查](https://github.com/RMinte/TianshanOS/tree/162168b518f011e83e4efad49fb1f0498cc8efa1/tests/macos27-r2)保存在提交 `162168b5`。需要离线复查时，在含该提交的仓库根目录运行下方命令。部分旧脚本还依赖当时的本地录屏和采样文件。

```sh
git archive --format=zip --output=webui-history-162168b5.zip 162168b518f011e83e4efad49fb1f0498cc8efa1 -- docs/design docs/macos27 tests/macos27 tests/macos27-r2
```

当前 WebUI 的[视觉复验步骤](../../components/ts_webui/frontend/README.md#离线视觉复验)和[模拟设备](../../tests/webui/)随主线维护。

## Design references for 0.8.1

See the [0.8.1 guides](../guides/README_EN.md) for operating instructions. Use the [screenshot tool](../../tests/guide-screenshots/README.md#english) with the matching release. Compare screens using the same firmware, account, language, theme, appearance and window size.

The [web interface](../../components/ts_webui/frontend/index.html) includes Timberline and offers [Suncrest, Alpenglow and Basalt](../../components/ts_webui/web/themes/). Choose light or dark appearance, or follow the system setting.

## Historical designs

Commit `162168b5` preserves the [design system, boards and demo](https://github.com/RMinte/TianshanOS/tree/162168b518f011e83e4efad49fb1f0498cc8efa1/docs/design/macos27) and the [first](https://github.com/RMinte/TianshanOS/tree/162168b518f011e83e4efad49fb1f0498cc8efa1/tests/macos27) and [second](https://github.com/RMinte/TianshanOS/tree/162168b518f011e83e4efad49fb1f0498cc8efa1/tests/macos27-r2) reviews. Run the command above in a checkout containing that commit to export the files. Some historical scripts also need the original local recordings and measurements.

For the current WebUI, use the [visual checks](../../components/ts_webui/frontend/README.md#离线视觉复验) and the [simulated device](../../tests/webui/).
