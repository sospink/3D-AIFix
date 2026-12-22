# RE:FORM 前端 UI、交互动效与视觉细节优化 TODO

> **文档状态**：P0 / P1 / P2 及 P3-01（样式对齐）已完成代码实现与全仓检查；登录态业务页实机走查待用户醒后复核
> **创建日期**：2026-12-09
> **最近更新**：2026-12-10（本轮已完成 48 处前端文件精修、新增 4 个共享组件/测试文件，全仓 `pnpm check` 通过，公开首页与登录弹层完成 1440×900 / 390×844 浏览器实测）
> **适用范围**：`product/web/` 全业务前端界面（严格遵循根目录 `DESIGN.md` V1.2 Kin OS 视觉规范与 `product/web/AGENTS.md`）
> **多 Agent 协作边界提示**：另一位 Agent 已于 `7e49a9a8` 提交归档展示阶段工作。本轮仅对 `exhibits.css` 与 `WorkshopPanel.css` 做了最小化焦点环与按钮按压样式对齐，未改动任何 `exhibits/` 业务逻辑。

---

## 一、全站统一动效与视觉基线（实施前先对齐）

在逐项改动前，所有优化统一遵守以下参数，避免再次出现各页各自硬编码的问题：

| 维度 | 统一标准 | 备注 |
| --- | --- | --- |
| **标准缓动** | `--kin-ease: cubic-bezier(.23, 1, .32, 1)` | 按钮、菜单、卡片、控件状态变化 |
| **展开/退场缓动** | `--kin-ease-expo: cubic-bezier(.16, 1, .3, 1)` | 面板、抽屉、弹窗、折叠区块 |
| **弹簧参数** | `stiffness: 380, damping: 32, mass: 0.8` | 共享滑块（`SlidingTabs`、`RoleNavigation`、版本轨道） |
| **时长节奏** | 按压/悬停 `120–160ms`；菜单/弹窗 `160–180ms`；面板/补片淡入 `220–240ms`；相机复位 `280ms` | 禁止出现 >350ms 的拖沓业务动效 |
| **按压缩放** | `transform: scale(0.97)` / `160ms var(--kin-ease)` | 禁用态不缩放；`prefers-reduced-motion` 下关闭位移/缩放 |
| **焦点环** | 统一单一聚焦令牌（建议全站收口到 `--kin-cyan` 或 `--kin-yellow`，二选一） | 禁止同时叠 `outline` + Tailwind `ring` 导致双层框 |
| **几何语义色** | 保留几何 `#D8D4CA`、新增补片 `#EDB263`、缺损边界 `#F28F85`、测量 `#8BC7E8` | **绝不为 UI 主题统一改变三维几何与质量语义色** |
| **减少动态偏好** | 所有新增动画、弹簧、3D 补片/相机缓动、骨架微光均接入 `prefers-reduced-motion: reduce` / `useReducedMotion()` | 退化为即时切换或极短透明度过渡 |

---

## 二、P0 · 立竿见影：修复明显毛刺、视觉冲突与交互断层

### 1. 焦点环统一与双层焦点框修复
- [x] **UI-P0-01 消除全站焦点环四色分裂与双层焦点框**（已统一至 `--kin-focus-ring: var(--kin-cyan)`，清理全部重复 `focus-visible:ring-*`，登录弹层 1440px/390px 实机验证单层青色焦点环）
  - **涉及文件**：
    - `product/web/src/kin-theme.css`（L108–112 青色、L380–383 黄绿、L500–503 银灰 `!important`）
    - `product/web/src/features/admin/AdminOverviewPage.css`（L26 黄绿）
    - `product/web/src/features/review/ArchiveShowcasePage.css`（L6–8 黄绿）
    - `product/web/src/features/review/ArchiveIndex.css`（L1 黄绿）
    - `product/web/src/features/assets/AssetStage.css`（L21 米白 `#eeefd8`）
    - `product/web/src/components/SlidingTabs.tsx`、`ViewportDock.tsx`、`StudioAgentPanel.tsx`、`AssetShowcaseCard.tsx`、`OrientationGizmo.tsx`、`StudioPage.tsx`（含 `focus-visible:ring-2 focus-visible:ring-primary/80`）
  - **现状问题**：全站存在青色、黄绿、银灰、米白四种焦点环，且同时存在 `outline` 与 Tailwind `ring` 叠加，键盘 Tab 时出现“青色外框 + 黄绿内框”双层环。
  - **优化方案**：
    1. 在 `kin-theme.css` 定义单一 `--kin-focus-ring` 变量，全站共享同一套 `:focus-visible` 轮廓规则；
    2. 移除组件上重复的 `focus-visible:ring-*`，在需要内缩的列表/容器（如 `.kin-row-list`、顶栏按钮）统一通过 `outline-offset` 控制，确保焦点框贴合容器圆角且不被 `overflow: hidden` 裁切。
  - **验收**：桌面与 390px 下使用键盘 Tab 遍历顶栏、筛选栏、卡片、工作台 Dock、弹窗按钮，所有焦点框单层、清晰、配色统一。

