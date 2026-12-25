# RM-01 的 ESP-IDF 5.5.7 构建与回退

目标为 ESP32-S3。采用[乐鑫正式标签 v5.5.7](https://github.com/espressif/esp-idf/releases/tag/v5.5.7)，对应源码提交 `90072eb93770b5edeea9fe97456a240fc71645fd`。保留 16 MiB 分区表、双 3 MiB APP 槽和单个 3 MiB WWW 分区。项目版本仍由 `version.txt` 和构建时的源码提交决定。

## 安装与编译

按 [README](../README.md) 在新终端中安装。5.5.2 和 5.5.7 的 Python 环境默认都以 `idf5.5` 开头。使用独立的 `IDF_TOOLS_PATH`，不要从旧 SDK 的激活环境中直接安装新版。安装与激活使用同一 Python 次版本。如果系统更新后 Python 版本变了，可在激活前将 `IDF_PYTHON_ENV_PATH` 指向新版目录中已安装的虚拟环境。

以下命令在干净检出根目录运行。每个构建使用新的输出目录。CMake 和 Ninja 若未安装，可在设置好 `IDF_TOOLS_PATH` 后执行 `python3 "$HOME/esp/v5.5.7/esp-idf/tools/idf_tools.py" install cmake ninja`。

```bash
export IDF_TOOLS_PATH="$HOME/esp/v5.5.7/tools"
source "$HOME/esp/v5.5.7/esp-idf/export.sh"
idf.py --version
git -C "$IDF_PATH" rev-parse HEAD
git -C "$IDF_PATH" submodule status --recursive
xtensa-esp32s3-elf-gcc --version

# 仓库配置，保留 RM-01 风扇外部目标租约
out="$PWD/build/local-5.5.7"
idf.py -B "$out" build
idf.py -B "$out" size
python3 tools/ci/check_web_artifacts.py --build-dir "$out"
python3 tools/check_release.py --seal-build "$out"
python3 tools/serial_upgrade.py package --build-dir "$out" --output "$out/serial"

# CI 配置，沿用 set-target 的默认值
ci="$PWD/build/ci-5.5.7"
idf.py -B "$ci" -D SDKCONFIG="$ci/sdkconfig" set-target esp32s3
idf.py -B "$ci" -D SDKCONFIG="$ci/sdkconfig" build
idf.py -B "$ci" size
python3 tools/ci/check_web_artifacts.py --build-dir "$ci"
git diff --exit-code -- sdkconfig dependencies.lock
```

仓库随附的 `build/` 顶层镜像有各自的历史清单。取升级文件时只用同一个新输出目录中的 `TianShanOS.bin` 和 `www.bin`。本地验证无需写入设备。发布前还需按仓库的发布流程验证设备、版本和工件。

### 两套配置

5.5.2 基准 `ea22d34` 的仓库配置与 CI 默认值已有以下差异。升级保留各自的行为。比较设备性能时固定使用同一列。

| `CONFIG_TS_DRIVERS_FAN_OVERLAY_` 后缀 | 仓库配置 | CI 默认值 |
|---|---:|---:|
| MAX_MS | 15000 | 0 |
| MAX_TARGET | 90 | 0 |
| SLEW_UP_DECIPP_S | 120 | 0 |
| SLEW_DOWN_DECIPP_S | 15 | 0 |
| MAX_TJ | 900 | 0 |

两套配置均保留 300 ms 中断看门狗、部分 PHY 校准和原有睡眠函数 IRAM 设置。`CONFIG_SPI_FLASH_ROM_IMPL` 关闭。`CONFIG_ESP_HTTPS_OTA_ALLOW_HTTP` 沿用原值，用于已有的 HTTP 测试源。正式更新应使用受信任的 HTTPS 来源。发布安全配置检查覆盖认证和 TLS 能力，不能证明某台设备当前使用的传输协议。

### 依赖与兼容性

- 编译器为工具清单指定的 Xtensa GCC 14.4.0，工具版本为 `esp-14.4.0_20261030`。使用 SDK 的 Mbed TLS 3.6.8 和 cJSON 1.7.19。主机回归先导出 `IDF_PATH`，再按 [CI](../.github/workflows/build.yml) 运行。
- 保留原六个托管组件及其摘要。正常构建直接使用 `dependencies.lock`。从 5.5.2 重新求解本次升级时，使用 `IDF_COMPONENT_CONSTRAINTS='espressif/zlib==1.3.1'` 限制 libpng 的间接依赖，避免带入 zlib 1.4.0。
- HTTPD 的 101 握手完成后，通过 `ws_post_handshake_cb` 登记 WebSocket 客户端。普通帧仍交给原处理程序。保留 SDK 的请求长度、传输编码检查和 HTTPS 启动失败清理，以及项目的接收时限、16 MiB 上限和日志处理。DHCP 适配保留 SDK 的长度检查与 DHCPINFORM 分支。生成器只写构建目录。
- 新版 GCC 检查固定长度的字符串复制。适配保留原字段长度、终止符和原有截断边界，编译警告策略不变。

## 回退及现场检查

源码回退可在独立检出使用 `ea22d340490e19905d319391ef9b3435abeb5dbb`，在新终端中激活原 5.5.2 工具与 Python 环境，用新的输出目录和相同配置重新构建。主线如有后续业务改动，先保留这些改动，再单独回退升级提交。

现场测试前确认设备空闲、有线网络可达、串口可用、分区布局与回退镜像匹配。记录运行槽和下次启动槽，备份将被改写的 APP、WWW 和 OTA 数据，保留原有配置与用户数据。单个 WWW 分区由两个 APP 共用，切换 APP 槽不会自动恢复网页。串口升级包会写入两个 APP 槽，不能用它保留备用槽。

现场复核启动与有线重连、登录、WebSocket 订阅、首页快捷卡片反馈、灯效、SD 文件占用与重新挂载、OTA 双镜像和重启后的实际版本。快捷卡片可能操作计算机或切换灯效，需事先确认允许执行的动作。回退后按备份逐项校验镜像、实际运行版本、网络、业务规则和灯效。全程不格式化用户 SD 卡。
