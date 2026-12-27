# 第一次连接，读取版本和温度

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

以下示例在 macOS 或 Linux 终端中使用 `curl` 和 Python 3 完成一次只读连通性测试；若想直接运行脚本，可参见[示例程序](examples.md)。

## 1. 确认访问地址

使用与管理网页相同的地址（默认 HTTP 80 端口，启用 HTTPS 后为 443 端口，标准端口均可省略）：

```sh
export TS_BASE='http://10.10.99.97'
curl -sS --connect-timeout 5 --max-time 15 "$TS_BASE/api/v1/system/info"
```

若设备已启用 HTTPS，请改用 `https://` 地址并确保本机信任设备证书；HTTP 会明文传输凭据，仅在可信管理网络中使用。正常响应包含如下核心字段：

```json
{"code":0,"data":{"app":{"version":"0.8.1","idf_version":"v5.5.7"}}}
```

读到 `data.app.version` 即表示控制器可达；若返回 HTML，检查 URL 末尾是否遗漏了 `/api/v1/system/info`。

## 2. 登录获取令牌

内置账户为 `admin` 和 `root`（初始密码均为 `rm01`），日常查询使用 `admin` 即可。下面命令会交互式提示输入密码，不会留存至终端历史：

```sh
TS_TOKEN="$(python3 -c 'import getpass,json; print(json.dumps({"username":"admin","password":getpass.getpass()}))' \
  | curl -fsS --max-time 15 -H 'Content-Type: application/json' \
      --data-binary @- "$TS_BASE/api/v1/auth/login" \
  | python3 -c 'import json,sys; r=json.load(sys.stdin); print(r["data"]["token"])')"
test -n "$TS_TOKEN" && echo 'OK'
```

看到 `OK` 即表示 `data.token` 已保存至当前终端（`data.session_id` 仅为会话编号，不能用于认证）。连续登录失败 5 次将锁定 300 秒。

## 3. 读取当前温度

```sh
curl -sS --max-time 15 -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/temp/read"
```

```json
{"code":0,"data":{"temperature_c":42.5,"temperature_01c":425,"valid":true,"source":"variable"}}
```

`temperature_c` 与 `temperature_01c` 表示同一温度（42.5 °C），仅在 `valid=true` 时采用该读数。若无有效读数，可通过 `temp.status` 的 `active_source` 与 `providers` 检查温度来源（详见[常用返回模型](response-models.md)）。

## 4. 结束会话

后续章节示例均沿用当前终端中的 `TS_BASE` 与 `TS_TOKEN`，操作完成后调用登出接口释放会话：

```sh
curl -sS --max-time 15 -X POST -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/auth/logout"
unset TS_TOKEN
```

成功返回 `{"success":true}`。切换 HTTP/HTTPS 后需更新地址并重新登录。
