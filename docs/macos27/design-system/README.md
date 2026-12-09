# TianshanOS

天山操作系统的 WebUI 设计系统（Liquid Glass v3.1 浅色规范 · 桌面紧凑密度）。TianshanOS 是运行在 ESP32-S3 上的带外管理系统，管理推理计算机（Jetson AGX）与应用计算机（LattePanda Mu），WebUI 以 SPIFFS 镜像形式存放在设备里，前端为原生 HTML、CSS、JS，没有构建框架。

本系统与 `components/ts_webui/web/` 的生产代码（`index.html` 关键 CSS、`css/style.css`、`js/app.js`）保持严格同步，并对照 Liquid Glass UI v3.1 设计规范落实材质层级、同心圆角、弹簧物理与色彩克制。

## 内容规范

- 界面为中英双语，所有文案走语言包（`js/lang/zh-CN.js`、`en-US.js`）。新增文案两种语言同时加。
- 标签用名词或动词短语：「系统」「网络」「同步时间」「重启」。按钮写它做的事，不写「确定」。
- 数值和单位分开排版：`128 / 320 KB`、`19.2 V`、`40%`，遥测数值统一启用等宽数字 `tabular-nums`。
- 状态用词固定：已连接 / 未连接、已启用、已同步。危险操作要写明对象，例如「删除证书」。
- 设备是真实硬件：写错误时带上设备侧原因，不写「出错了」。
- 页脚法务与商标声明随语言自动联动；`RMinte.com` 官网链接使用标准无衬线 UI 字体、无下划线，可直达官网。

## 视觉基础（Liquid Glass v3.1）

- **结构反转（Plain Panels + Glass Controls）**：剥离全页半透明壳与全宽顶栏壳。暖沙金（`#f8d9a4` / `#e1d5bd`）到冰川天蓝（`#c4dfef` / `#9ec0e0`）壁纸（绝不引入紫色）之上，内容区采用高对比陶瓷白纯面板（`.card`：`rgba(255,255,255,.88)`，无 `backdrop-filter`），内部次级分组（`.w-tile` / `.grp` / `.card.in`）采用微灰 `#f4f6f9`。玻璃材质严格保留给浮动控件与顶层浮层。
- **顶栏与滚屏避让**：左侧山形标与 `TianshanOS` 字标不套胶囊，静止裸浮于画布上，滚屏超过 `24px` 后自动淡出上移避免与卡片文字碰撞；中间 `.nav` 与右侧 `.user-menu` 为两座等高 `44px` 独立玻璃胶囊（`.g-ctl`）。
- **四级光学与渐进折射（Tier 2）**：
  - 顶栏胶囊与浮层默认使用低模糊石英玻璃 + 双层镜面高光，饱和度克制在 `saturate(1.22–1.35)`（防止平缓渐变壁纸上产生“取色感”过饱和）；Chromium 自动启用内联 SVG `feDisplacementMap` 边缘折射（`#lg-refract` / `#lg-refract-float`），Safari/Firefox 与 `prefers-reduced-transparency` 平滑回退。
  - 顶层下拉浮层（`#lang-menu` 与全站 30 处 `<select>` 升级成的 `#lg-select-menu`）均独立挂载至顶层节点并用 `position: fixed` 锚定，彻底杜绝嵌套 Backdrop Root 导致的模糊失效。
  - 弹窗遮罩层不糊化背景，让弹窗壳体直接折射下方清晰画面；内部 `.grp` / `.card` 采用半透内腔。
- **紧凑密度与同行等高（One Height Per Row）**：控件严格采用 **`32px (sm)` / `40px (md)`** 两档高度，任何一行内不得混高；独立按钮间距 ≥ `8px`，强关联操作收入 `.btn-group` 共享同一块表面；全站分段控件（`.seg`）统一为 `999px` 全胶囊凹槽 + 镜面弹簧滑块（`.glass-lens`）。
- **同心圆角（$R_{\text{outer}} = R_{\text{inner}} + p$）**：Sheet 弹窗 `28px` / padding `18–20px` → 内块 `10px`（含系统日志内嵌终端框）；一级卡片 `24px` → 内块 `10px`；下拉菜单 `16px` / padding `6px` → 选项 `10px`；分段胶囊与滑块 `999px`。
- **色彩克制与状态表达**：
  - 强调色仅一个蓝色（`--accent:#007aff` / `--accent-text:#0064d2`），每屏最多 1 处主蓝色 CTA。
  - **红色预算**：破坏性按钮平时保持中性石墨灰（`--ink-2`），仅 `:hover` / `:active` 浮现警示红；常驻实心红/红字严格只留给确认弹窗不可逆主按钮、真实硬件故障与温度信号失效、表单校验错误。
  - **电源控制（方案 A）**：设备面板的推理计算机 / 应用计算机电源钮保持纯中性文字与表面，仅左侧 `7px` 状态圆点传达运行/在线（绿）、检测中（琥珀脉动）、关闭（灰）。
  - **风扇温控与实时曲线**：单风扇卡片无外框线（`border:0; box-shadow:none`），遥测刷新原地局部更新不销毁 `.seg` 滑块；浏览器本地 60s 历史 + 未来 45s 物理时间对齐双轨平滑曲线（有效温度蓝实线 + EMA 平滑预测琥珀虚线，0 ESP32 运行期开销）；`TTI` 徽标为 `24px` 磨砂石英胶囊 + `5px` 蓝宝石微光圆点。
  - **LED 取色**：沿用亮度、色相、饱和度三条同款滑条并列（白光 = 饱和度 0）。
- **物理动效与无障碍**：基于 `linear()` 弹簧曲线驱动滑块 `Travel`、按钮微距高光追踪（`--px/--py`）与按压反馈、菜单 `Grow`、弹窗 `Rise` 与分级 `Esc` / `Cmd+.` 关闭（先关下拉菜单，再关顶层弹窗）；完整覆盖 `prefers-reduced-motion` 与 `prefers-reduced-transparency`。

## 图标、字体与品牌

- 图标采用内联 Phosphor Regular SVG 精灵（`index.html`，含新增 `#ri-usb-line` USB 切换图标），见 `Icons.md`。
- 品牌标志为山形线稿 + `TianshanOS` 矢量字标；商标字标 `RMinte` 使用 `Quantify Bold`（`web/fonts/quantify-bold.woff`，WOFF 1.0，17 KB）；正文、数字与官网链接 `RMinte.com` 严格使用系统无衬线/等宽字体。

## 使用注意

- 新代码只用本系统的语义令牌（见 `tokens.json` v2）。`legacy-*` 颜色仅为对照旧样式表而保留。
- 本系统当前为浅色主题，语义令牌结构为后续扩展深色主题预留空间。
- 页面体积受 SPIFFS 3 MiB 限制；改动 `style.css` `/*CRITICAL*/` 区后须执行 `python3 tests/macos27-r2/critical.py` 同步至 `index.html`，并遵循 `tools/minify_web.py` 压缩语法规则。

## 补充文档
- `NativeDialogs.md`：原生 prompt/confirm/alert 到 sheet/内联校验的对照表，含改代码时的异步改动面。
- `Icons.md`：内联 Phosphor SVG 精灵图标清单。
- `tokens.json`：颜色、光学玻璃、字体、间距、圆角、投影与弹簧动效令牌定义。
