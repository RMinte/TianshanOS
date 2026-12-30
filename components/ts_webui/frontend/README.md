# 天山系统 WebUI

仓库根目录使用 Node.js 22.12 以上。下列测试只使用本地模拟数据。两份 package-lock.json 固定前端和测试工具。

```sh
ui=components/ts_webui/frontend
npm ci --prefix "$ui"
npm ci --prefix tests/prompts
npm run check --prefix "$ui"
npm run build --prefix "$ui"
npm test --prefix tests/prompts
npm run test:browser --prefix tests/prompts
npm run test:xterm --prefix tests/prompts
```

## 维护入口

- index.html 保留首屏配色、图标和启动顺序。src/main.tsx 建立唯一 React 根，Pages.tsx 负责换页。登录、导航、业务页面、弹窗和通知由 React 管理。
- 页面接收业务快照和动作。新动作通过 src/actions.ts 和 src/device/connect.ts 绑定。按域修改 src/device 下的模块。订阅、在途操作和草稿要明确归属页面或会话，新一轮操作不得消费过期响应。
- 浏览器和 VM 加载同一份同步顶层脚本 controllers.js。src/device/index.js 只负责加载，其他模块按需直接导入。tools/device.mjs 保留顶层名称和执行顺序，不做闭包隔离或自动裁剪。勿直接编辑生成文件。web/js 仍提供通信、语言、拖放和终端支持。xterm 按需从本地加载。
- 复用 Control、TextField、ChoiceField、BooleanField 与 src/glass.css 尺寸令牌。隐藏字段只承载值。行内操作、混合全选、原生数值、颜色、文件、单选和多行输入的例外由 tools/check-ui.mjs 与浏览器测试核对。不要在页面上叠加第二套按压变换。
- Liquid Glass 由 tools/vendor.json 锁定，源码位于 src/components/liquid-glass。除登记的 Switch 激活事件补丁外保留原始字节与许可证。lab 分别校验原版和本地版，product-pair 在上游归档中复用 tools/patches 的补丁后核对构建。上游纳入修复后随版本升级移除补丁。改布局时检查首次绘制 CSS、web/css/style.css 和 src/glass.css 的最终组合。
- vite.config.ts 在构建时接入 src/glassFrame.ts 和 src/dialogBackdrop.ts。新挂载的玻璃一起读取用于比较的缩略图，弹窗使用局部背景。更新上游时核对这些接入点和首帧。
- 首页前台订阅 system.dashboard，后台暂停，回到前台恢复。仅展示数据使用 model.publish 合并渲染，交互中需要立即读取新控件时使用 model.update。
- 主题切换仅重挂取色的透镜控件，表单模型继续保存草稿。SheetLayer 管理普通表单的打开顺序、焦点返回与取消。原版对话框与下拉拥有自己的焦点管理。通知优先出现在居中对话框下方，并避开底部表单操作区、展开的下拉菜单和安全区。
- 手机底栏使用 GlassTabBar。宽度到 719px 为移动布局，高 62px、图标 28px、字 10px，英文六项在小屏下按可用宽度缩至最小 25px 图标和 9px 字号。字体放大后，非选中区横扫移动整栏，选中区可以直接拖动透镜。
- CMake 在构建目录生成 web_raw、web_optimized、web_spiffs 与 www.bin。运行 python3 tools/ci/check_web_artifacts.py --build-dir 后接实际构建目录检查镜像。lab、dist-lab、探针、测试记录均不随固件分发。

## 离线视觉复验

需要本地 Chrome、Playwright WebKit 和对应提交的上游 Git 检出。LG_CHECKOUT 指向该检出根目录。像素统计另需 Pillow。测试结果写入 output/playwright。

```sh
ui=components/ts_webui/frontend
npm run lab --prefix "$ui" -- "$LG_CHECKOUT"
node tests/prompts/glass-trace.cjs
npm run product-pair --prefix "$ui" -- "$LG_CHECKOUT"
node tests/prompts/glass-product.cjs
node tests/prompts/glass-report.cjs
python3 tests/prompts/glass-pixels.py
node tests/prompts/glass-viewports.cjs
```

玻璃画布可共享一个图集，比较时需核对目标画布的绘制和复制，单看整页 shader 列表无法确认组件工作。TS_GLASS_TRACE 指定独立页的新输出目录。独立页运行 22 对，比较实际外框、指针或输入事件和着色器，日期滚轮检查拖动前后值。产品版先比对原版组件重建结果与当前构建的哈希，再为 21 个业务控件各录制一次。TS_GLASS_PRODUCT 指定本次采样的空目录。风扇调速和 NAT 关闭都要核对模拟写入、状态回读和界面显示。pixels.json 记录操作中、结束后相对静止画面的变化，以及相邻录像帧的变化量。判断与原版的差异时使用独立页对照。TS_GLASS_RESULTS 单独指定多视口结果目录。TS_THEME_RESIZE_RACE=1 让浏览器调整尺寸后立即请求主题切换，单独检查视图快照竞争。浏览器仿真不能代替真机时延和内存测量。

复查控件清单时，在 frontend 目录运行 `node tools/check-ui.mjs ../../../output/migration/control-inventory.json`，输出实际使用位置、原生字段和保留的浏览器操作。像素测试会读取包含玻璃画布的合成画面，排查按钮裁字时使用文本范围和点击命中点。光学缓冲区会扩大控件自身的 scrollWidth，无法据此判断文字边界。

对比静置与通知开销时，运行 `node tests/prompts/glass-idle.cjs "$BASE_WEB" "$NEW_WEB" "$RESULT_JSON"`。前两个目录都应是保留源文件及 gzip 的 web_optimized。模拟设备仅在回环地址运行。脚本比较首屏订阅和读取，以及 11 秒窗口内的请求及发送记录，并保留浏览器任务、布局和堆指标。
