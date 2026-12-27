# 应用计算机网络配置接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [network.lpmu_access.log](#networklpmu_accesslog) | 分段读取网络配置日志 | ADMIN |
| [network.lpmu_access.start](#networklpmu_accessstart) | 启动应用计算机网络接入配置 | ADMIN |
| [network.lpmu_access.status](#networklpmu_accessstatus) | 查询网络配置任务 | ADMIN |

<a id="networklpmu_accesslog"></a>

## network.lpmu_access.log

分段读取网络配置日志

`/api/v1/network/lpmu_access/log`\
**HTTP**　GET / POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `run_id` | integer | 必填 | start 或 status 返回的当前运行编号。 | 无默认值 |
| `offset` | integer | 必填 | 非负字节偏移。首次 0。 | 无默认值 |

### 请求示例

```json
{
  "run_id": 1,
  "offset": 0
}
```

### 返回与完成条件

`data.run_id/output/next_offset/done`。下一次使用 next_offset。

### 使用要点

每块最多 1024 字节。旧 run_id 会拒绝，done 表示当前日志已读到末尾，仍要检查任务状态。

<a id="networklpmu_accessstart"></a>

## network.lpmu_access.start

启动应用计算机网络接入配置

`/api/v1/network/lpmu_access/start`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `sudo_password` | string | 必填 | 应用计算机的 sudo 密码，必须非空且只占一行。 | — |

### 请求示例

```json
{
  "sudo_password": "CURRENT_HOST_SUDO_PASSWORD"
}
```

### 返回与完成条件

`data.run_id/running/stage`。继续查询 status 与 log。

### 使用要点

固定目标 10.10.99.99:22，依赖已保存主机和 SSH 密钥。同一时间只能运行一个任务。会实际修改远端网络。

先确认 `device.usb.status` 的 `target=lpmu`。若出现 `access_usb_target`，检查 USB 目标后再继续。只在可信连接上提交，避免记录请求体。

<a id="networklpmu_accessstatus"></a>

## network.lpmu_access.status

查询网络配置任务

`/api/v1/network/lpmu_access/status`\
**HTTP**　GET / POST\
**最低权限**　ADMIN

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `diagnostics` | boolean | 可选 | 是否带额外耗时/资源统计。 | false |

### 请求示例

```json
{}
```

### 返回与完成条件

`data.run_id/running/stage`、传输字节、exit_code/reason/failure_stage、internet_confirmed/configuration_complete、output_tail/output_truncated。诊断字段仅在请求时提供。

### 使用要点

成功需最终阶段及脚本确认。排队或脚本退出 0 不能单独代替网络配置完成。

`run_id=0` 表示尚无运行记录，此时 `exit_code=-1` 不代表执行失败。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
