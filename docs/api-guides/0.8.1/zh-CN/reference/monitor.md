# 算力监控接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [monitor.config](#monitorconfig) | 读取算力监控配置 | READ |
| [monitor.data](#monitordata) | 读取算力主机最新遥测 | READ |
| [monitor.set_server](#monitorset_server) | 配置算力监控地址 | ADMIN |
| [monitor.start](#monitorstart) | 启动算力监控 | ADMIN |
| [monitor.status](#monitorstatus) | 读取算力监控连接状态 | READ |
| [monitor.stop](#monitorstop) | 停止算力监控 | ADMIN |

<a id="monitorconfig"></a>

## monitor.config

读取算力监控配置

`/api/v1/monitor/config`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.server/port/reconnect_ms/heartbeat_timeout_ms/startup_delay_ms/auto_start/update_temp_source`。

<a id="monitordata"></a>

## monitor.data

读取算力主机最新遥测

`/api/v1/monitor/data`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.timestamp`。cpu 含 cores/data（id/usage/freq），memory 含 ram/swap 的 used/total（MB），temperature 含 cpu/soc0/soc1/soc2/tj（°C），power 含 gpu_soc/cpu_cv/sys_5v 的 current/average（mW），gpu 含 gr3d_freq_pct。

### 使用要点

没有有效算力数据会返回业务失败。这是算力主机指标。

<a id="monitorset_server"></a>

## monitor.set_server

配置算力监控地址

`/api/v1/monitor/set_server`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `server` | string | 必填 | 监控服务地址。 | 无默认值 |
| `port` | integer | 可选 | 服务端口 1–65535。省略按驱动默认处理。 | 0 表示采用默认处理 |

### 请求示例

```json
{
  "server": "192.0.2.20",
  "port": 58090
}
```

### 返回与完成条件

`data.server/port/saved`。

<a id="monitorstart"></a>

## monitor.start

启动算力监控

`/api/v1/monitor/start`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

刚启动时检查 `data.started`。已运行时也会成功，可能没有 `data`。再读 `monitor.status`，有新数据后读取 `monitor.data`。

<a id="monitorstatus"></a>

## monitor.status

读取算力监控连接状态

`/api/v1/monitor/status`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.initialized/running/connection/reconnects/messages/errors/reliability/connected_time_ms`。失败时可能有 last_error。

<a id="monitorstop"></a>

## monitor.stop

停止算力监控

`/api/v1/monitor/stop`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

检查 `data.stopped`。原本就未运行时可能只返回 `code=0`。再查 `monitor.status`。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
