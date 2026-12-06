# 3D-AIFix 开发约定

- 本目录是正式主项目；先读 README.md 与 docs/IMPLEMENTATION_STATUS.md。
- 前端 apps/web、后端 services/api、计算 services/worker；不要再往根目录直接放 src 或服务源码。
- 智能规划适配在 services/harness；根目录 deepseek-harness 是上游固定源码快照，不直接修改，不加入前端workspace或安装整仓依赖。
- Harness只生成待评审草案；模型Key仅在私有环境文件，使用独立HARNESS_TOKEN，不共享Worker令牌。禁用默认shell和日志上传，不自动执行修复。
- 保留现有 UI；页面使用业务化名称。旧 s08 等 screen 查询值暂为兼容协议，不是页面文件命名规范。
- 产品UI以现有Demo原页面与组件为准：正式入口必须复用TopNavBar、WorkspacePages、AssetLibraryPage、ImportWizardPage、AnalysisPage、StudioPage、RunDetailPage、ComparePage等原组件，通过数据适配和动作回调接Java；不要另建简化版正式页面。Live*仅可作为数据/权限/任务控制器，不维护第二套视觉DOM。新增业务页沿用原设计令牌与组件。
- 2026-12-06用户指定Kin OS为新视觉基准：首页保留public/kin-os完整结构与动效，文案已按用户后续指示改为RE:FORM项目内容；业务复用原组件结构并用kin-theme.css、KinNav.css换肤。不再把旧琥珀界面色作为强制要求。几何补片与状态颜色保留语义。根DESIGN.md V1.2为当前规范。
- 开发前先读当前设计规范及相关原页面、组件、样式和API；先确定完整用户流程再改代码。新增功能沿用现有视觉/交互/动画/响应式约束，不以另写简化页面替代原组件。
- 模块须覆盖与其有关的搜索/筛选/分页、增改删或启停、权限、字段校验、提交防重、并发冲突、加载/空态/失败恢复及历史一致性；只做列表或添加按钮不算完成。前端按钮限制之外必须有Java独立校验，验收后才能勾选TODO。
- Java 是业务状态和数据库写入的唯一入口。Worker 通过内部 HTTP 接口领任务、续租与回传，不直连 MySQL。
- 首期使用 MySQL 与本地 S3，无 RabbitMQ、Redis、Celery 或新增调度服务。
- 旧独立Demo已按用户要求删除，不恢复演示入口或本机模拟执行；前端合成测试输入只允许在test-fixtures中供测试引用。不得把首页展示、探针或预计算造型宣称为实际修复。
- 凭据只进入忽略的 .env.local，不写入 VITE_ 变量、源码、Dockerfile、日志或提交。
- 数据库只使用 reform_aifix，存储只使用本项目 bucket，不改其他项目表、对象或容器配置。
- 新增数据库修改用递增 Flyway 迁移，不改已执行的迁移文件。
- 关键状态修改须测试权限、版本/租约、取消、重复回传和跨资产边界。
- 运行 pnpm check；涉及实际服务再运行 pnpm smoke，记录真实验证范围。
- 不提交用户已有改动，不重置工作树，不移动 workspace 之外文件。
