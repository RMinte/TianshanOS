# TianshanOS Copilot 指南

## 项目概述

TianshanOS 是 RM-01 的带外管理系统。0.9.x 主线使用 ESP-IDF v6.1.1 和 ESP32-S3。板级配置见 `boards/rm01_esp32s3/`。0.8.x 维护工作在 `release/0.8` 上按该分支的说明进行。

## 核心架构

```
CLI/WebUI → Core API (ts_api) → 服务管理(8阶段) → 事件总线 → HAL → 平台适配层
```

**关键约束**：
- 所有组件通过事件总线（`ts_event`）解耦，**禁止**直接调用其他组件内部函数
- 调整 GPIO 时一起核对 `boards/rm01_esp32s3/pins.json`、引脚管理器和实际驱动
- 命名规范：组件前缀 `ts_`，宏/枚举前缀 `TS_`

## 事件系统

通过 `ts_event_post` 发布事件。订阅时调用 `ts_event_register` 并保存返回的句柄，在对应生命周期结束时取消订阅。接口定义见 `components/ts_core/ts_event/include/ts_event.h`。

## Core API

端点定义见 `components/ts_api/include/ts_api.h`。外部访问级别由 `external_access` 指定，允许的方法由 `allowed_methods` 指定。例如，`components/ts_api/src/ts_api_led.c` 将 `led.brightness` 注册为管理员可用的写操作。修改端点时核对调用方和权限测试。

## 服务系统（main/ts_services.c）

服务是系统基本单元，必须实现 4 个回调：

```c
static esp_err_t xxx_service_init(ts_service_handle_t h, void *d);   // 初始化资源
static esp_err_t xxx_service_start(ts_service_handle_t h, void *d);  // 启动服务
static esp_err_t xxx_service_stop(ts_service_handle_t h, void *d);   // 停止服务
static bool xxx_service_health(ts_service_handle_t h, void *d);      // 健康检查
```

**启动阶段**（按顺序）：`PLATFORM → CORE → HAL → DRIVER → NETWORK → SECURITY → SERVICE → UI`

新服务在 `main/ts_services.c` 注册，使用 `ts_service_config_t` 指定 `.phase` 和 `.depends_on`。

## 板级配置

在 `boards/rm01_esp32s3/` 查看引脚、设备与服务配置。修改 JSON 后，按 `docs/BOARD_CONFIGURATION.md` 核对实际构建使用的定义。

## CLI 命令实现（argtable3 风格）

命令使用**参数风格**（非子命令），示例：

```bash
fan --status --id 0 --json   # ✓ 正确
led --effect --device matrix --name fire --speed 50
```

**新增命令步骤**：
1. 创建 `components/ts_console/commands/ts_cmd_xxx.c`
2. 使用 `argtable3` 定义参数结构（参考 `ts_cmd_led.c` 的 `s_led_args`）
3. 在 `ts_cmd_register.c` 调用 `ts_cmd_xxx_register()`
4. 在 `include/ts_cmd_all.h` 添加函数声明

## 版本与构建

- `version.txt` 保存发布版本。`tools/gen_version.py` 在 CMake 配置时附加构建标识。干净检出使用 Git 提交号，有本地改动时还会加入源码指纹。
- 在仓库根目录启用 ESP-IDF v6.1.1，使用仓库的 RM-01 `sdkconfig`。跳过 `set-target`，避免重置现有配置。

```bash
idf.py -B build/local -D IDF_TARGET=esp32s3 build
python3 tools/ci/check_web_artifacts.py --build-dir build/local
```

- 需要更新构建标识时，可在同一目录运行 `idf.py -B build/local reconfigure build`。工具脚本 `./tools/build.sh --fresh` 使用独立的默认目录 `build/`。
- 固件和 WebUI 镜像必须来自同一次构建。`build/` 仅用于本地产物。发布文件由 GitHub Actions 生成，见 `.github/workflows/build.yml`。
- 本地开发服务器见 `tools/ota_server/README.md`。使用 `./tools/ota_server/start.sh build/local` 指定本次构建。

## 代码约定

```c
static const char *TAG = "模块名";  // 每个 .c 文件必须定义

// 错误处理 - 返回 esp_err_t，使用 esp_err_to_name() 打印
if (ret != ESP_OK) {
    ESP_LOGE(TAG, "Failed: %s", esp_err_to_name(ret));
    return ret;
}
```

- 头文件：Doxygen 注释（`@brief`, `@param`, `@return`），**英文**
- 源文件：中文注释用于架构说明

## 内存分配规范（PSRAM 优先）

ESP32-S3 配备 8MB PSRAM，**所有 ≥128 字节的动态分配应优先使用 PSRAM**，以减少 DRAM 碎片。

### 强制规则

