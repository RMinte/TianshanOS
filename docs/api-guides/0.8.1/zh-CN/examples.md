# 运行示例程序

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

示例包含 [rm01.py](../examples/rm01.py) 与 [subscribe.js](../examples/subscribe.js)，使用 Python 3.9+ 标准库即可运行，无需额外依赖。进入示例目录并设置设备地址后即可体验：

```sh
export TS_BASE='http://10.10.99.97'
python3 rm01.py status "$TS_BASE"
```

## 1. 读取单台设备状态

输入当前 `admin` 密码后，脚本会读取版本、温度与风扇状态并自动登出（温度为 `null` 时查看 `temp.status`）。启用 HTTPS 且使用私有证书时，可通过 `--ca` 指定已核实的 PEM 证书文件：

```sh
python3 rm01.py --ca device-ca.pem status https://controller.example.com
```

## 2. 批量巡检多台设备版本

```sh
python3 rm01.py fleet "$TS_BASE" http://192.0.2.10
```

逐台查询公开的 `system.info` 并输出地址、版本与运行毫秒数；单台失败不影响其余设备巡检，全部完成后以非零退出码提示存在失败项。

## 3. 浏览器实时订阅风扇数据

在与设备管理入口同源的网页中加载 [subscribe.js](../examples/subscribe.js)，并运行如下代码（`location.origin` 会自动匹配 WS 或 WSS；默认固件校验浏览器 `Origin`，直接打开本地 HTML 或跨站访问会被拒绝）：

```js
const stopWatching = watchRM01(location.origin, event => {
  if (event.type === "data") console.table(event.data.fans)
  else console.log(event.type)
})
```

离开页面前调用 `stopWatching()`。断线后客户端会在 1–30 秒间指数退避重连；若传入第三个参数（异步返回有效令牌的函数），则切换为订阅服务变化事件，收到 `refresh_services` 时重读 `automation.services.list`，收到 `login_required` 时重新登录并重启监听。

## 4. 查看规则并跟踪执行

```sh
python3 rm01.py rule "$TS_BASE" example-rule
```

默认仅读取配置版本与现有运行记录；确认规则步骤后，若需实际触发，在命令末尾追加 `--trigger CURRENT_VERSION`（替换为刚查到的版本号），触发后再去掉该参数查看运行记录（详见[启动模型与确认就绪](automation.md)）。

## 5. 上传文件并校验字节

> **注意**：本示例会在 SD 卡的 `/sdcard/examples/` 下写入测试文件并保留供核对，请选择小体积非敏感文件。

```sh
python3 rm01.py upload "$TS_BASE" example.png
```

## 6. 升级前本地预检

填入官方发布页的两份 SHA-256 校验值后运行脚本，它仅读取设备分区与锁定状态，并在本地核对镜像大小与哈希，**不会上传镜像或重启设备**。预检通过后仍按[升级流程](transfers.md)执行升级。

```sh
python3 rm01.py check "$TS_BASE" TianshanOS.bin www.bin \
  PUBLISHER_APP_SHA256 PUBLISHER_WWW_SHA256
```

进入生产部署前，请参阅[生产运维实践](operations.md)。