### 2. 工作概览选中行视觉 Bug 修复
- [x] **UI-P0-02 修复工作概览优先处理列表选中态 Hover 覆盖与 3 行底部比例保持**（已按反馈恢复原版 `border-radius: 16px` + 四周 `1px` 内描边并移除左边框线；保留 `:not(.is-selected):hover` 修复；桌面端为 `.ov-assets-list` 固定 3 行最小高度，记录不足 3 条时保持底部比例，防止上方两张卡片过度拉伸）
  - **涉及文件**：`product/web/src/features/workspace/OverviewPage.css`（L109–113）
  - **现状问题**：
    1. `.ov-asset-row.is-selected` 单独设置了 `border-radius: 16px`，但容器 `.ov-assets-list` 无内边距（`border-radius: 20px`），选中首/尾行时四角露出不协调缝隙；
    2. `.ov-asset-row:hover` 写在 `.is-selected` 之后且优先级相同，鼠标悬停已选中行时会直接覆盖掉黄绿渐变选中态。
  - **优化方案**：
    1. 选中行改为内嵌柔和边界或跟随 `.kin-row-list` 首尾圆角裁切规则（消除四角缺口）；
    2. 将悬停规则改为 `.ov-asset-row:not(.is-selected):hover`，为 `.ov-asset-row.is-selected:hover` 单独设置略亮的黄绿提亮态。
  - **验收**：选中第 1/2/3 行并悬停切换时，圆角无漏缝、选中态不闪烁消失。

### 3. 弹窗、菜单、折叠区动效补全
- [x] **UI-P0-03 补齐全局弹窗的退场动画与统一封装**（`CommandPaletteModal`/`HelpModal` 接入 `AnimatePresence` 退场，`.live-dialog` 及 `::backdrop` 接入 `@starting-style` + `allow-discrete` 过渡并支持点击遮罩关闭，`ReferenceDialog` 已统一复用 `Modal`/`Confirm`）
  - **涉及文件**：
    - `product/web/src/features/production/ProductionApp.tsx`（L223–224：`CommandPaletteModal`、`HelpModal`）
    - `product/web/src/components/StudioModals.tsx`
    - `product/web/src/features/production/ui.tsx`（L53–68：`Modal`）
    - `product/web/src/features/production/production.css`（L84–88）
    - `product/web/src/features/studio/RepairContextPanel.tsx`（L142–146：`ReferenceDialog`）
  - **现状问题**：
    1. `CommandPaletteModal` / `HelpModal` 未包裹 `AnimatePresence`，关闭时瞬间消失；
    2. 原生 `<dialog className="live-dialog">` 有入场 `studio-dialog-enter`，无退场过渡；
    3. `RepairContextPanel.tsx` 独立手写了 `ReferenceDialog`，样式、关闭按钮 hover 态、入场动效和删除确认按钮栏与主系统 `Modal` / `Confirm` 割裂。
  - **优化方案**：
    1. 为 `CommandPaletteModal`、`HelpModal` 增加 `AnimatePresence` + `exit={{ opacity: 0, scale: 0.98, y: 4 }}`（140ms）与遮罩同步淡出；
    2. 为 `.live-dialog` 及 `::backdrop` 补充渐进增强的退场过渡（`@starting-style` + `transition-behavior: allow-discrete`，旧浏览器平滑降级）；
    3. 将 `ReferenceDialog` 统一迁移复用 `ui.tsx` 的 `Modal` / `Confirm`，补齐取消按钮和 `.live-form-actions` 布局；
    4. 明确非表单脏数据/非提交中弹窗点击 `::backdrop` 外的关闭行为并保持全站一致。
  - **验收**：打开/关闭命令面板、帮助、登录、项目编辑、参考资料弹层均无生硬跳闪，Escape 与焦点回退正常。

- [x] **UI-P0-04 补齐行内菜单、顶栏箭头与折叠区块微动效**（顶栏项目/账号下拉箭头 180° 旋转、项目/归档行内菜单 `AnimatePresence` 动效、工作台高级参数平滑折叠展开）
  - **涉及文件**：
    - `product/web/src/components/NavShell.tsx`（L81、L115）& `product/web/src/components/KinNav.css`
    - `product/web/src/features/projects/ProjectListParts.tsx`（L24）& `product/web/src/features/projects/ProjectGallery.css`
    - `product/web/src/features/review/ArchiveRowActions.tsx`（L22）& `product/web/src/features/review/ArchiveIndex.css`
    - `product/web/src/features/studio/StudioPage.tsx`（L1839–1841 高级参数折叠区、L1757 任务 `<details>`）
    - `product/web/src/features/studio/GuidedRepairPanel.tsx`（L47 `adjust` 展开区）
  - **现状问题**：
    1. 顶栏项目下拉和账号下拉的 `chevron_down` 展开时不旋转，而同栏的模块菜单箭头（`RoleNavigation.css`）会旋转 180°；
    2. 项目列表和归档表的 `...` 更多菜单直接显隐，无弹出/收起过渡；
    3. 工作台高级参数折叠与快捷修复「调整区域或目标」直接硬切，箭头旋转无过渡。
  - **优化方案**：
    1. 顶栏 `aria-expanded="true"` 的项目与账号触发器图标统一加 `rotate(180deg)` + `transition: transform 160ms var(--kin-ease)`；
    2. `project-action-list`、`archive-popover` 接入 `AnimatePresence`（`opacity: 0, y: -4, scale: 0.98` → `1, 0, 1`，140ms）；
    3. 工作台折叠面板使用 `AnimatePresence` 高度/透明度平滑展开，箭头加 `transition-transform duration-150`。
  - **验收**：菜单展开方向（含末行向上弹出）、键盘 Escape 关闭与焦点返回均无回归。

