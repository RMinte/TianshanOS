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

## 2026-12-25 离线验证

**已通过独立构建和主机回归，待 RM-01 实机验证。** 本次验证的固件提交为 `e19817f12b45fb3c4a7fa7d737d6def57ed4fdf5`，应用版本为 `0.8.0+e19817f`。对照为 `ea22d340490e19905d319391ef9b3435abeb5dbb` 的本地重建版本 `0.8.0+ea22d34`。两者均包含 PT-18 改动，未叠加独立性能分支或文件页和 SD 专项。以下数据只比较 SDK、配套工具链和必要适配。

### 构建结果

macOS arm64，5.5.2 使用 GCC 14.2.0、Python 3.12.4，5.5.7 使用 GCC 14.4.0、Python 3.12.3、组件管理器 2.5.3、esp-idf-kconfig 2.6.0、esptool 4.14.0。两个 SDK 的工具检查分别通过。5.5.7 的 27 个递归子模块与正式标签一致。

| 项目，单位为字节 | 5.5.2 | 5.5.7 | 变化 |
|---|---:|---:|---:|
| 仓库配置 APP | 2,258,192 | 2,290,704 | +32,512 |
| 仓库配置 APP 槽余量 | 887,536 | 855,024 | −32,512 |
| CI 配置 APP | 2,256,128 | 2,288,384 | +32,256 |
| CI 配置 APP 槽余量 | 889,600 | 857,344 | −32,256 |
| Bootloader | 22,496 | 22,000 | −496 |
| Bootloader 余量 | 10,272 | 10,768 | +496 |
| DRAM 静态数据和 BSS | 45,868 | 47,408 | +1,540 |
| IRAM 代码和向量 | 79,247 | 82,687 | +3,440 |
| 外部 RAM BSS | 87,864 | 88,232 | +368 |
| IDF 报告的 DIRAM 占用 | 108,731 | 113,711 | +4,980 |

APP 余量按 3 MiB 槽减去原始镜像大小计算，另留末尾 4 KiB 后仓库配置还有 850,928 字节。内存按 MAP 的 `.dram0.data`、`.dram0.bss`、`.iram0.text`、`.iram0.vectors` 和 `.ext_ram.bss` 核对。表中内存结果在两套配置下相同，DIRAM 与前面两类片内区域有重叠。运行时的空闲堆、最大连续块、CPU 和有线 HTTP/WS 延迟仍需测量。

按配置分别比较 `config/sdkconfig.json`，每组共有 1,687 项，仅 `IDF_INIT_VERSION` 数值变化。新版新增 21 项、移除 5 项，其中包括握手完成回调和 SD 就绪轮询初始周期 100 μs。两版均关闭 Flash ROM，保留 W5500、SD 4 线、长文件名、认证、TLS 和原 OTA 策略。CI 默认配置在两版均有一处风扇上限为 0 时的 `-Wtype-limits` 提示，仓库配置没有该提示。

| 本轮工件 | SHA-256 |
|---|---|
| 仓库配置 APP 5.5.2 | `dafaacfff4069b45e044c4708ce827efca1ba96ff2f96142653eb2b969c57277` |
| 仓库配置 APP 5.5.7 | `4bf1229da42839899fd96695116fc70ae7439d8947092537a7d1a68df2005ecd` |
| CI 配置 APP 5.5.2 | `29498b56f58a81ca52fe042155b608360001921f85d23b1cfd18586a971c9a4b` |
| CI 配置 APP 5.5.7 | `a93ae6ae2cea22bdf83b965818d7ff02e796670dedc9179eaa2aa27360d92075` |
| 四套 WWW | `29c69bbe9203a09bf5c83758c57cc714150afb7b7cdada3cebd99c7d63d83367` |
| 四套分区表 | `25ba38c3333982c5316cb10750214a88757cb817a20994f9cab68facc4234fd4` |

同一提交的两种配置使用相同版本号。部署前应核对实际 APP 摘要。上述摘要仅标识本次产物，编译时间、路径等也会影响重建结果。四套 WWW、分区表及初始 OTA 数据逐字节相同。WWW 固定 3 MiB，32 个资源，其中 12 个 gzip。8,932 页的 256 字节内容全为 0xff，SPIFFS 元数据和回收开销会影响实际可写容量。

### 测试边界

- 本地通过 15 项 CI 策略、6 项发布、8 项安全配置、5 项串口包、5 项网页压缩和 2 项 OTA 服务测试。实际运行了工作流中的版本校验和公开文件名转换代码，包括拒绝错误 SDK、开启 ROM 或缺少握手回调的样例。未触发远端工作流或发布。
- 使用 CI 指定的 SDK 目录子集运行 `bash tests/runtime/run_all.sh`，以及 WebSocket、风扇、TTI、证书和授权测试。验证 DHCPINFORM 不占用租约、HTTP 连接满载保护、握手后登记客户端、HTTPS 启动失败清理、LED 预设和存储读写。
- 两个 SDK 分别用原版 FatFs 源码和对应生成配置，在 8 MiB 内存盘上测试长文件名、9,217 字节跨扇区写入、同步、改名、失效句柄、无介质和 20 次重新挂载读回。驱动与互斥量由主机模拟。实际 SD 时序、VFS 和文件占用保护须在文件页专项合入后复核。
- 用四套真实 APP 和 WWW 做进程内 OTA 服务检查，核对版本、SHA-256、完整响应、HEAD 和分段 206 响应。验证串口包两个 APP 槽、WWW 地址和受保护分区边界。设备端上传、SD 任务与中止流程使用主机替身，未写物理 Flash。
- Chrome 源码页面 1,102 项通过，零跳过。另有 169 项网页单元测试、5 项离线终端测试、5 项打包网页测试。直接加载生成的 gzip 文件复跑 42 项双语首页卡片及 OTA 用例，覆盖拒绝、成功、连续点击、APP/WWW 重试和重启后版本显示。
- 每个版本在本机 Chrome 各跑 3 组冷暖缓存。模拟 API 固定等待 120 ms。冷缓存点击到忙碌状态下一帧中位数为 29.3 → 29.4 ms，到可见成功提示为 178.2 → 163.0 ms。暖缓存分别为 29.0 → 29.7 ms 和 146.4 → 146.6 ms。网页内容完全相同，这组小样本仅检查交互顺序和反馈。桌面中文、移动端英文卡片截图分别一致，禁用卡片及拖动没有发出动作。

### 上机对照

优先复查首次冷启动后有线 HTTP 能否稳定返回。用同一台 RM-01、同一套仓库配置、相同 WWW 和灯效，保留业务规则、Socket.IO 与可选轮询状态。使用单个 CPU 采集者，每两秒采集 CPU 和内存，去掉 CPU 预热点。将页面切换与静止访问分开，分别记录 HTTP/WS 的成功率、延迟与异常。独立性能分支的内存回收收益不计入此次 SDK 升级。
