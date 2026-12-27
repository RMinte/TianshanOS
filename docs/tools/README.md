# 文档检查与 PDF 排版 · Documentation tools

RM-01 · 0.8.1

从仓库根目录运行以下命令。需要 Node.js 22 或更高版本。生成 PDF 还需要 Google Chrome 和支持简体中文的字体。整个过程在本机完成，无需连接 RM-01。

Run the commands below from the repository root with Node.js 22 or later. To create PDFs, install Google Chrome and a font that supports Simplified Chinese. No RM-01 connection is needed.

## 检查本地链接 · Check local links

只查链接时，运行这两条命令即可。工具会检查项目首页、文档、帮助页和截图说明中的文件路径与章节链接。外部链接请另行核对。

These two commands check file paths and section links in the project READMEs, documentation, help pages and screenshot instructions. Check external links separately.

```sh
npm ci --prefix docs/tools
node docs/tools/check.mjs --links-only
```

## 检查与导出 API 指南 · Check and export the API guides

使用 Python 3.9+、Node.js 22+ 和 Git。先按上一步安装依赖。工具按 [API 版本清单](../api-guides/0.8.1/manifest.json) 中的固件提交读取注册表、权限、请求方法和订阅主题。本地 Git 历史需要包含该提交。检查旧版时，传入对应的指南版本即可，无需切换当前分支。

Use Python 3.9+, Node.js 22+ and Git. Install the dependencies above. Keep the firmware commit from the [API manifest](../api-guides/0.8.1/manifest.json) in your local Git history. The checker reads registrations, permissions, methods and topics at that commit, so you can check earlier guides without switching branches.

```sh
python3 docs/tools/api/check.py --version 0.8.1
python3 docs/tools/api/check.py --version 0.8.1 --out output/api-guides/0.8.1
```

第一条只检查。第二条检查通过后，分别生成中英文单文件 Markdown、含两本指南和示例源码的 ZIP、接口清单 `inventory.json` 与 `SHA256SUMS`。清单分别记录固件提交与最近一次修改本版指南的提交。`modified: true` 表示指南目录有未提交的改动。

The first command only checks. The second also exports two standalone Markdown guides, a ZIP containing both guides and example files, `inventory.json` and `SHA256SUMS`. The inventory lists the firmware commit separately from the last commit to change this edition. `modified: true` indicates local changes to the guide directory.

改动 API 指南或工具的 PR 会自动检查链接、导出结果和示例。可在本地运行相同检查。示例采用模拟响应，接口行为和文字说明仍需对照实现审阅。

Pull requests touching the API guides or tooling run these checks automatically. Run them locally to verify links, exports and examples. Examples use simulated responses. Review descriptions of behavior against the actual handlers.

```sh
node docs/tools/check.mjs --links-only
python3 tests/api-guides/test_guide.py
python3 tests/api-guides/test_examples.py
```

## 生成中英文 API 手册 · Build the two API PDFs

安装上面的文档依赖、Google Chrome 和中文字体。构建时会先检查原稿，再按版本清单排版，无需手动合并 Markdown。

Install the documentation dependencies above, Google Chrome and a Chinese font. The build checks the chapter sources and assembles both editions from the manifest.

```sh
npm ci --prefix tests/prompts
node docs/tools/build.mjs --source docs/api-guides/0.8.1 --out output/pdf
```

打开 `output/pdf/` 中的 `TianshanOS-API-User-Guide-0.8.1-zh-CN.pdf` 和 `TianshanOS-API-User-Guide-0.8.1-en-US.pdf`。核对封面版本和修订号，从目录跳到接口索引，点击页码查看参数表和请求示例。复制代码时只选框内正文。附录含完整源码，原稿没有未提交改动时还提供对应提交的文件链接。

Open the `zh-CN` and `en-US` files separately. Check the cover version and revision. Follow the contents to the API index, then click a page number to check the parameter table and request example. Select only the code inside each box. The appendices include full source listings and link to the matching Git commit when the guide has no local changes.

安装 Poppler 后可运行 `python3 tests/api-guides/test_pdf.py output/pdf` 检查成品页码、接口路径和示例。需要逐页检查时，给构建命令加上 `--preview` 保留 HTML 和分页清单。

With Poppler installed, run `python3 tests/api-guides/test_pdf.py output/pdf` to check page numbers, API paths and examples in the PDFs. Add `--preview` to the build command to keep HTML and page data for inspection.

## 核对四份指南并生成 PDF · Check and build all four guides

先安装上一步的依赖。确认 `docs/guides/0.8.1/` 下有 `zh-CN/`、`en-US/` 和 `images/`。每种语言都需要 `admin.md`、`root.md`、12 张配图和 `source.json`。如果只有工具和旧版文档，可以先检查链接或[生成界面截图](../../tests/guide-screenshots/README.md)。

Install the dependencies above first. Check that `docs/guides/0.8.1/` contains `zh-CN/`, `en-US/` and `images/`. Each language needs `admin.md`, `root.md`, 12 screenshots and a `source.json` manifest. Without the guide files, you can still check links or [capture screenshots](../../tests/guide-screenshots/README.md#english).

```sh
npm ci --prefix tests/prompts
node docs/tools/check.mjs --version 0.8.1 &&
  node docs/tools/build.mjs --source docs/guides/0.8.1 --out output/pdf
```

先确认检查通过，再打开 `output/pdf/` 中的四份文件。逐页核对语言、账号、截图、目录页码、书签和链接。给最后一条命令加上 `--preview` 可保留 HTML 和分页清单。新版指南使用单独的版本目录，保留旧版原稿。

After the checks pass, review the four files in `output/pdf/`. Check the language, account, screenshots, contents page numbers, bookmarks and links. Add `--preview` to the last command to keep the HTML and page data. Use a separate directory for each new version to preserve earlier editions.

以上命令只生成本地文件。仅合入 `docs/` 和 `tests/` 下的改动会运行检查，不会发布固件。

These commands only write local files. Merging changes confined to `docs/` and `tests/` runs checks without publishing firmware.