- [x] **UI-P0-05 修复工作台参考附件悬停预览被裁切与无动效问题**（已改用 `createPortal` 视口避让定位 + 120ms 防误触延迟 + 140ms 淡入）
  - **涉及文件**：`product/web/src/features/studio/RepairContextPanel.tsx`（L124–127）
  - **现状问题**：参考资料卡片悬停浮层使用绝对定位在滚动容器内，顶部或右侧空间不足时会被 Agent 面板的 `overflow-y-auto` 裁切，且无出现延迟与淡入动效。
  - **优化方案**：改用 `createPortal` + 视口边界自动避让（与 `RoleNavigation.tsx`、`StudioSelect.tsx` 同套定位策略），增加 120ms 防误触延迟和 140ms 淡入微位移。

### 4. 精密滑块、一键复制与按压反馈统一
- [x] **UI-P0-06 定制全站精密 Range Slider（替换原生粗糙滑轨）**（已实现 `.kin-range` / `.kin-range--patch`，接入 `ViewportDock`、`OverviewModelStage` 与 `ComparePage`）
  - **涉及文件**：
    - `product/web/src/kin-theme.css`（新增 `.kin-range` 统一样式）
    - `product/web/src/components/ViewportDock.tsx`（L195–204 补片透明度滑块）
    - `product/web/src/features/workspace/OverviewModelStage.tsx`（L156 对比分界滑块）& `OverviewModelStage.css`（L26–27）
  - **现状问题**：浏览器原生 `input[type="range"]` 在 macOS 上轨道偏粗，与深色玻璃工具条和精密工作台气质不搭。
  - **优化方案**：自定义 WebKit/Firefox 轨道（高 3px、深灰底 + 左侧进度填充色）与 12px 精密圆形滑块（带细描边、hover 放大至 `1.15`、dragging 轻微发光，遵循几何语义色：补片用 `#EDB263`，普通对比用 `#E2E626`）。

- [x] **UI-P0-07 为长 ID 与链上交易哈希增加一键复制微交互**（新增 `CopyIdButton.tsx` 含 HTTP 降级与 1.5s 勾号复位，已接入 `ArchiveShowcasePage`、`ArchiveEvidencePanel`、`LiveArchivesPage`、`StudioPage` 与 `ProjectsPage`）
  - **涉及文件**：
    - 新建轻量共享组件 `product/web/src/components/CopyIdButton.tsx`
    - 接入点：`ArchiveShowcasePage.tsx`（归档 ID / 版本 ID / 交易哈希）、`StudioPage.tsx`（任务 ID / 版本 ID / SHA-256）、`ProjectsPage.tsx`（项目详情编号）
  - **优化方案**：在等宽技术字段旁放 22×22px 克制复制图标，点击后复制到剪贴板，图标平滑切换为柔绿勾号（`#85D4AE`）保持 1.5s，并输出屏幕阅读器 `aria-live="polite"` 提示；兼容 HTTP 非安全上下文降级复制。

- [x] **UI-P0-08 统一全站按钮按压缩放反馈**（已全站统一至 `scale(var(--kin-press, .97))` 并尊重 `prefers-reduced-motion`）
  - **涉及文件**：
    - `product/web/src/features/admin/AdminOverviewPage.css`（L25 `translateY(1px)` → `scale(.97)`）
    - `product/web/src/features/production/production.css`（L40）
    - `product/web/src/features/assets/AssetStage.css`、`ProjectGallery.css`、`ArchiveIndex.css`、`ArchiveShowcasePage.css`
  - **优化方案**：统一所有主/次操作按钮按压态为 `transform: scale(var(--kin-press, 0.97))` / `160ms var(--kin-ease)`，禁用态和 `prefers-reduced-motion` 下关闭缩放。

---

## 三、P1 · 质感跃升：三维视口丝滑联动、零重渲染微交互与高频工具精修

