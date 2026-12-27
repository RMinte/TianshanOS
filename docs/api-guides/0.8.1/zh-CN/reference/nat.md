# 网络转发接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [nat.disable](#natdisable) | 关闭 NAT 网关 | ADMIN |
| [nat.enable](#natenable) | 启用 NAT 网关 | ADMIN |
| [nat.save](#natsave) | 保存 NAT 配置 | ADMIN |
| [nat.status](#natstatus) | 读取网关状态 | READ |

<a id="natdisable"></a>

## nat.disable

关闭 NAT 网关

`/api/v1/nat/disable`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.success`。

### 使用要点

启用依赖 WiFi STA 已连接。运行态切换后使用 nat.save 保存。

<a id="natenable"></a>

## nat.enable

启用 NAT 网关

`/api/v1/nat/enable`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.success`。

### 使用要点

启用依赖 WiFi STA 已连接。运行态切换后使用 nat.save 保存。

<a id="natsave"></a>

## nat.save

保存 NAT 配置

`/api/v1/nat/save`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.success`。

### 使用要点

启用依赖 WiFi STA 已连接。运行态切换后使用 nat.save 保存。

<a id="natstatus"></a>

## nat.status

读取网关状态

`/api/v1/nat/status`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.enabled/state/wifi_connected/eth_up`。

### 使用要点

启用依赖 WiFi STA 已连接。运行态切换后使用 nat.save 保存。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
