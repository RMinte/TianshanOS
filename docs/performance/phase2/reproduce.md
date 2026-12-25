# P2 复测和恢复

[候选与预算](README.md) · [编译账](ledger.json) · [校验记录](verification.json)

## 离线复现

在两个干净的独立检出分别选 `ea22d34` 和 `9650d45`，后者是候选固件提交。文档提交不参与版本生成。使用同一 ESP-IDF v5.5.2（`30aaf64524299d3bde422ca9a2848090d1bc5d0f`）和锁定依赖。将 B、C 两个构建目录放在源码树外，保留仓库随附的 build/。以下命令在设置好 B_SRC、C_SRC、IDF_PATH 并导出 SDK 环境的 Bash 中运行。

```bash
set -e
out=$(mktemp -d)
build_rm01() {
    local source_dir=$1 target_dir=$2
    mkdir "$target_dir"
    cp "$source_dir/sdkconfig" "$target_dir/sdkconfig"
    (cd "$source_dir" && idf.py -B "$target_dir" -D SDKCONFIG="$target_dir/sdkconfig" build)
}
build_rm01 "$B_SRC" "$out/B"
build_rm01 "$C_SRC" "$out/C"
cd "$C_SRC"
python tools/ci/check_web_artifacts.py --build-dir "$out/C"
python tests/performance/phase2/compare.py "$out/B" "$out/C" > "$out/compare.json"
```

脚本从交叉编译对象读创建函数的第三个实参和调用帧，从 DWARF 读类型，从 MAP 和 ELF 交叉核对静态节和堆起点。它针对本次 Xtensa 工具链和调用结构。路径、构建时间和 Git 标识会影响应用哈希。构建输出只用于本地验证。

可选参数 `--p15 verification.json` 接 P1.5 的 `verify.py --full` 输出，`--observed-b DIR` 接灯板实测的原构建目录。仅凭 B、C 也能独立计算两者差额。另有 `--rom DIR` 校验单独的 ROM 试编，使用独立配置副本且只把 `CONFIG_SPI_FLASH_ROM_IMPL` 设为 y。未把该选项写进产品。旧灯板探针和 P1 任务占比均未带入。

## 已执行的检查

在 C 检出执行下列测试。工具依赖包括 Clang、ASan、UBSan、ESP-IDF cJSON、Node 24、tests/prompts 锁定依赖和 Chrome。通用宿主套件会再调用一部分子测试，不能把数字直接相加。

```bash
bash tests/runtime/run_all.sh
for suite in host operation_adapter reviewer f1_f2; do
    bash "tests/ws_subscriptions/run_${suite}.sh"
done
bash tests/fan_monitor/run_host.sh
cj="$IDF_PATH/components/json/cJSON"
python3 tests/fan_review/run_host.py --check --cjson-dir "$cj" --output "$out/fan.jsonl"
node tests/fan_review/test_ui.cjs "$out/fan.jsonl"
python3 tests/fan_decay/run_host.py --csv "$out/decay.csv"
node tests/fan_decay/test_ui.cjs
for period in 1000 60000; do
    python3 tests/fan_tti/run_host.py --cjson-dir "$cj" --period-ms "$period"
done
node tests/fan_tti/test_webui_v32.cjs
python3 -m unittest discover -s tests/ci -p 'test_*.py'
npm test --prefix tests/prompts
web="$out/C/esp-idf/ts_webui/web_optimized"
TS_PACKAGED_WEB="$web" TS_TEST_WEB_GZIP=1 npm run test:packaged --prefix tests/prompts
PROJECT_WEB_ROOT="$web" OFFLINE_RESULTS="$out/xterm" node --test \
    tests/prompts/xterm-offline.test.cjs tests/ci/test_web_resource_failure.cjs
```

