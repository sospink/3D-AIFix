# @reform/web

现有三维UI已迁移为主项目的前端应用；根目录执行 `pnpm dev`，仍使用端口3000。

- app：React入口与页面编排。
- features：AssetLibraryPage、ImportWizardPage、AnalysisPage、StudioPage、RunDetailPage、ComparePage、WorkspacePages及平台连接。
- shared/api：Java API客户端，统一错误和CSRF。
- demo：设计示意数据和演示会话，明确不等于真实修复。
- three / components：真实本地文件加载、视口和公共组件。

`/api`由Vite同源代理至8080，顶部连接状态取真实Java接口。登录/项目API已具备后端能力，模型页面尚未改为服务器业务数据。

旧查询值`s08`等暂保留兼容；源文件不再按设计画板编号命名。当前不新增Ant Design或替换既有视觉。

检查：`pnpm --filter @reform/web lint`、`test`、`build`。依赖使用项目根的pnpm锁文件；不要另维护npm/bun锁文件。
