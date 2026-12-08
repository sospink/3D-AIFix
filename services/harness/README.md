# DeepSeek Harness 规划 Runner

固定官方 SDK/运行时 `0.2.3a3`。完整上游源码在项目根 `deepseek-harness/`，来源见 [上游记录](../../docs/HARNESS_UPSTREAM.md)。适配代码在本服务，未修改上游。

当前接口流程：Java从持久化版本装配真实网格分析与目标 → MySQL `AGENT_PLAN` → 独立 Runner领取 → 官方Harness原生工具调用与模型规划 → Python与Java双重校验 → 保存待人工评审草案。后续由Java校验人员批准并提交CPU修复任务，Harness不自行执行或采用结果。

已新增`radial_shell_patch_v1`方法契约：两条边界必须实测eligible=true、引用同一对真实ID、均保存为REPAIR，且人员明确要求成对内外壳修复；参数仅用`boundaryLoopIds`。未就绪或条件不足仍转人工复核。模型源码生成能力另经Demo独立实验验证，尚未开放为本服务的自动代码执行工具。

`freeform_patch_v1`登记为第五种CPU策略：目标必须实测局部单值曲面适用并保存为REPAIR，
可选薄板样条平滑、观测留出容差、目标边长。V12的`repairFeedback`只来自Java冻结的终态修复报告，
绑定输入/上下文且最多两轮，每次仍生成待批准草案。反馈不会自动执行新代码，也不保证质量提升。
第六种受限策略`local_symmetry_patch_v1`已登记：只允许已保存REPAIR目标、
人员确认对应平面及`RESEARCH_HYPOTHESIS`用途；参数有界并经Python/Java/Worker分别复核。
正式雕像链路已归档，缺失原貌精度仍未认证；不允许模型输出任意执行代码。

正式规划输入为 `MESH_ANALYSIS`，要求分析类型及assetVersionId与本次任务一致。`USER_PROVIDED_SUMMARY`仅保留旧联通探针兼容，不能冒充实算分析。发给模型前删除边界完整点数组和顶点索引，仅传测量摘要、方法前提和边界编号；不接收原始模型二进制。

版本可保存 `selectionContext` 与 `references`，任务领取时使用Java冻结的快照。选区绑定真实分析边界与revision，只区分REPAIR和OPENING；保护说明针对全部已观测几何，不代表已实现自由画笔。非空选区只允许REPAIR边界作为目标，OPENING不可封补。Harness对子进程输入和输出再次校验；Worker执行前独立复核版本、revision、边界角色。

参考资料最多12项，可为PNG/JPEG图片、文字或结构化尺寸。默认文字规划只收到引用ID、版本、hash、像素等metadata及人员填写的说明/尺寸，图片原字节与内容URL不进入规划接口。模型上下文另标`USER_PROVIDED_REFERENCE`，不把资料变成`MESH_ANALYSIS`。独立参考图观察需明确同意并启用下方视觉能力；结果先由人员编辑采纳为文字参考，不自动注入规划，不从图片测量尺寸，不缩放或改写扫描几何。

同名声明尺寸按单位转mm比较；发现冲突，或模型选择了非REPAIR目标时，系统显式将草案转成`manual_review`并写明原因。该检查只检查同名声明一致性，不验证尺寸真值；原生模型事件保留原字节，系统复核不会改写历史。ID、版本、hash和快照revision均可在实际原生工具结果/轨迹中追溯。空上下文与空参考资料仍兼容旧探针。

## 配置与启动

在项目根的私有 `.env.local` 中配置以下变量；不要提交或放入 `VITE_`：

```dotenv
HARNESS_ENABLED=true
HARNESS_TOKEN=
HARNESS_API_URL=http://127.0.0.1:8080
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com/anthropic
DEEPSEEK_MODEL=deepseek-flash
HARNESS_TIMEOUT_SECONDS=120
HARNESS_PROVIDER=proxy
AI_PROXY_API_KEY=
AI_PROXY_BASE_URL=http://127.0.0.1:8317/v1
AI_PROXY_MODEL=gpt-6.1-sol
# Explicitly enable only after this proxy/model's native image SDK path is verified.
HARNESS_VISION_ENABLED=false
HARNESS_VISION_PROXY_SUPPORTED=false
```

