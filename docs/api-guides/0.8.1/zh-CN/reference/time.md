# 时间接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [time.force_sync](#timeforce_sync) | 请求重新同步时间 | ADMIN |
| [time.info](#timeinfo) | 读取时间与同步状态 | 无需登录 |
| [time.set_ntp](#timeset_ntp) | 配置 NTP 服务端 | ADMIN |
| [time.set_timezone](#timeset_timezone) | 设置显示时区 | ADMIN |
| [time.sync](#timesync) | 设置设备时间 | ADMIN |

<a id="timeforce_sync"></a>

## time.force_sync

请求重新同步时间

`/api/v1/time/force_sync`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.syncing/message`。之后通过 time.info 判断同步是否完成。

<a id="timeinfo"></a>

## time.info

读取时间与同步状态

`/api/v1/time/info`\
**HTTP**　GET / POST\
**最低权限**　无需登录

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.timestamp`（Unix 秒）、timestamp_ms、datetime/timezone、source/sync_status/synced/last_sync/sync_count/ntp_server。

<a id="timeset_ntp"></a>

## time.set_ntp

配置 NTP 服务端

`/api/v1/time/set_ntp`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `server` | string | 必填 | NTP 服务端名称或地址。 | 无默认值 |
| `index` | integer | 可选 | 服务端槽位索引。 | 0 |

### 请求示例

```json
{
  "server": "YOUR_NTP_SERVER",
  "index": 0
}
```

### 返回与完成条件

`data.server/index/success`。

<a id="timeset_timezone"></a>

## time.set_timezone

设置显示时区

`/api/v1/time/set_timezone`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `timezone` | string | 必填 | POSIX 时区字符串，例如 CST-8。 | 无默认值 |

### 请求示例

```json
{
  "timezone": "CST-8"
}
```

### 返回与完成条件

`data.timezone/local_time/success`。

<a id="timesync"></a>

## time.sync

设置设备时间

`/api/v1/time/sync`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `timestamp_ms` | integer | 必填 | Unix 毫秒时间戳。 | 无默认值 |

### 请求示例

```json
{
  "timestamp_ms": 1793894400000
}
```

### 返回与完成条件

`data.datetime/synced/source`。

### 使用要点

设置时间会影响证书有效期等判断。调用后读取 time.info 确认。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
