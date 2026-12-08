# RE:FORM · 3D-AIFix

物品三维数字修复与资产管理平台主项目。当前已实现团队内部试点业务：登录与权限、真实模型上传/分析、Harness规划、人工确认、实际规则修复、候选评审和归档下载。三组合成输入已通过完整在线链路；真实扫描与任意形状补全仍需单独验收。

本机P0–P1已增加保边预处理/位移预算/轴向调整、第五种CPU局部自由曲面补全、
接缝与局部交叉检查，以及最多两轮真实质量反馈草案；沿用原UI。
实际GPT→Worker→候选与反馈链已验证。
复杂雕像局部对应部件补建已登记为受限研究策略，并完成正式规划→批准→Worker→评审→归档/存证；
归档75170dc5含11份校验文件，链与文件摘要MATCH，仍不代表精细原貌还原。
代码、当前本机服务与云端部署的边界见[实现状态](docs/IMPLEMENTATION_STATUS.md)。

云端已直接部署至`http://106.75.139.179:3000/`，使用systemd、现有MySQL/MinIO/Nginx，无Docker部署。账号、正式模型、方案、归档及真实Agent历史已迁移；云端新AI规划按用户安排等待后续配置模型，本机模型配置不变。后续在项目根运行`bash scripts/deploy_native.sh`进行代码增量更新，不覆盖云端数据。目录、回滚和模型接入步骤见[轻量部署说明](deploy/native/README.md)。

## 目录

```text
3D-AIFix/
├── apps/web/             React / TypeScript / Three.js 前端
│   ├── src/app/          应用入口与页面编排
│   ├── src/features/     资产、导入、分析、工作台、任务、评审等页面
│   ├── src/shared/api/   同源 API 客户端、CSRF 与类型契约
│   ├── src/components/   公共交互与三维组件
│   ├── src/three/        网格加载、场景与视口数学
│   └── src/test-fixtures/ 仅供组件与领域测试的合成输入
├── services/api/         Java 21 / Spring Boot 4.1 / MyBatis-Plus
├── services/worker/      Python 3.12 Worker，HTTP 领任务与租约心跳
├── services/harness/     独立DeepSeek Harness规划Runner与受控工具
├── services/capture/     可选本机原厂导出目录同步CLI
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
uv sync --project services/capture --python 3.12 --extra dev --locked
UV_PROJECT_ENVIRONMENT="$PWD/.local/ops-venv" uv sync --project scripts/ops --python 3.12 --group dev --locked

# 四个终端分别执行
pnpm dev
pnpm dev:api
pnpm dev:worker
# 规划Runner；本机已配置proxy / gpt-6.1-sol
pnpm dev:harness
# 可选：官方Harness原生Web，只读诊断
pnpm dev:harness-web
```

当前机器已安装依赖并完成本机配置，可直接运行启动命令。`uv` 可以使用已安装的 3.12；也可显式传入 3.12 解释器绝对路径。

新机器可先执行 `python3 scripts/configure_local.py --minio-container <已有容器名>`，在掩码输入中提供 MySQL root 密码。脚本只创建本项目数据库和随机开发账号；MinIO 不存在时保持未配置。远程服务请手动调整私有 `.env.local`。

## 验证

```sh
pnpm lint
pnpm test
pnpm build
(cd services/api && ./mvnw test)
(cd services/worker && .venv/bin/python -m pytest)
# 或在项目根目录执行全部代码检查
pnpm check

# API、MySQL、MinIO 可用时，验证真实持久化和 Worker 任务
pnpm smoke
# 实际模型调用+三组上传/修复/评审/归档验收，会产生模型调用费用
pnpm acceptance
# 独立真实API负例（不调用模型）
python3 tests/integration/negative_api.py
```

`smoke` 会使用管理员会话创建或复用“平台联通验证”项目，写读并清理一个专用 S3 探针对象，创建 `SYSTEM_PROBE` 任务并启动一次 Worker 处理。任务、项目及审计记录真实保存在本项目数据库中。不会调用三维修复、云模型或付费服务。

## 使用真实业务