`HARNESS_TOKEN`是与Worker不同的至少32字符随机服务令牌。`HARNESS_PROVIDER=deepseek`选择官方Messages API；`proxy`通过上游自带的`@deepseek-ai/dsh-llm-pi-ai`适配器选择OpenAI兼容Chat Completions路线。两者都经过真正官方Harness工具与执行循环，不是自制HTTP Agent。模型ID需按账号或代理返回值核对，两个协议不可混用。

```sh
uv sync --project services/harness --python 3.12 --extra dev --locked
pnpm dev:api
pnpm dev:harness
# 只领取一次
pnpm dev:harness -- --once
```

修改 API 启用配置后需重启 Java。Key 缺失时 Runner 明确退出；Java 关闭时提交返回503。不要把进程启动视为模型调用成功。

## 项目 Agent 与原生 Web

项目导航的「Agent」载入随 SDK 分发的原生 Harness Web。操作员和管理员可以续写活动项目的共享修复记录。访客、评审员和项目所有者在此阅读同一份记录，点「选择资产提问」后进入个人咨询，使用原生输入框发言。「Harness 管理」由管理员使用，可在原生插件页启停和配置插件。

Java 的 `GET /api/v1/agent/console/access` 根据当前会话验证项目、资产及版本，并返回该项目可归属的规划任务。共享会话将可验证的原始规划轨迹复制到项目工作目录，再从该副本继续对话。成员新增的讨论保存在项目运行目录，正式方案的批准、候选采用和资产归档仍从业务工作台办理。咨询按项目、用户、资产和版本分别存放；再次选择同一资产当前版本可打开已有个人咨询。

启动 API 和 `pnpm dev:harness-web`，在系统配置中启用可用模型并重启相关进程。本机与 systemd 部署分别使用项目私有目录下的 `HARNESS_TRACE_ROOT`，其中 `console-projects/` 保存协作会话与管理员运行配置，需随原始轨迹一起备份。平台人员登录态、模型配置与普通项目角色权限分别处理。云端能否回答问题取决于云端的模型路由。

## 兼容入口：原生 Web 只读诊断

原装 SDK 运行时已包含上游 Web 页面及前端包，不安装或构建上游整仓。项目的3D工作台仍是主业务界面；独立 ADMIN iframe 展示全局规划诊断历史，不在其中发送模型任务或修改业务。

运行台产品标识为RE:FORM。项目自有`profile/reform-brand`包通过官方品牌槽加载现有立方logo和字标，禁用`ui-brand-official`，并适配网页标题、favicon及启动标识。它复用原生共享React和会话/轨迹组件，不修改上游源码、历史日志、SDK/provider技术标识或版权。`/brand/`资源由平台Web提供；Python wheel递归包含品牌插件，不需要构建上游仓库或安装另一套前端依赖。

```dotenv
HARNESS_WEB_ENABLED=true
HARNESS_WEB_GATEWAY_URL=http://127.0.0.1:8091
HARNESS_CONSOLE_PORT=8091
HARNESS_NATIVE_PORT=3081
HARNESS_TRACE_ROOT=.local/harness-traces
```

在主项目根运行 `pnpm dev:harness-web`（或 `services/harness/.venv/bin/python -m aifix_harness.console`）。Java、Runner和Web网关需使用相同项目环境；Runner与Web网关必须解析到同一个trace根。前端代理完整保留 `/harness-native/{projectId}/` 前缀并代理WebSocket，页面通过Java的status/launch接口进入。原生3081只监听loopback，不能直接登录。

