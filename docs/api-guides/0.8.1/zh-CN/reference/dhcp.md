# 地址分配接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [dhcp.clients](#dhcpclients) | 读取 DHCP 租约 | READ |
| [dhcp.start](#dhcpstart) | 启动 DHCP 服务 | ADMIN |
| [dhcp.status](#dhcpstatus) | 读取 DHCP 状态 | READ |
| [dhcp.stop](#dhcpstop) | 停止 DHCP 服务 | ADMIN |

<a id="dhcpclients"></a>

## dhcp.clients

读取 DHCP 租约

`/api/v1/dhcp/clients`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `interface` | string | 可选 | ap/wifi 或 eth/ethernet。 | 查询省略时聚合。启停省略时 ap |

### 请求示例

```json
{
  "interface": "ap"
}
```

### 返回与完成条件

`data.clients/count`，租约含 mac/ip/hostname、lease_start/lease_expire/is_static。

<a id="dhcpstart"></a>

## dhcp.start

启动 DHCP 服务

`/api/v1/dhcp/start`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `interface` | string | 可选 | ap/wifi 或 eth/ethernet。 | 查询省略时聚合。启停省略时 ap |

### 请求示例

```json
{
  "interface": "ap"
}
```

### 返回与完成条件

`data.interface/started`。

<a id="dhcpstatus"></a>

## dhcp.status

读取 DHCP 状态

`/api/v1/dhcp/status`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `interface` | string | 可选 | ap/wifi 或 eth/ethernet。 | 查询省略时聚合。启停省略时 ap |

### 请求示例

```json
{
  "interface": "ap"
}
```

### 返回与完成条件

`data.interfaces` 或单接口，含 state/running、pool、gateway/dns/netmask/lease_min 及统计。另有 interface_present/restore_error/apply_error。eth 另含 want_running/link_up/resume_error。错误码 0 表示该步骤未报告错误。

### 使用要点

want_running 是期望运行状态，不等于 running。接口不存在、链路断开或恢复失败时分别检查新增状态，不能只看是否分配到地址。

<a id="dhcpstop"></a>

## dhcp.stop

停止 DHCP 服务

`/api/v1/dhcp/stop`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `interface` | string | 可选 | ap/wifi 或 eth/ethernet。 | 查询省略时聚合。启停省略时 ap |

### 请求示例

```json
{
  "interface": "ap"
}
```

### 返回与完成条件

`data.interface/stopped`。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