- [执行器生命周期](../../../tests/runtime/test_action_worker.c)使用生产 C 和 pthread 调度替身，虚拟推进超时。32 轮各 16 个并发提交者，覆盖初始化未就绪、两类在途提交、旧任务退出期间创建新任务、创建失败和重试、暂停、直接服务指令及退出。另测 16 个等待槽满时拒绝第 17 个，回调立即补位，结果清零、引用归还、超时后完成和取消。
- SSH 覆盖普通及后台命令、排队时切配置、失败回退、两种分配都失败、长输出和匹配。P1 `2381a6d` 的 `p1_mem.action_cmd` 从当前源码提取匹配函数，6 场景各 3 次，最高请求 131,072 B，结束余量均为零。未连接远端服务。
- 配置和采样覆盖 64/65 条规则、变量容量、旧回调、Socket.IO 断线重连、采样时效与失败。P0 变量查询用合成迭代器到 512 行。运行时还覆盖 HTTP/WS、终端、日志竞争、灯效与 GIF、LPMU、供电、存储和 OTA 模拟路径。两种 TTI 周期的 F1–F11 通过。
- 14 项 CI 策略和 169 项网页用例通过。打包页面 1 项、离线终端和资源缺失 4 项通过。P0 的一对冷、热加载通过。模拟设备受理延迟固定 120 ms。中文桌面和英文窄屏触控均只提交一次，禁用卡片和长按拖动不误触发，切页、订阅、反馈、减少动效及溢出断言通过。实机交互速度未测。
- 打包前目录含 44 个文件，其中 12 对压缩和未压缩版本。实际 SPIFFS 目录 32 个文件逐一与 B 匹配，重建 WWW 字节完全相同。

如保留 P0 `f5dba74` 检出及其浏览器依赖，将 P0_SRC 设为该路径。从 C 的干净检出执行。P0 的 head 字段指向工具版本，web-build.json 绑定实际候选。

```bash
python3 -B "$P0_SRC/tests/performance/variables.py"
python "$P0_SRC/tests/performance/build_evidence.py" "$out/C" "$out/proof"
P0_BUILD_JSON="$out/proof/build.json" bash "$P0_SRC/tests/performance/run_browser.sh" \
    "$web" "$out/ui" 1 1
```

## 撤回

候选分支 `codex/performance-phase2` 仅有本地提交。已在临时文件副本逐组反向应用补丁，全部反向应用后文件内容、存在性和权限与基点一致。未在本工作区执行回退，也未为每种组合重新编译。

| 目的 | 在干净的候选检出执行 |
|---|---|
| 只撤空闲回收，保留较小的常驻执行器 | `git revert --no-edit f54258c 1788af4` |
| 连同栈和 SSH 改动一起撤回 | `git revert --no-edit f54258c 1788af4 e5f3ef9` |
| 规则和连接表、控制台、日志或 LPMU 单项撤回 | `git revert --no-edit` 后接对应的 `a6f7f81`、`d605adc`、`b197c7a` 或 `1dd6fcf` |
| 全部恢复到 B | 在独立干净检出使用 `ea22d34` 和相同 sdkconfig 重建 |

撤回执行器后，专门检查冷启动调用图的 P2 脚本不再适配。回退镜像仍应按对应源码运行宿主测试并核对新版本及摘要。没有配置或存储格式迁移。

## 需另行授权的 RM-01 对照

1. 先核对设备身份、当前固件、分区、运行槽、供电和占用。开串口或进入下载模式可能复位设备，管理会话将中断。记录原有业务开关、灯效、风扇、电源和网页摘要。现场条件不符先停，不使用旧备份代替开测前备份。
2. 本地私存当前运行 APP 和 WWW 完整分区，分段读回校验，记录分区表、OTA 数据、备用槽摘要。只在确认可恢复时测试本次重建 B 与正式 C。仅在 WWW 不匹配时临时换配套 WWW。刷写范围不涉及引导程序、NVS、密钥、分区表、OTA 数据、备用槽或 SD。ROM 实验版不参加。
3. 固定 28/30 条规则、vLLM SSH 轮询关、AGX Socket.IO 保留。复用 P0 单读者 CPU/内存采集器，间隔 2 秒，首点只预热 CPU。开机 GIF 亮度 111 取 15 窗，静态白色二维码、白色呼吸和火焰亮度 12 各 30 窗，动态速度 50。保持 P1.5 页面顺序，灯效只作临时切换。
4. 通过任务详情辨认执行器是否在场，分开比较创建前、工作中、空闲超过 10 秒后及再次触发。任务快照在主采样窗外取，不能只按总任务数推断。记录 INTERNAL、PSRAM 当前空闲中位、最低样本、历史低点、最大块，另列 DMA 详情。现有接口没给出的 INTERNAL | 8BIT、DMA 历史低点及毫秒峰值保持空缺。
5. 火焰下复查终端、系统、内存详情和自动化切换。各 6 次只读接口及 24 次 WS 往返，保留慢请求。仅用已确认无硬件或业务副作用的现有卡片测冷、热点击，分记点击、发送、受理、页面反馈。没有合适卡片就跳过实动作。不执行远程 SSH、供电或风扇切换。
6. 发生异常或测完立即恢复本次原 APP 和改过的 WWW，完整读回比对。复核启动槽、版本、灯效、网页、WS 和业务状态，释放 USB。恢复验证独立于性能结果。