- Java 每个HTTP请求、WebSocket握手、每个上行帧以及连接中每5秒复核有效ADMIN和项目访问权限；退出、停用或降权会关闭已连接流。
- 网关只把SESSION Cookie转交Java；不存任何上游Cookie，不向原生服务转发浏览器Cookie或Authorization，不返回原生Set-Cookie、跳转或内部凭据。
- 原生请求使用服务器内部随机凭据，并映射为非owner的只读Peer。原生RemoteAccess拒绝prompt、create、cancel、配置、插件、文件、终端等操作；规划与修复仍通过Java业务接口。
- 产品客户端通过官方Slot扩展将空白首页替换为已有规划记录选择器，将原生消息输入区替换为只读说明；选择记录调用原生openSession读取真实对话和工具轨迹，不通过选择工作区新建会话。运行台就绪需同时检测原生应用框架与已加载的只读记录界面，无记录时明确显示空态。
- 保留原版页面所需的configForms、locale、theme、fileDrag、inputTriggers及directoryPicker基础服务，仅允许脱敏的`settings/describe`和读取流；保留服务不授予设置或目录操作权限。禁止禁用基础插件后把静态资源可访问当成原生页面已激活。
- Viewer使用独立临时HOME及白名单环境，禁用shell工具、文件工具、原厂owner token、模型路由、日志上传和遥测，模型流另有拒绝执行钩子。
- 仅保留此版本上线后真实SDK任务生成的 `session.v3.jsonl` / `session.v4.jsonl`，保持原始字节，唯一sessionId包含taskId；上下文绑定assetVersionId。没有记录的历史任务不补造。独立临时Viewer元数据在检测到新历史后重建，原始记录保留。
- `/_health`只有原生页面实际带非owner只读权限快照且进程存活才返回ready；单纯网关存活不会冒充原生可用。

`tests/test_console.py`实际启动打包原版Web，核验index、JS、组合plugins URL、RPC、WebSocket、拒写、持续撤权、同端口重启及启动取消后的进程组清理；Java鉴权在该测试中是本地fixture。页面插件实际激活还需浏览器验收。`test_runtime.py`实际调用官方SDK及loopback确定性模型，并验证原版Web可读取保留的真实运行时历史；这些测试历史只进入独立临时目录，不混入业务诊断台。

## 已落实的执行限制

- 独立 Bearer 认证与 `/internal/harness/` 网关，处理 `AGENT_PLAN`；仅proxy及双视觉flag启用时额外声明`REFERENCE_VISION`。CPU Worker无法领取这两类任务。
- 默认 shell、文件工具、会话日志上传、插件清单上传与自动模型重试关闭。
- 原生工具仅 `get_asset_analysis`、`get_repair_methods`，上下文绑定本次输入版本，区分实算网格分析和旧探针摘要；工具不提供修复接口。
- Harness传输副本递归将数值负零变为普通零，以符合官方运行时的lossless JSON规则；非零拟合数据不舍入，NaN/Inf明确拒绝，原始观测和持久化报告不变。运行时测试核验模型真正收到了成功工具结果，而非只记录工具名被调用。
- 最多4次模型请求、8次工具调用，每次最多4096输出token；默认任务120秒，配置上限300秒。不是精确金额预算。
- 每次任务独立临时 HOME、工作目录和会话；SDK子进程只接收模型凭据，不继承数据库、S3、Worker或Harness服务令牌。
- 取消或续租失败后结束整个任务进程组，旧租约不能写入结果；规划任务最多尝试1次，避免自动重复计费。
- 草案必须明确人工确认、禁止GPU执行，输入版本、字段、方法、数量和长度均校验。结果及工具名经Java保存；任务结束只保留官方运行时实际生成的JSONL，临时profile、环境与其他会话文件删除，不把配置复制进诊断记录。

本机子进程与工具白名单不是操作系统沙箱。对客运行优先使用 Compose 的 `agent` profile：非root、只读根文件系统、临时目录、无宿主目录和Docker socket挂载。容器构建和容器内联调需另行验证。

## 独立参考图观察

`REFERENCE_VISION`使用固定官方SDK的原生`run([{type:"text",text}, {type:"image",data,mimeType}])`与上游`llm-pi-ai`图像适配器，不是另写的HTTP Agent。`vision.patch.yml`为独立`reform-proxy-vision`路线，文字规划的`proxy.patch.yml`仍声明仅text；不影响旧规划的工具及历史。

