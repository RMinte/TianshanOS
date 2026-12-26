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
