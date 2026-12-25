# RM-01 性能改进与实测索引

本目录记录 RM-01（ESP32-S3）性能分支的实验条件、结果和复算方法。固件提交、计时构建和设备最后保留的版本分别记录。每组字母代号仅在相应报告内有效。

## 从基线到 P3.8

| 阶段 | 关键结果与范围 | 证据 |
|---|---|---|
| P0、P1 | 建立只读交互基线，以两个内核的空闲计数差分衡量 CPU。灯板是常驻热点。可选灯板 SSH 轮询关闭后的负载变化单列，不能计作固件加速。早期采样工具与探针保留在独立实验记录中。 | P0 记录 `f5dba74d`，P1 记录 `2381a6da` |
| P1.5 | 已合入 #97。四个灯板场景整机 CPU 均值相对下降约 54%–56%，空闲片内内存少约 2.6 KiB。 | [同机对照汇总](phase15/verification.json) |
| P2、P2.5 | 在 5.5.2 上把部分常驻数据放到 PSRAM，空闲时回收执行器。相对灯板基线，四个场景片内空闲增加 27.05–27.43 KiB。实际执行时需为栈和任务控制块预留约 15.1 KiB。 | [预算与复建](phase2/README.md) · [固件和基线](phase25/reference.json) · [同机复算](phase25/verified.json) |
| P2.6 | ESP-IDF 5.5.7，更新依赖、兼容性适配和构建流程。双镜像 OTA 完整重试后通过，整页刷新导致第二步无法自动接续的边界见记录。 | [升级、实测与回退](../ESP_IDF_5_5_7.md) |
| P2.7 | 选用 E，固件源码 `29203c24`，相对新版 SDK 基线多 27.41 KiB 空闲片内内存。F 的 ROM 实验保留数据，默认关闭。 | [构建](phase27/README.md) · [真机](phase27/field.md) |
| P3.0 | D 版真实首页启动一次。9.125 秒是观测到等待状态的上界。模型初始化算外部等待。 | [实测范围](phase30/README.md) |
| P3.1 | E 版计时构建，模拟启动三次。每次监控重新建连 8 次，每次检查平均约 1.25 秒，约 70% 在连接准备。 | [阶段计时与资源](phase31/README.md) |
| P3.2 | `9c494f9d` 仅在同一日志观察任务内复用。三对模拟启动实测监控建连 8→1，观察任务累计 CPU 减少约 78.6%，期间额外占用约 55.5 KiB PSRAM。 | [同机对照](phase32/README.md) |
| P3.3 | `28e47cdf` 增加 WebSocket 状态变化通知，保留定时核对和原 SSH 检查节奏。六档就绪模拟各一次，确认到下一帧回调均值 1,301→50 ms。 | [对照](phase33/README.md) · [方法](phase33/method.md) · [现场恢复](phase33/final.json) |
| P3.4 | 日志与服务卡启动预检移出 HTTP 处理线程。15 个配对窗口内页面主动只读中位数 870→28 ms。旧实例核验期间其他启动仍共用执行器。 | [对照](phase34/README.md) · [方法](phase34/method.md) · [恢复](phase34/final.json) |
| P3.5 | 同一 P3.4 计时版 18 次真机模拟。单路自动检查等待 3000→1000 ms，扣脚本实等后平均 3218→1725 ms，固定窗口双核 CPU 17.25%→19.81%。仅建议按指令配置。 | [对照与复算](phase35/README.md) |
| P3.6 | 同一基线固定 1000 ms，六对真机模拟。启动到就绪 SSH 连接 2→1，观察 CPU 低 29.4%，整机平均占用约 19.18% 不变。额外等待均值少 307 ms，三快三慢。 | [对照和恢复](phase36/README.md) · [复算](phase36/summary.py) |
| P3.7 | 停用夜间重复动作后执行器回收 15,464 B，分核差异单列。 | [分核与回收](phase37/README.md) |
| P3.8 | 单变量首页每 5 秒仍读一次。60 秒应用通信量 509,732→268,569 B，变量读取中位 61→30 ms。 | [实测与恢复](phase38/README.md) · [复算](phase38/replay.py) |

## P3.4 的测量起点

按运行标识和代次筛选浏览器记录，点击到首次出现本轮「启动中」或「等待就绪」状态的 DOM 更新均值为 1,576→113 ms。首次状态、最后就绪和反馈提示要分开计时。六档扣除模拟脚本睡眠后的等待均值为 4.574→3.444 秒，包含网络、对端命令和轮询相位。两臂共 12 次模拟启动，没有执行真实模型操作。

从每轮第二帧回调后第 10 秒开始，测试流程通过原页面查看本轮日志。在接下来的两秒内发起的 46 次独立 CPU 或内存查询中，18 次超过 100 ms，最慢 1.372 秒。观测窗外 1,158 次中有 2 次超过 100 ms。这是按实验步骤推定的时间相关性，尚未单独测得日志读取阻塞 HTTP 的时长。P3.1 与 P3.2 有旧实例记录的启动也观察到并行读请求变慢。后续应单独标记手动查日志、跟随刷新和旧实例预检的起止，保留无日志对照。

P3.3 收尾时设备恢复为未插桩 E，原业务定义已核对。新实验的优化前基准是包含 P3.2 和 P3.3 的固件及配套网页。实际切换前应核实当时设备状态。各阶段镜像不要仅按相同版本字符串辨认，恢复 APP 时同时核对独立的 WWW。

## 离线复算

在仓库根目录运行以下命令。仅使用 Python 标准库读取已保存的采样，保留断言。历史构建的行号插桩工具仅适用于相应源码版本。联网采集工具与复算分开，设备和模型服务地址由操作者在本地环境提供。

```sh
python3 -B docs/performance/phase30/recalc.py
python3 -B docs/performance/phase31/review.py
python3 -B docs/performance/phase32/recalc.py
python3 -B docs/performance/phase33/compare.py
python3 -B docs/performance/phase33/review.py
python3 -B docs/performance/phase34/replay.py
python3 -B docs/performance/phase35/summary.py
python3 -B docs/performance/phase36/summary.py
python3 -B docs/performance/phase37/verify.py
python3 -B docs/performance/phase38/replay.py
```