1. 打开本机Web，用团队账号登录。管理员可搜索、创建、编辑、停用、删除和重置用户；成员按项目角色操作。
2. 创建或选择项目，导入OBJ/STL/GLB/有面PLY或单OBJ+MTL+贴图ZIP，明确来源、单位与向上轴。原四步向导按8MiB分块上传，暂停/刷新后重选原文件续传，整文件hash校验后幂等创建资产。原始文件不可覆盖，分析会生成独立工作版本；ZIP在上传后由服务端检查、规范化，不伪造本机预览。
3. 在三维工作台查看实算分析，将边界标为R修复或O保留开口，填写区域说明并保存上下文。可添加图片、尺寸和文字参考，再填写目标生成AI方案。F是全部已观测几何的保留规则；当前不支持任意空间画笔。
4. 阅读方法依据和假设，明确确认后执行。平面/圆柱方法要求实际拟合满足前提；镜像需要具体确认对称平面。
5. 比较输入、候选与补片，查看独立质量报告，由有评审权限的成员采用或驳回；采用后下载模型、补片、归档清单或完整ZIP包，包含当时冻结的模型/报告/方案/参考及校验索引。
6. 项目菜单进入“方案模板”，维护带版本的文字目标与约束；原工作台可保存/应用模板，仍需按当前模型核对边界与执行前提。历史方案、任务和归档保留当时模板快照。
7. 项目所有者或管理员可归档项目，活动任务存在时拒绝归档；封存后内容只读，保留历史下载和成员授权管理，恢复后按原权限继续工作。
8. 本机已启用FISCO BCOS存证：新候选采用归档后自动提交，归档详情查看状态、交易/区块/哈希并核验或下载材料。链暂不可用不阻塞归档，后台先查结果再重试；历史归档不自动补录。
9. 在工作台“版本与资料”对通过质量门禁的候选选择“继续修复其他缺损”，重新分析并选择下一边界；也可从历史输入建立新工作版本，或显式执行最大部件保留、绕序修正、平滑与简化。每次生成独立输入、保留原文件与归档，重新标记和规划；预处理报告展示真实变化与未达目标。

默认`/`为产品首页，完整保留Kin OS原始四段滚动和点云，文字已适配RE:FORM扫描接入、Agent规划、修复评审与资产归档；示例图表不代表实时业务统计。“进入工作区”和“导入模型”在当前首页弹出登录dialog，保留地址、滚动位置与首页实例；按最新要求，各角色显式登录成功统一进入`/?page=workspace`对应工作概览，清除上一账号项目/资产定位。关闭或Escape回到原位置；已登录用户的业务入口和深链接正常使用。首页独立文档在`apps/web/public/kin-os/`，保留原CDN字体、Three.js、点云和图片依赖，需要网络连接；业务技术字体已本地化。

业务页面以`kin-theme.css`和`KinNav.css`统一玻璃导航、卡片、按钮、标签、表单与弹层；导航按首页材质与尺寸统一，外层无整行底色。旧独立Demo、会话存储及菜单入口已删除，`/?demo=1`仅回到首页。正式页面复用的组件和三维能力保留。三组可上传的受控输入在 `tests/fixtures/models/`，OBJ为mm/Z-Up，GLB为m/Y-Up；前端合成测试输入只在测试中引用。

首页导航时钟与“修复 Agent 协作”状态、业务顶栏时钟已按用户要求移除。当前已进一步完成分块续传、PLY有面网格、完整归档ZIP、输入网格诊断、目录同步、归档存证和联合备份恢复；逐项证据见实现状态。本机V1—V11迁移已应用并冻结，后续数据库变更从V12起。运维关系检查已覆盖V11工作版本；原V8容器恢复结论不覆盖当前源码新镜像。

存证使用已有WeBASE-Front REST接口，私钥仅留WeBASE；Java不直连链节点，不增加MQ。合约及复现测试见[Solidity存证合约](contracts/fisco/README.md)，连接配置见[部署说明](deploy/README.md)。模型继续在MinIO，链上只有标识、摘要和链生成的凭据。

项目所有者或管理员可在原成员页维护四种项目角色对源文件、工作版本、候选、报告、参考图片和归档的访问矩阵。Java按当前策略控制内容接口与完整ZIP；权限更新后已加载的模型/图片清除并重新校验。策略有修订冲突提示，已归档项目仍能维护授权；无法撤回客户端此前已经收到的文件字节。

选区和参考资料按工作版本保存，修改后须重新生成草案；执行与归档保留当时快照。默认AGENT_PLAN仅读取人工说明及文件元信息，不读取图片像素；人工尺寸不替代网格实测。可选参考图理解需单独启用经过验证的proxy图像路线，每次明确同意后发送一张受限JPEG缩略图。建议先供人员核对，明确引用为普通项目NOTE后才进入后续文字规划；不测量尺寸或恢复唯一原貌。原图和未引用建议受REFERENCE策略保护，已人工发布的NOTE按普通项目文字资料读取。历史方案未记录快照时明确提示，不补造资料。工作台未保存的选区说明可在同一浏览器会话恢复，并在离开时提示。

单文件上限100MiB，Worker上限50万三角面/100万顶点，不支持时明确拒绝而不静默降精度。静态GLB支持层级TRS/矩阵、多mesh实例、多材质及内嵌PNG/JPEG颜色贴图，保留逐面材质、逐面角UV和基本PBR；有外观信息的工作输入为canonical.glb，候选预览GLB与归档展厅保留材质，OBJ仍为几何导出。最多32个材质/图像、图像总量32MiB、单张8MiB及4096px单边；ZIP只支持一个OBJ及安全相对路径MTL/PNG/JPEG。外链、骨骼动画、复杂纹理通道及任意UV重建仍不支持。补片UV/纹理由局部邻域或确认的对称先验推断，复杂图块或材质条件不满足会拒绝，不代表恢复原始缺损纹理。算法输出是待评审候选；无完整真值时不能计算真实原貌误差，也未执行全局自交/壁厚或可制造性检查。

