# 引脚维护接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [gpio.info](#gpioinfo) | 读取一个引脚状态 | READ |
| [gpio.list](#gpiolist) | 列出可操作引脚 | READ |
| [gpio.set](#gpioset) | 设置引脚电平 | ADMIN |
| [gpio.toggle](#gpiotoggle) | 翻转引脚电平 | ADMIN |

<a id="gpioinfo"></a>

## gpio.info

读取一个引脚状态

`/api/v1/gpio/info`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `pin` | integer | 与 name 至少一个 | 从 gpio.list 取得的白名单 GPIO 编号。 | 无 |
| `name` | string | 与 pin 至少一个 | 从 gpio.list 取得的引脚名称。 | 无 |

### 请求示例

```json
{
  "name": "AGX_RESET"
}
```

### 返回与完成条件

`data.gpio/name/description/level/default/modified`。

<a id="gpiolist"></a>

## gpio.list

列出可操作引脚

`/api/v1/gpio/list`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.count/pins`。各项 gpio/name/description/level/default/modified。

### 使用要点

高级硬件维护入口。只开放白名单，不是任意引脚控制。

RM-01 的引脚 8 和 48 由 USB 切换功能专用。请使用 `device.usb.set`。

<a id="gpioset"></a>

## gpio.set

设置引脚电平

`/api/v1/gpio/set`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `pin` | integer | 与 name 至少一个 | 从 gpio.list 取得的白名单 GPIO 编号。 | 无 |
| `name` | string | 与 pin 至少一个 | 从 gpio.list 取得的引脚名称。 | 无 |
| `level` | integer | 必填 | 0 或 1。 | 无默认值 |

### 请求示例

```json
{
  "name": "AGX_RESET",
  "level": 0
}
```

### 返回与完成条件

检查返回的引脚和电平。引脚可能直接连接复位或电源信号。调用前确认硬件影响。

<a id="gpiotoggle"></a>

## gpio.toggle

翻转引脚电平

`/api/v1/gpio/toggle`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

> 此操作可能中断服务或改变已保存的数据。先核对目标和恢复方式。

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `pin` | integer | 与 name 至少一个 | 从 gpio.list 取得的白名单 GPIO 编号。 | 无 |
| `name` | string | 与 pin 至少一个 | 从 gpio.list 取得的引脚名称。 | 无 |

### 请求示例

```json
{
  "name": "AGX_RESET"
}
```

### 返回与完成条件

`data.gpio/name/previous/level`。

### 使用要点

重复请求会再次翻转。不要在网络超时后直接重放。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
