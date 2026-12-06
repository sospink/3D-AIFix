# Kin OS · new-18

按用户提供的完整 `new-18` 规格实现的独立静态营销页面。

在此目录执行：

```sh
npx serve . -l 5203
```

然后访问 `http://localhost:5203`。无需构建、框架或本地 npm 依赖；ES modules 需要 HTTP 服务，不能用 `file://` 打开。

页面从 CDN 加载指定版本的 three.js 0.186.1、Geist Pixel 字体、原始 Zaghetto 点云及两张图库图片，需要网络连接。正文优先使用本机 Helvetica Neue，缺失时加载 Inter。

四段滚动：Hero → OS 缩放与七个悬浮组件 → Memory → Agents。`?at=0.5` 可复现文档中部位置。Memory 的 Day / Week / Month 支持点击和方向键切换；页首 Status 直接定位 OS 展示段。

所有弹簧使用单位质量、半隐式 Euler 和至多 1/240 秒子步。渲染、转场、计数和视差使用按需 rAF，页面隐藏时暂停；支持 `prefers-reduced-motion` 与触屏布局。`window.__site` 暴露渲染计数与循环状态，便于验证休眠和定位。

2026-12-06 已用 Chromium 实测 1470×956、1024×600、390×844 和 320×568：点云实际加载 59,750 点；桌面与手机均无控制台错误、无横向溢出；OS 七组件、往返滚动、打字重播、点云解体与重组均正常。Day / Week / Month 分别显示 12 / 7 / 30 根柱，方向键可切换。指针离开并回稳后，渲染计数在连续 1.5 秒采样间保持不变。减少动态效果时不启动液体模拟、无粒子解体，计数和图表直接展示。

实测截图位于 [`output/playwright/`](output/playwright/)：[`Hero`](output/playwright/hero-desktop.png)、[`OS`](output/playwright/os-desktop.png)、[`Memory`](output/playwright/memory-desktop.png)、[`Agents`](output/playwright/agents-desktop.png)、[`手机 OS`](output/playwright/os-mobile.png)。

这是虚构产品的展示原型；Sign in / Join the waitlist 保留原规格中的锚点，不包含身份验证或提交服务。

`lib/squircle.js` 包含 phamfoo/figma-squircle 的 MIT 许可和连续圆角构造。其余页面样式、布局与动效参数来自本次用户提供的规格。
