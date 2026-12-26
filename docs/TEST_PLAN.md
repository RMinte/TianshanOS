# 如何选择回归测试

RM-01 · 天山 OS 0.8.1　[文档中心](README.md)

| 改动范围 | 从仓库根目录开始 |
| --- | --- |
| 发布策略 | `python3 -m unittest discover -s tests/ci -p 'test_*.py'` |
| 串口升级包 | `python3 tests/release/test_serial_upgrade.py` |
| WebUI | 用 Node.js 22 或更高版本执行 `npm ci --prefix tests/prompts`，再执行 `npm test --prefix tests/prompts` |
| 双语界面交互 | 安装 Google Chrome 后执行 `npm run test:browser --prefix tests/prompts` |
| 服务与生命周期 | [运行时测试说明](../tests/runtime/README.md) |

浏览器测试使用本地模拟设备。验收实际设备的供电、温度或升级时，请另行记录固件版本、硬件和实测结果。完整依赖和任务顺序见 [CI](../.github/workflows/build.yml)。

[查看历史资料](archive/legacy/TEST_PLAN.md)
