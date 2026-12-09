# RE:FORM · 物品三维数字修复与资产管理平台

RE:FORM 面向三维扫描后的物品修复与团队评审。团队将原厂软件导出的模型上传到项目，在浏览器中标记缺损，确认 AI 提出的修复方案，再由几何计算服务生成候选模型。平台保留原始文件、修复参数、质量报告和评审决定，支持成果归档、下载与存证核验。

项目目前用于团队内部试点。日用品样件已完成端到端流程验证，复杂雕像的局部补建以研究候选归档。几何检查反映网格质量，缺失部位的原貌精度需要通过独立参照评估。[实现状态与验收记录](docs/IMPLEMENTATION_STATUS.md)

## 业务流程

1. **采集与建档**。通过原厂软件导出模型，手动上传或使用采集端同步目录。平台支持 OBJ、STL、带面的 PLY 和静态 GLB，静态 GLB 和二进制 STL 每份最多 256 MiB、500 万个输入三角面。OBJ、有面 PLY 与材质 ZIP 每份最多 200 MiB，导入时核对单位、朝向与尺寸。
2. **分析与规划**。Worker 检查网格拓扑和开放边界。操作员指定待修复范围、需保留的开口和参考资料，Harness 根据实算摘要生成方案草案。
3. **执行与评审**。操作员确认方案后，Worker 执行受控算法。评审人员在相同视角下比较输入与候选，结合补片、几何保留情况和检查报告决定采用或退回。
4. **归档与溯源**。采用后冻结修复记录，生成带完整性清单的交付包。启用 FISCO BCOS 后，平台异步提交存证，并支持核对链上摘要与归档文件。
5. **制作与观看展示版本**。在试点项目中，从归档详情或工作台「检查」打开制作台，选择外观、动作和场景。操作员预览后直接发布。访客进入同一归档展厅即可播放、旋转和对照修复原件。管理员的服务配置与异常恢复见[部署说明](deploy/native/README.md)。

在高面数网格上，平台已验证保留有效面的退化面清理，以及在人员确认的 2–8 个简单缺口上生成补片。多孔修复使用可选 `infill` 依赖。安装和许可范围见 [Worker 说明](services/worker/README.md)，Dragon 样件的逐孔形状误差见[实现状态与验收记录](docs/IMPLEMENTATION_STATUS.md)。

## 项目协作

登录后进入对应角色的工作概览。从项目列表进入资产库，可浏览模型、打开修复工作台或使用项目工具。项目 Agent 提供共享修复会话和按资产版本绑定的个人咨询。

| 角色 | 主要职责 | Agent 权限 |
| --- | --- | --- |
| 平台管理员 | 账号、服务配置、资源监控与审计 | 跨项目管理修复会话，配置原生插件 |
| 项目所有者 | 维护项目资料、成员、文件访问策略与评审 | 阅读共享记录，发起个人资产咨询 |
| 操作员 | 导入、分析、确认方案与执行修复 | 在活动项目中续写共享修复会话，发起个人咨询 |
| 评审员 | 对比候选模型，记录采用或退回意见 | 阅读共享记录，发起个人资产咨询 |
| 访客 | 浏览授权项目的资产与归档成果 | 阅读共享记录，发起个人资产咨询 |

## 工程结构

| 路径 | 技术与职责 |
| --- | --- |
| `apps/web/` | React、TypeScript、Vite、Three.js。项目导航、三维工作台、候选对比和归档展示 |
| `services/api/` | Java 21、Spring Boot、MyBatis-Plus、Flyway。负责认证授权、业务状态、任务编排与数据持久化 |
| `services/worker/` | Python 3.12、NumPy、Trimesh。负责网格分析、几何修复和导出检查 |
| `services/harness/` | DeepSeek Harness 业务适配、规划执行器、会话授权网关和原生 Web 接入 |
| `services/capture/` | 扫描文件接入工具，支持从原厂导出目录上传模型 |
| `deepseek-harness/` | 固定版本的上游源码，版本和许可见[上游记录](docs/HARNESS_UPSTREAM.md) |
| `contracts/fisco/` | Solidity 存证合约、编译产物与部署记录 |
| `deploy/`、`scripts/`、`tests/` | 部署配置、开发与运维命令、集成测试和验证样件 |

Java 服务通过 MySQL 保存业务记录，通过 S3 兼容存储保存模型和报告。Python Worker 与 Harness 通过内部 HTTP 接口领取任务。几何计算默认使用 CPU，规划模型可使用 DeepSeek 或已配置的 OpenAI 兼容服务。

## 本地开发

准备 Node.js 22、pnpm 10、Java 21、Python 3.12、uv 和 MySQL。以下命令在仓库根目录运行。Java 工程提供 Maven Wrapper。

```sh
pnpm install --frozen-lockfile
uv sync --project services/worker --python 3.12 --extra dev --extra radial --locked
uv sync --project services/harness --python 3.12 --extra dev --locked
uv sync --project services/capture --python 3.12 --extra dev --locked
UV_PROJECT_ENVIRONMENT="$PWD/.local/ops-venv" uv sync --project scripts/ops --python 3.12 --group dev --locked
```

首次使用本机 MySQL 时，运行 `python3 scripts/configure_local.py` 创建项目数据库账号、初始管理员密码和内部服务令牌。脚本将配置写入私有 `.env.local`，已有配置会保留。也可按 `.env.example` 配置现有服务。管理员首次登录所需账号和密码分别由 `APP_ADMIN_USERNAME` 和 `APP_ADMIN_PASSWORD` 指定。

在独立终端启动所需进程：

```sh
pnpm dev:api          # 业务 API，默认 127.0.0.1:8080
pnpm dev:worker       # 几何计算节点
pnpm dev              # Web，默认 http://localhost:3000
pnpm dev:harness      # 已配置模型时，启动规划执行器
pnpm dev:harness-web  # 启用原生 Agent Web 时，启动会话网关
```

管理员可先登录平台，再从 **工作概览 → 系统配置 → 查看配置** 设置对象存储、规划模型和区块链。对象存储用于模型上传与下载，模型服务用于生成新方案和回答咨询。保存设置后重启 API，模型配置变更时同时重启相关 Harness 进程。原生 Web 的启用参数和运行目录见 [Harness 服务说明](services/harness/README.md)。

## 验证与部署

```sh
pnpm check       # 前端类型检查、测试与构建，以及 Java、Worker、采集、运维和 Harness 测试
pnpm smoke       # 已启动服务的数据库持久化、对象存储读写与 Worker 任务验证
pnpm acceptance  # 使用已配置模型验证完整业务流程，会产生业务记录和模型调用费用
```

[接口说明](docs/API.md)与[跨服务契约](docs/CONTRACTS.md)记录了权限、输入输出和任务状态。[直接部署说明](deploy/native/README.md)覆盖 Linux、Nginx 和 systemd 发布，容器部署与备份恢复见[部署文档](deploy/README.md)。部署前应分别备份 MySQL、对象存储、私有配置和 Harness 会话目录。
