# 远端文件接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [sftp.get](#sftpget) | 下载远端文件到设备 | ADMIN |
| [sftp.ls](#sftpls) | 列出远端目录 | ADMIN |
| [sftp.mkdir](#sftpmkdir) | 建立远端目录 | ADMIN |
| [sftp.put](#sftpput) | 上传设备文件到远端 | ADMIN |
| [sftp.rm](#sftprm) | 删除远端文件 | ADMIN |
| [sftp.stat](#sftpstat) | 读取远端文件属性 | ADMIN |

<a id="sftpget"></a>

## sftp.get

下载远端文件到设备

`/api/v1/sftp/get`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host` | string | 必填 | SSH 主机地址。 | 无默认值 |
| `user` | string | 必填 | 远端用户名。 | 无默认值 |
| `port` | integer | 可选 | 端口 1–65535。 | 22 |
| `password` | string | 认证方式之一 | 本次远端密码，不是 TianshanOS 登录密码。 | 无 |
| `keyid` | string | 认证方式之一 | 设备内保存的 SSH 私钥 ID。 | 无 |
| `keypath` | string | 支持的即时调用认证方式之一 | 设备上的私钥路径。具体入口支持范围见说明。 | 无 |
| `remote` | string | 必填 | 远端文件绝对路径。 | 无默认值 |
| `local` | string | 必填 | 设备本地文件绝对路径。 | 无默认值 |
| `timeout` | integer | 可选 | 正整数秒，最大 4294967。与 SSH 的 `timeout_ms` 单位不同。 | 设备默认 |

### 请求示例

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "remote": "/tmp/example.txt",
  "local": "/sdcard/example.txt"
}
```

### 返回与完成条件

`data.remote/local/success`。写入设备本地文件。

### 使用要点

需要远端可信主机指纹及认证。失败不自动接受指纹。get 的本地目标受外部写路径限制。put 会把本地内容发送给远端。

<a id="sftpls"></a>

## sftp.ls

列出远端目录

`/api/v1/sftp/ls`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host` | string | 必填 | SSH 主机地址。 | 无默认值 |
| `user` | string | 必填 | 远端用户名。 | 无默认值 |
| `port` | integer | 可选 | 端口 1–65535。 | 22 |
| `password` | string | 认证方式之一 | 本次远端密码，不是 TianshanOS 登录密码。 | 无 |
| `keyid` | string | 认证方式之一 | 设备内保存的 SSH 私钥 ID。 | 无 |
| `keypath` | string | 支持的即时调用认证方式之一 | 设备上的私钥路径。具体入口支持范围见说明。 | 无 |
| `path` | string | 必填 | 远端目录或文件路径。 | 无默认值 |
| `timeout` | integer | 可选 | 正整数秒，最大 4294967。与 SSH 的 `timeout_ms` 单位不同。 | 设备默认 |

### 请求示例

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "path": "/tmp"
}
```

### 返回与完成条件

`data.path/files`，文件项含 name/size/is_dir/mtime/permissions。

### 使用要点

需要远端可信主机指纹及认证。失败不自动接受指纹。get 的本地目标受外部写路径限制。put 会把本地内容发送给远端。

<a id="sftpmkdir"></a>

## sftp.mkdir

建立远端目录

`/api/v1/sftp/mkdir`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host` | string | 必填 | SSH 主机地址。 | 无默认值 |
| `user` | string | 必填 | 远端用户名。 | 无默认值 |
| `port` | integer | 可选 | 端口 1–65535。 | 22 |
| `password` | string | 认证方式之一 | 本次远端密码，不是 TianshanOS 登录密码。 | 无 |
| `keyid` | string | 认证方式之一 | 设备内保存的 SSH 私钥 ID。 | 无 |
| `keypath` | string | 支持的即时调用认证方式之一 | 设备上的私钥路径。具体入口支持范围见说明。 | 无 |
| `path` | string | 必填 | 远端目录或文件路径。 | 无默认值 |
| `mode` | integer | 可选 | 权限位，JSON 使用十进制。0755 对应 493。 | 493 |
| `timeout` | integer | 可选 | 正整数秒，最大 4294967。与 SSH 的 `timeout_ms` 单位不同。 | 设备默认 |

### 请求示例

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "path": "/tmp"
}
```

### 返回与完成条件

`data.path/created`。

### 使用要点

需要远端可信主机指纹及认证。失败不自动接受指纹。get 的本地目标受外部写路径限制。put 会把本地内容发送给远端。

<a id="sftpput"></a>

## sftp.put

上传设备文件到远端

`/api/v1/sftp/put`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host` | string | 必填 | SSH 主机地址。 | 无默认值 |
| `user` | string | 必填 | 远端用户名。 | 无默认值 |
| `port` | integer | 可选 | 端口 1–65535。 | 22 |
| `password` | string | 认证方式之一 | 本次远端密码，不是 TianshanOS 登录密码。 | 无 |
| `keyid` | string | 认证方式之一 | 设备内保存的 SSH 私钥 ID。 | 无 |
| `keypath` | string | 支持的即时调用认证方式之一 | 设备上的私钥路径。具体入口支持范围见说明。 | 无 |
| `remote` | string | 必填 | 远端文件绝对路径。 | 无默认值 |
| `local` | string | 必填 | 设备本地文件绝对路径。 | 无默认值 |
| `timeout` | integer | 可选 | 正整数秒，最大 4294967。与 SSH 的 `timeout_ms` 单位不同。 | 设备默认 |

### 请求示例

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "remote": "/tmp/example.txt",
  "local": "/sdcard/example.txt"
}
```

### 返回与完成条件

`data.remote/local/success`。写入远端文件。

### 使用要点

需要远端可信主机指纹及认证。失败不自动接受指纹。get 的本地目标受外部写路径限制。put 会把本地内容发送给远端。

<a id="sftprm"></a>

## sftp.rm

删除远端文件

`/api/v1/sftp/rm`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host` | string | 必填 | SSH 主机地址。 | 无默认值 |
| `user` | string | 必填 | 远端用户名。 | 无默认值 |
| `port` | integer | 可选 | 端口 1–65535。 | 22 |
| `password` | string | 认证方式之一 | 本次远端密码，不是 TianshanOS 登录密码。 | 无 |
| `keyid` | string | 认证方式之一 | 设备内保存的 SSH 私钥 ID。 | 无 |
| `keypath` | string | 支持的即时调用认证方式之一 | 设备上的私钥路径。具体入口支持范围见说明。 | 无 |
| `path` | string | 必填 | 远端目录或文件路径。 | 无默认值 |
| `timeout` | integer | 可选 | 正整数秒，最大 4294967。与 SSH 的 `timeout_ms` 单位不同。 | 设备默认 |

### 请求示例

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "path": "/tmp"
}
```

### 返回与完成条件

`data.path/deleted`。

### 使用要点

需要远端可信主机指纹及认证。失败不自动接受指纹。get 的本地目标受外部写路径限制。put 会把本地内容发送给远端。

<a id="sftpstat"></a>

## sftp.stat

读取远端文件属性

`/api/v1/sftp/stat`\
**HTTP**　POST / PUT / DELETE\
**最低权限**　ADMIN · 运维锁定时停用

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `host` | string | 必填 | SSH 主机地址。 | 无默认值 |
| `user` | string | 必填 | 远端用户名。 | 无默认值 |
| `port` | integer | 可选 | 端口 1–65535。 | 22 |
| `password` | string | 认证方式之一 | 本次远端密码，不是 TianshanOS 登录密码。 | 无 |
| `keyid` | string | 认证方式之一 | 设备内保存的 SSH 私钥 ID。 | 无 |
| `keypath` | string | 支持的即时调用认证方式之一 | 设备上的私钥路径。具体入口支持范围见说明。 | 无 |
| `path` | string | 必填 | 远端目录或文件路径。 | 无默认值 |
| `timeout` | integer | 可选 | 正整数秒，最大 4294967。与 SSH 的 `timeout_ms` 单位不同。 | 设备默认 |

### 请求示例

```json
{
  "host": "192.0.2.20",
  "user": "YOUR_USER",
  "keyid": "example-key",
  "path": "/tmp"
}
```

### 返回与完成条件

`data.path/size/is_dir/is_link/uid/gid/permissions/atime/mtime`。

### 使用要点

需要远端可信主机指纹及认证。失败不自动接受指纹。get 的本地目标受外部写路径限制。put 会把本地内容发送给远端。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
