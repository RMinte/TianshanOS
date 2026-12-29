# TianShanOS OTA 服务器

本地开发和验证用的 OTA 服务。固件和网页镜像应来自同一次构建。

## 功能特性

- ✅ **版本信息管理** - 自动从固件中提取版本、编译时间等信息
- ✅ **固件下载** - 支持 firmware 和 www.bin
- ✅ **断点续传** - 支持 HTTP Range 请求
- ✅ **CORS 支持** - 允许浏览器跨域访问
- ✅ **完整性校验** - 返回 SHA256 哈希值
- ✅ **详细日志** - 彩色日志输出，便于调试
- ✅ **自动检测** - 可自动检测本地构建目录中的文件

## 快速开始

### 1. 安装依赖

```bash
cd tools/ota_server
python3 -m pip install -r requirements.txt
```

### 2. 启动服务器

先按[项目构建说明](../../README.md)编译。默认读取仓库的 `build/local/`。该目录不存在时读取 `build/`，不会从两个目录拼接镜像。若两种构建方式都用过，请显式指定本次构建目录。下面的命令在 `tools/ota_server/` 下执行。

```bash
# 使用启动脚本（推荐，优先使用 build/local）
./start.sh

# 或直接运行 Python 脚本
python3 ota_server.py --build-dir ../../build/local

# 指定具体文件
python3 ota_server.py --firmware /path/to/TianShanOS.bin --www /path/to/www.bin

# 自定义端口
python3 ota_server.py --build-dir ../../build/local --port 8080
```

### 3. 配置 TianShanOS 设备

在 WebUI 的"系统升级"页面，设置 OTA 服务器地址：
```
http://<服务器IP>:57807
```

然后点击"检查更新"按钮。

首次升级到仅保留 gzip 静态资源的网页包时，请使用同一构建的固件和 `www.bin`，勾选「同时升级 www」，等待设备重启后再刷新页面。旧固件会先查找未压缩文件，单独刷入新版网页包会导致页面无法打开。分步操作时先升级并启动新固件，再更新网页包。回退旧固件时请一并恢复配套的旧网页包。

`/www.bin` 仍提供完整的 3 MiB SPIFFS 镜像，无需解压。直接检查设备首页或脚本时请使用 `curl --compressed`。仅有 gzip 版本的资源在客户端未声明支持时返回 HTTP 406。

### 4. 验证构建版本

版本由 `version.txt` 和构建时的 Git 提交或源码指纹组成。切换提交后，在仓库根目录用 `idf.py -B build/local reconfigure build` 重新配置并构建，再查看服务器的 `/version`。同一干净提交的版本号不会随编译时间改变。

## API 端点

| 端点 | 方法 | 说明 |
|------|------|------|
| `/` | GET | 服务器信息 |
| `/version` | GET | 固件版本信息（JSON） |
| `/info` | GET | 兼容原开发服务器的固件信息接口 |
| `/firmware` | GET / HEAD | 下载固件，也支持 `/firmware.bin`、`/TianShanOS.bin` 和 `/TianshanOS.bin` |
| `/www.bin` | GET / HEAD | 下载 WebUI 文件（设备网页使用此地址，支持 Range） |
| `/www` | GET / HEAD | 同一 WebUI 下载处理器的兼容地址 |
| `/health` | GET | 健康检查 |
| `/reload` | POST | 重新加载固件信息 |

在 `/version` 或 `/info` 返回的 JSON 中，`version` 是主固件版本，`size` 和 `sha256` 用于核对主固件。仅当 `www_available` 为真时，才有配套的网页镜像可供下载。用 `www_size`、`www_sha256` 核对它。

## 命令行参数

```
用法: ota_server.py [-h] [-p PORT] [-H HOST] [-b BUILD_DIR] 
                     [-f FIRMWARE] [-w WWW] [-d] [-v]

选项:
  -p, --port PORT       监听端口 (默认: 57807)
  -H, --host HOST       监听地址 (默认: 0.0.0.0)
  -b, --build-dir DIR   ESP-IDF 构建目录 (自动检测固件文件)
  -f, --firmware PATH   固件文件路径
  -w, --www PATH        WebUI 文件路径
  -d, --debug           启用调试模式
  -v, --verbose         详细输出
```

## 工作原理

### 浏览器代理模式

TianShanOS 使用**浏览器代理模式**进行 OTA 升级，流程如下：

```
┌─────────┐     1. GET /version     ┌─────────────┐
│ 浏览器  │ ──────────────────────► │ OTA 服务器  │
│         │ ◄────────────────────── │ (本服务器)  │
│         │     版本信息 (JSON)     │             │
│         │                         │             │
│         │     2. GET /firmware    │             │
│         │ ──────────────────────► │             │
│         │ ◄────────────────────── │             │
│         │     固件数据 (binary)   │             │
│         │                         └─────────────┘
│         │
│         │     3. POST /api/v1/ota/firmware
│         │ ──────────────────────► ┌─────────────┐
│         │ ◄────────────────────── │   ESP32     │
│         │     上传结果            │ TianShanOS  │
└─────────┘                         └─────────────┘
```

**优势**：
- ESP32 设备无需联网，只需与浏览器在同一局域网
- 浏览器处理所有外部网络请求
- 支持 HTTPS OTA 服务器（浏览器处理证书）
- 可视化进度显示

## 其他启动方式

### 使用 Gunicorn (Linux/macOS)

```bash
pip3 install gunicorn
gunicorn -w 4 -b 0.0.0.0:57807 "ota_server:OTAServer('../../build/local/TianShanOS.bin', '../../build/local/www.bin').app"
```

### 使用 Docker

```dockerfile
FROM python:3.11-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY ota_server.py .
COPY firmware/ /firmware/

EXPOSE 57807
CMD ["python", "ota_server.py", "--firmware", "/firmware/TianShanOS.bin", "--www", "/firmware/www.bin"]
```

### 使用 systemd 服务

在 Linux 上，用已安装上述依赖的普通用户环境执行 `./ota_service.sh install`。安装脚本从模板生成系统服务，使用该用户、当前仓库位置和 Python 解释器。迁移目录或更换 Python 环境后，请重新安装。

使用 `./ota_service.sh status` 查看状态，使用 `./ota_service.sh uninstall` 卸载。

## 常见问题

### 1. 检查更新失败：CORS 错误

确保服务器配置了 CORS 支持。本服务器已内置 CORS 支持。

### 2. 下载固件失败

检查：
- 固件文件是否存在
- 文件权限是否正确
- 使用 `/health` 端点检查服务器状态

### 3. 版本信息显示为 0.0.0

固件可能不是有效的 ESP-IDF 应用程序，或者 app_desc 结构被损坏。

## 开发

### 离线下载回归

在已安装 requirements.txt 的 Python 环境中，从仓库根目录运行：

```bash
python3 -m unittest discover -s tools/ota_server -p test_ota_server.py
```

测试使用临时文件和 Flask 进程内 test_client，覆盖版本、固件、两个 WebUI 地址、HEAD、Range 和缺失网页包；不监听端口、不向设备上传。

### 测试 API

```bash
# 获取版本信息
curl http://localhost:57807/version

# 健康检查
curl http://localhost:57807/health

# 下载固件（保存到文件）
curl -o firmware.bin http://localhost:57807/firmware

# 下载网页包（旧地址 /www 仍可用）
curl -o www.bin http://localhost:57807/www.bin

# 断点续传测试
curl -H "Range: bytes=0-1023" http://localhost:57807/firmware -o first_1kb.bin
```

### 日志级别

使用 `-d` 或 `-v` 参数启用详细日志。
