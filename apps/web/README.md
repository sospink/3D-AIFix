# @reform/web

正式三维工作台前端；根目录执行 `pnpm dev`，使用端口3000。默认产品首页，登录在当前页面打开dialog，认证成功进入目标业务；旧独立Demo已删除，`/?demo=1`回首页。

- app：产品首页和真实业务入口编排。
- features/production：正式顶栏、路由、认证状态、通用表单/弹层/反馈、业务API及模型文件适配。
- features/auth、users、projects：团队登录、账户安全、管理员用户管理、项目和成员权限。
- 各业务feature中的Live页面：真实资产导入、版本、空间工作台、规划/执行、候选检查评审、归档和任务记录。
- shared/api：Java API客户端，统一错误和CSRF。
- test-fixtures：仅供测试引用的合成输入。
- three / components：真实本地文件加载、视口和公共组件。

`/api`由Vite同源代理至8080，正式页面只读取Java会话和持久化业务数据。浏览器不保存服务密钥；写操作经CSRF校验。UI角色限制仅用于交互，权限最终由Java判定。

正式工作台复用原SpatialViewport3D的材质、灯光和相机，模型来自授权contentUrl。原始导出、毫米/Y-Up工作版本、候选、补片分开；对比使用候选绑定的输入版本与相同坐标尺度。边界按实际分析points绘制，不把示例边界当作检测结果。规划失败、manual_review、未通过检查和无权限均有明确分支。

当前支持单文件OBJ/STL/GLB及有面的PLY几何，原四步向导接真实分块续传；资源包输入、外部材质、纯点云和设备遥控尚不支持。GLB按标准米/Y-Up展示，正式计算以Worker规范化记录为准。归档可下载JSON流程清单和逐文件校验后的完整ZIP交付包。

正式路由使用 `?page=...&project=...&asset=...`，可刷新恢复上下文。旧`s08`等值仅作为复用组件的内部screen协议，不再承载独立演示入口。当前不新增Ant Design或替换既有视觉。

正式业务直接复用原Demo的TopNavBar、WorkspacePages、AssetLibraryPage、ImportWizardPage、AnalysisPage、StudioPage、RunDetailPage与ComparePage。Live*文件仅负责请求、权限与动作，不另写页面视觉。原胶囊滑块/磁吸、浮动Agent、工具Dock、方向指示器、模型陈列交互与版本轨道共用一份实现；真实模式只替换数据和动作。没有后端产物的预执行补片、参考图和绘制功能不以示例填充。

检查：`pnpm --filter @reform/web lint`、`test`、`build`。依赖使用项目根的pnpm锁文件；不要另维护npm/bun锁文件。
