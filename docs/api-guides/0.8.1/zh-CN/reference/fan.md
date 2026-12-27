# 风扇接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [fan.config](#fanconfig) | 读取风扇配置 | READ |
| [fan.curve](#fancurve) | 设置温度调速曲线 | ADMIN |
| [fan.enable](#fanenable) | 启用或停用风扇 | ADMIN |
| [fan.import_config](#fanimport_config) | 导入一套完整调速曲线 | ADMIN |
| [fan.limits](#fanlimits) | 设置风扇输出上下限 | ADMIN |
| [fan.mode](#fanmode) | 切换风扇控制模式 | ADMIN |
| [fan.save](#fansave) | 保存风扇配置 | ADMIN |
| [fan.set](#fanset) | 设置手动输出 | ADMIN |
| [fan.status](#fanstatus) | 读取风扇状态 | 无需登录 |
| [fan.target_lease.release](#fantarget_leaserelease) | 交还风扇控制权 | ADMIN |
| [fan.target_lease.set](#fantarget_leaseset) | 申请或续期外部风扇控制 | ADMIN |
| [fan.target_lease.status](#fantarget_leasestatus) | 检查外部温控的控制权 | READ |
| [fan.tti_horizon.set](#fantti_horizonset) | 提交 TTI 预测曲线供网页显示 | ADMIN |

<a id="fanconfig"></a>

## fan.config

读取风扇配置

`/api/v1/fan/config`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 目标风扇编号。从 `fan.status` 列表中取得。 | — |

### 请求示例

```json
{
  "id": 0
}
```

### 返回与完成条件

返回指定风扇的 `id`、`mode`、`min_duty`、`max_duty`、`invert_pwm`、`hysteresis`、`min_interval` 和 `curve`。曲线点含 `temp`（°C）和 `duty`（%）。

<a id="fancurve"></a>

## fan.curve

设置温度调速曲线

`/api/v1/fan/curve`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 风扇编号，必须处于设备支持范围。 | 无默认值 |
| `curve` | array | 必填 | 最多 10 个{temp:摄氏度,duty:百分比}点。温度递增，输出 0–100。 | 无默认值 |
| `hysteresis` | number | 可选 | 温度回差 0–20°C。 | 当前值 |
| `min_interval` | integer | 可选 | 调速最小间隔 100–60000 毫秒整数。 | 当前值 |

### 请求示例

```json
{
  "id": 0,
  "curve": [
    {
      "temp": 30,
      "duty": 30
    },
    {
      "temp": 60,
      "duty": 80
    }
  ],
  "hysteresis": 3,
  "min_interval": 2000
}
```

### 返回与完成条件

`data.id/points/applied/persisted`。

### 使用要点

曲线与模式分开。设置后读取配置，并按需要切换 curve 模式。

<a id="fanenable"></a>

## fan.enable

启用或停用风扇

`/api/v1/fan/enable`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 风扇编号，必须处于设备支持范围。 | 无默认值 |
| `enable` | boolean | 必填 | true 启用。false 停用。 | 无默认值 |

### 请求示例

```json
{
  "id": 0,
  "enable": true
}
```

### 返回与完成条件

`data.id/enabled`。

### 使用要点

停用可能降低散热能力。独立检查温度和保护状态。

<a id="fanimport_config"></a>

## fan.import_config

导入一套完整调速曲线

`/api/v1/fan/import_config`\
**HTTP**　POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 从 `fan.status` 取得风扇编号。 | — |
| `curve` | array | 必填 | 按温度递增的 2–10 个点。含 `temp`（°C）和整数 `duty`（0–100%）。 | — |
| `min_duty` | integer | 必填 | 最低输出，0–100%。 | — |
| `max_duty` | integer | 必填 | 最高输出，从下限到 100%。 | — |
| `hysteresis` | number | 必填 | 回差，0–20 °C。 | — |
| `min_interval` | integer | 必填 | 两次调速的最短间隔，100–60000 毫秒。 | — |

### 请求示例

```json
{
  "id": 0,
  "curve": [
    {
      "temp": 30,
      "duty": 35
    },
    {
      "temp": 65,
      "duty": 90
    }
  ],
  "min_duty": 30,
  "max_duty": 100,
  "hysteresis": 2,
  "min_interval": 2000
}
```

### 返回与完成条件

切换到 `curve` 模式。检查 `applied`（本次应用）与 `persisted`（已保存），再用 `fan.config` 核对曲线。目标设备保留自己的绑定和硬件参数。

<a id="fanlimits"></a>

## fan.limits

设置风扇输出上下限

`/api/v1/fan/limits`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 风扇编号，必须处于设备支持范围。 | 无默认值 |
| `min_duty` | integer | 可选 | 下限 0–100%，不得大于上限。 | 当前值 |
| `max_duty` | integer | 可选 | 上限 0–100%。 | 当前值 |
| `hysteresis` | number | 可选 | 回差，0–20 °C。 | 当前值 |
| `min_interval` | integer | 可选 | 两次调速的最短间隔，100–60000 毫秒。 | 当前值 |

### 请求示例

```json
{
  "id": 0,
  "min_duty": 20,
  "max_duty": 100
}
```

### 返回与完成条件

检查 `id`、`min_duty`、`max_duty`、`hysteresis`（°C）与 `min_interval`（毫秒）。`applied` 和 `persisted` 分别确认运行和保存。

<a id="fanmode"></a>

## fan.mode

切换风扇控制模式

`/api/v1/fan/mode`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 风扇编号，必须处于设备支持范围。 | 无默认值 |
| `mode` | string | 必填 | off/manual/auto/curve。 | 无默认值 |
| `tti_enabled` | boolean | 可选 | 只在 `auto` 生效。true 启用已授权的 TTI，false 使用智能温控。 | false |

### 请求示例

```json
{
  "id": 0,
  "mode": "auto",
  "tti_enabled": false
}
```

### 返回与完成条件

`data.id/mode/applied/persisted`。保存不成功时按返回区分运行态和保存结果。

用 `fan.status` 区分 `tti_enabled` 与 `tti_state=active`。详见[温控](../cooling.md)。

<a id="fansave"></a>

## fan.save

保存风扇配置

`/api/v1/fan/save`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 可选 | 风扇编号。 | 全部风扇 |

### 请求示例

```json
{}
```

### 返回与完成条件

`data.status/persisted`。失败时读取详情，不宣称重启后一定保留。

<a id="fanset"></a>

## fan.set

设置手动输出

`/api/v1/fan/set`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 风扇编号，必须处于设备支持范围。 | 无默认值 |
| `duty` | integer | 必填 | 请求占空比 0–100%。 | 无默认值 |

详细字段见[数据模型](../response-models.md#fan)。

### 请求示例

```json
{
  "id": 0,
  "duty": 50
}
```

### 返回与完成条件

`data` 为应用后的风扇状态，检查 duty_valid/duty/target_duty 与 mode。

### 使用要点

会影响散热。仅在明确需要时调整。请求输出与实际输出应回读确认。

手动设定会关闭 TTI 并切换到手动模式。

<a id="fanstatus"></a>

## fan.status

读取风扇状态

`/api/v1/fan/status`\
**HTTP**　GET / POST\
**最低权限**　无需登录

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 可选 | 风扇编号。先从 fan.status 列表取得。 | 省略时返回全部 |

详细字段见[数据模型](../response-models.md#fan)。

### 请求示例

```json
{
  "id": 0
}
```

### 返回与完成条件

指定 id 时 data 是单个风扇。省略时 `data.fans` 为列表，并附 temperature/temp_valid/temp_source。单个状态字段见风扇返回模型。

查看 `tti_capable`、`tti_licensed`、`tti_enabled` 与 `tti_state`。`requested_duty` 是请求值，`power_forced_off` 表示供电策略已强制关闭输出。[判断是否已接管](../cooling.md)。

<a id="fantarget_leaserelease"></a>

## fan.target_lease.release

交还风扇控制权

`/api/v1/fan/target_lease/release`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 从 `fan.status` 取得风扇编号。 | — |
| `boot` | string | 必填 | 当前启动标识，16 位小写十六进制。 | — |
| `config` | integer | 必填 | 当前配置编号，取自状态响应。 | — |
| `owner` | integer | 必填 | 控制端标识，1–4294967295。续租沿用原值。 | — |
| `seq` | integer | 必填 | 命令序号，1–4294967295。 | — |

### 请求示例

```json
{
  "id": 0,
  "boot": "0123456789abcdef",
  "config": 7,
  "owner": 31,
  "seq": 43
}
```

### 返回与完成条件

沿用当前控制端身份并递增序号。回读 `restore_pending`、`restore_outcome` 和实际输出。交还时可能正在逐步调速。

<a id="fantarget_leaseset"></a>

## fan.target_lease.set

申请或续期外部风扇控制

`/api/v1/fan/target_lease/set`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 从 `fan.status` 取得风扇编号。 | — |
| `boot` | string | 必填 | 当前启动标识，16 位小写十六进制。 | — |
| `config` | integer | 必填 | 当前配置编号，取自状态响应。 | — |
| `owner` | integer | 必填 | 控制端标识，1–4294967295。续租沿用原值。 | — |
| `seq` | integer | 必填 | 命令序号，1–4294967295。 | — |
| `start_by_ms` | integer | 必填 | 最迟开始时间，使用设备的 `now_ms` 时间轴。 | — |
| `expires_ms` | integer | 必填 | 晚于最迟开始时间，距当前不超过 `max_ms`。 | — |
| `target_pp` | integer | 必填 | 当前上下限内的输出百分比。 | — |

### 请求示例

```json
{
  "id": 0,
  "boot": "0123456789abcdef",
  "config": 7,
  "owner": 31,
  "seq": 42,
  "start_by_ms": 102000,
  "expires_ms": 110000,
  "target_pp": 60
}
```

### 返回与完成条件

仅供已授权、已启用 TTI 的智能模式。示例假设 `now_ms=100000`，实际须重新取值并递增序号。核对 `active` 的所有者和序号。排队期间仍可能过期或受保护策略限制。

<a id="fantarget_leasestatus"></a>

## fan.target_lease.status

检查外部温控的控制权

`/api/v1/fan/target_lease/status`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 从 `fan.status` 取得风扇编号。 | — |

### 请求示例

```json
{
  "id": 0
}
```

### 返回与完成条件

先读 `boot/config/now_ms`、`max_ms` 和 `min_target_pp/max_target_pp`。用 `pending`、`active`、`last_terminal` 区分等待、接管和结束。`applied_valid` 为真时再看 `applied_pp`。保护、数据过期和交还进度见 `guard_active/temp_stale/restore_pending`。

<a id="fantti_horizonset"></a>

## fan.tti_horizon.set

提交 TTI 预测曲线供网页显示

`/api/v1/fan/tti_horizon/set`\
**HTTP**　POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `id` | integer | 必填 | 从 `fan.status` 取得风扇编号。 | — |
| `boot` | string | 必填 | 当前启动标识，16 位小写十六进制。 | — |
| `config` | integer | 必填 | 当前配置编号，取自状态响应。 | — |
| `owner` | integer | 必填 | 控制端标识，1–4294967295。续租沿用原值。 | — |
| `seq` | integer | 必填 | 命令序号，1–4294967295。 | — |
| `plan_seq` | integer | 必填 | 预测序号，1–4294967295。 | — |
| `plan_age_s` | integer | 必填 | 预测已生成的秒数，0–15。 | — |
| `points` | array | 必填 | 2–12 组 [偏移秒数, 温度 °C, 输出百分比]。秒数为递增整数 1–180，温度 −40–150，输出为整数 0–100。 | — |

### 请求示例

```json
{
  "id": 0,
  "boot": "0123456789abcdef",
  "config": 7,
  "owner": 31,
  "seq": 42,
  "plan_seq": 3,
  "plan_age_s": 0,
  "points": [
    [
      15,
      48.2,
      45
    ],
    [
      60,
      49,
      48
    ]
  ]
}
```

### 返回与完成条件

使用当前接管身份和命令序号。`accepted=true` 表示接收显示数据。此接口不会改变风扇目标。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
