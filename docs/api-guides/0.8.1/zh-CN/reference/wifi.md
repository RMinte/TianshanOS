# WiFi管理接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [wifi.connect](#wificonnect) | 连接无线网络 | ADMIN |
| [wifi.disconnect](#wifidisconnect) | 断开无线接入 | ADMIN |
| [wifi.scan](#wifiscan) | 扫描附近无线网络 | ADMIN |
| [wifi.status](#wifistatus) | 读取 WiFi 管理状态 | 无需登录 |

<a id="wificonnect"></a>

## wifi.connect

连接无线网络

`/api/v1/wifi/connect`\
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

<a id="wifidisconnect"></a>

## wifi.disconnect

断开无线接入

`/api/v1/wifi/disconnect`\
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

<a id="wifiscan"></a>

## wifi.scan

扫描附近无线网络

`/api/v1/wifi/scan`\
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

<a id="wifistatus"></a>

## wifi.status

读取 WiFi 管理状态

`/api/v1/wifi/status`\
**HTTP**　GET / POST\
**最低权限**　无需登录

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.ap` 与 `data.sta` 含 state/has_ip。获得地址时附 ip，STA 还可能含 gateway/rssi。与 network.status 的结构不同。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