### 1. 三维工作台与视口核心体验
- [x] **UI-P1-01 修复工作台版本切换“闪黑重建”问题（真正同相机无缝切换）**（`ModelViewport.tsx` 区分安全作用域与版本文件作用域：同作用域内切版本保留 Three.js 实例并叠加 `CanvasLoading`，新模型就绪后原地原子替换并延迟释放旧几何；撤权/换项目仍立即清理）
  - **涉及文件**：
    - `product/web/src/features/production/ModelViewport.tsx`（L59–113）
    - `product/web/src/components/SpatialViewport3D.tsx`
  - **现状问题**：在底部版本轨道切换「输入工作版本 ↔ 候选版本」时，`ModelViewport.tsx` 立即 `setAssetKey('')`，导致 `<SpatialViewport3D>` 被卸载，画布闪空并重建 WebGL 上下文，相机体感被打断。
  - **优化方案**：
    1. 区分“换资产/换权限域（彻底卸载）”与“同资产切版本（保留现有 `<SpatialViewport3D>` 挂载）”；
    2. 切换版本拉取新模型期间，旧画面保持可见并在上方叠加半透明 `<CanvasLoading label="正在切换版本" />`；
    3. 新模型解析并绑定完成后原子切换 `assetKey`，原地替换 Three.js 场景对象并保留原相机位姿（旧模型几何在提交后释放，避免内存泄漏）。
  - **验收**：工作台在输入/候选版本间来回切换 5 次，无 WebGL 上下文重建、无黑屏闪烁、相机角度完全保持；撤权或切项目时仍立即销毁旧模型。

- [x] **UI-P1-02 补齐 3D 补片淡入、选区边界脉冲与空间引线入场动效**（`SpatialViewport3D.tsx` 增加 240ms 补片缓动淡入与 320ms 单次珊瑚边界发光脉冲，`StudioPage.tsx` 空间标注与引线接入 `AnimatePresence` 平滑入场）
  - **涉及文件**：
    - `product/web/src/components/SpatialViewport3D.tsx`（L507–524）
    - `product/web/src/features/studio/StudioPage.tsx`（L620–719 SVG 空间标注与卡片）
  - **现状问题**：补片出现和透明度变化是瞬时跳变；选中缺损区时没有轮廓增强脉冲；SVG 引线和浮动标注卡直接闪现。
  - **优化方案**：
    1. 在 `SpatialViewport3D` 渲染循环内增加轻量材质属性插值：补片由隐藏变为显示时，`opacity` 在 `240ms` 内从 `0` 缓动到目标值（`prefers-reduced-motion` 下直接到位）；
    2. 选中边界环时，珊瑚色边界做一次 `320ms` 的 `emissiveIntensity` 峰值回落脉冲（仅触发一次，绝不循环呼吸）；
    3. 空间标注卡片与 SVG 引线使用 `AnimatePresence` + `160ms` 缩放淡入，连线随 `pathLength` 短暂绘出。

- [x] **UI-P1-03 相机复位帧率无关化 + OrientationGizmo 轴向预设视角**（`SpatialViewport3D.tsx` 改为 280ms `easeOutCubic` 时间增量插值，用户拖拽立即打断；`OrientationGizmo.tsx` 支持点击 X/Y/Z 轴端点平滑切侧视/顶视/正视、点击中心复位）
  - **涉及文件**：
    - `product/web/src/components/SpatialViewport3D.tsx`（L394–418）
    - `product/web/src/components/OrientationGizmo.tsx`（L6–83）
    - `product/web/src/features/studio/StudioPage.tsx`（L1602–1606）
  - **现状问题**：
    1. 相机复位使用每帧固定 `lerp(..., 0.16)`，120Hz 屏幕下过快、60Hz 下较慢；
    2. `OrientationGizmo` 已声明 `onSnapPreset?: (preset: 'iso' | 'front' | 'top')` 但未实现按轴切视角。
  - **优化方案**：
    1. 相机复位改为基于 `performance.now()` 的固定 `280ms` `easeOutCubic` 插值（起始位姿 → 目标位姿），用户任意鼠标/滚轮操作立即中止插值交还控制；
    2. 在 `OrientationGizmo` 中支持点击 `X`（侧视）、`Y`（顶视）、`Z`（正视）圆点平滑切换预设相机，点击中心复位回默认三分之四视角，悬停对应轴端点轻微高亮提示。

