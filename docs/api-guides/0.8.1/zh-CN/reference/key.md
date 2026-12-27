# SSH密钥接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [key.delete](#keydelete) | 检查引用或删除密钥 | ADMIN |
| [key.export](#keyexport) | 读取 SSH 公钥 | READ |
| [key.exportPrivate](#keyexportprivate) | 导出可导出的 SSH 私钥 | ADMIN |
| [key.generate](#keygenerate) | 生成 SSH 密钥 | ADMIN |
| [key.info](#keyinfo) | 查看密钥元信息 | READ |
| [key.list](#keylist) | 列出可见密钥 | READ |

<a id="keydelete"></a>

## key.delete

检查引用或删除密钥

`/api/v1/key/delete`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 本地密钥 ID。 | 无默认值 |
| `preview` | boolean | 可选 | true 只读取关联主机/运行记录，false 执行删除。 | false |

### 请求示例

```json
{
  "id": "example-key",
  "preview": true
}
```

### 返回与完成条件

预览返回 `data.hosts/runs/complete`。删除返回 `data.id/deleted`。

### 使用要点

删除本地密钥不会停止远端进程，也不会自动撤销远端 authorized_keys 中的公钥。可能失去原任务的核验/停止能力。

<a id="keyexport"></a>

## key.export

读取 SSH 公钥

`/api/v1/key/export`\
**HTTP**　GET / POST\
**最低权限**　READ · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 本地密钥 ID。 | 无默认值 |

### 请求示例

```json
{
  "id": "example-key"
}
```

### 返回与完成条件

`data.id/type/public_key/comment`。公钥为 OpenSSH 文本。

### 使用要点

隐藏密钥的读取要求合适角色。

<a id="keyexportprivate"></a>

## key.exportPrivate

导出可导出的 SSH 私钥

`/api/v1/key/exportPrivate`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 本地密钥 ID。 | 无默认值 |

### 请求示例

```json
{
  "id": "example-key"
}
```

### 返回与完成条件

`data.id/type/private_key/comment/warning`。

### 使用要点

必须 ADMIN 且该密钥 exportable=true。默认不可导出。响应按秘密保存，不写入普通日志。

<a id="keygenerate"></a>

## key.generate

生成 SSH 密钥

`/api/v1/key/generate`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 本地密钥 ID。 | 无默认值 |
| `type` | string | 可选 | rsa2048/rsa4096/ec256/ecdsa/ec384。 | rsa2048 |
| `comment` | string | 可选 | 公钥备注，最多 72 字节，约 24 个常用汉字。 | 空 |
| `alias` | string | 可选 | 密钥别名，最多 72 字节，约 24 个常用汉字。 | 空 |
| `hidden` | boolean | 可选 | 是否隐藏。 | false |
| `exportable` | boolean | 可选 | 是否允许以后导出私钥。 | false |
| `request_id` | string | 可选 | 可选请求追踪值，短于 32 字节，只用字母数字和连字符。 | 无 |

### 请求示例

```json
{
  "id": "example-key",
  "type": "ec256",
  "exportable": false
}
```

### 返回与完成条件

`data.generated/id/type`。失败可附 failed_stage/esp_error/cleanup_complete/cleanup_error。

### 使用要点

生成结果以 generated 为准。已有 ID 及生成失败按错误处理，不自动覆盖密钥。

<a id="keyinfo"></a>

## key.info

查看密钥元信息

`/api/v1/key/info`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | string | 必填 | 本地密钥 ID。 | 无默认值 |

### 请求示例

```json
{
  "id": "example-key"
}
```

### 返回与完成条件

`data.id/type/type_desc/comment/alias/created/last_used/has_public_key/exportable/hidden`。

<a id="keylist"></a>

## key.list

列出可见密钥

`/api/v1/key/list`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.keys/count/max_keys`。元信息含 id/type/type_desc/comment/alias/created/last_used/has_pubkey/exportable/hidden。

### 使用要点

低于 ADMIN 权限时只看到允许公开的密钥元信息。列表不包含私钥。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
