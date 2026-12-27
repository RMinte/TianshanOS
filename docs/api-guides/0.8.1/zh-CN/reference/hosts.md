# SSH主机指纹接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [hosts.clear](#hostsclear) | 清空已记住的主机指纹 | ADMIN |
| [hosts.info](#hostsinfo) | 查看主机指纹 | READ |
| [hosts.list](#hostslist) | 列出已记住的主机指纹 | READ |
| [hosts.remove](#hostsremove) | 删除一条指纹记录 | ADMIN |
| [hosts.update](#hostsupdate) | 移除旧指纹，准备重新验证主机 | ADMIN |

<a id="hostsclear"></a>

## hosts.clear

清空已记住的主机指纹

`/api/v1/hosts/clear`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

> 此操作可能中断服务或改变已保存的数据。先核对目标和恢复方式。

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.cleared`。

### 使用要点

会影响后续 SSH/SFTP 信任核验，不删除 SSH 主机连接配置。

<a id="hostsinfo"></a>

## hosts.info

查看主机指纹

`/api/v1/hosts/info`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host` | string | 必填 | 远端地址。信任记录以地址和端口匹配。 | 无默认值 |
| `port` | integer | 可选 | SSH 端口 1–65535。 | 22 |

### 请求示例

```json
{
  "host": "192.0.2.20",
  "port": 22
}
```

### 返回与完成条件

`data.host/port/type/fingerprint/added`。

<a id="hostslist"></a>

## hosts.list

列出已记住的主机指纹

`/api/v1/hosts/list`\
**HTTP**　GET / POST\
**最低权限**　READ

### 参数

无业务参数。

### 请求示例

```json
{}
```

### 返回与完成条件

`data.hosts/count`。每项 host/port/type/fingerprint/added。

<a id="hostsremove"></a>

## hosts.remove

删除一条指纹记录

`/api/v1/hosts/remove`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host` | string | 必填 | 远端地址。信任记录以地址和端口匹配。 | 无默认值 |
| `port` | integer | 可选 | SSH 端口 1–65535。 | 22 |

### 请求示例

```json
{
  "host": "192.0.2.20"
}
```

### 返回与完成条件

`data.host/port/removed`。

### 使用要点

删除信任记录不会撤销远端账户或密钥授权。下一次连接需要重新核验。

<a id="hostsupdate"></a>

## hosts.update

移除旧指纹，准备重新验证主机

`/api/v1/hosts/update`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host` | string | 必填 | 远端地址。信任记录以地址和端口匹配。 | 无默认值 |
| `port` | integer | 可选 | SSH 端口 1–65535。 | 22 |

### 请求示例

```json
{
  "host": "192.0.2.20"
}
```

### 返回与完成条件

`data.updated=true` 表示已清除 `data.host` 和 `data.port` 对应的旧信任记录。此调用不会连接主机，也不会保存新指纹。下一步见 `data.message`。

### 使用要点

先确认主机更换密钥的原因，再清除旧记录。用 [ssh.test](ssh.md#sshtest) 重新连接，通过可信渠道独立核对新指纹。确认一致后，再次调用 `ssh.test`，同时传入 `trust_new=true` 和已核实的 `confirmed_fingerprint`。用 [hosts.info](#hostsinfo) 确认保存的指纹。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
