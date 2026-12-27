# 控制器服务接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [service.list](#servicelist) | 列出控制器内部服务 | 无需登录 |
| [service.restart](#servicerestart) | 重启控制器内部服务 | ROOT |
| [service.start](#servicestart) | 启动控制器内部服务 | ROOT |
| [service.status](#servicestatus) | 读取一个内部服务状态 | 无需登录 |
| [service.stop](#servicestop) | 停止控制器内部服务 | ROOT |

<a id="servicelist"></a>

## service.list

列出控制器内部服务

`/api/v1/service/list`\
**HTTP**　GET / POST\
**最低权限**　无需登录

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.total/running/services`。各项 name/state/phase/healthy/start_time_ms/start_duration_ms。

<a id="servicerestart"></a>

## service.restart

重启控制器内部服务

`/api/v1/service/restart`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `name` | string | 必填 | 从 service.list 取得的服务名。 | 无默认值 |

### 请求示例

```json
{
  "name": "SERVICE_FROM_LIST"
}
```

### 返回与完成条件

`data.name/status`。

### 使用要点

维护操作可能中断网络、WebUI 或其他依赖。远端业务程序使用 automation.services。

<a id="servicestart"></a>

## service.start

启动控制器内部服务

`/api/v1/service/start`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `name` | string | 必填 | 从 service.list 取得的服务名。 | 无默认值 |

### 请求示例

```json
{
  "name": "SERVICE_FROM_LIST"
}
```

### 返回与完成条件

`data.name/status`。

### 使用要点

维护操作可能中断网络、WebUI 或其他依赖。远端业务程序使用 automation.services。

<a id="servicestatus"></a>

## service.status

读取一个内部服务状态

`/api/v1/service/status`\
**HTTP**　GET / POST\
**最低权限**　无需登录

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `name` | string | 必填 | 从 service.list 取得的服务名。 | 无默认值 |

### 请求示例

```json
{
  "name": "webui"
}
```

### 返回与完成条件

`data.name/state/phase/healthy/start_time_ms/start_duration_ms`。

<a id="servicestop"></a>

## service.stop

停止控制器内部服务

`/api/v1/service/stop`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `name` | string | 必填 | 从 service.list 取得的服务名。 | 无默认值 |

### 请求示例

```json
{
  "name": "SERVICE_FROM_LIST"
}
```

### 返回与完成条件

`data.name/status`。

### 使用要点

维护操作可能中断网络、WebUI 或其他依赖。远端业务程序使用 automation.services。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