- [x] **UI-P1-04 概览对比视口（`OverviewModelStage`）分界线精修与模式清晰化**（顶部 `SlidingTabs` 补齐「输入 / 候选 / 对比」三态，分界圆柄增加 hover/dragging 缩放发光与左右微标签，紧凑模式工具栏改用 `@media (hover: hover)` 适配触屏）
  - **涉及文件**：
    - `product/web/src/features/workspace/OverviewModelStage.tsx`（L106–143）
    - `product/web/src/features/workspace/OverviewModelStage.css`（L21–23、L45–46）
  - **现状问题**：
    1. 对比分界圆柄无 hover/drag 缩放和发光反馈，拖动时缺少“输入 | 候选”小标签提示；
    2. 处于 `compare` 对比模式时，顶部 `SlidingTabs` 强制高亮「候选」，与右上工具栏已激活的对比图标状态不一致；
    3. `is-compact` 模式下 `.ov-model-stage__tools` 默认 `opacity: 0` 仅靠 `:hover` 显现，768–1024px 触屏平板看不到按钮。
  - **优化方案**：
    1. 当 `compareAllowed` 为真时，顶部 `SlidingTabs` 直接提供三段「输入 / 候选 / 对比」，状态唯一明确；
    2. 分界滑块增加 hover `scale(1.08)`、dragging 黄绿细环高亮，并在分界线顶部左右两侧加轻量半透明“输入 / 候选”微标签；
    3. 紧凑模式工具栏自动隐藏改用 `@media (hover: hover)` 包裹，触屏设备常显。

### 2. 高频指针微交互零 React 重渲染改造
- [x] **UI-P1-05 将 `ViewportDock`、`MagneticItem`、`AssetShowcaseCard` 升级为免 React 重渲染驱动**（鼠标移动全部改为 imperative DOM transform / 聚光灯样式更新并缓存 rect，零 `setState` 重渲染）
  - **涉及文件**：
    - `product/web/src/components/ViewportDock.tsx`（L62、L101–113、L122）
    - `product/web/src/components/MagneticItem.tsx`（L24–44）
    - `product/web/src/components/AssetShowcaseCard.tsx`（L62–98）
  - **现状问题**：三者均在 `onMouseMove` 频繁调用 `setState` + `getBoundingClientRect()`，容易在 3D 视口旋转或滚动卡片网格时造成主线程抖动。
  - **优化方案**：
    1. `MagneticItem` / `ViewportDock` 改用 `motion/react` 的 `useMotionValue` + `useSpring`（或 `requestAnimationFrame` 直接写 DOM `style.transform`），并在 `onMouseEnter` 缓存元素几何矩形；
    2. `AssetShowcaseCard` 的局部聚光灯改写 CSS 变量 `--spot-x` / `--spot-y`，3D 微倾角度直接写入内层 ref transform，保持 `≤ 1.8deg` 与 `prefers-reduced-motion` 禁用约束。
  - **验收**：Chrome DevTools Profiler 录制快速划过 Dock 与资产卡片，确认 React commit 次数降为 0，帧率稳定。

### 3. 资产库展台、Agent 运行台与高频组件精修
- [x] **UI-P1-06 资产库展台（`AssetStage`）切换动效与尺寸标尺打磨**（标题区 `motion.div` 切入淡入、选中圆标弹簧弹入、缩略图边框与微缩放过渡）
  - **涉及文件**：
    - `product/web/src/features/assets/AssetStage.tsx`
    - `product/web/src/features/assets/AssetStage.css`
  - **现状问题**：右侧切换资产时缩略图选中边框无过渡、勾选圆标硬切、左侧标题和尺寸标尺直接跳变；平板宽度（768–1024px）下 2×2 网格当资产名折行两行时缩略图偏扁。
  - **优化方案**：
    1. 为 `.stage-thumb::after` 增加 `transition: box-shadow 180ms var(--kin-ease)`，`.stage-check` 接入轻微弹入动效；
    2. 左侧 `.stage-caption` 随 `asset.id` 做 160ms `opacity + y(4px)` 淡入；
    3. 中等屏宽下优化 `.stage-item-copy` 间距与行高，保证缩略图保持稳定比例。

- [x] **UI-P1-07 消除 Agent 原生运行台幕布切换闪屏**（`.agent-curtain` 改为交叉淡出过渡，握手期间重连图标旋转反馈）
  - **涉及文件**：
    - `product/web/src/features/agent/HarnessConsolePage.tsx`（L61、L95–98）
    - `product/web/src/features/agent/AgentTransition.css`
  - **现状问题**：`ready` 变为 `true` 时 `{!ready && <div className="agent-curtain">}` 立刻卸载，而 iframe 同时才开始 `opacity: 0 → 1` 的 240ms 淡入，中间出现约 200ms 暗背景闪屏；重连按钮握手时无旋转态。
  - **优化方案**：
    1. 保持 `.agent-curtain` 挂载并通过 `[data-ready="true"] .agent-curtain { opacity: 0; visibility: hidden; pointer-events: none; transition: opacity 240ms ease-out, visibility 0s 240ms }` 与 iframe 淡入交叉溶解；
    2. 权限握手期间（`!current && !error && !empty`）为重连按钮 `<RefreshCw>` 增加 `live-spin`。

