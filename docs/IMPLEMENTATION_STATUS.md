# 初始化范围与验证状态

更新日期：2026-12-05。状态以实际行为和测试为准。

| 用户要求 | 落地位置 | 实现级别与证据 |
|---|---|---|
| 1. 主项目目录拆前后端与Python | apps/web、services/api、services/worker、deploy | 已迁移；前端类型检查、18项测试、构建通过 |
| 1. 前端正式化命名与组织 | src/app、features、shared/api、demo | Sxx 文件改为业务名；演示隔离，原UI与本地模型查看保留 |
| 2. 初始化Java框架与依赖 | services/api | Java21、Boot4.1.3、MyBatis-Plus3.5.18、Security、Session JDBC、Flyway、S3适配；8项集成测试通过（含Harness权限、版本与租约） |
| 2. 配置本地MySQL | reform_aifix | 实际连接本机MySQL8.0；独立数据库/账号，Flyway迁移成功；项目记录真实持久化 |
| 2. 复用Docker MinIO | 已有实例 / reform-aifix bucket | 实际对象写入→读取→清理探针通过，不改原实例凭据或其他bucket |
| Python框架与领任务 | services/worker | Python3.12.16独立venv；3项测试通过；实际SYSTEM_PROBE领取和完成通过 |
| 前端与API连通 | Vite /api proxy + PlatformConnection | 通过真实API状态显示基础服务连接；模型业务仍演示 |
| 一键检查与启动 | scripts 与根package scripts | 各服务独立启动；Maven Wrapper、uv.lock、pnpm workspace与锁文件 |
| Docker部署模板 | deploy/compose.yml、各Dockerfile | 配置语法检查通过；镜像构建/容器内数据库权限联调未执行 |
| DeepSeek Harness源码 | 根目录deepseek-harness | 官方提交841f76d3，完整24539个源码/资源文件逐一对比一致；SDK与打包运行时固定0.2.3a3，无本地上游修改 |
| Harness规划适配 | services/harness + Java agent网关 | 6项Python测试、1项原生工具测试通过；测试实际启动官方运行时，本机Messages SSE验证2个工具；真实DeepSeek调用与Java/MySQL回传通过 |

## 本机实际探针结果

已验证：会话登录 → 创建/读取数据库项目 → S3对象写读 → 创建探针任务 → Python领任务 → 实际执行运行时检查 → Java校验租约并持久化完成结果。

探针结果包括 Python 3.12.16、任务 COMPLETED；API/数据库/对象存储/Worker 状态均为 UP。详细本机运行结果在忽略的 `.run/smoke-result.json`，可重新执行 `pnpm smoke`。

2026-12-05新增真实Harness联调：管理员登录 → 所有者项目 → AGENT_PLAN入队 → 独立Runner → DeepSeek Messages API（账号实际可用模型deepseek-flash）→ get_asset_analysis/get_repair_methods → 结构化草案 → Java复核 → MySQL持久化COMPLETED。任务ID为 `8ddd4fa6-9e0a-4ee1-9dc3-0cbcbc070eeb`，结果状态为 `DRAFT_REQUIRES_REVIEW`，策略为manual_review，输入证据为USER_PROVIDED_SUMMARY，未执行真实网格修复。详见忽略的 `.run/harness-smoke-result.json`。

已配置本机私有DeepSeek Key及独立HARNESS_TOKEN，不纳入源码或Git。已清理迁移后前端目录遗留的旧.pnpm依赖仓和旧元数据；根node_modules是当前pnpm工作区依赖仓，继续保留。最终pnpm check通过：前端18项、Java8项、Worker3项、Harness6项、原生工具1项，共36项；前端生产构建通过。Docker模板仅语法检查，未构建容器。

## 没有宣称完成的内容

- 真实模型上传到对象存储及版本实体。
- 缺损分析、实际几何修复、候选模型生成和独立质量检查。
- 业务级评审、持久化模型归档与可下载流程包。
- 工作台Agent真实交互、真实网格工具执行、GPU环境和扫描仪控制。
- 当前资产版本引用和分析摘要尚未来自服务端资产模块；没有完整几何输入、工具事件回放UI或人工批准后执行链路。

这些按完整建设方案逐步实现。当前完成的是可运行、可验证的工程基础，不是完整修复平台。

## 下一阶段

先做资产上传会话、文件清单、版本和真实预览，再接入已有CPU几何验证代码。模型业务由Java持久化，Worker只执行受控任务；Harness再改为读取真实分析摘要，补齐工作台草案评审及批准后执行。
