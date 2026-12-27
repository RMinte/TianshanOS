# 网络接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [network.eth.status](#networkethstatus) | 读取以太网状态 | 无需登录 |
| [network.hostname](#networkhostname) | 查询或修改设备主机名 | ADMIN |
| [network.status](#networkstatus) | 读取网络总览 | 无需登录 |
| [network.wifi.ap.config](#networkwifiapconfig) | 配置设备无线热点 | ADMIN |
| [network.wifi.ap.stations](#networkwifiapstations) | 读取热点关联终端 | READ |
| [network.wifi.connect](#networkwificonnect) | 连接无线网络 | ADMIN |
| [network.wifi.disconnect](#networkwifidisconnect) | 断开无线接入 | ADMIN |
| [network.wifi.mode](#networkwifimode) | 查询或切换 WiFi 模式 | ADMIN |
| [network.wifi.scan](#networkwifiscan) | 扫描附近无线网络 | ADMIN |

<a id="networkethstatus"></a>

## network.eth.status

读取以太网状态

`/api/v1/network/eth/status`\
**HTTP**　GET / POST\
**最低权限**　无需登录

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.status/link_up`、config_error/config_error_name/interface_present，与有效时的 ip/netmask/gateway/dns1/dns2 及 stats 收发统计。

<a id="networkhostname"></a>

## network.hostname

查询或修改设备主机名

`/api/v1/network/hostname`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `hostname` | string | 可选 | 要设置的新主机名。 | 省略时只查询 |

### 请求示例

```json
{}
```

### 返回与完成条件

`data.hostname`。

### 使用要点

修改可能影响后续访问地址及证书名称匹配。已有客户端应核对实际地址。

<a id="networkstatus"></a>

## network.status

读取网络总览

`/api/v1/network/status`\
**HTTP**　GET / POST\
**最低权限**　无需登录

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.hostname/wifi_mode`、ethernet、wifi_sta、wifi_ap。ethernet 另含 config_error/config_error_name/interface_present。IP、网关等字段依连接状态存在。

<a id="networkwifiapconfig"></a>

## network.wifi.ap.config

配置设备无线热点

`/api/v1/network/wifi/ap/config`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `ssid` | string | 必填 | 热点名称。 | 无默认值 |
| `password` | string | 可选 | 热点密码。省略或空串会配置开放热点。 | 空字符串 |
| `channel` | integer | 可选 | 热点信道。 | 当前实现初值 |
| `hidden` | boolean | 可选 | 是否隐藏 SSID。 | false |

### 请求示例

```json
{
  "ssid": "TianshanOS",
  "password": "REPLACE_WITH_STRONG_PASSWORD",
  "channel": 6,
  "hidden": false
}
```

### 返回与完成条件

`data.ssid/auth/channel/hidden/configured`。

### 使用要点

改变热点可能影响当前连接。

<a id="networkwifiapstations"></a>

## network.wifi.ap.stations

读取热点关联终端

`/api/v1/network/wifi/ap/stations`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.count/stations`。返回已关联终端及可用信号信息。

<a id="networkwificonnect"></a>

## network.wifi.connect

连接无线网络

`/api/v1/network/wifi/connect`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `ssid` | string | 必填 | 目标网络 SSID。 | 无默认值 |
| `password` | string | 可选 | 网络密码。 | 空字符串 |

### 请求示例

```json
{
  "ssid": "YOUR_SSID",
  "password": "YOUR_WIFI_PASSWORD"
}
```

### 返回与完成条件

`data.ssid/connecting`。继续查询 WiFi 状态确认地址已经获得。

### 使用要点

可能改变当前网络连接。准备好新的访问方式。

<a id="networkwifidisconnect"></a>

## network.wifi.disconnect

断开无线接入

`/api/v1/network/wifi/disconnect`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.disconnected`。管理连接可能随之中断。

<a id="networkwifimode"></a>

## network.wifi.mode

查询或切换 WiFi 模式

`/api/v1/network/wifi/mode`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `mode` | string | 可选 | off/sta/ap/apsta。 | 省略时只查询 |

### 请求示例

```json
{
  "mode": "apsta"
}
```

### 返回与完成条件

`data.mode`。

### 使用要点

sta 为接入现有无线网络，ap 为设备提供热点。切换可能断开当前管理连接。

<a id="networkwifiscan"></a>

## network.wifi.scan

扫描附近无线网络

`/api/v1/network/wifi/scan`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.count/networks`。每项含 ssid/rssi/channel/auth，wifi.scan 另含 bssid。rssi 单位 dBm。

### 使用要点

会实际启动扫描。两个入口认证要求相同，返回的 auth 文本与字段有所区别。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