- [x] **UI-P1-08 升级命令面板（⌘K）键盘高亮导航与 Toast 通知体验**（`CommandPaletteModal` 补齐 `activeIndex`/`aria-activedescendant`/匹配词高亮；`ProductionApp` Toast 补齐语义图标、悬停/聚焦暂停倒计时与切换过渡）
  - **涉及文件**：
    - `product/web/src/components/StudioModals.tsx`（L224–326 `CommandPaletteModal`）
    - `product/web/src/features/production/ProductionApp.tsx`（L63、L86、L225 `live-toast`）
    - `product/web/src/features/production/production.css`（L190）& `product/web/src/kin-theme.css`（L262）
  - **现状问题**：
    1. `CommandPaletteModal` 输入框里按 `Enter` 永远触发第 0 项，缺少随 `ArrowUp/ArrowDown` 移动的激活高亮态与关键词命中高亮；
    2. 底部 `live-toast` 无语义图标（成功/警告/错误）、不支持悬停暂停 7s 自动消失，新通知直接覆盖无过渡动画。
  - **优化方案**：
    1. 命令面板引入 `activeIndex` 状态与 `aria-activedescendant`，输入框保持焦点同时支持上下键选行 + 滚动跟随 + `Enter` 执行当前高亮项，匹配文字用 `--kin-yellow` 高亮；
    2. Toast 支持可选 `tone`（`info | success | warning | error`）配对应小图标，鼠标悬停或键盘聚焦关闭按钮时暂停自动关闭计时器，不同消息按 `key` 平滑切换。

- [x] **UI-P1-09 管理员控制台图表（`PlatformLoadChart`）动效与实时读数浮卡优化**（接入 `useReducedMotion()` 与 260ms 过渡，读数卡仅在 Tooltip 实际激活时淡出）
  - **涉及文件**：
    - `product/web/src/features/admin/PlatformLoadChart.tsx`（L61、L102–106）
    - `product/web/src/features/admin/AdminOverviewPage.css`（L75–81）
  - **现状问题**：
    1. `PlatformLoadChart` 硬编码 `animation: false`，切换「算力 / 存储 / API」或「近7天 / 近30天」生硬跳变，而普通用户概览图表 `OverviewTrendChart.tsx` 有 350ms 过渡且尊重 `useReducedMotion()`；
    2. `.pc-chart-canvas:hover .pc-current-reading` 只要鼠标进入画布边缘就会隐藏读数卡片，即使尚未激活任何数据点 Tooltip。
  - **优化方案**：
    1. 接入 `useReducedMotion()`，启用克制的 `260ms` 图表过渡动画（后台轮询增量刷新时保持平滑不整条重画）；
    2. 通过 Chart.js tooltip 激活回调控制读数卡淡出，仅当 Tooltip 真正显示时隐藏右上读数卡。

---

## 四、P2 · 系统收口：全站视觉体系、旧页焕新与加载态升级

### 1. 加载态与空态升级
- [x] **UI-P2-01 引入克制的暗色骨架屏（Skeleton），消除整页加载跳动**（新增 `Skeleton.tsx`/`Skeleton.css`，150ms 防闪烁延迟 + 单向微扫光，已接入资产库、任务表、归档表、人员表、工作概览与管理员控制台）
  - **涉及文件**：
    - 新建 `product/web/src/components/Skeleton.tsx` 与 `Skeleton.css`（遵循 `DESIGN.md` 第 451 行规范与 `CanvasLoading.css` 的 `150ms` 延迟防闪烁原则）
    - 接入页面：`LiveAssetsPage.tsx`（展台/卡片骨架）、`ProjectsPage.tsx`（项目行骨架）、`LiveJobsPage.tsx` / `LiveArchivesPage.tsx`（表格行骨架）、`OverviewPage.tsx` / `AdminOverviewPage.tsx`（指标条 + 图表面板骨架）
  - **优化方案**：低对比度暗灰占位块 + 克制单向扫光（`rgba(252,252,252,0.04)`，`prefers-reduced-motion` 下静态显示），加载失败时立即切换 `ErrorState`，绝不无限骨架。

- [x] **UI-P2-02 统一空态（`Empty`）与异常态（`ErrorState`）视觉质感**（`Empty` 图标容器与 `ErrorState` 对齐）
  - **涉及文件**：
    - `product/web/src/features/production/ui.tsx`（L31–33 `Empty`）
    - `product/web/src/features/production/production.css`（L69–71）
  - **现状问题**：`Empty` 目前只用字符 `↗` 做图标，远不如同文件的 `ErrorState`（64×64 圆角底盒 + Lucide 图标）精致。
  - **优化方案**：为 `Empty` 支持传入语义图标（默认精致的暗色圆角图标容器），统一排版字号、行距与主/次按钮间距。

