# 监控布局接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [ui.widgets.get](#uiwidgetsget) | 读取监控组件布局 | READ |
| [ui.widgets.set](#uiwidgetsset) | 保存监控组件布局 | ADMIN |

<a id="uiwidgetsget"></a>

## ui.widgets.get

读取监控组件布局

`/api/v1/ui/widgets/get`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.widgets/refresh_interval/source`。布局保存于设备配置。

<a id="uiwidgetsset"></a>

## ui.widgets.set

保存监控组件布局

`/api/v1/ui/widgets/set`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `widgets` | array | 必填 | 组件配置列表，结构见监控组件模型。 | 无默认值 |
| `refresh_interval` | integer | 可选 | 刷新间隔，毫秒。 | 5000 |

详细字段见[数据模型](../configuration-models.md#监控组件)。

### 请求示例

```json
{
  "widgets": [],
  "refresh_interval": 5000
}
```

### 返回与完成条件

`data.nvs_saved`。成功后用 ui.widgets.get 回读布局。

### 使用要点

序列化配置最多 4000 字节。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
