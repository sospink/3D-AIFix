<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/brand/reform-logo.svg">
    <img src="apps/web/public/brand/reform-logo-light.svg" width="280" alt="RE:FORM">
  </picture>
</p>

# RE:FORM · 物品三维数字修复与资产管理平台

<p align="center">
  <a href="#快速开始">快速开始</a> · <a href="#修复工作流">修复工作流</a> · <a href="#系统架构">系统架构</a> · <a href="docs/API.md">API 文档</a> · <a href="deploy/native/README.md">部署指南</a> · <a href="docs/IMPLEMENTATION_STATUS.md">验收记录</a>
</p>

**RE:FORM** 帮助扫描、建模和评审团队在浏览器里协作修复残缺的三维模型。操作员标记缺口，结合参考资料确认 AI 提出的修复方案。几何计算节点生成候选模型，评审员在同一视角下比较修复前后的形状。每个被采用的结果都保留原始模型、修复参数、质量报告和评审意见，供后续交付与核验。

项目处于团队内部试点阶段。已有团队账号可直接进入工作区，也可持交易哈希查询获授权的修复记录。[进入试点工作区](http://139.199.68.121/?page=workspace) · [打开存证中心](http://139.199.68.121/?page=evidence)

## 快速开始

本节面向从源码启动本地开发环境的开发者。准备 Git、Node.js 22.12 或更高的 22.x 版本、pnpm 10.30.2、JDK 21、Python 3.12、uv，以及已启动的本机 MySQL 和 `mysql` 命令行客户端。模型上传与下载还需要 MinIO 或其他 S3 兼容对象存储。

**1. 获取源码并安装依赖。**

```sh
git clone https://github.com/sospink/3D-AIFix.git
cd 3D-AIFix
pnpm install --frozen-lockfile
uv sync --project services/worker --python 3.12 --extra dev --extra radial --locked
uv sync --project services/harness --python 3.12 --extra dev --locked
```

**2. 初始化数据库与本地配置。**

```sh
python3 scripts/configure_local.py
```

按提示输入本机 MySQL 的 root 密码。脚本为 `reform_aifix` 建库并创建专用数据库账号，将初始管理员密码和内部服务令牌写入私有 `.env.local`。已有 `.env.local` 时，脚本会保留当前配置。使用已有数据库时，可按 [环境配置示例](.env.example) 填写连接参数。

**3. 启动工作区。** 在仓库根目录打开三个终端，各运行一条命令。

```sh
pnpm dev:api       # 业务 API，默认 127.0.0.1:8080
pnpm dev:worker    # CPU 几何计算节点
pnpm dev           # Web 工作区，默认 localhost:3000
```

打开 [本地工作区](http://localhost:3000/?page=workspace)，用 `.env.local` 中的 `APP_ADMIN_USERNAME` 和 `APP_ADMIN_PASSWORD` 登录。在管理员工作概览点击 **系统配置 → 查看配置**，连接对象存储和规划模型。按配置要求重启 API，在独立终端运行 `pnpm dev:harness` 启动 AI 规划执行器。需要项目 Agent 的共享会话和资产咨询时，按说明启用网关并运行 `pnpm dev:harness-web`。[Harness 配置说明](services/harness/README.md)

## 比赛复演（本地预置）

在项目私有 `.env.local` 设置 `AIFIX_PRESET_MODE=true`，将复演包内的 `assembly.glb` 放在 `.local/presets/mesh1221/assembly.glb`。也可以用 `AIFIX_PRESET_ASSEMBLY_PATH` 指定 Worker 可读的本地文件。客户模型不随源码分发。保留独立的 `HARNESS_TOKEN` 和 `WORKER_TOKEN`，它们只用于内部任务鉴权。确认 Worker 已安装 [PMP 和 SciPy](services/worker/README.md) 以及 `gltfpack`。

使用上面的启动命令，再分别启动 `pnpm dev:harness` 和 `pnpm dev:harness-web`。改模式后重启 API、Worker 和两个 Harness 进程。`/api/v1/system/status` 应显示 `presetMode: true`，工作台显示「预置演示」。此模式不需要模型服务、TokenHub 或 COS 密钥。MySQL、项目对象存储、Worker、人工审批及已启用的区块链服务仍须可用。

1. 只导入 `01-缺臂主体.glb`，使用原文件，勿重新导出或减面。画面左侧缺失的是陶俑自己的右前臂。`02-右前臂.obj` 是已用于制作预置试拼网格的实扫参考，现场无需另传。
2. 「方案」→「Agent 识别并补全」。系统按原文件摘要核对本地试拼网格，并重新分析尚未补孔的接合件。默认保留缺臂原件视角，可点「预览前臂试拼」或展开孔位检查。「生成修复方案」→ 核对范围 →「确认并执行」。手工保留的开口不会被模板改成补面。
3. 「检查」→「双视口对比」查看缺臂原件和完整候选。「叠加」及质量报告以试拼件为基准核对新增补片。按实际质量采用或退回。采用后打开归档核验存证。在归档展厅可选用预置材质、展陈旋转及场景。旋转是内嵌的展示动画，不是人物步态。

**秦俑修复过程。** 点击「确认并执行」后，画布自动展示断口定位、实扫前臂归位、局部补面与候选。上方是任务实况，下方时间条只控制动画。等待候选时停在试拼件；点击「跳过动画」可回执行栏，计算继续。系统开启“减少动态效果”时不自动播。在「检查 → 回放修复过程」可全屏、暂停、拖动和重播，不发起新任务。需要有权读取原始、工作、候选三类文件。仅支持保有完整来源、补孔报告和全精度 GLB 的 Mesh 1221 记录，当前放大镜按实际三角面回放补片，不是求解器逐帧录制。

Harness 共享会话与资产咨询在原生界面使用本地文本回复，按可见版本、选区和实际状态解释结果；与在线模型会话分开保存。预置模式不调用在线推理，不能替任意分件做自动配准。关闭预置模式不会恢复已移除的密钥。

## 修复工作流

| 环节 | 操作 | 产物 |
| --- | --- | --- |
| 采集与建档 | 用扫描仪原厂软件导出网格，再手动上传或从采集目录同步。导入时核对尺寸、单位与上方向。 | 只读源文件和有来源记录的模型版本 |
| 分析与规划 | 在三维工作台指定待修复断口和需要保留的器口，附上照片或尺寸说明。Harness 读取几何分析摘要并提出方案。 | 绑定输入版本、选区和先验条件的方案草案 |
| 计算与评审 | 操作员确认方案，Worker 生成候选。评审员同步旋转输入与候选，叠加补片，检查接缝并记录采用或退回意见。 | 候选模型、独立补片、质量报告和评审决定 |
| 归档与存证 | 采用后冻结交付材料。启用 FISCO BCOS 时，平台异步上链，可在存证中心输入交易哈希，分别核对链上回执和归档文件。 | 归档包、文件摘要和存证回执 |
| 展厅发布 | 在已启用展示制作的项目中，操作员从归档制作并发布展示版本。访客可旋转模型、播放动作，或切回修复原件。 | 引用同一修复归档的展示版本 |

**模型接入。** 支持 OBJ、STL、有面的 PLY、静态 GLB 和带材质资源的 OBJ ZIP。静态 GLB 和二进制 STL 的上传上限为 256 MiB、500 万个输入三角面，其他格式的文件上限为 200 MiB。扫描仪通过原厂导出文件接入。目录同步工具支持文件稳定性检查、分块上传和断点续传。[采集端说明](services/capture/README.md)

**修复与精度。** 已验证的案例包括规则器物补面、高面数网格退化面清理，以及经人工确认的多缺口补片。对于缺失手臂的雕像，操作员可以指定完好一侧作为参照，生成研究性补建候选。质量报告分别记录拓扑、观测区域保留情况和导出复查结果。评估缺失部分与实物原貌的误差，需要独立参照。[算法与可选依赖](services/worker/README.md) · [样件与实测结果](docs/IMPLEMENTATION_STATUS.md)

## 系统架构

```mermaid
flowchart LR
    Browser[浏览器工作区] --> API[Java 业务 API]
    Capture[扫描文件采集端] --> API
    Worker[Python 几何 Worker] <-->|领取任务与回传结果| API
    Harness[DeepSeek Harness] <-->|领取规划任务与回传草案| API
    Harness --> Model[兼容接口的模型服务]
    API --> DB[(MySQL)]
    API --> Store[(S3 兼容对象存储)]
    API -->|可选存证| Front[WeBASE-Front] --> Chain[FISCO BCOS]
```

| 模块 | 职责 |
| --- | --- |
| [Web 工作区](apps/web/) | React、TypeScript、Three.js。管理项目、操作三维视口、评审候选和查看归档。 |
| [业务 API](services/api/) | Java 21、Spring Boot、MyBatis-Plus、Flyway。校验权限，维护版本和业务状态，通过 MySQL 任务租约调度计算。 |
| [几何 Worker](services/worker/) | Python、NumPy、Trimesh。执行网格分析、受控修复和导出复查，默认使用 CPU。 |
| [AI 规划服务](services/harness/) | 适配 DeepSeek Harness，管理规划工具、模型请求和项目会话。原生运行时使用[固定上游版本](docs/HARNESS_UPSTREAM.md)。 |
| [存证合约](contracts/fisco/) | Solidity 0.6.10。将归档标识与文件摘要写入 FISCO BCOS，供后续比对。 |

## 权限与数据

管理员管理平台账号、服务配置和运行状态。项目所有者分配成员和文件权限。操作员导入模型、确认修复方案并制作展示版本。评审员决定候选是否采用。访客查看获授权的资产、展厅和存证信息。Java API 在读取文件、修改版本和执行核验时检查当前权限。

原始模型、参考图和修复产物保存在对象存储中，MySQL 保存业务记录与版本关系。文本规划使用几何摘要和人员提供的参考说明。参考图片的视觉分析需单独启用并由用户确认。链上保存归档键、资产键、原件摘要、结果摘要和存证材料摘要。[权限与数据契约](docs/CONTRACTS.md) · [合约与核验说明](contracts/fisco/README.md)

## 开发与验证

运行完整工程检查前，在仓库根目录补齐采集端及运维测试环境。

```sh
uv sync --project services/capture --python 3.12 --extra dev --locked
UV_PROJECT_ENVIRONMENT="$PWD/.local/ops-venv" uv sync --project scripts/ops --python 3.12 --group dev --locked
pnpm check
```

| 命令 | 使用场景 |
| --- | --- |
| `pnpm check` | 检查前端类型、测试和构建，运行 Java、Worker、Harness、采集端及运维测试。 |
| `pnpm smoke` | 在已启动的开发服务上验证数据库持久化、对象存储读写和 Worker 任务领取与回传。 |
| `pnpm acceptance` | 使用已配置的模型服务验证修复流程。运行会创建业务记录并可能产生模型调用费用。 |

## 文档

- [API 说明](docs/API.md) · [跨服务契约](docs/CONTRACTS.md)
- [Linux 原生部署与回滚](deploy/native/README.md) · [容器部署与备份恢复](deploy/README.md)
- [开发约定](AGENTS.md) · [建设计划](docs/PLAN.md) · [任务台账](docs/TODO.md)
- [实现状态与验收记录](docs/IMPLEMENTATION_STATUS.md) · [上游源码及许可记录](docs/HARNESS_UPSTREAM.md)
