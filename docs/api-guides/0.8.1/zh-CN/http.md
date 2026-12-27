# 专用 HTTP 路径

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

下表列出全部 12 条专用路径（共 14 组方法与路径组合，其中登录与登出同时收录于[账户与会话接口](reference/auth.md)）。除登录外，其余请求均需在请求头携带 `Authorization: Bearer <token>`。

| 方法 | 路径 | 最低权限 | 请求内容 | 结果判断 |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/auth/login` | 无需登录 | JSON 传 `username` 与 `password` | `code=0`，取 `data.token` |
| POST | `/api/v1/auth/logout` | 当前会话 | 空正文 | 顶层 `success`，随后清理本地令牌 |
| POST | `/api/v1/file/upload` | ADMIN | 查询串 `path` 指定目标文件，正文为原始字节 | 顶层 `status=uploaded`、`path` 与 `size` |
| GET | `/api/v1/file/download` | ADMIN | 查询串 `path` 指定完整文件路径 | 成功时响应体为文件字节流 |
| POST | `/api/v1/ota/firmware` | ADMIN | 主固件原始字节；查询参数 `auto_reboot`、`sha256`、`pair` | 检查 `flash_written` 与 `reboot_pending` |
| POST | `/api/v1/ota/www` | ADMIN | 网页镜像原始字节；查询参数 `sha256`、`pair` | 检查 `flash_written` 与 `backup` |
| GET | `/api/v1/security/https` | ADMIN | 无参数 | `data.enabled/source/expiry/expired/busy/recovered` |
| POST | `/api/v1/security/https` | ROOT | 纯文本 `self`、`renew`、`off` 或下述证书载荷 | `data.switching/target_scheme/target_port` |
| GET | `/api/v1/security/lock` | ADMIN | 无参数 | `data.locked/complete` 及可选 `reason` |
| POST | `/api/v1/security/lock` | ROOT | 纯文本 `lock` 或 `unlock:<当前 root 密码>` | 重新查询锁定状态确认 |
| GET | `/api/v1/vault/status` | ADMIN | 查询串 `host` | 顶层 `ready/encrypted/hardware_id/recovery_confirmed` |
| POST | `/api/v1/vault/enable` | ROOT | 查询串 `host`，空正文 | 保存一次性 `recovery_key` 后再签收 |
| POST | `/api/v1/vault/ack` | ROOT | 查询串 `host`，同会话空正文或补签用的 `hardware_id` | 顶层 `recovery_confirmed=true` |
| POST | `/api/v1/vault/lockdown` | ROOT | 查询串 `host`，空正文，按主机逐台调用 | 顶层 `ssh_restricted=true`，并复核锁定状态 |

## 格式与限制

- **二进制上传**：普通文件与升级镜像均使用 `Content-Type: application/octet-stream`。普通文件上限 **16 MiB**，主固件与网页镜像各上限 **3 MiB**（备份与部分成功处理见[存储与系统升级](transfers.md)）。
- **纯文本与企业证书**：HTTPS 开关与运维锁定接受原始纯文本（锁定请求上限 **80 字节**）。企业证书仅限通过 HTTPS 上传，正文按顺序拼接：PEM 证书链（服务器证书置顶，`< 8192` 字节）+ 1 个零字节（`0x00`）+ 匹配的 PEM 私钥（`< 4096` 字节）。
- **存储加密（`vault`）**：每次调用均须传 `?host=jetson` 或 `?host=n305` 且目标已获授权并完成配对；异会话补签时正文仅提交 `hardware_id` 纯文本（≤ 127 字节），完整流程见[授权、存储加密和设备交付](security.md)。
- **响应解析**：专用接口失败可能返回纯文本，成功响应可能直接将业务字段放在顶层（不含 `data`），请以上表为准。
