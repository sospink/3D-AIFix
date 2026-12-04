# RE:FORM · 3D-AIFix

物品三维数字修复与资产管理平台主项目。当前已完成三端工程初始化和基础服务联通，模型修复业务仍在逐步接入。

## 目录

```text
3D-AIFix/
├── apps/web/             React / TypeScript / Three.js 前端
│   ├── src/app/          应用入口与页面编排
│   ├── src/features/     资产、导入、分析、工作台、任务、评审等页面
│   ├── src/shared/api/   同源 API 客户端、CSRF 与类型契约
│   ├── src/components/   公共交互与三维组件
│   ├── src/three/        网格加载、场景与视口数学
│   └── src/demo/         明确隔离的演示数据与会话
├── services/api/         Java 21 / Spring Boot 4.1 / MyBatis-Plus
├── services/worker/      Python 3.12 Worker，HTTP 领任务与租约心跳
├── services/harness/     独立DeepSeek Harness规划Runner与受控工具
├── deepseek-harness/     官方完整源码快照，固定提交，不加入前端工作区
├── deploy/              Dockerfile、Compose、Nginx 模板
├── scripts/             启动、环境初始化、检查与联通验证
├── docs/                接口契约、实现状态、Stitch 原始设计参考
├── .env.example         无凭据的配置模板
└── .env.local           本机私有配置，已忽略；不提交
```

## 本机已配置

- MySQL：复用本机实例；独立数据库 `reform_aifix`，独立开发账号，仅授权该数据库。初始化时使用 root，应用不以 root 运行。
- MinIO：复用本机 Docker/Colima 已有实例，endpoint 为 `http://127.0.0.1:9000`，项目 bucket 为 `reform-aifix`。
- API：`http://127.0.0.1:8080`，默认仅监听本机。
- Web：`http://localhost:3000`，`/api` 由 Vite 转发给 Java。
- 管理员用户名 `admin`，初始密码在 `.env.local` 的 `APP_ADMIN_PASSWORD`；不写入聊天或文档。
- Worker、数据库与 S3 凭据均在 `.env.local`，权限 0600。

现有私有配置不会被启动脚本覆盖；管理员存在时也不会自动重置密码。

## 开发启动

需要 Node 22、pnpm 10、Java 21；API 自带 Maven Wrapper。Worker 使用独立 Python 3.12 虚拟环境，避免系统 Python 3.15 的库兼容问题。

```sh
# 首次安装
pnpm install --frozen-lockfile
uv sync --project services/worker --python 3.12 --extra dev
uv sync --project services/harness --python 3.12 --extra dev --locked

# 三个终端分别执行
pnpm dev
pnpm dev:api
pnpm dev:worker
# 启用规划时另开终端；需要本机私有DeepSeek配置
pnpm dev:harness
```

当前机器已安装依赖并完成本机配置，可直接运行启动命令。`uv` 可以使用已安装的 3.12；也可显式传入 3.12 解释器绝对路径。

新机器可先执行 `python3 scripts/configure_local.py --minio-container <已有容器名>`，在掩码输入中提供 MySQL root 密码。脚本只创建本项目数据库和随机开发账号；MinIO 不存在时保持未配置。远程服务请手动调整私有 `.env.local`。

## 验证

```sh
pnpm lint
pnpm test
pnpm build
cd services/api && ./mvnw test
cd ../worker && .venv/bin/python -m pytest
# 或在项目根目录执行全部代码检查
pnpm check

# API、MySQL、MinIO 可用时，验证真实持久化和 Worker 任务
pnpm smoke
```

`smoke` 会使用管理员会话创建或复用“平台联通验证”项目，写读并清理一个专用 S3 探针对象，创建 `SYSTEM_PROBE` 任务并启动一次 Worker 处理。任务、项目及审计记录真实保存在本项目数据库中。不会调用三维修复、云模型或付费服务。

## 当前已实现

- 前端源码迁移、业务化页面命名、原型视觉和本地模型查看保留。
- Java 登录/登出、JDBC 会话、CSRF、统一返回和错误结构。
- MyBatis-Plus 项目创建、查询及所有者隔离；Flyway 数据库迁移。
- S3 接口适配、独立 bucket、对象写读探针；不把浏览器永久凭据暴露出去。
- MySQL 任务表、原子领任务、租约、心跳、过期恢复、取消与结果回传。
- Python Worker 实际处理 `SYSTEM_PROBE`；不直连业务数据库。
- 前端顶部连接状态来自 Java API，演示模型业务与实际服务状态分开。
- DeepSeek Harness独立规划服务：原生只读工具、版本绑定、结构化草案、Java复核与持久化；说明见 [Harness Runner](services/harness/README.md)。

## 尚未接入

真实模型的服务器上传与版本管理、缺损分析、几何算法、质量检查、完整评审归档、工作台Agent真实交互与生成式补全，均不因框架联通而算已完成。Harness目前基于用户摘要生成草案，不能证明真实模型已被分析或修复。当前模型页面仍明确使用演示流程，本地 GLB/OBJ/STL 只解析与查看。

详细状态见 [实现状态](docs/IMPLEMENTATION_STATUS.md)，接口见 [API 契约](docs/API.md)。完整建设方案仍以工作区 [唯一方案](../docs/方案/物品三维数字修复与资产管理平台建设方案_V1.0.md)为准。

## 容器模板

`docker compose -f deploy/compose.yml config --quiet` 可检查配置。模板提供 Web/API/Worker，不重建 MySQL 或 MinIO。

容器构建与容器内联调未作为本次本机验证结论。容器访问宿主机 MySQL 时，需要另外配置允许 Docker 网段的专用数据库账号；当前开发账号仅允许 localhost，不自动扩大数据库访问权限。生产使用还需配置 TLS、受限对象存储账号并锁定镜像摘要。
