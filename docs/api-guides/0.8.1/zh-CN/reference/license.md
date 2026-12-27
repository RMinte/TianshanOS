# 设备身份与授权

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [license.import](#licenseimport) | 导入已核对的授权文件 | ADMIN |
| [license.preview](#licensepreview) | 预览授权文件 | ADMIN |
| [license.status](#licensestatus) | 查看整机激活和功能授权 | ADMIN |

<a id="licenseimport"></a>

## license.import

导入已核对的授权文件

`/api/v1/license/import`\
**HTTP**　POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `file` | string | 必填 | 完整 `.tslic` 文本，按 JSON 字符串编码。 | — |

### 请求示例

```json
{
  "file": "REPLACE_WITH_COMPLETE_TSLIC_TEXT"
}
```

### 返回与完成条件

提交与预览相同的文本。`TS_LIC_OK` 表示成功，`TS_LIC_OK_PENDING_UPGRADE` 表示仍有功能需要升级。再读 `license.status` 确认。

<a id="licensepreview"></a>

## license.preview

预览授权文件

`/api/v1/license/preview`\
**HTTP**　POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `file` | string | 必填 | 完整 `.tslic` 文本，按 JSON 字符串编码。 | — |

### 请求示例

```json
{
  "file": "REPLACE_WITH_COMPLETE_TSLIC_TEXT"
}
```

### 返回与完成条件

只预览。核对 `result`、`payload`、`changes` 和 `current_sn`。遇到不匹配时停止并核对设备和文件。

<a id="licensestatus"></a>

## license.status

查看整机激活和功能授权

`/api/v1/license/status`\
**HTTP**　GET / POST\
**最低权限**　ADMIN

### 参数

无需参数。

### 请求示例

```json
{}
```

### 返回与完成条件

先查 `result`。`identity.status` 区分 `registered` 与 `unregistered`。`features[]` 中的 `state` 为 `active` 或 `pending_os_upgrade`。检查 `min_os_version` 和对应功能 ID。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
