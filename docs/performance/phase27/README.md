# P2.7 · RM-01 在 ESP-IDF 5.5.7 上的片内内存

## 离线复核

在独立干净检出中使用 ESP-IDF v5.5.7（90072eb），Xtensa GCC 14.4.0（esp-14.4.0_20261030），保留仓库 sdkconfig、风扇租约与 16 MiB 分区。D 用 3ea6306，相比 e19817f 只多文档，生成配置与 P2.6 tracked557 相同。E 用合并提交 29203c2，父提交为 D 和 ac937ae。F 同 E，仅在独立配置启用 ROM。三者不含 #98。版本字符串无法区分 E、F，按 [ledger.json](ledger.json) 核对 SHA-256。

在同一台主机的三个干净构建目录分别执行下列步骤。先设置绝对路径 OUT 和版本代号 label。构建过程中保持源码干净。用含本报告的检出执行最后的对照脚本。

```bash
cp sdkconfig "$OUT/$label.config"
if [ "$label" = F ]; then
  sed -i.bak 's/^# CONFIG_SPI_FLASH_ROM_IMPL is not set/CONFIG_SPI_FLASH_ROM_IMPL=y/' "$OUT/F.config"
fi
idf.py -B "$OUT/$label" -D SDKCONFIG="$OUT/$label.config" build
# 完成三版后
python tests/performance/phase27/compare.py "$OUT"
```

## 执行器与 Flash

D 的栈为 16,384 B。E/F 的栈为 15,104 B，TCB 为 352 B。连续十次一秒收取超时后可退出。再次受理需预留 15,456 B 及分配开销。目标架构反汇编检查仅覆盖直接调用前缀，不代表完整调用链高水位。队列和 Socket.IO 各保留 16 个位置。日志、规则、连接等任务数据放外部 BSS，锁、队列控制块和执行所有者留在片内。SSH 绑定持有命令至回调结束，日志监控复制的三个字符串均显式终止。

ESP32-S3 支持 ROM 驱动及映射，项目为 16 MiB 四线 Flash。F 的生成配置中原本关闭的 AUTO_SUSPEND 和 VERIFY_WRITE 不再可选。IDF 的 spi_flash/esp_flash_api.c 保留读实现、写入包装与零长擦除修正，写和擦除转入 ROM。flash_mmap.c 仍在包装层处理映射锁。不能仅凭芯片厂商选项判断 ROM 探测兼容性。NVS 提交、APP OTA、单分区 WWW 和恢复流程均依赖实际写擦行为。主机 HTTP 镜像测试不能证明这些操作能在 F 上可靠完成。

## 回退与后续

源码可从 3ea6306 重建 D，也可按逆序撤回后续记录并对 29203c2 执行 git revert -m 1。F 无默认配置改动，丢弃隔离配置即可回到 E。设备按本轮接手备份恢复，需分别校验两个 APP 槽、启动选择和单独的 WWW。不能使用双槽整包代替原槽备份。后续与 #98 集成时重新核对 ts_cmd_led.c 已移除的字体缓存、ts_log.c 头文件、VFS、字体占用及新 WWW 配对。

## 离线结果（字节）

| 对照 | 堆起点提前 | 工作时估算 | 回收后估算 | 外部 BSS 增长 | APP 缩小 |
|---|---:|---:|---:|---:|---:|
| D → E | 11,072 | 12,352 | 27,808 | 12,096 | 4,688 |
| E → F | 9,280 | 9,280 | 9,280 | 0 | 11,664 |
| D → F | 20,352 | 21,632 | 37,088 | 12,096 | 16,352 |

使用 ELF 和 MAP 的堆起点差值，避免重复计入共享 IRAM、DRAM、DMA。工作时另加栈差，回收后相对 D 加回原栈和 TCB。未计对齐、分配开销和动态业务差异。D/E/F 的 APP 分别为 2,290,672、2,285,984、2,274,320 B，WWW 与分区表逐字节一致。首轮 F 含分析脚本造成的工作区版本标记，已隔离并由干净重建替代。

主机测试通过 runtime、core、ws、built 四组，含执行器 32 轮、16 路并发、首次受理、内存不足、暂停和重启、SSH 日志、存储、风扇及 WS。打包网页运行 failure-messages 与 ota 两组共 86 项通过，使用本地模拟接口。三版真实镜像在主机端校验 OTA GET、HEAD、范围请求、32 个网页资源、串口包地址与摘要。整页刷新后的 APP/WWW 接续风险沿用 P2.6 的单独结论。

[同机实测、恢复结果与采用建议](field.md)