### 2. 旧版业务页面视觉融入 Kin OS 体系
- [x] **UI-P2-03 模型分析页（`AnalysisPage`）与候选对比页（`ComparePage`）质感升级**（`AnalysisPage` 玻璃角标 + `CanvasLoading` + 边界卡片过渡；`ComparePage` 顶栏切换复用 `SlidingTabs` + 精密补片滑块）
  - **涉及文件**：
    - `product/web/src/features/analysis/AnalysisPage.tsx`（L65–130）
    - `product/web/src/features/review/ComparePage.tsx`（L94–140）
  - **现状问题**：
    1. `AnalysisPage` 生产分支仍使用早期硬直角 `rounded-sm bg-surface/90` 悬浮标牌、边界列表项缺少 hover/选中过渡、分析中只有一行纯文字而无 `<CanvasLoading>`；
    2. `ComparePage` 顶部「方案工作台 / 执行详情 / 候选评审」仍是静态硬方框切换，未复用 `SlidingTabs`，且副导航外观与顶栏 Kin 玻璃风有代差。
  - **优化方案**：
    1. `AnalysisPage` 视口浮标升级为 Kin 半透明玻璃胶囊，边界卡片补充 `transition-colors` 与选中左侧黄绿强调条，分析中在视口叠 `<CanvasLoading label="正在分析网格拓扑" />`；
    2. `ComparePage` 顶部阶段切换改用 `SlidingTabs`（保持原有业务路由语义），同步视口分栏线与控制栏样式向 Kin 体系对齐。

- [x] **UI-P2-04 导入向导（`ImportWizardPage`）与任务页工具栏对齐全站规范**（4 步向导补齐完成态勾号/连接线/步间过渡；任务页统一使用 `kin-filter-toolbar` + `ToolbarSearch`）
  - **涉及文件**：
    - `product/web/src/features/import/ImportWizardPage.tsx`（L130–140）
    - `product/web/src/features/jobs/LiveJobsPage.tsx`（L49）
  - **现状问题**：
    1. `ImportWizardPage` 的 4 步进度导航缺少步骤连接线、已完成步骤的勾号标识，切步时内容区无淡入过渡；
    2. `LiveJobsPage` 搜索框与筛选器未复用 `kin-filter-toolbar` / `<ToolbarSearch>`，控件高度 `36px` 与其他页 `38px` 存在 2px 偏差。
  - **优化方案**：
    1. 导入向导步骤条加入已完成态柔绿勾号、当前态黄绿高亮及步骤间微细进度连线，步骤切换内容加 160ms `opacity + x(6px)` 轻过渡；
    2. 任务页工具栏统一接入 `kin-filter-toolbar` 与 `<ToolbarSearch>`。

- [x] **UI-P2-05 快捷修复面板（`GuidedRepairPanel`）步骤条与区域高亮打磨**（步骤条过渡、边界聚焦行底色高亮、「调整区域或目标」平滑展开）
  - **涉及文件**：`product/web/src/features/studio/GuidedRepairPanel.tsx`（L26–65）
  - **现状问题**：3 步顶部条无过渡，识别出的边界项点击聚焦三维模型时仅改变文字颜色，没有柔和的选中底色与悬停反馈。
  - **优化方案**：为步骤条顶边增加 `transition-colors duration-200` 及进行中微加载点；识别列表项增加柔和圆角底色 hover 与选中高亮（含当前聚焦状态指示），展开「调整区域或目标」平滑过渡。

### 3. 全站令牌、圆角与控件风格收口
- [x] **UI-P2-06 收口全站卡片圆角、灰阶、旧琥珀控件残留与 `SlidingTabs` 变体**（已清理 `StudioAgentPanel`/`ViewportDock`/`StudioPage` 非几何旧琥珀控件残留，保留补片与边界几何语义色）
  - **涉及文件**：
    - `product/web/src/kin-theme.css`
    - `product/web/src/features/workspace/OverviewPage.css`（L28–31、L57）
    - `product/web/src/features/admin/AdminOverviewPage.css`（L39–43、L57）
    - `product/web/src/features/projects/ProjectGallery.css`（L1）
    - `product/web/src/features/review/ArchiveIndex.css`（L1）
    - `product/web/src/components/ViewportDock.tsx`（L146）、`StudioAgentPanel.tsx`（L39）、`StudioPage.tsx`（L653）
  - **现状问题**：
    1. `SlidingTabs` 在概览/管理员页被覆写为亮黄绿滑块，其余页面为半透明石墨灰滑块，缺乏明确变体区分；
    2. 卡片圆角在 `16px / 18px / 20px / 23px` 之间漂移，背景色在 `#202122 / #202123 / #242428` 间漂移；
    3. `ViewportDock` 激活内高光、`StudioAgentPanel` 标题圆点及 `StudioPage` 虚线连线仍残留旧琥珀硬编码色。
  - **优化方案**：
    1. 为 `SlidingTabs` 显式提供 `variant?: 'subtle' | 'accent'`（或在全站统一为规范要求的石墨滑块），去掉各页 CSS 的硬覆盖；
    2. 各功能 CSS 引用 `--kin-radius-card`、`--kin-card`、`--kin-rule-quiet` 等共享令牌；
    3. 仅将非几何语义的 UI 控件高亮收口到 `--kin-yellow`，保持补片与热图几何语义不变。

