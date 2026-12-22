<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="product/web/public/brand/reform-logo.svg">
    <img src="product/web/public/brand/reform-logo-light.svg" width="280" alt="RE:FORM">
  </picture>
</p>

# RE:FORM · 物品三维数字修复与资产管理平台

<p align="center">
  <a href="#快速开始">快速开始</a> · <a href="#修复工作流">修复工作流</a> · <a href="#系统架构">系统架构</a> · <a href="backend/docs/API.md">API 文档</a> · <a href="backend/deploy/native/README.md">部署指南</a> · <a href="product/docs/IMPLEMENTATION_STATUS.md">验收记录</a>
</p>

**RE:FORM** 帮助扫描、建模和评审团队在浏览器里协作修复残缺的三维模型。操作员标记缺口，结合参考资料确认 AI 提出的修复方案。几何计算节点生成候选模型，评审员在同一视角下比较修复前后的形状。每个被采用的结果都保留原始模型、修复参数、质量报告和评审意见，供后续交付与核验。

项目处于团队内部试点阶段。已有团队账号可直接进入工作区，也可持交易哈希查询获授权的修复记录。[进入试点工作区](http://139.199.68.121/?page=workspace) · [打开存证中心](http://139.199.68.121/?page=evidence)

## 快速开始

`competition-version` 只有三个源码目录。分工与平台登录角色分开管理；使用哪个文件夹不会给账号增加权限。

| 交给谁 | 目录和说明 | 运行内容 |
| --- | --- | --- |
| 产品经理 | [product](product/README.md) | 项目介绍、UI 设计、React / Three.js 网页、动画呈现 |
| 后端工程师 | [backend](backend/README.md) | Java、MySQL、MinIO、区块链、任务调度、Harness 规划及对话网关 |
| 人工智能工程师 | [ai](ai/README.md) | 仅 Worker：网格分析、修复、动画计算、结果校验与进度回传 |

硬件同学使用厂商扫描和切片软件，通过网页交接文件，无需部署第四份代码。可选原厂导出目录同步工具归 `backend/capture` 管理。

### 方式一：一台电脑运行整套系统

适用于 macOS、Ubuntu，以及 Windows 中的 WSL2 Ubuntu。Windows 用户应在同一 Linux 环境内准备下述依赖，尽量将代码解压到 Linux 主目录。首次准备需要联网；当天无需外部 AI、TokenHub 或 GPU。数据库和存储须运行，启用链上存证时还需能访问 WeBASE-Front。

准备 Node.js 22.12+（22.x）、pnpm 10.30.2、JDK 21、Python 3.10+、uv、CMake 3.20+、C++20 编译器、make、curl、tar、MySQL 8 与命令行客户端、MinIO。项目通过 uv 准备 Python 3.12 虚拟环境。默认本机端口为 3000、8080、8091、3081、3306 和 9000。

```sh
# 在解压后的整仓根目录执行
python3 run.py setup
python3 run.py init
python3 run.py material "/实际路径/运行素材/assembly.glb"
python3 run.py check
python3 run.py start
```

`setup` 安装前端和 Python 依赖并构建 Java、PMP 和 gltfpack。`init` 掩码读取 MySQL root 密码，初始化 `reform_aifix` 和本机私有配置；不会覆盖已有 `.env.local`。MinIO 在 Docker 中时，可将首次 `init` 换为 `python3 run.py init --minio-container 容器名`。否则配置 `.env.local` 的 `S3_*` 或登录管理员设置对象存储并按提示重启。初始管理员名和密码见本机 `.env.local`；已有数据库沿用原账号密码。

只开发普通功能时可在 `init` 后直接 `start`。`material` 和 `check` 用于 Mesh 1221 赛前准备，缺少网格时 `check` 会指出缺项。分发的启动包不含客户模型、密钥、运行缓存或仅供研究的上游源码快照。正式运行的依赖由各目录锁文件安装。

打开 [本地平台](http://127.0.0.1:3000/)。日常只需 `python3 run.py start` 或 `pnpm start`，Ctrl+C 停止本组服务。源码修改后使用本节末尾的开发命令，或重新 `setup` 构建。单机只用根目录 `.env.local`，不需要配对、SSH 或分别启动子目录。

### 方式二：三台电脑各拿一个目录

**分机只读各自目录的配置，不用根目录的 `.env.local`。** 三台电脑使用同一版代码，先让后端机启动。`setup` 需要联网，比赛前应在各自电脑完成一次。已有配置后，日常只运行表中的启动命令。

| 电脑 | 首次要准备的配置与文件 | 每次开机（在各自目录执行） |
| --- | --- | --- |
| [backend](backend/README.md) | MySQL 8、MinIO、支持双向端口转发的 SSH 服务。`init` 生成 `backend/.env.local`；`pair` 导出 Worker 专用文件。要上链时再配 `BLOCKCHAIN_*` | 启动 MySQL、MinIO、SSH 后执行 `python3 run.py start` |
| [product](product/README.md) | Node、pnpm、SSH 客户端、后端 SSH 账号和地址；默认不填环境变量。复演用 `01-缺臂主体.glb` | `node run.mjs connect 用户名@后端地址`，另开终端 `node run.mjs start` |
| [ai](ai/README.md) | 后端 SSH 账号和地址、后端单独交付的 `worker.env.local` 和复演包中的 `运行素材/assembly.glb`。`pair` 生成 `ai/.env.local` | `python3 run.py connect 用户名@后端地址`，另开终端 `python3 run.py start` |

Windows 产品岗可直接使用 Node；Windows 后端可用 `.\run.cmd` 代替 `python3 run.py`。Worker 请在 Ubuntu 虚拟机或 WSL2 中运行。**单机和分机是二选一**，不要在相同端口同时启动。分机的 `connect` 命令按默认端口转发，保持 3000、8080、8091 不变；非默认 SSH 端口可以追加在命令末尾。

1. **backend**：`python3 run.py setup` → `python3 run.py init` → [配置存储](backend/README.md#配置数据库和存储) → `python3 run.py check` → `python3 run.py pair` → `python3 run.py start`。给 AI 岗单独发送 `.local/worker.env.local`，不要发送 `.env.local`。准备 SSH 服务，允许本地和远程端口转发，向另两岗提供可登录的系统账号和地址。
2. **product**：`node run.mjs setup` → `node run.mjs connect 用户名@后端地址` → 另开终端 `node run.mjs start`。后端 API、网关从本机 8080、8091 接入，前端 3000 转回后端。
3. **ai**：`python3 run.py setup` → `python3 run.py pair 配对文件路径` → `python3 run.py material 试拼网格路径` → `python3 run.py check` → `python3 run.py connect 用户名@后端地址` → 另开终端 `python3 run.py start`。只运行一个 Worker，不接触后端管理员或任何 Harness 密钥。
4. 三个系统内均访问 `http://127.0.0.1:3000/`。若虚拟机使用 NAT，可将宿主机某个端口转发到虚拟机的 SSH 端口，在 `connect 用户名@宿主机地址` 后追加该端口。回环地址只指当前系统；在 Ubuntu 虚拟机里建立的连接，优先在虚拟机浏览器中查看。

连接后从三台电脑分别打开 [网页转发自检](http://127.0.0.1:3000/api/v1/system/status)：`api`、`database`、`storage`、`worker`、`harness` 都应为 `UP`，`presetMode` 和 `repairAvailable` 为 `true`。若网页打不开，先在后端机检查 [API 自检](http://127.0.0.1:8080/api/v1/system/status)，再检查产品岗两个终端。`worker` 未上线时核对 AI 岗连接与配对；`storage` 异常时核对 MinIO 端口、桶及权限；`harness` 异常时查后端规划进程。服务在线后再实际上传模型。

### 分进程开发（整仓）

```sh
pnpm dev:api       # 业务 API，默认 127.0.0.1:8080
pnpm dev:worker    # CPU 几何计算节点
pnpm dev:harness   # 后端规划服务
pnpm dev:harness-web
pnpm dev           # Web 工作区，默认 localhost:3000
```

每个进程单独开终端。原在线模式的技术说明见 [Harness](backend/harness/README.md)，比赛模式不填写模型密钥。

## 比赛复演（本地预置）

**比赛不需要 DeepSeek、GPT、TokenHub 或腾讯 COS 密钥。** 单机版在根目录、分机版在 `backend` 和 `ai` 的 `.env.local` 保持 `AIFIX_PRESET_MODE=true`。保留 `init` 生成的 `HARNESS_TOKEN` 和 `WORKER_TOKEN`，它们是内部身份凭据。`material` 把试拼件装到启动目录的 `.local/presets/mesh1221/assembly.glb`，分机时只装在 AI 机。客户模型不随源码分发。

| 环节 | 现场应该看到什么 |
| --- | --- |
| 识别与方案 | 工作台显示「预置演示」。本地试拼参考、部位说明和方案模板匹配已登记的主体。Worker 重新分析网格，手动保留的开口不补。 |
| Harness 与参考图 | 资产咨询可问「右臂是怎么补齐的」「当前修复到哪一步」。`03-断面参考.png` 和 `04-前臂参考.png` 有本地说明；未登记图片只提示尺寸。 |
| 执行与采用 | 确认后 Worker 实际计算、回传进度。标准样件全选 7 孔的基线为开放边 70 → 0。产生候选后显示「待评审」，须由有权限的账号采用，再归档。 |
| 归档与存证 | 归档文件实际写入对象存储。已启用区块链才会向 WeBASE-Front 提交；现场须能连接链服务，核对链与文件两项结果。 |
| 展示与发布 | 预置青铜、陶土、白玉，雨后庭院或晴日柱廊。做完「展陈旋转」后，发布选择「播放模型动作」，展厅可播放 16 秒旋转；不生成行走步态。 |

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

**模型接入。** 支持 OBJ、STL、有面的 PLY、静态 GLB 和带材质资源的 OBJ ZIP。静态 GLB 和二进制 STL 的上传上限为 256 MiB、500 万个输入三角面，其他格式的文件上限为 200 MiB。扫描仪通过原厂导出文件接入。目录同步工具支持文件稳定性检查、分块上传和断点续传。[采集端说明](backend/capture/README.md)

**修复与精度。** 已验证的案例包括规则器物补面、高面数网格退化面清理，以及经人工确认的多缺口补片。对于缺失手臂的雕像，操作员可以指定完好一侧作为参照，生成研究性补建候选。质量报告分别记录拓扑、观测区域保留情况和导出复查结果。评估缺失部分与实物原貌的误差，需要独立参照。[算法与可选依赖](ai/worker/README.md) · [样件与实测结果](product/docs/IMPLEMENTATION_STATUS.md)

## 系统架构

```mermaid
flowchart LR
    Browser[浏览器工作区] --> API[Java 业务 API]
    Capture[扫描文件采集端] --> API
    Worker[Python 几何 Worker] <-->|领取任务与回传结果| API
    Harness[DeepSeek Harness] <-->|领取规划任务与回传草案| API
    Harness --> Model[比赛本地预置 / 可选在线模型]
    API --> DB[(MySQL)]
    API --> Store[(S3 兼容对象存储)]
    API -->|可选存证| Front[WeBASE-Front] --> Chain[FISCO BCOS]
```

| 模块 | 职责 |
| --- | --- |
| [Web 工作区](product/web/) | React、TypeScript、Three.js。管理项目、操作三维视口、评审候选和查看归档。 |
| [业务 API](backend/api/) | Java 21、Spring Boot、MyBatis-Plus、Flyway。校验权限，维护版本和业务状态，通过 MySQL 任务租约调度计算。 |
| [几何 Worker](ai/worker/) | Python、NumPy、Trimesh。执行网格分析、受控修复和导出复查，默认使用 CPU。 |
| [AI 规划服务](backend/harness/) | 适配 DeepSeek Harness，管理规划工具、模型请求和项目会话。原生运行时使用[固定上游版本](backend/docs/HARNESS_UPSTREAM.md)。 |
| [存证合约](backend/contracts/fisco/) | Solidity 0.6.10。将归档标识与文件摘要写入 FISCO BCOS，供后续比对。 |

## 权限与数据

管理员管理平台账号、服务配置和运行状态。项目所有者分配成员和文件权限。操作员导入模型、确认修复方案并制作展示版本。评审员决定候选是否采用。访客查看获授权的资产、展厅和存证信息。Java API 在读取文件、修改版本和执行核验时检查当前权限。

原始模型、参考图和修复产物保存在对象存储中，MySQL 保存业务记录与版本关系。文本规划使用几何摘要和人员提供的参考说明。参考图片的视觉分析需单独启用并由用户确认。链上保存归档键、资产键、原件摘要、结果摘要和存证材料摘要。[权限与数据契约](backend/docs/CONTRACTS.md) · [合约与核验说明](backend/contracts/fisco/README.md)

## 开发与验证

运行完整工程检查前，在仓库根目录补齐采集端及运维测试环境。

```sh
uv sync --project backend/capture --python 3.12 --extra dev --locked
UV_PROJECT_ENVIRONMENT="$PWD/.local/ops-venv" uv sync --project backend/scripts/ops --python 3.12 --group dev --locked
pnpm check
```

| 命令 | 使用场景 |
| --- | --- |
| `pnpm check` | 检查前端类型、测试和构建，运行 Java、Worker、Harness、采集端及运维测试。 |
| `pnpm smoke` | 在已启动的开发服务上验证数据库持久化、对象存储读写和 Worker 任务领取与回传。 |
| `pnpm acceptance` | 使用已配置的模型服务验证修复流程。运行会创建业务记录并可能产生模型调用费用。 |

## 文档

- [API 说明](backend/docs/API.md) · [跨服务契约](backend/docs/CONTRACTS.md)
- [Linux 原生部署与回滚](backend/deploy/native/README.md) · [容器部署与备份恢复](backend/deploy/README.md)
- [开发约定](AGENTS.md) · [建设计划](product/docs/PLAN.md) · [任务台账](product/docs/TODO.md)
- [实现状态与验收记录](product/docs/IMPLEMENTATION_STATUS.md) · [上游源码及许可记录](backend/docs/HARNESS_UPSTREAM.md)