PLY支持ASCII及binary大小端的三角面/凸共面四边面，不支持纯点云或任意多边形。分析新增重复面、未引用顶点和网格采样统计；结构错误会阻止自动修复，孤点与多部件按实际提示，不声称已测扫描噪声或设备精度。粗边界补片采样按已观测间距调整，不虚构细节。

需要从原厂导出目录接入时，可在采集电脑前台运行[目录同步工具](services/capture/README.md)，显式选择单轮或持续检查。它使用相同的上传会话，等待文件稳定、保留断点，遇归档/撤权/失效身份停止；不自动启动后台服务，也不控制扫描仪。

实际规划通过官方Harness运行时。`HARNESS_PROVIDER=proxy`使用本地OpenAI兼容代理和gpt-6.1-sol；切为deepseek可使用官方Messages路线，修改配置后重启API/Harness。Key仅放 `.env.local`。说明见 [Harness Runner](services/harness/README.md)。

管理员可从原顶栏账号菜单进入“Agent 运行台”，或从工作台高级参数打开。该入口直接嵌入官方Harness Web，查看接入后实际规划的对话和工具轨迹；当前为全局管理员只读诊断，修复确认与执行仍在三维工作台。原生服务监听本机3081，受Java会话保护的同源网关监听8091，浏览器经3000的`/harness-native/`访问。原生日志保存在忽略的`.local/harness-traces/`，旧任务不补造记录。

## 后续范围

真实MetroY Ultra样件、扫描噪声与大规模性能、GPU/生成式大缺损、复杂纹理重建、纯点云曲面重建与任意空间画笔尚未完成。静态多材质输入、受控预处理和顺序多孔修复已完成设计样件验证，不能外推为任意扫描物品都能恢复。当前本机迁移已到V11，后续迁移从V12开始；镜像与生产部署仍需单独构建验证。

## 日用品演示数据

当前演示项目“案上 · 日用物品数字修复”使用原创胡桃木托盘、青釉笔筒、云石镇纸，真实经过分块上传、分析、AI规划、人工确认、CPU修复、独立角色评审、归档与存证。它们是设计生成的受控样件，不是真实扫描；完整设计真值不提供给规划器与修复器。

角色账号为`admin`、`project_manager`、`model_operator`、`quality_reviewer`、`asset_viewer`。演示初始化使用本机私有配置中的密码，不在源码保存密码。输入模型、贴图和设计说明见[样件集合](tests/fixtures/presentation/README.md)，生成源码在`scripts/presentation/`。`seed_workflow.py`通过真实HTTP接口建立完整流程，会调用配置的大模型；`.run/presentation-workflow/report.json`保存进度与核验结果，失败时先查看已有任务再继续。

历史业务数据已冷备后清理，备份在本机私有`.local/backups/`。`reset_workspace.py`只允许在API停止且数据库/存储与已验证冷备一致时清空本项目业务数据，不删除迁移历史，也不修改外部区块链历史；此命令不由应用自动执行。

详细状态见 [实现状态](docs/IMPLEMENTATION_STATUS.md)，接口见 [API 契约](docs/API.md)。完整建设方案仍以工作区 [唯一方案](../docs/方案/物品三维数字修复与资产管理平台建设方案_V1.0.md)为准。

正式业务开发中的模块、分工与验收见 [建设计划](docs/PLAN.md)、[任务台账](docs/TODO.md) 和 [协同接口](docs/CONTRACTS.md)。任务勾选以实际联调证据为准。

## 容器模板

`docker compose -f deploy/compose.yml config --quiet` 可检查配置。模板提供 Web/API/Worker，不重建 MySQL 或 MinIO。

当前V8四服务镜像已真实构建，并在新建internal网络中基于24表/220对象的冷备恢复，完成Web/API/CPU Worker联通、恢复登录、归档ZIP、实际缺面网格上传/分析/产物hash、文件策略、可选图像路线默认关闭门禁与Harness注册；模型推理仍以宿主机真实调用证据为准。报告`.run/recovery-v8-final-v2/report.json`，恢复资源已清理，源库/源桶未覆盖。备份/恢复命令和限制见[部署与恢复说明](deploy/README.md)。

这不等同生产主机部署：容器访问宿主机MySQL仍需另配受限账号；当前开发账号只允许localhost，不自动扩大权限。生产TLS、正式存储凭据、定期/异地备份及告警仍需部署决策。基础镜像按已验证digest固定。

**首次启动与服务设置。** 本机运行 `python3 scripts/configure_local.py` 初始化 MySQL、管理员及独立服务令牌，然后启动 Web、API 和 Worker。管理员从工作概览的「系统配置 → 查看配置」设置云存储、AI 大模型与区块链。三项服务可分期开通。保存后重启 API，启用模型时同时启动或重启 Harness。已有环境变量继续作为默认值。更换存储目标前先迁移原对象。设置文件含服务密钥，应作为私有配置单独备份。服务器原生部署使用 `/opt/reform-aifix/shared/settings`，本机开发使用 `.local/service-settings`。公网填写密钥时使用 HTTPS 或通过 SSH 转发访问。