- [x] **UI-P2-07 首页 ↔ 工作区无缝过场与归档展厅跑马灯合成性能优化**（`ProductHome` iframe 加载 220ms 淡入、`ArchiveShowcasePage` 跑马灯 `IntersectionObserver` 离屏暂停 + `will-change: transform`、`ProductionApp` 资料页微位移切页过渡）
  - **涉及文件**：
    - `product/web/src/features/home/ProductHome.tsx`（L25–30）
    - `product/web/src/features/review/ArchiveShowcasePage.css`（L23–24）& `ArchiveShowcasePage.tsx`
    - `product/web/src/features/production/ProductionApp.tsx`（L190 主内容过渡）
  - **现状问题**：
    1. 首页 iframe 载入与跳转工作区瞬间有黑屏硬切感；
    2. `ArchiveShowcasePage` 260px 跑马灯叠 `filter: drop-shadow` 无限滚动，即使滚出首屏仍在持续消耗 GPU 合成；
    3. `ProductionApp.tsx` 切页过渡缺少子视图平滑微位移，部分路由变更（如 `archiveId` / `studioView`）未触发过渡。
  - **优化方案**：
    1. `ProductHome` iframe 初始 `opacity: 0` 至 `onLoad` 后 `220ms` 淡入；
    2. 归档展厅跑马灯加 `will-change: transform`，通过 `IntersectionObserver` 在 Hero 滚出视口时自动暂停动画（`animation-play-state: paused`）；
    3. 资料类页面切换统一为 `opacity: 0, y: 4 → opacity: 1, y: 0`（`180ms var(--kin-ease)`），三维创作页仅做纯淡入不平移画布。

---

## 五、P3 · 多 Agent 汇合后统一项（暂缓，避开当前在研 `exhibits/`）

> 等待另一位 Agent 完成当前 `features/exhibits/` 开发并合入后，再做最终视觉对齐：

- [x] **UI-P3-01 `exhibits/` 模块与全站动效/令牌收口**（已最小化对齐 `exhibits.css` 与 `WorkshopPanel.css` 的焦点环令牌及工具条/版本条按钮按压缩放，未改动任何 `exhibits/` 业务逻辑）
  - **关注点**：
    - `product/web/src/features/exhibits/exhibits.css`（L14 焦点环色统一、L60–63 底部工具栏对齐 `ViewportDock` 玻璃材质与按压缩放）；
    - `product/web/src/features/exhibits/WorkshopPanel.css`（L69–73 输入框聚焦样式与 `kin-theme.css` 统一、L77–80 生成阶段状态切换微过渡）；
    - 制作台 ↔ 展厅切换时保留已加载资源提示，减少视觉跳变。

- [ ] **UI-P3-02 图标体系渐进统一**
  - **关注点**：逐步减少 `AppIcon`（Material 命名自定义映射）与 `lucide-react` 在同一页面混用造成的描边粗细差异，统一工具栏与弹窗内常规图标为 `1.6–1.75` 描边视觉权重。

---

## 六、每批优化的统一验收清单

每完成一批（建议按 P0 → P1 → P2 分批提交验证）均需核验：

1. **自动化检查**：在 `3D-AIFix/` 根目录运行 `pnpm check`（含 `product/web` TypeScript 检查、单测与生产构建）。
2. **双视口实机核对**：实际在浏览器中检查 **桌面视口（1440×900 / 1280×720）** 与 **窄屏视口（390×844）**，确认无横向溢出（`scrollWidth <= innerWidth`）、Mac 窗口下底部按钮不被遮挡。
3. **无障碍与减少动态**：
   - 全键盘 Tab / Shift+Tab / Arrow / Escape 路径核对（单层焦点环、无焦点陷阱泄漏）；
   - 开启系统/DevTools `prefers-reduced-motion: reduce` 验证所有新增动效正确降级。
4. **性能与资源回收**：涉及 3D 视口改动时，连续切换版本与资产 3 轮以上，确认无 WebGL 上下文泄漏、无帧率下降、几何补片与原始模型保留语义完全不变。

---

## 七、2026-12-10 本轮验收记录

- **全仓自动化检查**：`pnpm check` 全部通过（Web 189 项测试含新增 `UiPolish.test.tsx` 5 项 + `tsc --noEmit` + Vite 生产构建；Java API、Worker 186 项、Capture 35 项、Ops 75 项、Harness 143 项、Native 7 项均通过）。
- **本机浏览器实测（未登录态）**：已通过内置浏览器实测 `http://localhost:3000/` 与 `http://localhost:3000/?page=workspace`（1440×900 桌面与 390×844 窄屏）：零控制台报错、零横向溢出、登录弹层居中与 16px 窄屏边距准确、键盘 Tab 展示单层青色焦点环、Escape 平滑关闭回到首页。
- **待用户登录后实机体验项**：受安全规范限制，本轮未自动使用私有凭据登录业务库；工作概览、资产展台、3D 工作台版本无缝切换、OrientationGizmo 轴向视角、⌘K 命令面板与管理员图表动效已完成源码与单测验证，建议登录后在浏览器实际走查体验。
