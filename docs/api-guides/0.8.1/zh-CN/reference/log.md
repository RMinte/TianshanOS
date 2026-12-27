# 日志接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [log.capture](#logcapture) | 控制系统日志捕获 | ADMIN |
| [log.clear](#logclear) | 清空日志缓冲 | ADMIN |
| [log.list](#loglist) | 查询系统日志 | ADMIN |
| [log.setLevel](#logsetlevel) | 设置日志输出级别 | ADMIN |
| [log.stats](#logstats) | 读取日志缓冲统计 | ADMIN |

<a id="logcapture"></a>

## log.capture

控制系统日志捕获

`/api/v1/log/capture`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `enable` | boolean | 必填 | 是否把系统日志捕获进日志缓冲。 | 无默认值 |

### 请求示例

```json
{
  "enable": true
}
```

### 返回与完成条件

检查 `data.success` 和 `data.captureEnabled`。前者表示设置成功，后者是捕获开关。

<a id="logclear"></a>

## log.clear

清空日志缓冲

`/api/v1/log/clear`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

清空内存日志会移除已有记录。查看 `data.success` 和 `data.message`。

<a id="loglist"></a>

## log.list

查询系统日志

`/api/v1/log/list`\
**HTTP**　GET / POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `offset` | integer | 可选 | 在本次搜索结果内的起始偏移。 | 0 |
| `limit` | integer | 可选 | 最多返回数量 1–200。 | 50 |
| `level` | integer | 可选 | 仅该日志级别 1–5。与范围筛选不要混用。 | 全部 |
| `minLevel` | integer | 可选 | 最小级别。 | ERROR |
| `maxLevel` | integer | 可选 | 最大级别。 | VERBOSE |
| `tag` | string | 可选 | 模块名子串筛选。 | 无 |
| `keyword` | string | 可选 | 消息关键字。 | 无 |

### 请求示例

```json
{
  "limit": 50
}
```

### 返回与完成条件

`data.logs` 数组与 total/offset/returned/bufferCapacity/bufferCount。日志项 timestamp 为启动后毫秒，含 level/levelName/tag/message/task。

### 使用要点

内存缓冲有限。offset 作用在已选出的搜索结果上，不是无限历史分页。

<a id="logsetlevel"></a>

## log.setLevel

设置日志输出级别

`/api/v1/log/setLevel`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `level` | integer / string | 必填 | 0–5 或 error/warn/info/debug/verbose 等日志级别名。 | 无默认值 |
| `tag` | string | 可选 | 指定模块。省略为全局。 | 全局 |

### 请求示例

```json
{
  "level": 3
}
```

### 返回与完成条件

`data.level` 为级别名称。指定模块时另含 tag。

<a id="logstats"></a>

## log.stats

读取日志缓冲统计

`/api/v1/log/stats`\
**HTTP**　GET / POST\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`bufferCount` 与 `bufferCapacity` 表示当前占用和容量。查看 `totalCaptured`、`dropped`、`espLogCaptureEnabled`、`currentLevel` 和 `currentLevelName`。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
