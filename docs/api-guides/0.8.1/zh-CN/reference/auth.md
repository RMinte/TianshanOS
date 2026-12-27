# 账户和会话接口

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)

示例给出 POST 请求体。支持 GET 的接口也可用查询参数。先替换示例值，读取操作请优先选 GET。返回字段通常位于 `data` 中。

| 接口 | 功能 | 最低权限 |
| --- | --- | --- |
| [auth.admin.reset_password](#authadminreset_password) | 恢复 admin 默认密码 | ROOT |
| [auth.admin.set_password](#authadminset_password) | 由 root 设置 admin 密码 | ROOT |
| [auth.change_password](#authchange_password) | 更改本账户密码 | 正文 Token |
| [auth.login](#authlogin) | 登录并取得会话 | 无需登录 |
| [auth.logout](#authlogout) | 退出当前会话 | 会话 Token（请求头） |
| [auth.root.set_password](#authrootset_password) | 由 root 设置 root 密码 | ROOT |
| [auth.status](#authstatus) | 检查一个 Token | 正文 Token |

<a id="authadminreset_password"></a>

## auth.admin.reset_password

恢复 admin 默认密码

`/api/v1/auth/admin/reset_password`\
**HTTP**　POST\
**最低权限**　ROOT · 请求头和 JSON 正文均需 root 令牌

> 此操作可能中断服务或改变已保存的数据。先核对目标和恢复方式。

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `token` | string | 必填 | 有效登录 Token，放在 JSON 中。不能用 session_id 替代。 | 无默认值 |

### 请求示例

```json
{
  "token": "ROOT_TOKEN"
}
```

### 返回与完成条件

`data.success/username/password_changed`。重置成功后 admin 使用默认密码 rm01 登录。

### 使用要点

root 可将 admin 密码恢复为 rm01。重置后使用该默认密码登录。

<a id="authadminset_password"></a>

## auth.admin.set_password

由 root 设置 admin 密码

`/api/v1/auth/admin/set_password`\
**HTTP**　POST\
**最低权限**　ROOT · 请求头和 JSON 正文均需 root 令牌

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `token` | string | 必填 | 有效登录 Token，放在 JSON 中。不能用 session_id 替代。 | 无默认值 |
| `new_password` | string | 必填 | 新密码，4–64 字节。 | 无默认值 |

### 请求示例

```json
{
  "token": "ROOT_TOKEN",
  "new_password": "NEW_PASSWORD"
}
```

### 返回与完成条件

data 含 success、sessions_revoked、reauth_required、username、password_changed。受影响账户会话被撤销。

### 使用要点

Authorization 要求 root，JSON token 也必须通过 root 校验。两处各有用途。

<a id="authchange_password"></a>

## auth.change_password

更改本账户密码

`/api/v1/auth/change_password`\
**HTTP**　POST\
**最低权限**　正文 Token

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `token` | string | 必填 | 有效登录 Token，放在 JSON 中。不能用 session_id 替代。 | 无默认值 |
| `old_password` | string | 必填 | 当前密码。 | 无默认值 |
| `new_password` | string | 必填 | 新密码，4–64 字节。 | 无默认值 |

### 请求示例

```json
{
  "token": "YOUR_TOKEN",
  "old_password": "CURRENT_PASSWORD",
  "new_password": "NEW_PASSWORD"
}
```

### 返回与完成条件

`data.success`、sessions_revoked、reauth_required。成功后重新登录。

### 使用要点

由账户使用者主动更改密码。成功后原会话失效。

<a id="authlogin"></a>

## auth.login

登录并取得会话

`/api/v1/auth/login`\
**HTTP**　POST\
**最低权限**　无需登录

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `username` | string | 必填 | 已配置账户 admin 或 root。 | 无默认值 |
| `password` | string | 必填 | 该账户当前密码。 | 无默认值 |

### 请求示例

```json
{
  "username": "admin",
  "password": "rm01"
}
```

### 返回与完成条件

成功时从 `data.token` 取令牌。`session_id` 只用于标识会话。`level` 是当前角色，`expires_in` 为秒。另见 `username` 与 `password_changed`。连续失败 5 次会锁定 300 秒。

<a id="authlogout"></a>

## auth.logout

退出当前会话

`/api/v1/auth/logout`\
**HTTP**　POST\
**最低权限**　会话 Token（请求头）

### 参数

无业务参数。

### 请求示例

```sh
curl -sS -X POST -H "Authorization: Bearer $TS_TOKEN" "$TS_BASE/api/v1/auth/logout"
```

### 返回与完成条件

用请求头 `Authorization: Bearer <token>` 标识会话，无需正文。专用路由返回 `{"success":true}`。清除本地令牌。

<a id="authrootset_password"></a>

## auth.root.set_password

由 root 设置 root 密码

`/api/v1/auth/root/set_password`\
**HTTP**　POST\
**最低权限**　ROOT · 请求头和 JSON 正文均需 root 令牌

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `token` | string | 必填 | 有效登录 Token，放在 JSON 中。不能用 session_id 替代。 | 无默认值 |
| `new_password` | string | 必填 | 新密码，4–64 字节。 | 无默认值 |

### 请求示例

```json
{
  "token": "ROOT_TOKEN",
  "new_password": "NEW_PASSWORD"
}
```

### 返回与完成条件

data 含 success、sessions_revoked、reauth_required、username、password_changed。受影响账户会话被撤销。

### 使用要点

Authorization 要求 root，JSON token 也必须通过 root 校验。两处各有用途。

<a id="authstatus"></a>

## auth.status

检查一个 Token

`/api/v1/auth/status`\
**HTTP**　POST\
**最低权限**　正文 Token

### 参数

| 字段 | 类型 | 要求 | 含义 | 省略时 |
| --- | --- | --- | --- | --- |
| `token` | string | 必填 | 有效登录 Token，放在 JSON 中。不能用 session_id 替代。 | 无默认值 |

### 请求示例

```json
{
  "token": "YOUR_TOKEN"
}
```

### 返回与完成条件

`data.valid` 为有效性。有效时含 username、level、expires_in 和 password_changed。valid=false 可以与 code=0 同时出现。

[指南首页](../README.md) · [接口索引](README.md) · [调用规则](../conventions.md) · [故障处理](../troubleshooting.md)
