# 授权、存储加密和设备交付

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

判断某项受保护能力是否可用时，依次核对三项条件：**当前账号角色 → 功能授权状态 → 运维锁定与目标主机状态**。

## 查看与导入授权

1. 以 `admin` 或 `root` 调用 `GET /api/v1/license/status`，核对 `data.result` 与 `identity.status`（`registered` 表示整机已激活）。各功能状态在 `features[].id` 中查看，`state=active` 表示已授权且适用于当前系统版本。
2. 收到 `.tslic` 文件后先预览，将完整文件内容作为 JSON 字符串传入（不可传本地路径）：

```sh
python3 -c 'import pathlib,json; print(json.dumps({"file":pathlib.Path("device.tslic").read_text(encoding="utf-8")}))' \
  | curl -sS -H "Authorization: Bearer $TS_TOKEN" \
    -H 'Content-Type: application/json' --data-binary @- \
    "$TS_BASE/api/v1/license/preview"
```

3. 核对设备型号、序列号与 `changes` 无误后，将同一请求体提交至 `POST /api/v1/license/import`。
4. 重新查询 `license.status`，并依据 `data.result` 处理：

| `result` | 后续处理 |
| --- | --- |
| `TS_LIC_OK` | 核对新开通的功能与整机激活状态 |
| `TS_LIC_OK_ALREADY_OWNED` | 已拥有该授权，无需重复导入 |
| `TS_LIC_OK_PENDING_UPGRADE` | 授权已保存，查看 `pending_os_upgrade` 中的 `min_os_version` 并升级系统 |
| 其他错误码 | 保留错误标识，核对授权来源、目标设备与版本 |

## 切换 HTTPS

1. 通过 `GET /api/v1/security/https` 查看当前协议，并确认管理主机、监控脚本与 TTI 客户端均支持 HTTPS。
2. 以 `root` 向 `POST /api/v1/security/https` 提交纯文本指令（不带引号或换行）：`self`（启用设备自签名证书）、`renew`（重新生成设备证书）或 `off`（切回 HTTP）。企业证书的二进制拼接格式见[专用 HTTP 路径](http.md)。
3. 收到 `switching=true` 后按 `target_scheme` 与 `target_port` 重连（开启 HTTPS 会关闭 HTTP 80 并改用 HTTPS 443），核对证书、重新登录，并通过 WSS 恢复订阅。

## 为每台计算机开启存储加密

> **重要**：开启前请先备份数据并准备好安全的离线存储，且务必经由可信 HTTPS 连接操作。两台主机独立授权与签收，推理计算机传 `host=jetson`，应用计算机传 `host=n305`。

1. 调用 `GET /api/v1/vault/status?host=jetson`，核对 `hardware_id`、`ready`、`tpm_or_hw_available` 与 `encrypted`（已加密可直接跳至签收确认）。
2. 以 `root` 向 `POST /api/v1/vault/enable?host=jetson` 发送空正文。**响应中的 `recovery_key` 仅提供这一次**，请按主机标清后离线保管，切勿写入日志或共享终端。
3. 确认密钥已离线妥善保存后，在同一会话向 `/api/v1/vault/ack?host=jetson` 发送空正文 POST（若稍后补签，先核对备份与目标一致，再以当前 `hardware_id` 纯文本作为正文），确认返回 `recovery_confirmed=true`。补签不会重新发放密钥。
4. 如还有另一台已授权主机，按相同流程单独完成。若未确认密钥已妥善保存，请保持未签收状态并联系支持人员。

## 运维锁定与交付锁定

- **运维锁定**：通过 `security/lock` 管理。锁定后监测与获准的自动化照常运行，直接远程操作、自动化编辑与系统升级受限。读取状态时需同时检查 `locked` 与 `complete`（后者为 `false` 时根据 `reason` 排查后复核）。
- **交付锁定**：除开启运维锁定外，还会限制已授权主机的 SSH 登录方式。确认所有已授权主机均已完成加密、签收并可用控制器公钥 SSH 登录后，以 `root` 按主机逐台调用 `vault/lockdown`，确认每台返回 `ssh_restricted=true` 并核对整体运维锁定。**此后即便解除运维锁定，也不会自动恢复主机的 SSH 密码登录。**
