# WebUI 视觉验收

合并到 `main` 时，`CI Gate` 汇总自动测试，`Visual Gate` 记录当前 PR 头提交的视觉验收结果。两个名字不要复用在其他作业中。启用分支保护之前，这些结果只供审查。

## 自动判定

`Visual scope` 从主仓库受信任的默认分支读取规则，使用 GitHub API 获取 PR 文件清单。它只按文件元数据判定，不检出或执行 PR 代码。普通文档沿用 `check_profile.ordinary_document`。仅当所有改动都在以下范围内时，才自动写入 `Visual Gate` 成功状态。

- 根目录的 `README.md`、`README_EN.md` 以及 `docs/` 内的 Markdown 文档
- `components/ts_hal/` 下的 C 源文件和头文件

重命名同时检查旧路径和新路径。混合改动、清单不全、空清单及其他路径均需手动验收。工作流检查失败时先查日志，不能据此推定免验。需要手动验收时，自动任务不写状态，避免覆盖人工结果。分支保护启用后，尚未验收的提交显示等待，不占用 Runner。

## 手动验收接口

使用可信主线中的 `tools/ci/visual_gate.py`、Python 3 和支持 `gh api --paginate --slurp` 的 GitHub CLI。可用 `python3 tools/ci/visual_gate.py inspect 117` 只读查看判定和完整头提交 SHA。

1. 确认 PR 来源可信，在独立目录检出准确的头提交。只在 Mac 上明确发起验收。不要把未受信任的代码交给本机运行。
2. 在可信上报进程中为单次调用提供 `TS_VISUAL_GATE_TOKEN`。使用仅限 `RMinte/TianshanOS` 的 Fine-grained PAT，授权 Pull requests 只读、Commit statuses 读写。不得向构建、测试进程或浏览器传入此凭据，不写入仓库、报告或命令行参数。
3. 调用 `python3 tools/ci/visual_gate.py pending "$PR" "$SHA"`，确认回传成功后开始 Mac GPU 验收。每个提交同一时间只运行一次。脚本只上报结果，不启动测试。
4. 使用同一编号和**原来测试的 SHA** 再调用一次，将 `pending` 换为实际结果。全部必测项及人工确认通过才写 `success`，断言失败写 `failure`，环境或运行错误写 `error`。等待设计确认时保留 `pending`。
5. 如 PR 已更新，重新验收新版本。网络失败时先查本次 SHA 的状态，再决定是否重报。不要把旧结果转写到新 SHA。

## 上线顺序

先合并工作流，保留观察期。已有 PR 需更新分支或重新打开以触发判定。在真实 fork PR 上查看纯文档自动放行、UI 变更等待、失败与通过回传，以及新提交的结果归属。不要把 API 请求成功当成合并保护生效。

确认两个检查在仓库最近七天内都有成功记录，再由管理员为 `main` 启用以下规则。

- 必须通过 PR 合并，分支须与主线保持最新。禁止强推和删除，管理员也遵守规则。
- 强制 `CI Gate`，来源选 GitHub Actions。强制 `Visual Gate`，来源允许任意来源，因为自动免验和人工回传使用不同身份。不要把 `Visual scope` 作业设为必需检查。
- 任意来源允许其他具有状态写权限的身份提交同名结果。启用前核对写权限和工作流。若不接受此信任范围，先暂停启用。

启用保护后暂停其他合并，先在真实 fork PR 的合并框确认以下行为。未验收、失败和新提交仍等待，主线前进后必须同步，测试合并提交上的 `CI Gate` 与头提交上的 `Visual Gate` 可以共同放行。验证结束后再恢复正常合并。

回退时先暂停相关合并，恢复原保护规则，再撤回工作流，防止缺失检查一直阻塞。此规则不改变打标签和发布流程。

参考 [GitHub 的受信任事件说明](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)、[提交状态接口](https://docs.github.com/en/rest/commits/statuses#create-a-commit-status) 和 [强制检查的生效条件](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)。
