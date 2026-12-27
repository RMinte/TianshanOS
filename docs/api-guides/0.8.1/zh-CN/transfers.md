# SD 卡、文件传输与系统升级

[指南首页](README.md) · [接口索引](reference/README.md) · [排查问题](troubleshooting.md)

## 补齐 SD 卡目录与格式化

若仅缺少系统目录，无需格式化即可无损补齐。以 `admin` [登录](quickstart.md)后先检查卡状态：

```sh
curl -sS -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/storage/sd/inspect"
```

1. 读取 `mounted`、`media_state`、`free_bytes` 与 `card_id`（未挂载时可加 `?probe=1` 探测；识别为 `mountable` 后调用 `storage.mount` 并复查）。
2. 当 `actions.fill=true` 时，携带本次 `card_id` 调用 `POST /api/v1/storage/sd/prepare` 补齐目录（同步返回；如有同名文件冲突需单独处理）：

```json
{"mode":"fill","card_id":"CARD_ID_1"}
```

3. **仅在确需清空整卡时执行格式化**：先备份数据并以 `root` 关闭运维锁定，确认 `actions.format=true` 后，向同一路径发送 `mode="format"`、`confirm_erase=true` 与当前 `card_id`（设备将创建 FAT32 分区并初始化目录）。
4. 格式化在后台异步运行。保存 `operation.seq` 并轮询 `GET /api/v1/storage/sd/inspect?status=1`，待匹配该卡与序号的 `running=false` 后检查状态：`success` 表示完成，`partial` 或 `failed` 时查看 `reason` 与失败阶段。

取卡前先结束文件读写并调用 `storage.unmount`（若自动化正使用 SD 卡配置，需 `root` 且关闭运维锁定），待返回 `status=unmounted` 后再拔卡；占用排查见[storage.unmount](reference/storage.md#storageunmount)。

## 上传并校验文件

网页画廊默认打开 `/sdcard/images`，`storage.list` 默认列出 `/sdcard`。以下传输需要 `ADMIN` 权限，上传会覆盖同名文件：

```sh
curl -sS --max-time 320 -H "Authorization: Bearer $TS_TOKEN" \
  -H 'Content-Type: application/octet-stream' --data-binary @example.png \
  "$TS_BASE/api/v1/file/upload?path=%2Fsdcard%2Fimages%2Fexample.png"
```

核对顶层 `status=uploaded`、`path` 与 `size` 后，可下载比对字节完整性（`path` 必须包含文件名，查询值仅 URL 编码一次）：

```sh
curl -fsS -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/file/download?path=%2Fsdcard%2Fimages%2Fexample.png" \
  -o received.png && cmp example.png received.png
```

仅支持写入 `/sdcard/` 下的可写路径，单文件上限 **16 MiB**（接收超时 300 秒）。小文本可用 `storage.read`（上限 8192 字节）；受自动化托管的配置文件请通过[配置接口](configuration-models.md)修改。遇到 `storage_busy` 时等待占用结束即可。

## 选择系统升级方式

升级前备份配置、原始授权文件与 SD 卡数据，关闭运维锁定并保持供电稳定。主固件 `TianshanOS.bin` 与网页镜像 `www.bin` 必须来自同一次发布。

| 镜像来源 | 主固件接口 | 网页镜像接口 | 验收方式 |
| --- | --- | --- | --- |
| 升级服务器 | `ota.start_url` | `ota.www.start` | 分别轮询两路进度 |
| 已挂载的 SD 卡 | `ota.start_file` | `ota.www.start_sdcard` | 核对设备端完整路径 |
| 管理平台直传 | `POST /api/v1/ota/firmware` | `POST /api/v1/ota/www` | 分别检查写入与备份状态 |

服务器与 SD 卡升级参数见[升级与恢复接口](reference/ota.md)，通过 `ota.progress` 与 `ota.www.progress` 跟踪进度（网页下载仅在 `can_abort=true` 时支持取消）。自建 OTA 服务器需同时提供 `www_size` 与 `www_sha256`。

## 从管理平台直传双镜像

1. 以 `ADMIN` 调用 `GET /api/v1/ota/partitions`（匿名仅返回当前镜像标识），确认 `direct_upload=true`、`reboot_pending=false` 且 `recovery_pending=false`（若存在待恢复状态，先检查 SD 卡与恢复文件）。
2. 两份镜像上限各为 **3 MiB**（接收超时 300 秒），其中网页镜像字节数必须严格等于 `www_capacity`。对照官方发布信息核对大小与 SHA-256；支持直传的设备无需插卡。
3. 先上传主固件并附带 `auto_reboot=false`（否则主固件默认触发自动重启）与 64 位小写 `sha256`；确认主固件写入完成后，再上传网页镜像及其 `sha256`。
4. 如需自动备份到 SD 卡，先确认 `sd_mounted=true`，并在两次请求中传入相同的 `pair`（取主固件 SHA-256）。主固件返回 `backup=staged`，网页镜像成功写入后变为 `backup=saved`（`skipped` 表示未备份）。日常备份存放于 `/sdcard/backups`（仅保留最近一套，独立于离线恢复目录）。
5. 两份镜像均写入后，核对下次启动分区与版本，再重启控制器。重连后检查 `system.info`、`ota.partitions`、管理页面、模型服务与自动化状态。

## 异常与重试判断

```json
{"status":"partial","flash_written":true,"backup":"failed","error":"backup_failed"}
```

- 返回上述 HTTP 409 时，镜像本身已成功写入 Flash，仅 SD 卡备份失败，无需重刷，核对备份与待重启状态即可。
- 主固件成功但网页写入失败时，保持供电并核对版本，仅重试网页镜像写入。
- 若中途断连或返回 `ota_pending_reboot`，先重读 `ota.partitions` 确认现状；`status=failed` 时记录 `stage` 与 `error`。本地预检脚本见[示例程序](examples.md)。
