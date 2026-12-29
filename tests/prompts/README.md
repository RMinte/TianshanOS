# Prompt and operation-result regressions

Run from the repository root. The test harness loads the **actual** inline translator in `index.html`, language packs and complete production JavaScript into a VM. It does not import the hand-transcribed reproduction package.

```sh
npm ci --prefix components/ts_webui/frontend
npm run build --prefix components/ts_webui/frontend
npm ci --prefix tests/prompts
npm test --prefix tests/prompts
npm run test:browser --prefix tests/prompts
node --test tests/prompts/security.browser.test.cjs
npm --prefix tests/prompts run test:configuration
```

[The shared fixture](../webui/fixture.cjs) serves a compiled WebUI on the loopback interface. Its [device data](../webui/profiles.cjs) is synthetic. The layout suite and the critical CSS tool retain their original entry points.

```sh
npm run test:layout --prefix tests/prompts
python3 tests/macos27-r2/critical.py --check
```

Use `node tests/webui/csscheck.cjs SOURCE.css BUILT.css` to compare parsed rules in Chrome. For individual images, `python3 tests/webui/pixdiff.py BEFORE.png AFTER.png OUTPUT_DIR` writes a comparison and heatmap to an existing directory. It requires Pillow and NumPy.

Run a single group with `npm run test:browser --prefix tests/prompts -- core` (or `operations`, `automation`, `visual`). Omitting the group runs all four. Run `visual` with WebGL enabled for the Liquid Glass rendering tests. Set `IDF_PATH` to the matching ESP-IDF checkout for the Origin test in `core`. New browser test files belong in `browser-groups.cjs`. Offline xterm and packaged-resource tests have separate commands.

CI builds the frontend in `web-tests` and shares that commit's `dist` with the three browser groups and runtime tests. Automation and fan replay still compile individual React views with Vite. The separate firmware build produces `web_optimized` for `test:packaged` and the offline smoke tests.

CI sets `TS_TEST_DISABLE_WEBGL=1` for business and offline smoke tests. This selects Chrome's native WebGL fallback while leaving 2D canvas and motion preferences intact. Leave it unset for GPU visual checks. CI omits routine review images. The shared page helper and the responsive layout suite capture failures under `output/browser-failures/`.

The browser suite requires locally installed Chrome (`channel: 'chrome'`). It serves the actual WebUI on an ephemeral localhost port, intercepts all `/api/` calls, replaces WebSocket with a stub and rejects external requests. Only the terminal retry test supplies local fixture responses for CDN URLs. It does not use device addresses, credentials, firmware, or real commands. The xterm fixture verifies resource recovery and production initialization, not xterm rendering itself.

No device validation is performed. Real file storage, browser disk download completion, SSH execution, power state, protection, firmware upgrades and embedded resource packaging require separate authorized acceptance.

`static.test.cjs`: literal/conditional translations, HTML attributes, finite dynamic families and placeholder contracts. `regression.test.cjs`: actual API/UI/terminal functions with controlled network, DOM, time and device-result inputs. `browser.test.cjs`: actual HTML/deferred-script loading, DOM safety, language recovery and terminal CDN retry. Browser screenshots are written under `output/playwright/`.

`ownership.browser.test.cjs` covers endpoint contracts, startup/navigation ownership, upload generations, modal ownership, out-of-order outcomes, and independent directory refresh. It is included in `test:browser`.


自动化配置重构的当前网页验证入口：

```sh
npm --prefix tests/prompts run test:configuration
```

`configuration.browser.test.cjs` 使用实际页面和本地 HTTP 设备夹具，检查工作来源、整套副本、保存版本、引用删除／最终强删、立即导入和窗口归属。`service-runs.browser.test.cjs` 检查独立运行身份、冻结主机／密钥引用／日志位置、显式核验与停止、普通后台命令接管，以及流式输出／日志的迟到结果。两者均检查中英文手机和桌面布局。

旧的“服务未确认停止则不得删除”与“等待重启删除”测试及静态响应夹具已经移除，其相反的旧行为不再作为验收标准；真实对象删除和运行记录持久化分别由 `tests/runtime/run_config_storage.sh`、`test_service_control.py`、`run_service_runs.sh` 连接生产实现验证。这里的浏览器夹具没有连接 ESP32、真实 SD 卡或 SSH 主机。其余历史 flow／wire 用例仍在接管，本入口通过不等于全部脚本已经通过。

`npm run test:packaged --prefix tests/prompts` reads the actual build output selected by the absolute `TS_PACKAGED_WEB` environment variable. It checks that script, stylesheet and dynamic language URLs share the generated content version, then operates configuration and independent-run controls in Chrome. It requires a completed ESP-IDF web build and does not silently replace it with source files.

`configuration-lifecycle.browser.test.cjs` 检查用户变量删除、重复编号拒绝、无主机命令重新关联、主机／数据源编辑、密钥删除影响和真实错误提示；复用现有本地页面夹具，并纳入 `test:browser` 与 `test:configuration`。中英文新弹窗检查手机和桌面宽度，不连接实机。
