# 通用调用规则

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

先按[快速接入](quickstart.md)确定设备根地址（启用 HTTPS 后全部改用 `https://`），调用前确认接口所需最低权限以及[授权与运维锁定](security.md)条件。

## 路径与 HTTP 方法

业务接口采用 `http://<设备地址>/api/v1/...` 形式，接口名中的点号对应路径分隔符（例如 `fan.status` 对应 `/api/v1/fan/status`），路径严格区分大小写（如 `key.exportPrivate`、`log.setLevel`）。

各接口支持的方法以参考页为准：查询类通常支持 `GET` / `POST`，写入类通常支持 `POST` / `PUT` / `DELETE`（部分仅限 `POST`），不支持的方法返回 HTTP `405`。本指南按习惯用 `GET` 演示读取、`POST` 演示写入；具体语义由接口名称与参数决定，而非 HTTP 动词本身。

## 浏览器应用接入

默认固件对 HTTP 与 WebSocket 均执行浏览器 `Origin` 校验，浏览器前端需与设备管理入口同源（协议、主机与端口一致）。若管理平台部署在独立域名，请由平台后端访问设备，再向前端转发所需数据；命令行脚本不受浏览器跨域策略限制。

## 会话与权限级别

受保护的 HTTP 请求需在请求头携带 `Authorization: Bearer <token>`（切勿将令牌放在 URL 中；请求体里自行填写角色或 `session_id` 无效）。

| 权限标注 | 含义 |
| --- | --- |
| 无需登录 | 匿名即可访问（仍受具体资源条件约束） |
| `READ` | 具备只读权限，已登录的 `admin` / `root` 均满足 |
| `ADMIN` | 日常设备控制与管理权限，需 `admin` 或 `root` |
| `ROOT` | 原始命令执行、自动化定义写入及账户管理等高权限，需 `root` |
| 正文 Token | 认证类接口在 JSON 正文中校验 `token`（如令牌状态查询、本人改密） |
| 会话 Token（请求头） | 登出接口在请求头携带有效令牌，正文留空 |

系统内置 `admin` 与 `root` 两个账户（初始密码均为 `rm01`），当前版本无最低权限为 `WRITE` 的注册接口。

部分常见接口有细粒度权限限制：文件列举、信息查看、读取与下载均需 `ADMIN`；`config.get` 仅公开 `system.language`，其余键需 `ADMIN`；主机、命令、规则与动作的完整内容通常需 `ADMIN`，`automation.sources.list` 的敏感字段需 `ROOT`；`temp.bind` 查询需 `ADMIN`、修改需 `ROOT`；`automation.proxy.fetch` 调用本机接口沿用目标权限，访问外部服务需 `ROOT`。遇到 `restricted: true` 的摘要响应时，请勿将其直接写回覆盖原配置。

## 如何阅读接口参考

以查询风扇配置 [fan.config](reference/fan.md#fanconfig) 为例：页面标注了 `GET / POST`、`READ` 及必填参数 `id`（可从 `fan.status` 获取）。参数既可放在 `GET` 查询串，也可按示例 JSON 用 `POST` 提交：

```sh
curl -sS -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/fan/config?id=0"
```

返回结果示例如下（参考页中以斜杠并列表示同级字段，如 `data.id/mode` 指 `data.id` 与 `data.mode`）：

```json
{"code":0,"data":{"id":0,"mode":"auto","min_duty":20,"max_duty":100}}
```

## 请求参数规范

带请求体的常规调用应使用 `Content-Type: application/json`，顶层必须是 JSON 对象（数组放在对象字段内）。请避免重复键，也不要在查询串与 JSON 正文中同时传入同名参数。

查询串参数仅做一次 URL 解码，并会尝试解析整数与布尔值；复杂对象、数组、浮点数、`null` 或带前导零的字符串标识建议放在 JSON 正文中以保留精确类型。参数表中的「可选」表示可以省略，是否接受 `null`（如部分解绑接口）以各接口说明为准；时间单位依字段标注为毫秒、秒或 Unix 秒。

## 判断调用结果

常规成功响应：

```json
{"code":0,"data":{"example":"value"}}
```

业务错误可能仍返回 HTTP 200：

```json
{"code":1,"error":"invalid_request"}
```

建议按四步解析响应：

1. **HTTP 状态码**：非 2xx 优先按传输、认证、权限、格式或服务异常处置。
2. **业务码 `code`**：非 `0` 即为业务失败，原因可能位于 `error` 或 `message`。
3. **领域状态字段**：按接口要求继续核对 `valid`、`success`、`exit_code`、`persisted` 或任务状态。
4. **异步收尾**：保存异步操作回执并跟踪至终态；断连或返回 `result_unknown` 时先查询现状再决定是否重试。

登录、登出、二进制上传与文件下载采用专用格式（文件下载响应体为原始字节流，详见[专用 HTTP 路径](http.md)）。

## 错误码速查

| `code` | 名称 | 常见处理 |
| ---: | --- | --- |
| 0 | `OK` | 业务受理成功，继续检查领域完成字段 |
| 1 | `INVALID_ARG` | 检查字段名、类型、取值范围与版本条件 |
| 2 | `NOT_FOUND` | 重新读取对象或任务列表，避免沿用失效 ID |
| 3 | `NO_PERMISSION` | 核对账号角色、运维锁定、敏感资源或密钥导出限制 |
| 4 | `BUSY` | 查看占用中的操作，稍后再试 |
| 5 | `TIMEOUT` | 先查询操作是否已生效，勿盲目重放写请求 |
| 6 | `NO_MEM` | 减小请求体积或并发度 |
| 7 | `INTERNAL` | 保留错误原因；提示 `result_unknown` 时先核查现状 |
| 8 | `NOT_SUPPORTED` | 改用受支持的接口 |
| 9 | `HARDWARE` | 检查硬件、传感器与供电配置 |
| 10 | `CONNECTION` | 检查网络、远端主机地址、指纹与服务状态 |
| 11 | `AUTH` | 重新登录或完成所需身份验证 |

部分 SSH 信任接口还会返回 `1001`（未知指纹）与 `1002`（指纹变更）并附带指纹详情，请通过可信渠道核实后再确认。

## 应用生效与持久化

部分配置接口同时返回 `applied`（已生效）与 `persisted` / `saved`（已持久化存储），两者可能独立成败；控制类写请求超时后请先查状态或回执，避免重复执行 `toggle`、规则触发或升级。

## 请求限额与后台派发

- **体积与超时**：常规 JSON 请求上限 **1 MiB**（30 秒接收期限），登录与登出上限 **16 KiB**（10 秒），JSON 嵌套深度上限 **32** 层（拒绝重复键、内嵌 NUL 与尾随字符）。文件与镜像限额见[专用 HTTP 路径](http.md)。
- **后台派发头**：`POST /api/v1/ssh/exec` 与 `POST /api/v1/automation/rules/trigger` 支持可选请求头 `X-TS-Dispatch: background`（客户端仍等待同一 HTTP 响应返回）。SSH 提供 1 个后台槽位，规则触发提供 2 个；收到 HTTP `409` `busy` 时先检查运行中的任务。