```c
// ❌ 禁止：大型静态数组直接占用 DRAM
static char large_buffer[8192];
static uint8_t frame_buffer[32 * 8 * 3];

// ✅ 正确：动态分配到 PSRAM
static char *large_buffer = NULL;
void init(void) {
    large_buffer = heap_caps_malloc(8192, MALLOC_CAP_SPIRAM);
}

// ✅ 正确：带 fallback 的安全分配
void *buf = heap_caps_malloc(size, MALLOC_CAP_SPIRAM);
if (!buf) {
    buf = malloc(size);  // Fallback to DRAM
    ESP_LOGW(TAG, "PSRAM unavailable, using DRAM");
}

// ❌ 禁止：循环中栈分配大型结构体（会导致栈溢出）
for (int i = 0; i < count; i++) {
    ts_action_template_t temp;  // ~1KB 结构体在栈上！
}

// ✅ 正确：循环外堆分配，循环内复用
ts_action_template_t *temp = heap_caps_malloc(sizeof(*temp), MALLOC_CAP_SPIRAM);
for (int i = 0; i < count; i++) {
    memset(temp, 0, sizeof(*temp));
    // 使用 temp...
}
free(temp);
```

### 分配策略

| 大小 | 分配方式 | 说明 |
|------|---------|------|
| < 128 字节 | `malloc()` | 小分配用 DRAM（速度快） |
| ≥ 128 字节 | `heap_caps_malloc(MALLOC_CAP_SPIRAM)` | 中大分配用 PSRAM |
| 循环中的大型结构体 | **必须堆分配** | 避免栈溢出 |
| DMA 缓冲区 | `heap_caps_malloc(MALLOC_CAP_DMA)` | DMA 必须用 DRAM |
| 任务栈 | 默认 DRAM，大栈可用 PSRAM | 使用 `xTaskCreateWithCaps()` |

### 内存配置

核对 `sdkconfig` 与 `sdkconfig.defaults` 中的 `CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL` 和 `CONFIG_SPIRAM_MALLOC_RESERVE_INTERNAL`。修改内存分配后检查片内 RAM、PSRAM 和 DMA 缓冲区的实际占用。

### 检查清单（Code Review）

新增代码时检查：
- [ ] 无 `static char xxx[>128]` 大型静态数组
- [ ] 无 `malloc(>1024)` 直接调用（应使用 `heap_caps_malloc`）
- [ ] 帧缓冲区、日志缓冲区、网络缓冲区使用 PSRAM
- [ ] DMA 缓冲区显式使用 `MALLOC_CAP_DMA`

## 组件结构模板

```
components/ts_xxx/
├── CMakeLists.txt           # REQUIRES/PRIV_REQUIRES 声明依赖
├── Kconfig                  # CONFIG_TS_XXX_* 配置选项
├── include/ts_xxx.h         # 公开 API
└── src/ts_xxx.c             # 实现
```

CMakeLists.txt 示例（参考 `ts_led/CMakeLists.txt`）：
```cmake
idf_component_register(
    SRCS "src/ts_xxx.c"
    INCLUDE_DIRS "include"
    REQUIRES ts_core ts_hal           # 公开依赖（头文件暴露）
    PRIV_REQUIRES ts_storage ts_event # 私有依赖（仅实现使用）
)
```

## 关键文件索引

| 用途 | 路径 |
|------|------|
| 服务注册入口 | `main/ts_services.c` |
| 事件系统 API | `components/ts_core/ts_event/include/ts_event.h` |
| 服务管理 API | `components/ts_core/ts_service/include/ts_service.h` |
| 统一 API 层 | `components/ts_api/include/ts_api.h` |
| CLI 命令实现 | `components/ts_console/commands/ts_cmd_*.c` |
| 命令注册汇总 | `components/ts_console/commands/ts_cmd_register.c` |
| 板级引脚配置 | `boards/rm01_esp32s3/pins.json` |
| 安全/SSH 模块 | `components/ts_security/include/ts_ssh_client.h` |
| 设备驱动框架 | `components/ts_drivers/` |
| 分区表 | `partitions.csv`（双 OTA 槽、存储、网页资源及自动化配置）|
| 版本号文件 | `version.txt` |
| 版本生成脚本 | `tools/gen_version.py` |
| 构建脚本 | `tools/build.sh` |
| OTA 服务器 | `tools/ota_server/ota_server.py` |
| OTA 服务管理 | `tools/ota_server/ota_service.sh` |

## 开发与验证入口

- 系统架构和硬件配置见 `docs/ARCHITECTURE_DESIGN.md`、`docs/BOARD_CONFIGURATION.md`。
- 设备驱动、访问控制和 WebUI 以 `components/` 下当前实现为准。修改接口后同步检查 API、命令行和浏览器调用方。
- 运行时回归见 `tests/runtime/README.md`，网页回归见 `tests/prompts/README.md`，视觉验收见 `docs/ci/visual-gate.md`。
- 命令行入口见 `docs/COMMAND_REFERENCE.md`，参数以目标固件的 help 为准。
