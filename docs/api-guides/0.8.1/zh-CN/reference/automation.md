# 自动化与受管服务接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [automation.action.stats](#automationactionstats) | 读取动作执行统计 | READ |
| [automation.action.stats.reset](#automationactionstatsreset) | 清零动作统计 | ADMIN |
| [automation.actions.add](#automationactionsadd) | 新建动作模板 | ROOT |
| [automation.actions.delete](#automationactionsdelete) | 预览或删除动作模板 | ROOT |
| [automation.actions.execute](#automationactionsexecute) | 执行一个动作模板 | ADMIN |
| [automation.actions.get](#automationactionsget) | 读取动作模板 | READ |
| [automation.actions.list](#automationactionslist) | 列出动作模板 | READ |
| [automation.actions.update](#automationactionsupdate) | 修改动作模板 | ROOT |
| [automation.config.apply](#automationconfigapply) | 应用已确认的配置切换 | ROOT |
| [automation.config.backup](#automationconfigbackup) | 保存内部应急备份 | ROOT |
| [automation.config.enable](#automationconfigenable) | 启用或暂停当前配置 | ROOT |
| [automation.config.preview](#automationconfigpreview) | 预览配置来源切换或恢复 | ROOT |
| [automation.config.refresh](#automationconfigrefresh) | 重新检查配置存储 | ROOT |
| [automation.config.status](#automationconfigstatus) | 读取配置来源与备份状态 | READ |
| [automation.pause](#automationpause) | 暂停自动化引擎 | ADMIN |
| [automation.proxy.fetch](#automationproxyfetch) | 由设备获取 HTTP 数据 | READ |
| [automation.proxy.socketio_test](#automationproxysocketio_test) | 测试外部 Socket.IO 事件 | ROOT |
| [automation.proxy.websocket_test](#automationproxywebsocket_test) | 测试外部 WebSocket 数据 | ROOT |
| [automation.reload](#automationreload) | 重新加载自动化配置 | ROOT |
| [automation.resume](#automationresume) | 恢复自动化引擎 | ADMIN |
| [automation.rules.add](#automationrulesadd) | 新建自动化规则 | ROOT |
| [automation.rules.delete](#automationrulesdelete) | 预览或删除规则 | ROOT |
| [automation.rules.disable](#automationrulesdisable) | 禁用一条规则 | ADMIN |
| [automation.rules.enable](#automationrulesenable) | 启用一条规则 | ADMIN |
| [automation.rules.get](#automationrulesget) | 读取一条规则 | READ |
| [automation.rules.list](#automationruleslist) | 列出自动化规则 | READ |
| [automation.rules.trigger](#automationrulestrigger) | 手动触发一条规则 | ADMIN |
| [automation.rules.update](#automationrulesupdate) | 修改自动化规则 | ROOT |
| [automation.services.list](#automationserviceslist) | 列出受管远端服务记录 | READ |
| [automation.services.status](#automationservicesstatus) | 核验受管远端服务 | READ |
| [automation.services.stop](#automationservicesstop) | 停止受管远端服务 | ADMIN |
| [automation.sources.add](#automationsourcesadd) | 新建数据源 | ROOT |
| [automation.sources.add_mapping](#automationsourcesadd_mapping) | 添加数据字段映射 | ROOT |
| [automation.sources.delete](#automationsourcesdelete) | 预览或删除数据源 | ROOT |
| [automation.sources.disable](#automationsourcesdisable) | 停用数据源 | ADMIN |
| [automation.sources.enable](#automationsourcesenable) | 启用数据源 | ADMIN |
| [automation.sources.list](#automationsourceslist) | 列出数据源 | READ |
| [automation.sources.remove_mapping](#automationsourcesremove_mapping) | 删除数据字段映射 | ROOT |
| [automation.sources.update](#automationsourcesupdate) | 修改数据源 | ROOT |
| [automation.start](#automationstart) | 启动自动化引擎 | ADMIN |
| [automation.status](#automationstatus) | 读取自动化运行概况 | READ |
| [automation.stop](#automationstop) | 停止自动化引擎 | ADMIN |
| [automation.test.device](#automationtestdevice) | 立即测试设备控制 | ADMIN |
| [automation.test.gpio](#automationtestgpio) | 立即测试引脚动作 | ADMIN |
| [automation.test.led](#automationtestled) | 立即测试 LED 动作 | ADMIN |
| [automation.test.ssh](#automationtestssh) | 立即测试已配置主机命令 | ROOT |
| [automation.variables.delete](#automationvariablesdelete) | 删除保存的用户变量 | ROOT |
| [automation.variables.get](#automationvariablesget) | 读取一个变量 | READ |
| [automation.variables.list](#automationvariableslist) | 列出变量 | READ |
| [automation.variables.set](#automationvariablesset) | 新建或修改用户变量 | ROOT |

<a id="automationactionstats"></a>

## automation.action.stats

读取动作执行统计

`/api/v1/automation/action/stats`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data` 返回当前运行统计。需要长期审计时，请在自己的平台保存操作记录。

<a id="automationactionstatsreset"></a>

## automation.action.stats.reset

清零动作统计

`/api/v1/automation/action/stats/reset`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

code=0 表示重置请求成功。

<a id="automationactionsadd"></a>

## automation.actions.add

新建动作模板

`/api/v1/automation/actions/add`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

下表列出标识和版本字段。请把链接中的配置字段也放入同一层 JSON 对象。

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |

详细字段见[数据模型](../configuration-models.md#动作模板)。

### 请求示例

```json
{
  "id": "example-action",
  "name": "Record a message",
  "enabled": true,
  "type": "log",
  "log": {
    "level": 3,
    "message": "Example action"
  },
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

### 使用要点

新建要求 ID 未存在，修改要求对象已存在。完整请求示例见配置数据模型。

<a id="automationactionsdelete"></a>

## automation.actions.delete

预览或删除动作模板

`/api/v1/automation/actions/delete`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `preview` | boolean | 可选 | true 仅列影响。false 执行删除。 | false |
| `replacement_id` | string | 可选 | 把依赖替换到指定对象 ID。 | 无 |
| `mode` | string | 可选 | cascade 请求级联处理。与 force/replacement 策略择一使用。 | 普通删除 |
| `force` | boolean | 可选 | 强制删除被引用对象。先预览影响。 | false |
| `pause_automation` | boolean | 可选 | 是否先暂停自动化。 | false |

详细字段见[数据模型](../configuration-models.md#动作模板)。

### 请求示例

```json
{
  "id": "example",
  "active_version": "CURRENT_VERSION",
  "preview": true
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。 另附 impact 说明引用影响。

### 使用要点

删除本地定义不会自动停止已运行的远端程序或撤销公钥。

<a id="automationactionsexecute"></a>

## automation.actions.execute

执行一个动作模板

`/api/v1/automation/actions/execute`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |

详细字段见[数据模型](../configuration-models.md#动作模板)。

### 请求示例

```json
{
  "id": "example-action",
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

`data.async/status/duration_ms` 等执行结果。低于 ADMIN 权限时响应会裁剪私有输出。

### 使用要点

会实际执行模板中的硬件或远端操作。异步模板需继续确认其目标结果。

<a id="automationactionsget"></a>

## automation.actions.get

读取动作模板

`/api/v1/automation/actions/get`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |

详细字段见[数据模型](../configuration-models.md#动作模板)。

### 请求示例

```json
{
  "id": "example"
}
```

### 返回与完成条件

`data` 为单个动作模板及 active_version。低于 ADMIN 权限时字段会被裁剪。

<a id="automationactionslist"></a>

## automation.actions.list

列出动作模板

`/api/v1/automation/actions/list`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `offset` | integer | 可选 | 返回偏移，非负。 | 0 |
| `limit` | integer | 可选 | 返回条数。不传不主动截断。 | 全部 |

详细字段见[数据模型](../configuration-models.md#动作模板)。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.templates/count/total/active_version/load_error/paused`。低于 ADMIN 权限时返回受限元信息并带 restricted。

<a id="automationactionsupdate"></a>

## automation.actions.update

修改动作模板

`/api/v1/automation/actions/update`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

下表列出标识和版本字段。请把链接中的配置字段也放入同一层 JSON 对象。

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |

详细字段见[数据模型](../configuration-models.md#动作模板)。

### 请求示例

```json
{
  "id": "example-action",
  "name": "Record a message",
  "enabled": true,
  "type": "log",
  "log": {
    "level": 3,
    "message": "Example action"
  },
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

### 使用要点

新建要求 ID 未存在，修改要求对象已存在。完整请求示例见配置数据模型。

<a id="automationconfigapply"></a>

## automation.config.apply

应用已确认的配置切换

`/api/v1/automation/config/apply`\
**HTTP**　POST\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `operation` | string | 必填 | 与预览相同的操作。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `target_version` | string | 必填 | 预览中目标配置版本。 | 无默认值 |

详细字段见[数据模型](../response-models.md#config-result)。

### 请求示例

```json
{
  "operation": "use_sd",
  "active_version": "CURRENT_VERSION",
  "target_version": "PREVIEW_TARGET_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

### 使用要点

切换或恢复可能替换整套主机、命令、规则、变量和数据源。先预览并保留当前输入。

<a id="automationconfigbackup"></a>

## automation.config.backup

保存内部应急备份

`/api/v1/automation/config/backup`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |

详细字段见[数据模型](../response-models.md#config-result)。

### 请求示例

```json
{
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

<a id="automationconfigenable"></a>

## automation.config.enable

启用或暂停当前配置

`/api/v1/automation/config/enable`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `enabled` | boolean | 必填 | true 启用当前配置，false 暂停。 | 无默认值 |

详细字段见[数据模型](../response-models.md#config-result)。

### 请求示例

```json
{
  "active_version": "CURRENT_VERSION",
  "enabled": false
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

<a id="automationconfigpreview"></a>

## automation.config.preview

预览配置来源切换或恢复

`/api/v1/automation/config/preview`\
**HTTP**　POST\
**最低权限**　ROOT

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `operation` | string | 必填 | use_sd/save_to_sd/restore_internal。 | 无默认值 |

详细字段见[数据模型](../response-models.md#config-result)。

### 请求示例

```json
{
  "operation": "use_sd"
}
```

### 返回与完成条件

`data` 为预览差异、当前与目标版本以及选择条件。正式应用须使用返回版本。

### 使用要点

切换或恢复可能替换整套主机、命令、规则、变量和数据源。先预览并保留当前输入。

<a id="automationconfigrefresh"></a>

## automation.config.refresh

重新检查配置存储

`/api/v1/automation/config/refresh`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT

### 参数

无业务参数。

详细字段见[数据模型](../response-models.md#config-result)。

### 请求示例

```json
{}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

<a id="automationconfigstatus"></a>

## automation.config.status

读取配置来源与备份状态

`/api/v1/automation/config/status`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

详细字段见[数据模型](../response-models.md#config-result)。

### 请求示例

```json
{}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

`maintenance_locked` 表示当前运维锁定状态。`active_version` 是配置版本，不能用系统版本号代替。

<a id="automationpause"></a>

## automation.pause

暂停自动化引擎

`/api/v1/automation/pause`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

成功由 code=0 和 message 表示。之后读取 automation.status 确认运行状态。

### 使用要点

引擎状态、未结束动作或存储状态可能使请求被拒绝。停止请求超时不等于全部动作已结束。

<a id="automationproxyfetch"></a>

## automation.proxy.fetch

由设备获取 HTTP 数据

`/api/v1/automation/proxy/fetch`\
**HTTP**　POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `url` | string | 必填 | 目标 HTTP(S)地址，或受支持的本机 API 地址。 | 无默认值 |
| `method` | string | 可选 | 支持 GET/POST/PUT/DELETE。不提供通用请求 body 参数。 | GET |
| `headers` | object | 可选 | 请求头字符串映射。避免在普通日志保存认证值。 | 无 |
| `timeout` | integer | 可选 | 总请求超时，毫秒。 | 15000 |
| `cert_pem` | string | 可选 | 私有签发方 CA 材料。最多 16384 字节。 | 系统信任 |
| `skip_verify` | boolean | 可选 | 兼容参数，只能 false。true 拒绝。 | false |

### 请求示例

```json
{
  "url": "https://example.com/status",
  "method": "GET"
}
```

### 返回与完成条件

`data.status/content_length/body`。本机 API 结果嵌在 body 内，还需检查其中 code。

### 使用要点

本机 API 转发沿用当前会话及目标接口权限。访问外部 HTTP(S)服务要求 ROOT。请求与响应有超时、大小和网络预算，不是无限制代理。

<a id="automationproxysocketio_test"></a>

## automation.proxy.socketio_test

测试外部 Socket.IO 事件

`/api/v1/automation/proxy/socketio_test`\
**HTTP**　POST\
**最低权限**　ROOT

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `url` | string | 必填 | Socket.IO 服务地址，v4 协议。 | 无默认值 |
| `event` | string | 可选 | 目标事件名。 | 首个事件 |
| `timeout_ms` | integer | 可选 | 连接/事件等待期限，毫秒。 | 10000 |
| `json_path` | string | 可选 | 事件数据提取路径。 | 完整数据 |

### 请求示例

```json
{
  "url": "https://example.com",
  "event": "status"
}
```

### 返回与完成条件

`data.connected/sid/event/data`，可能有 value/path/path_error/error。

### 使用要点

与普通 WebSocket 协议不同。会实际连接远端。

<a id="automationproxywebsocket_test"></a>

## automation.proxy.websocket_test

测试外部 WebSocket 数据

`/api/v1/automation/proxy/websocket_test`\
**HTTP**　POST\
**最低权限**　ROOT

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `uri` | string | 必填 | ws://或 wss://目标。 | 无默认值 |
| `timeout_ms` | integer | 可选 | 连接与数据等待期限，毫秒。 | 10000 |
| `subscribe` | string | 可选 | 连接后发送的订阅文本。 | 不发送 |
| `json_path` | string | 可选 | 响应 JSON 字段提取路径。 | 完整消息 |

### 请求示例

```json
{
  "uri": "wss://example.com/events",
  "timeout_ms": 10000
}
```

### 返回与完成条件

`data.connected/message`，可能有 value/path/path_error/error。

### 使用要点

实际连接并可发送消息。一次测试不是长期数据订阅。

<a id="automationreload"></a>

## automation.reload

重新加载自动化配置

`/api/v1/automation/reload`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

### 使用要点

引擎状态、未结束动作或存储状态可能使请求被拒绝。停止请求超时不等于全部动作已结束。

<a id="automationresume"></a>

## automation.resume

恢复自动化引擎

`/api/v1/automation/resume`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

成功由 code=0 和 message 表示。之后读取 automation.status 确认运行状态。

### 使用要点

引擎状态、未结束动作或存储状态可能使请求被拒绝。停止请求超时不等于全部动作已结束。

<a id="automationrulesadd"></a>

## automation.rules.add

新建自动化规则

`/api/v1/automation/rules/add`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

下表列出标识和版本字段。请把链接中的配置字段也放入同一层 JSON 对象。

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `expected_revision` | integer | 可选 | 原规则修订号。修改时携带最近读取值。 | 新建不需要 |

详细字段见[数据模型](../configuration-models.md#自动化规则)。

### 请求示例

```json
{
  "id": "example-rule",
  "name": "Temperature example",
  "enabled": false,
  "logic": "and",
  "conditions": [
    {
      "variable": "example.temperature",
      "operator": "gt",
      "value": 50
    }
  ],
  "actions": [
    {
      "type": "log",
      "level": 3,
      "message": "Temperature high"
    }
  ],
  "cooldown_ms": 10000,
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

### 使用要点

保存定义与触发执行分开。不要使用受限读取结果覆盖完整规则。

`boot_delay_s` 以秒计，只影响自动触发。分别设置 `enabled`、`manual_trigger`、`allow_manual_trigger` 和 `show_on_dashboard`。详见[触发方式](../automation.md)。

<a id="automationrulesdelete"></a>

## automation.rules.delete

预览或删除规则

`/api/v1/automation/rules/delete`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `preview` | boolean | 可选 | true 仅列影响。false 执行删除。 | false |
| `replacement_id` | string | 可选 | 把依赖替换到指定对象 ID。 | 无 |
| `mode` | string | 可选 | cascade 请求级联处理。与 force/replacement 策略择一使用。 | 普通删除 |
| `force` | boolean | 可选 | 强制删除被引用对象。先预览影响。 | false |
| `pause_automation` | boolean | 可选 | 是否先暂停自动化。 | false |

详细字段见[数据模型](../configuration-models.md#自动化规则)。

### 请求示例

```json
{
  "id": "example-rule",
  "active_version": "CURRENT_VERSION",
  "preview": true
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。 可能附 impact。

<a id="automationrulesdisable"></a>

## automation.rules.disable

禁用一条规则

`/api/v1/automation/rules/disable`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `expected_revision` | integer | 可选 | 当前规则修订号。 | 建议携带 |

详细字段见[数据模型](../configuration-models.md#自动化规则)。

### 请求示例

```json
{
  "id": "example-rule",
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

<a id="automationrulesenable"></a>

## automation.rules.enable

启用一条规则

`/api/v1/automation/rules/enable`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `expected_revision` | integer | 可选 | 当前规则修订号。 | 建议携带 |

详细字段见[数据模型](../configuration-models.md#自动化规则)。

### 请求示例

```json
{
  "id": "example-rule",
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

<a id="automationrulesget"></a>

## automation.rules.get

读取一条规则

`/api/v1/automation/rules/get`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |

详细字段见[数据模型](../configuration-models.md#自动化规则)。

### 请求示例

```json
{
  "id": "example-rule"
}
```

### 返回与完成条件

`data` 为规则定义、当前修订和运行统计。低于 ADMIN 权限时省略完整条件和动作。

<a id="automationruleslist"></a>

## automation.rules.list

列出自动化规则

`/api/v1/automation/rules/list`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

详细字段见[数据模型](../configuration-models.md#自动化规则)。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.rules/count/active_version/loaded/paused/load_error/recovery_required/invalid_items/restart_required`。每条包含 ID、启用/修订及运行统计，低于 ADMIN 权限时为受限视图。

调用前核对 `allow_manual_trigger` 与 `enabled`。`show_on_dashboard` 仅控制展示。查看 `automatic_start` 获取可用的自动启动情况。

<a id="automationrulestrigger"></a>

## automation.rules.trigger

手动触发一条规则

`/api/v1/automation/rules/trigger`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |

### 请求示例

```json
{
  "id": "example-rule",
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

`code=0` 表示触发请求成功，响应可能只有 `message`，后续用 `automation.services.list` 或对应动作的状态接口核实结果。运维锁定下仅能运行已启用且允许手动执行的规则。超时后先查运行记录。[完整示例](../automation.md)。

<a id="automationrulesupdate"></a>

## automation.rules.update

修改自动化规则

`/api/v1/automation/rules/update`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

下表列出标识和版本字段。请把链接中的配置字段也放入同一层 JSON 对象。

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `expected_revision` | integer | 可选 | 原规则修订号。修改时携带最近读取值。 | 新建不需要 |

详细字段见[数据模型](../configuration-models.md#自动化规则)。

### 请求示例

```json
{
  "id": "example-rule",
  "name": "Temperature example",
  "enabled": false,
  "logic": "and",
  "conditions": [
    {
      "variable": "example.temperature",
      "operator": "gt",
      "value": 50
    }
  ],
  "actions": [
    {
      "type": "log",
      "level": 3,
      "message": "Temperature high"
    }
  ],
  "cooldown_ms": 10000,
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

### 使用要点

保存定义与触发执行分开。不要使用受限读取结果覆盖完整规则。

`boot_delay_s` 以秒计，只影响自动触发。分别设置 `enabled`、`manual_trigger`、`allow_manual_trigger` 和 `show_on_dashboard`。详见[触发方式](../automation.md)。

<a id="automationserviceslist"></a>

## automation.services.list

列出受管远端服务记录

`/api/v1/automation/services/list`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.items`。每项 run_id/command_id/rule_id/source/name/state/current/last_known 及 operation 状态等。

### 使用要点

运行记录不证明当前远端进程仍存在。需要 verify 时显式核验。

按 `run_id` 匹配记录，检查 `current`、`state` 和 `can_stop`。收到 `automation.services.changed` 后重新读取。

<a id="automationservicesstatus"></a>

## automation.services.status

核验受管远端服务

`/api/v1/automation/services/status`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `run_id` | string | 必填 | 从启动结果或服务列表取得的运行 ID。 | 无默认值 |
| `verify` | boolean | 可选 | true 发起一次远端核验，需要关闭运维锁定。 | false |

### 请求示例

```json
{
  "run_id": "YOUR_RUN_ID"
}
```

### 返回与完成条件

默认读取已知状态。看 `state`、`source`、`last_known`、`confirmed_ms`、`generation`、`busy` 和 `operation_phase`。`verify=true` 发起远端核验，只返回 `run_id` 和 `operation_id`。保存编号，随后省略 `verify` 再查。遇到 `service_record_not_found` 请刷新列表。

<a id="automationservicesstop"></a>

## automation.services.stop

停止受管远端服务

`/api/v1/automation/services/stop`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `run_id` | string | 必填 | 从启动结果或服务列表取得的运行 ID。 | 无默认值 |

### 请求示例

```json
{
  "run_id": "YOUR_RUN_ID"
}
```

### 返回与完成条件

检查 `run_id` 是否仍对应目标。锁定期间只允许停止当前规则仍可控制的任务，先确认 `can_stop=true`。提交后保存 `data.run_id` 和 `data.operation_id`，用 `automation.services.status` 查询同次操作的进度和最终结果。

<a id="automationsourcesadd"></a>

## automation.sources.add

新建数据源

`/api/v1/automation/sources/add`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

下表列出标识和版本字段。请把链接中的配置字段也放入同一层 JSON 对象。

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |

详细字段见[数据模型](../configuration-models.md#数据源)。

### 请求示例

```json
{
  "id": "example-source",
  "label": "Temperature",
  "type": "rest",
  "enabled": false,
  "poll_interval_ms": 5000,
  "rest_url": "https://example.com/status",
  "rest_method": "GET",
  "auto_discover": false,
  "mappings": [
    {
      "path": "temperature",
      "var": "compute.temperature"
    }
  ],
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

### 使用要点

新建要求 ID 未存在，修改要求对象已存在。完整请求示例见配置数据模型。

<a id="automationsourcesadd_mapping"></a>

## automation.sources.add_mapping

添加数据字段映射

`/api/v1/automation/sources/add_mapping`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `json_path` | string | 必填 | 要提取的字段路径。 | 无默认值 |
| `var_name` | string | 必填 | 目标变量名。 | 无默认值 |
| `transform` | string | 可选 | 可选转换表达式。 | 无 |

详细字段见[数据模型](../configuration-models.md#数据源)。

### 请求示例

```json
{
  "id": "example-source",
  "active_version": "CURRENT_VERSION",
  "json_path": "temperature",
  "var_name": "compute.temperature"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。 另附 source_id/mapping_count/mapping_index。

<a id="automationsourcesdelete"></a>

## automation.sources.delete

预览或删除数据源

`/api/v1/automation/sources/delete`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `preview` | boolean | 可选 | true 仅列影响。false 执行删除。 | false |
| `replacement_id` | string | 可选 | 把依赖替换到指定对象 ID。 | 无 |
| `mode` | string | 可选 | cascade 请求级联处理。与 force/replacement 策略择一使用。 | 普通删除 |
| `force` | boolean | 可选 | 强制删除被引用对象。先预览影响。 | false |
| `pause_automation` | boolean | 可选 | 是否先暂停自动化。 | false |

详细字段见[数据模型](../configuration-models.md#数据源)。

### 请求示例

```json
{
  "id": "example",
  "active_version": "CURRENT_VERSION",
  "preview": true
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。 另附 impact 说明引用影响。

### 使用要点

删除本地定义不会自动停止已运行的远端程序或撤销公钥。

<a id="automationsourcesdisable"></a>

## automation.sources.disable

停用数据源

`/api/v1/automation/sources/disable`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |

详细字段见[数据模型](../configuration-models.md#数据源)。

### 请求示例

```json
{
  "id": "example-source",
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

<a id="automationsourcesenable"></a>

## automation.sources.enable

启用数据源

`/api/v1/automation/sources/enable`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |

详细字段见[数据模型](../configuration-models.md#数据源)。

### 请求示例

```json
{
  "id": "example-source",
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

<a id="automationsourceslist"></a>

## automation.sources.list

列出数据源

`/api/v1/automation/sources/list`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `offset` | integer | 可选 | 返回偏移，非负。 | 0 |
| `limit` | integer | 可选 | 返回条数。不传不主动截断。 | 全部 |

详细字段见[数据模型](../configuration-models.md#数据源)。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.sources/count/total/active_version/load_error/paused`。非 root 返回受限元信息并带 restricted。

<a id="automationsourcesremove_mapping"></a>

## automation.sources.remove_mapping

删除数据字段映射

`/api/v1/automation/sources/remove_mapping`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `index` | integer | 选择方式之一 | 映射索引，非负。 | 无 |
| `json_path` | string | 选择方式之一 | 已有字段路径。 | 无 |
| `var_name` | string | 选择方式之一 | 已有变量名。 | 无 |

详细字段见[数据模型](../configuration-models.md#数据源)。

### 请求示例

```json
{
  "id": "example-source",
  "active_version": "CURRENT_VERSION",
  "index": 0
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。 另附 source_id/mapping_count。

<a id="automationsourcesupdate"></a>

## automation.sources.update

修改数据源

`/api/v1/automation/sources/update`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

下表列出标识和版本字段。请把链接中的配置字段也放入同一层 JSON 对象。

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 对象稳定 ID。查询已有对象后保留原 ID。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |

详细字段见[数据模型](../configuration-models.md#数据源)。

### 请求示例

```json
{
  "id": "example-source",
  "label": "Temperature",
  "type": "rest",
  "enabled": false,
  "poll_interval_ms": 5000,
  "rest_url": "https://example.com/status",
  "rest_method": "GET",
  "auto_discover": false,
  "mappings": [
    {
      "path": "temperature",
      "var": "compute.temperature"
    }
  ],
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。

### 使用要点

新建要求 ID 未存在，修改要求对象已存在。完整请求示例见配置数据模型。

<a id="automationstart"></a>

## automation.start

启动自动化引擎

`/api/v1/automation/start`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

成功由 code=0 和 message 表示。之后读取 automation.status 确认运行状态。

### 使用要点

引擎状态、未结束动作或存储状态可能使请求被拒绝。停止请求超时不等于全部动作已结束。

<a id="automationstatus"></a>

## automation.status

读取自动化运行概况

`/api/v1/automation/status`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data` 为引擎运行状态、计数、配置来源及自动启动信息。字段以当前引擎状态为准。

<a id="automationstop"></a>

## automation.stop

停止自动化引擎

`/api/v1/automation/stop`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

成功由 code=0 和 message 表示。之后读取 automation.status 确认运行状态。

### 使用要点

引擎状态、未结束动作或存储状态可能使请求被拒绝。停止请求超时不等于全部动作已结束。

<a id="automationtestdevice"></a>

## automation.test.device

立即测试设备控制

`/api/v1/automation/test/device`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `device` | string | 必填 | agx 或 lpmu。 | 无默认值 |
| `action` | string | 必填 | 目标设备支持的电源/复位动作。 | 无默认值 |

### 请求示例

```json
{
  "device": "agx",
  "action": "on"
}
```

### 返回与完成条件

code=0 及 message 表示控制调用成功。之后读取 device.status。

### 使用要点

会实际控制目标计算机。

<a id="automationtestgpio"></a>

## automation.test.gpio

立即测试引脚动作

`/api/v1/automation/test/gpio`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `pin` | integer | 必填 | 受支持引脚编号。 | 无默认值 |
| `level` | boolean | 必填 | true 为高电平，false 为低电平。 | 无默认值 |
| `pulse_ms` | integer | 可选 | 脉冲持续时间，毫秒。0 表示不作定时脉冲。 | 0 |

### 请求示例

```json
{
  "pin": 1,
  "level": false,
  "pulse_ms": 0
}
```

### 返回与完成条件

code=0 及 message 表示动作调用成功。之后独立读取目标引脚状态。

### 使用要点

会操作硬件引脚，先核对其功能。

<a id="automationtestled"></a>

## automation.test.led

立即测试 LED 动作

`/api/v1/automation/test/led`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `device` | string | 必填 | 目标灯光设备。 | 无默认值 |
| `index` | integer | 可选 | 灯索引。 | 0 |
| `r` | integer | 可选 | 红色分量 0–255。 | 0 |
| `g` | integer | 可选 | 绿色分量 0–255。 | 0 |
| `b` | integer | 可选 | 蓝色分量 0–255。 | 0 |

### 请求示例

```json
{
  "device": "board",
  "r": 0,
  "g": 64,
  "b": 128
}
```

### 返回与完成条件

`data` 为动作执行结果。

### 使用要点

名称含 test 仍会实际改变设备。

<a id="automationtestssh"></a>

## automation.test.ssh

立即测试已配置主机命令

`/api/v1/automation/test/ssh`\
**HTTP**　POST\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host_id` | string | 必填 | 保存的 SSH 主机配置 ID。 | 无默认值 |
| `command` | string | 必填 | 远端命令。 | 无默认值 |
| `timeout_ms` | integer | 可选 | 毫秒超时。 | 30000 |

### 请求示例

```json
{
  "host_id": "example-host",
  "command": "uname -a",
  "timeout_ms": 30000
}
```

### 返回与完成条件

`data` 为远端执行结果，检查退出码与输出。

### 使用要点

不是纯语法检查，会实际连接并执行。

<a id="automationvariablesdelete"></a>

## automation.variables.delete

删除保存的用户变量

`/api/v1/automation/variables/delete`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `name` | string | 必填 | 用户变量名。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `preview` | boolean | 可选 | 只查看引用影响。 | false |
| `force` | boolean | 可选 | 确认引用影响后请求强制删除。 | false |
| `pause_automation` | boolean | 可选 | 暂停自动化后处理。 | false |

详细字段见[数据模型](../response-models.md#variable)。

### 请求示例

```json
{
  "name": "example.temperature",
  "active_version": "CURRENT_VERSION",
  "preview": true
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。 可能附 impact。

<a id="automationvariablesget"></a>

## automation.variables.get

读取一个变量

`/api/v1/automation/variables/get`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `name` | string | 必填 | 完整变量名。 | 无默认值 |

详细字段见[数据模型](../response-models.md#variable)。

### 请求示例

```json
{
  "name": "compute.temperature"
}
```

### 返回与完成条件

`data.name` 和 `data.value` 是变量名和当前值。要查数据来源和更新时间，请用 `automation.variables.list`。

<a id="automationvariableslist"></a>

## automation.variables.list

列出变量

`/api/v1/automation/variables/list`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `configured_only` | boolean | 可选 | 只列保存的用户变量定义。 | false |
| `offset` | integer | 可选 | 仅用于已保存定义，非负偏移。 | 0 |
| `limit` | integer | 可选 | 仅用于已保存定义，每次最多返回的条数。 | 全部 |
| `prefix` | string | 可选 | 变量名前缀筛选。 | 无 |
| `source_id` | string | 可选 | 按来源 ID 筛选。 | 无 |
| `include_value` | boolean | 可选 | 是否返回变量值。 | true |
| `include_meta` | boolean | 可选 | 是否包含时间、来源、只读等元数据。 | true |

详细字段见[数据模型](../response-models.md#variable)。

### 请求示例

```json
{}
```

### 返回与完成条件

`configured_only=true` 时读取已保存定义，可分页，检查 `variables`、`count`、`total` 与 `active_version`。默认读取运行中的变量，`prefix` 和 `source_id` 可筛选，`include_value` 控制值，`include_meta` 控制更新时间、过期标记和来源。

<a id="automationvariablesset"></a>

## automation.variables.set

新建或修改用户变量

`/api/v1/automation/variables/set`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ROOT · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `name` | string | 必填 | 用户变量名。 | 无默认值 |
| `active_version` | string | 必填 | 最近一次读取配置状态返回的版本。配置变化后重新读取。 | 无默认值 |
| `value` | boolean / number / string / null | 必填 | 要保存的值。不以数组/对象替代数值温度。 | 无默认值 |
| `create_only` | boolean | 可选 | 若已存在只返回现有值，不覆盖。 | false |
| `source_id` | string | 可选 | 来源标识。 | user |
| `value_type` | integer | 可选 | 可选类型标识。一般让实现根据 value 判断。 | 按 value 推导 |

详细字段见[数据模型](../response-models.md#variable)。

### 请求示例

```json
{
  "name": "example.temperature",
  "value": 42.5,
  "active_version": "CURRENT_VERSION"
}
```

### 返回与完成条件

检查 `saved`、`uncertain` 和 `active_version`。用 `loaded`、`enabled` 和 `paused` 判断是否在运行。错误位置见[配置结果](../response-models.md#config-result)。 另含 name/created/value。

### 使用要点

只读或系统来源变量可能拒绝修改。数组/对象值不属于此简化模型。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