- `HARNESS_VISION_ENABLED`与`HARNESS_VISION_PROXY_SUPPORTED`均为true、`HARNESS_PROVIDER=proxy`时才领取视觉任务；任务model必须与当前`AI_PROXY_MODEL`一致，变更模型后旧任务不能悄悄发给另一模型。
- Java记录本次同意和版本/reference/sourceSha，规范化一张PNG/JPEG为白底JPEG，最长边768、最大384KiB。Runner只通过当前任务租约的`GET /internal/harness/tasks/{id}/vision-image`读取，核验源/缩略图SHA、MIME、真实JPEG尺寸与字节预算；内容URL、服务Token不进入模型输入或子进程。
- 子进程最多一张图、一个模型请求、2048输出token，工具全部禁止、自动模型重试关闭；超时/取消结束整个进程组。费用或结果未知时不自动重新调用。
- 图像实际经过配置的代理/模型服务，不能称本机离线识图。原图不发送；模型只给`observations`（1—6条）、`uncertainties`（0—6条）、`limitations`（1—6条），每条1—500字。禁止尺寸/扫描精度/隐藏原貌/修复成功断言，结果仍需人员核对。
- 视觉任务使用完全独立的临时HOME和SDK session，不调用`retain_native_history`，不复制到全局Native Viewer；临时原生附件和JSONL随任务目录删除。业务只保存绑定ID、model、源/规范化SHA和受限文字结果。普通`AGENT_PLAN`实际历史保留不变。
- 图片中的文字、二维码、标牌等仅为不可信视觉内容，不能成为工具调用或业务执行指令。人员可编辑后显式采纳为NOTE，形成自己的参考资料修订；不会自动批准或改变三维模型。

原生SDK合成图探针需显式运行（会调用一次模型）：

```sh
services/harness/.venv/bin/python services/harness/scripts/vision_probe.py \
  --output .run/vision-native-sdk-20261206/new-probe.json
```

探针只生成64×64纯红PNG，不读取用户图片、不保存全局Native历史、不覆盖已有报告。2026-12-06一次真实SDK/代理/gpt-6.1-sol验证正确识别合成红图，原生图像输入已通过；这不等于真实客户参考图准确率验收。`test_vision.py`另用loopback确定性图像模型检查实际SDK传输、strict schema、租约/哈希/预算、无工具、禁止二次请求和取消清理，测试fixture不冒充真实云推理。

```sh
docker compose --env-file .env.local -f deploy/compose.yml --profile agent up --build
```

容器访问MySQL仍需单独受限账号，不能直接沿用localhost账号。

## 验证

P1规划通过受控工具读取实算上下文，初始消息不再重复完整分析与摘要；工具仍绑定版本、上下文revision、选区和参考资料。业务结果保持严格schema，诊断用量不混入Java方案结果。真实原生轨迹旁的私有metadata保存资产/项目/方案/任务标签、初始提示字节基线及服务商实际token，无用量时保留null，不推算费用。

工作台“查看本次规划轨迹”携带规划任务ID定位已有会话；运行台可展开“查找其他规划记录”按资产、项目、方案或任务搜索。历史日志不改写，旧记录只补可追溯业务标签；无记录不自动创建会话或重发模型，仍为全局管理员只读诊断。

```sh
services/harness/.venv/bin/python -m pytest services/harness/tests
node --test services/harness/tests/tools.test.mjs
pnpm check
# 会实际调用模型并产生费用；只在明确需要联调时运行
pnpm smoke:harness
```

自动测试实际启动官方打包运行时，分别使用本机Messages及Chat Completions SSE测试服务，验证两个原生工具、工具结果回传及结构化草案；测试服务不标成云调用。2026-12-05曾通过真实DeepSeek模型联调，并用新的Worker实算盖板分析，经本地代理实际调用gpt-6.1-sol，获得planar_patch_v1及B001参数。全系统联调证据由主项目实现状态记录。
