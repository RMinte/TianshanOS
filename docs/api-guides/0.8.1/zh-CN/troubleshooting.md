# 从现象排查问题

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

排查前先记录请求方法、路径、HTTP 状态码及响应中的 `code`、`error` 或 `message`（脱敏密码、令牌、私钥与恢复密钥）。若写请求可能已经执行，先查询现状再决定是否重试。

## 无法连接设备

1. 在浏览器确认带外管理控制器的实际地址（推理计算机的 SSH 地址指向另一台主机）。
2. 核对协议与证书：默认 HTTP 80，开启 HTTPS 后改用 443 与 WSS，且切换后原有会话会失效。
3. 先用 `system.info` 验活；若浏览器正常而脚本失败，检查脚本是否仍走 HTTP 或未信任设备证书。

若 `curl` 正常但自建网页失败，检查页面来源、HTTPS 证书与浏览器控制台——来自本地文件或不同域名的请求会被默认 `Origin` 策略拦截（见[浏览器接入](conventions.md)）。

## 已连接但请求失败

| 现象 | 排查重点 | 处理建议 |
| --- | --- | --- |
| HTTP 400 | JSON 语法、路径编码、重复字段 | URL 仅编码一次，同名参数不混传 query 与 body |
| HTTP 401 | 令牌过期、设备重启或已改密 | 重新登录并读取 `data.token` |
| HTTP 403 / `code=3` | 账号角色、运维锁定、功能授权、目标资源 | 核对接口所需权限与资源条件 |
| HTTP 404 / 405 | 路径大小写、HTTP 方法、已移除接口 | 对照[接口索引](reference/README.md)与[迁移指南](migration.md) |
| HTTP 409 / `code=4` | 资源占用、配置版本冲突、备份失败 | 先读响应正文；镜像已写入时勿重刷 |
| HTTP 413 | 请求体超限或路由选错 | 区分 JSON（1 MiB）、普通文件（16 MiB）与镜像（3 MiB） |
| HTTP 200 但业务失败 | `code`、`result` 与任务状态 | 按[通用调用规则](conventions.md)分层判断 |
| 断连或 `result_unknown` | 目标状态与运行记录 | 先查询现状再决定是否重发 |

## 请求已受理但尚未生效

- **模型未就绪**：核对 `run_id` 与阶段状态，收到变化事件后刷新列表并检查应用健康接口（[自动化与远程执行](automation.md)）。
- **风扇停留在待机**：检查 `tti_state`、温度源及主机客户端租约续期；刚切 HTTPS 时优先核对主机客户端证书配置（[风扇与智能温控](cooling.md)）。
- **文件无法写入**：核对 SD 卡挂载状态、占用情况及路径归属；遇到 `automation_configuration_managed` 需改用配置接口（[存储与升级](transfers.md)）。
- **配置保存但状态未变**：核对 `applied`、`persisted` 与 `active_version` 并回读当前生效对象（[配置数据模型](configuration-models.md)）。
- **升级部分成功**：分别检查 `flash_written`、`backup` 与 `reboot_pending`，按需单独处理网页或备份（[存储与升级](transfers.md)）。
- **授权已导入但功能不可用**：检查 `features[].state` 与 `min_os_version`，分别核对整机激活、功能授权与运行态（[授权与交付](security.md)）。
