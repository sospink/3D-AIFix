# 3D-AIFix 开发约定

- 本目录是正式主项目；先读 README.md 与 docs/IMPLEMENTATION_STATUS.md。
- 前端 apps/web、后端 services/api、计算 services/worker；不要再往根目录直接放 src 或服务源码。
- 智能规划适配在 services/harness；根目录 deepseek-harness 是上游固定源码快照，不直接修改，不加入前端workspace或安装整仓依赖。
- Harness只生成待评审草案；模型Key仅在私有环境文件，使用独立HARNESS_TOKEN，不共享Worker令牌。禁用默认shell和日志上传，不自动执行修复。
- 保留现有 UI；页面使用业务化名称。旧 s08 等 screen 查询值暂为兼容协议，不是页面文件命名规范。
- Java 是业务状态和数据库写入的唯一入口。Worker 通过内部 HTTP 接口领任务、续租与回传，不直连 MySQL。
- 首期使用 MySQL 与本地 S3，无 RabbitMQ、Redis、Celery 或新增调度服务。
- apps/web/src/demo 明确为演示能力。不得把演示、探针或预计算造型宣称为实际修复。
- 凭据只进入忽略的 .env.local，不写入 VITE_ 变量、源码、Dockerfile、日志或提交。
- 数据库只使用 reform_aifix，存储只使用本项目 bucket，不改其他项目表、对象或容器配置。
- 新增数据库修改用递增 Flyway 迁移，不改已执行的迁移文件。
- 关键状态修改须测试权限、版本/租约、取消、重复回传和跨资产边界。
- 运行 pnpm check；涉及实际服务再运行 pnpm smoke，记录真实验证范围。
- 不提交用户已有改动，不重置工作树，不移动 workspace 之外文件。
