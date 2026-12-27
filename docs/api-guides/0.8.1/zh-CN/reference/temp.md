# 温度接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [temp.bind](#tempbind) | 绑定温度变量 | ADMIN |
| [temp.manual](#tempmanual) | 设置手动测试温度 | ADMIN |
| [temp.read](#tempread) | 读取当前温度 | READ |
| [temp.select](#tempselect) | 选择首选温度源 | ADMIN |
| [temp.sources](#tempsources) | 查看所有温度来源 | READ |
| [temp.status](#tempstatus) | 查看温度输入状态 | 无需登录 |

<a id="tempbind"></a>

## temp.bind

绑定温度变量

`/api/v1/temp/bind`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 修改绑定需 ROOT

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `variables` | array | 可选 | 最多 8 个 `{name, weight}`。传 `{"variables":[]}` 解除全部绑定。 | 省略时不修改 |
| `variable` | string / null | 可选 | 单变量兼容形式。传非空变量名进行绑定，传 `{"variable":null}` 解除绑定。 | 省略时不修改 |

### 请求示例

```json
{
  "variables": [
    {
      "name": "compute.temperature",
      "weight": 1
    }
  ]
}
```

### 返回与完成条件

`data.bound_variables` 与绑定状态、有效计数/权重、weighted_temp_c、partial_stale/valid。无权限读取的变量值会裁剪。

### 使用要点

变量必须已存在且可作数值温度。`ADMIN` 可发送 `{}` 查询。修改或解除绑定需要 `ROOT`。每次只传一种形式，两者同时提供时优先处理 `variables` 数组。解除后，确认 `data.bound_variables` 为空数组。

<a id="tempmanual"></a>

## temp.manual

设置手动测试温度

`/api/v1/temp/manual`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `enable` | boolean | 可选 | 开关手动温度模式。 | 省略时不修改 |
| `temperature_c` | number | 可选 | 摄氏度，-50.0–150.0。 | 省略时不修改 |
| `temperature` | number | 可选 | temperature_c 的兼容名称。建议只传一个温度字段。 | 省略时不修改 |
| `temperature_01c` | integer | 可选 | 十分之一摄氏度，-500–1500。无摄氏度字段时使用。 | 省略时不修改 |

### 请求示例

```json
{
  "enable": true,
  "temperature_c": 45
}
```

### 返回与完成条件

`data.manual_mode/current_temp_c/current_temp_01c/active_source`。

### 使用要点

会改变控制用温度输入。测试后显式关闭手动模式并回读。

<a id="tempread"></a>

## temp.read

读取当前温度

`/api/v1/temp/read`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `source` | string | 可选 | default/local 或 sensor_local/agx 或 agx_auto/variable/manual。 | 当前有效来源 |

详细字段见[数据模型](../response-models.md#temperature)。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.temperature_c`、temperature_01c、source、timestamp_ms、valid。变量源可能附 partial_stale 和绑定计数/权重。

变量来源还可返回 `partial_stale`、`bound_valid_count`、`bound_total_count` 和有效、总权重。出现过期来源时标出降级状态。

<a id="tempselect"></a>

## temp.select

选择首选温度源

`/api/v1/temp/select`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `source` | string | 可选 | auto/agx/sensor/variable。 | 省略时只查询 |

### 请求示例

```json
{
  "source": "auto"
}
```

### 返回与完成条件

`data.preferred_source/active_source/temperature_c/valid`。

<a id="tempsources"></a>

## temp.sources

查看所有温度来源

`/api/v1/temp/sources`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

data 当前温度与有效性，以及 providers 数组。每项含 name/type/active/valid/stale/last_value_c/last_value_01c/last_update_ms/age_ms/update_count。

### 使用要点

age_ms=null 表示没有可用更新时间。变量源另报告部分失效及有效计数/权重。

<a id="tempstatus"></a>

## temp.status

查看温度输入状态

`/api/v1/temp/status`\
**HTTP**　GET / POST\
**最低权限**　无需登录

### 参数

无业务参数。

详细字段见[数据模型](../response-models.md#temperature)。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.initialized/manual_mode/active_source/preferred_source/temperature_c/temperature_01c/timestamp_ms/valid`，可能附 bound_variable。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
