# 双语指南截图 · Guide screenshots

RM-01 · 0.8.1

从仓库根目录执行。使用 Node.js 22 以上版本、Git、tar 和 Google Chrome。Playwright 版本由 [tests/prompts](../prompts/package.json) 锁定。默认使用含 0.8.1 完整提交的本地检出。浅克隆缺少该提交时，先获取版本历史。

```sh
npm ci --prefix tests/prompts
node tests/guide-screenshots/capture.cjs --out output/playwright/images
```

- 默认生成 `zh-CN` 和 `en-US`。单独核对英文时加 `--lang en-US`。`--debug` 额外输出仅供核对的整页截图。
- 默认版本固定到 0.8.1 的提交。用 `--ref <提交号>` 检查其他沿用 0.8.1 网页及测试目录结构的可信版本。网页、模拟设备和构建信息均从该提交提取。当前 React 界面使用[独立的视觉复验步骤](../../components/ts_webui/frontend/README.md#离线视觉复验)。
- 脚本在本机启动模拟设备。只使用示例数据，不需要真实设备、账号密码、私钥、授权文件或恢复密钥。请勿将现场资料放入 [fixtures](fixtures/device.cjs)。
- 账号、按钮、语言和截图范围检查通过后才复制图片。每种语言各有 12 张图，含 Admin 和 Root 不同的菜单与权限。`source.json` 记录版本、提交、ESP-IDF 和图片文件名。
- 并排核对两种语言的图片、文字和裁切后，再将对应目录中的 PNG 和 `source.json` 更新到 `docs/guides/<版本>/images/`。不要提交预览目录。见[文档工具](../../docs/tools/README.md)。

## English

Run the commands above in a full checkout with Node.js 22 or later, Git, tar and Google Chrome. Use `--lang zh-CN` or `--lang en-US` to inspect one locale. The default revision is pinned to 0.8.1. Use `--ref <commit>` for a trusted revision that still uses the 0.8.1 WebUI and fixture layout. The script reads the page, fixture and build versions from that revision. See the [React WebUI checks](../../components/ts_webui/frontend/README.md#离线视觉复验) for current builds.

The browser loads the shipped interface on a loopback simulation. Only synthetic records belong in the fixtures. The script checks account controls and language before copying the requested sets. Compare both sets, then copy only the approved PNG files and source manifests into the matching guide version. Keep debug previews out of Git. Browser and font differences can affect individual pixels.
