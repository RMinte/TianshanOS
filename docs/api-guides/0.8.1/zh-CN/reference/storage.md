# 设备文件接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [storage.delete](#storagedelete) | 删除文件或目录 | ADMIN |
| [storage.info](#storageinfo) | 读取文件信息 | ADMIN |
| [storage.list](#storagelist) | 列出目录 | ADMIN |
| [storage.mkdir](#storagemkdir) | 建立目录 | ADMIN |
| [storage.mount](#storagemount) | 挂载 SD 卡 | ADMIN |
| [storage.read](#storageread) | 读取小文本或 JSON 文件 | ADMIN |
| [storage.rename](#storagerename) | 移动或重命名文件 | ADMIN |
| [storage.sd.inspect](#storagesdinspect) | 查看卡和最近一次准备操作 | ADMIN |
| [storage.sd.prepare](#storagesdprepare) | 补齐目录或格式化 SD 卡 | ADMIN |
| [storage.status](#storagestatus) | 读取存储挂载状态 | 无需登录 |
| [storage.unmount](#storageunmount) | 卸载 SD 卡 | ADMIN |

<a id="storagedelete"></a>

## storage.delete

删除文件或目录

`/api/v1/storage/delete`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

> 此操作可能中断服务或改变已保存的数据。先核对目标和恢复方式。

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `path` | string | 必填 | 设备上的绝对路径。受管配置与敏感文件另受限制。 | 无默认值 |

### 请求示例

```json
{
  "path": "/sdcard/example.txt"
}
```

### 返回与完成条件

`data.deleted` 为删除路径。

### 使用要点

支持/sdcard/、/spiffs/、/www/下允许操作的路径。目录可能递归删除，受管配置与存储根目录仍受保护。

<a id="storageinfo"></a>

## storage.info

读取文件信息

`/api/v1/storage/info`\
**HTTP**　GET / POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `path` | string | 必填 | 设备上的绝对路径。受管配置与敏感文件另受限制。 | 无默认值 |

### 请求示例

```json
{
  "path": "/sdcard/example.txt"
}
```

### 返回与完成条件

`data.path/name/type/size/modified`。修改时间为文件系统时间，单位 Unix 秒。

<a id="storagelist"></a>

## storage.list

列出目录

`/api/v1/storage/list`\
**HTTP**　GET / POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `path` | string | 可选 | 目录绝对路径。 | /sdcard |
| `recursive` | boolean | 可选 | 当前未实现递归。传 true 仍只列当前目录，建议省略。 | false |

### 请求示例

```json
{
  "path": "/sdcard"
}
```

### 返回与完成条件

`data.entries[]` 含 `name/type/size` 等。一次只列一层。网页图片库对应 `/sdcard/images`，省略路径从 `/sdcard` 开始。

<a id="storagemkdir"></a>

## storage.mkdir

建立目录

`/api/v1/storage/mkdir`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `path` | string | 必填 | 设备上的绝对路径。受管配置与敏感文件另受限制。 | 无默认值 |

### 请求示例

```json
{
  "path": "/sdcard/example"
}
```

### 返回与完成条件

`data.created` 为路径。

<a id="storagemount"></a>

## storage.mount

挂载 SD 卡

`/api/v1/storage/mount`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

检查 `status=mounted` 和 `path`。已挂载时直接使用现有路径。

<a id="storageread"></a>

## storage.read

读取小文本或 JSON 文件

`/api/v1/storage/read`\
**HTTP**　GET / POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `path` | string | 必填 | 设备上的绝对路径。受管配置与敏感文件另受限制。 | 无默认值 |

### 请求示例

```json
{
  "path": "/sdcard/example.txt"
}
```

### 返回与完成条件

小文件上限为 8192 字节。`data.type=json` 时 `content` 是解析后的值，`type=text` 时是文本。`size` 以字节计。二进制或较大的文件用 [file/download](../http.md)。

<a id="storagerename"></a>

## storage.rename

移动或重命名文件

`/api/v1/storage/rename`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `from` | string | 必填 | 原绝对路径。 | 无默认值 |
| `to` | string | 必填 | 目标绝对路径。 | 无默认值 |

### 请求示例

```json
{
  "from": "/sdcard/example.txt",
  "to": "/sdcard/renamed.txt"
}
```

### 返回与完成条件

`data.from/to`。

### 使用要点

原路径和目标路径均须位于允许的/sdcard/、/spiffs/或/www/范围，并通过受管路径检查。文件系统与挂载状态仍可能限制移动。

<a id="storagesdinspect"></a>

## storage.sd.inspect

查看卡和最近一次准备操作

`/api/v1/storage/sd/inspect`\
**HTTP**　GET / POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `probe` | boolean | 可选 | 未挂载时探测卡。查询串可用 `probe=1`。 | false |
| `status` | boolean | 可选 | 仅查询操作，优先于 probe。 | false |

### 请求示例

```json
{}
```

### 返回与完成条件

检查 `media_state`、`mounted`、`card_id` 和 `actions.fill/format`。容量和剩余空间以字节计，可能为 null。`status=1` 只读最近一次 `operation`，尚无操作时可能为空。

<a id="storagesdprepare"></a>

## storage.sd.prepare

补齐目录或格式化 SD 卡

`/api/v1/storage/sd/prepare`\
**HTTP**　POST\
**最低权限**　ADMIN · 格式化另需 ROOT 并关闭运维锁定

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `card_id` | string | 必填 | 本次检查取得的 9 字符卡标识。 | — |
| `mode` | string | 必填 | `fill` 补目录。`format` 清空整卡并初始化。 | — |
| `confirm_erase` | boolean | 仅格式化必填 | 格式化必须明确传 true，需要 ROOT 并解除运维锁定。 | — |

### 请求示例

```json
{
  "card_id": "CARD_ID_1",
  "mode": "fill"
}
```

### 返回与完成条件

先替换卡标识。补目录通常直接返回结果。格式化在后台进行。保存 `operation.seq`，用 `GET /api/v1/storage/sd/inspect?status=1` 核对同一张卡、同一序号的 `running` 和 `result`。失败或部分完成时检查 `reason`、`failed_phase` 和 `failed_item`。

<a id="storagestatus"></a>

## storage.status

读取存储挂载状态

`/api/v1/storage/status`\
**HTTP**　GET / POST\
**最低权限**　无需登录

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.sd/spiffs`，分别含 mounted 及存在时的 path。

<a id="storageunmount"></a>

## storage.unmount

卸载 SD 卡

`/api/v1/storage/unmount`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

等待 `data.status=unmounted` 再取卡。如果当前自动化配置来自 SD 卡，先解除运维锁定并使用 root。`sd_prepare_running`、`sd_ota_running`、`sd_font_in_use` 或 `storage_busy` 表示仍在使用，稍后再试。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
