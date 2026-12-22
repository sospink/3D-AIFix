# 正式业务协同接口

## 预置模式及来源隔离

V19 只在 `task_runs` 保存当前尝试的最近修复进度。租约、结果和归档沿用既有协议。总孔数来自已批准的 `parameters.boundaryLoopIds`，不计保留开口；逐孔通过局部检查后计数，重新认领清空旧进度。进度请求不续租、不发布文件，丢失进度不影响计算。原生子进程仅写临时目录中的阶段和计数，由 Worker 父进程上报。

三维演出只对绑定 `presetStage=JOINED` 的对应原件、试拼件、候选开放。前半段从试拼网格的局部差异提取前臂，以预置断面坐标系演示对位。后半段必须等本次候选可读，按输入顶点和面序、补片总数、逐孔面数与边界索引核对补片，不能拿预览件代替正式结果。播放、暂停、跳过和拖动仅改变画面；实际取消从执行栏发起。回放不改变评审、存证、候选或其他版本。

比赛模式由服务端 `AIFIX_PRESET_MODE=true` 明确启用。配准要求当前可编辑的工作版本和源文件匹配登记的 Mesh 1221 主体、文件可读；不能按文件名或项目名称套用。单件上传由 Java 在任务中设置 `builtinReference:true`，不引用其他项目的文件。旧客户端显式指定分件时仍校验同项目来源，两种模式互斥。`analysis.presetAssembly` 固化 `torsoSha256`、`fragmentSha256` 和 `assemblySha256`。工作件以客户实扫前臂预先试拼，尚有七个待复核孔，不是已采用的产物。候选仍须确认与 Worker 实算。保留手工 `OPENING`，不符合准入条件时不自动补洞。修复前后展示用本次缺臂原件与候选；区域定位、质量报告和补片叠加按试拼网格计算。

规划与参考图任务使用 `presetMode` 标记和 `reform-preset-v1` 模型名。模式不符时禁止转交在线模型。Harness Web 将预置会话按项目、用户与资产作用域隔离，保留 Java 授权。展示阶段 `preset` 在入队时冻结（迁移 V18），调度按模式隔离，不将原来的供应商回执混用为本地结果。预置材质、旋转和布景不修改已冻结的归档与证据。

## 展示版本（V14–V17）

展示生成按需提交，平台不限每日次数。兼容接口 `GET /api/v1/showcase-versions/{version}/stages/quota` 返回北京时间当日的平台与个人用量，`limit` 为 `null`。创建任务支持幂等，使用原回执续传时沿用原任务。

展示版本属于单一归档、项目和采用版本。每个制作人可继续自己的草稿。`EDITOR`、`OWNER` 及拥有相应管理权限的账号可制作和直接发布。从修复工作台、归档详情或文件链接进入时，Java 均检查当前身份、项目状态与文件策略。草稿修订号保护编辑，同一归档的发布指针修订号保护发布与恢复。外观、动作和布景的派生版本不改写冻结的修复资产或链上记录。

阶段类型为 `REFERENCE`、`TEXTURE`、`MOTION`、`SCENE`。Java 先记录意图再提交。已有供应商任务号的异步阶段可续查并转存。Worker 只能用内部授权与当前租约领取合并输入和回传 GLB；平台核对输入、FBX 和输出文件。未知接单结果进入 `UNKNOWN`，带回执的失败阶段由响应的 `resumable` 指示能否续办。取得结果后再次检查当前授权和草稿修订。前端只解释受控场景数据。

## 完好部件参照

操作员批准 `local_symmetry_patch_v1` 研究方案时，可在当前工作版本的原表面点选参照点。批准参数 `donorRegion` 记录 `centerMm`（Y 向上、毫米三维坐标）、`radiusMm`（0.01 至 1000）和 `source=user_confirmed`。版本、目标边界和人工确认平面沿用同一份批准记录。

Worker 在切出的对应侧表面检测球形选区是否与三角面相交，只有命中一个连通部件才会取用该部件。空选区、跨多个部件或位于缺损侧的选区均会终止任务。`quality.fit.donorProvenance` 记录命中面数、取用面数、选点至表面的距离及反射后参照几何的 SHA-256。复核者可在工作台对比页查看参照来源。没有 `donorRegion` 的历史方案仍按既有局部对应策略执行。

## 修复选区与文件接入

`multi_boundary_patch_v1` 要求 `analysis.multiBoundaryPatch.eligible=true` 且 `supportedStrategies` 包含该方法。Worker 检查清理重复索引退化面后的拓扑和绕序，识别 1–8 个简单边界环，每环 3–512 个顶点。单环输入至少需要 500,001 面才启用这条路径。适用输入为纯几何或不带贴图、仅使用一个材质的网格。补片计算使用 PMP 原生工具和 SciPy。

操作员须为每条实测边界保存 `REPAIR`（补洞）或 `OPENING`（保留开口），且至少选择一个待修复边界。若 B001 需要修复、B002 需要保留，批准参数为 `{"boundaryLoopIds":["B001"],"removeDegenerateFaces":true}`。参数须恰好包含已保存的全部 `REPAIR` ID。Java 校验版本、范围和人员确认后提交任务，候选包含 `candidate`、`patch`、`preview`、`report` 四份产物。

`quality.multiBoundaryPatch` 记录 `closedBoundaryLoopIds`、`preservedOpeningIds`、`preservedOpeningVertexIndices`、`removedDegenerateFaceCount`、`perLoop`、`allVerticesPreserved`、`retainedFacesPreserved`、`checksPassed`。删除退化面时 `observedFacesPreserved=false`。Worker 对候选及重新读入的完整导出检查保护开口的边。Java 核对批准范围、保护开口 ID、剩余边数、面数与输入顶点位移。全部修复时须闭合，保留开口时剩余边数须与保护环一致。两种情况均须绕序一致、零非流形边、零退化面，且局部交叉检查通过。原貌误差需独立参照。

源 GLB、STL 单文件上限为 256 MiB，OBJ、PLY、ZIP 为 200 MiB。内部 `canonical`、`candidate`、`patch` 单文件上限为 512 MiB，`preview` 为 256 MiB，`report` 为 8 MiB。上限值均包含在内，超限返回 HTTP 413。归档包默认最多 512 MiB、128 项。超过 100 万面的模型独立生成目标 20 万面的浏览预览。再次处理使用完整模型，归档分别保存全量结果和预览的摘要。

## 整网格拓扑清理（1.7）

`topology_cleanup_v1` 使用参数 `{"removeDegenerateFaces":true}`。仅在分析确认重复角零面积面可移除且余下网格满足闭合与绕序检查时提供。质量报告记录移除面数、顶点位移、保留面的顺序与导出 GLB 复核。候选包括模型、预览和报告。静态 GLB 与二进制 STL 当前最多接收 500 万个源三角面，其他源格式为 50 万面。内部已验证模型可包含最多 506 万面，供继续修复。

## 局部对应部件研究策略（2026-12-07，无新增迁移）

沿用现有规划、批准、执行、评审和归档接口，新增受限策略`local_symmetry_patch_v1`。
参数为`{boundaryLoopId,symmetryPlane:{normal:[x,y,z],offsetMm,source:"user_confirmed"},reconstructionMode:"RESEARCH_HYPOTHESIS",localSymmetry?:{seamGapMm,transitionMm,collarTension}}`。
后三项默认0.5mm、6mm、1，允许范围分别0.05–2mm、0.5–20mm、0–1。
须有已保存REPAIR目标和明确人工对应先验；Harness、Java批准及Worker分别检查，
不得把任意开口、未确认平面或精度恢复用途转为可执行任务。
分析仅按依赖、规模及无贴图单一实际使用材质等条件提供conditional策略，
不能当作自动识别到真实对称。原观测顶点/面与其材质/UV保持。

质量报告明确研究用途、真实原貌误差NOT_EVALUATED；局部交叉及导出复查须完整PASS，
Java采用门禁独立检查模式与两组检查，采用仅表示研究候选获准归档。
GLB索引导出按原顶点ID和float32 UV去重，保留逐面关联和UV接缝，
不提高50万面/100万顶点限制、不静默简化。当前实现版本reform-cpu-geometry-1.6.1。

登录接口不变；Web显式认证成功清除旧项目/资产/管理面板路由并进入`/?page=workspace`。
ADMIN显示平台控制台，REVIEWER显示评审概览，OWNER/EDITOR/VIEWER显示对应资产概览。
登录取消保留原页，已认证深链接不强制跳转。

## 局部自由曲面与质量反馈（V12，2026-12-07）

`POST /assets/{id}/working-versions` 的 PREPROCESS 参数增加：
`denoiseIterations`整数0–5、`maxDisplacementMm`0.001–2（默认0.2）、
`featureAngleDegrees`10–80（默认35）、`rotationDegrees:[X,Y,Z]`各-180–180。
保边双边法向平滑固定边界、UV/材质接缝和锐边，位移预算仅针对该操作累计；
旧普通平滑与简化独立计量。旋转绕规范化原点按X→Y→Z执行，不自动推断轴，
总位移包含旋转。参数/矩阵/实际位移进入新工作版本报告，原始文件不修改。

`freeform_patch_v1`沿用原规划/批准接口，参数为
`{boundaryLoopId,freeform?:{smoothing,maxDeviationMm,targetEdgeMm}}`。
默认0.001/0.2/2；允许范围0–0.1/0.01–2mm/0.2–10mm。
目标必须实算eligible且已保存为REPAIR；不能替换为其他开口。
仅支持可单值展开的局部曲面，四圈观测邻域、最多512拟合点、四折空间交错留出，
薄板样条拟合与保边约束三角化。拒绝折叠、投影重叠、多值、观测不足、病态与预算超限；
默认预检通过不保证改参数后执行通过。边界6–512点、局部直径0.1–100mm、
源网格≤20万面，新增点≤3万/面≤6万。依赖复用radial可选组，不引入GPU网络。
报告中的留出误差仅针对已观测样本，不是缺失表面的真实误差。

候选新增`localPatchQuality`及`exportRoundtrip.localPatchQuality`：
接缝与补片内部二面角分布；涉及新增面的非共享顶点三角面对局部交叉检测；
最多15万候选面对，超限INCOMPLETE。大模型先按新增补片包围盒保守筛选全部可能相交的源面，
记录完整/选中源面数；缩减后的质量范围仍超过20万面时NOT_EVALUATED。
不检测原面与原面，不检测共享任何顶点的面对。检出交叉拒绝发布；
自由曲面还要求该局部范围完整检查，其他旧策略允许明确未评估。
最多256个补片面心、每点有限邻面采样间距单独报告，不是最小壁厚或全局距离下界。
所有策略继续执行原几何/拓扑与GLB导出重新读取门禁；隐藏真值和全局制造性仍未评估。

`POST /assets/{id}/repair-feedback`严格接收`{requestId:UUID,parentTaskId:UUID,goal}`，
goal非空≤2000字，201返回原PlanRequested结构。
当前编辑角色、ACTIVE项目、CANDIDATE及REPORT访问授权；父任务必须属于本资产当前输入，
为COMPLETED或FAILED的REPAIR_MODEL，且上下文修订仍匹配。
完成任务必须存在真实质量报告；失败任务使用持久化错误码与本版本分析，不伪造失败数值。
Java冻结来源任务/结果/参数/模板与轮次，创建新的AGENT_PLAN草案；
同资产/请求/操作者/内容重放返回同一ID，冲突409。一个父任务只能产生一个反馈分支，
每条反馈链最多两轮；取消、未知、旧版本、改过上下文不自动再试。
新草案仍需原批准接口执行，不能回写或替换历史任务。计划详情增加
`feedbackParentTaskId,feedbackRound`，普通历史方案为null。
反馈可保留原参数、生成相同几何，不保证每轮质量提升。

## 工作输入与资产目录（V11）

`GET /assets?projectId=…&source=ALL|SCAN|LOCAL_IMPORT&stage=ALL|boundary_pending|plan_pending|review_pending|rejected|archived|running&q=…&page=1&size=20`。过滤先于分页，权限仍按项目复核。每项新增`summary`，包含`stage,dimensionsMm,analysisVersionId,previewVersionId,previewVersionKind,previewFile,latestPlan`；无有效分析/文件时为null或空数组。`previewFile`沿用受鉴权的ModelFile字段，文件字节仍受当前下载策略校验。最新方案摘要为`{id,status,strategy}`。列表最多三次资产目录SQL（计数、分页、批量文件），不逐资产读取详情。

上传会话及multipart新增可选`sourceType=SCAN|LOCAL_IMPORT`，缺省LOCAL_IMPORT。该值是上传者来源声明，公开列表显示“真实扫描/本地导入”，不代表设备接入或精度认证。目录同步声明SCAN。

`POST /assets/{assetId}/working-versions`：

```json
{
  "sourceVersionId": "实际版本ID",
  "expectedCurrentVersionId": "当前输入ID",
  "operation": "PREPROCESS",
  "requestId": "客户端UUID",
  "preprocessing": {
    "keepLargestComponent": false,
    "repairWinding": true,
    "smoothingIterations": 0,
    "smoothingLambda": 0.3,
    "targetFaces": 1000
  }
}
```

`operation`为CONTINUE_REPAIR、RESTORE_INPUT或PREPROCESS。继续修复只接受同资产、READY/ADOPTED且独立质量门禁通过的候选；恢复接受READY来源/已分析工作版本；预处理接受通过门禁的来源/工作/候选。只有PREPROCESS接受参数，至少一项操作；平滑次数0–5、强度0–0.5、可选目标面数4–500000。未知字段、非法类型和范围400；EDITOR/OWNER/ADMIN及文件策略、活动项目校验，VIEWER/REVIEWER403；跨资产404；当前输入不符、活动任务、不可用版本、相同requestId不同内容或操作者409。

成功201 `{id,taskId,status:"ANALYZING"}`。同操作者同完整请求幂等返回原ID，不新建任务；当前任务状态以`GET /jobs/{taskId}`为准。原文件不可改写，新建CANONICAL暂存输入并排队ANALYZE_MODEL，成功发布独立分析版本，保留来源链和坐标；失败保留历史可恢复输入，不伪称规范化已完成。新输入使旧待确认草案失效，必须重新选择边界和规划。

`analysis.preprocessing`记录显式参数、操作、前后拓扑/采样、删除/合并/翻面计数、保留顶点最大/RMS位移、简化实际面数与targetReached。边界、UV缝和材质边界限制简化；达不到目标明确报告，不强行破坏拓扑。报告不证明去噪成功或扫描精度提升。

Agent规划仍返回原严格业务结果；新增assetName/projectName/planId仅供命名与诊断。真实轨迹旁的私有metadata保存业务标签、初始提示/上下文字节和服务商报告的token；无用量时为null，不编造费用或降本比例。管理员入口`?page=harness&task=规划任务UUID`定位已存在原生会话，无记录不自动发模型；历史JSONL不改写。

## 角色导航与页面入口（2026-12-07）

菜单按ADMIN及当前项目OWNER/EDITOR/REVIEWER/VIEWER生成，不改变Java接口授权。管理员平台概览/监控/配置使用原`workspace&panel=…`；项目业务链接固定project，工作台绑定asset，评审入口使用原`view=compare`。人员入口`users&project=…`预选项目，旧members仍兼容。ADMIN平台页面不再自动借用列表第一个项目，必须显式选定项目才启用项目业务入口。

项目下拉仅项目搜索切换，头像菜单仅个人操作。主菜单、子菜单与命令搜索共用`domain/roleNavigation.ts`；只读角色不提供导入/规划模板等编辑入口，未选项目或模型时对应菜单禁用并说明原因。角色或项目切换重新计算目录，原服务端逐资源/类别权限不变。

### 管理员概览监控（2026-12-07）

`GET /api/v1/system/admin/overview?days=7|30`：当前ADMIN独立授权，未登录/停用401、成员403、其他周期400；无项目依赖。返回`days,timezone,generatedAt,firstSampleAt,lastSampleAt,scope:"API_HOST",metrics,status,model,settings,series,recentSeries,nodes,attention`。

`series`按Asia/Shanghai补齐7/30个日期；Point为`date,cpuPercent,memoryPercent,storageBytes,fileCount,apiRequests,apiErrors,samples`。无采集日期除samples=0外均为null，CPU/内存日均、容量/文件数日峰值、请求/5xx日累计。`recentSeries`为最近24小时内最多60个真实分钟样本，升序、samples=1，date格式`yyyy-MM-dd HH:mm`；不补造停机期间或接入前记录。前端日历史不足两天时使用该分钟序列，保留7/30日明细表。

`memoryPercent`保留原来的宿主机`(total-free)/total`历史口径，前端标为“物理内存占用（含缓存）”，不能解释成内存压力或项目占用。额外返回`jvmMemory:{scope:"API_JVM",heapUsedBytes,heapCommittedBytes,heapMaxBytes,nonHeapUsedBytes}`，由当前API进程的MemoryMXBean实时读取；未指定堆上限时heapMaxBytes为null。这是当前JVM分配数据，不是全部进程RSS、不含Worker/Harness、未做历史入库，不重写旧采样。旧响应缺少该字段时前端显示“未采集”。

执行节点按30秒内心跳统计，明细最多100项、总数独立COUNT；启用模型路由仅指当前默认规划路由具备配置，不表示实际推理验收。服务/API密钥只返回是否配置。存储统计来自已发布文件登记，不表示物理磁盘或桶剩余容量。关注事项含连接异常及最近24小时至多20条账号变更，审计事件不等于安全事故。配置详情当前只读，修改仍通过服务端启动配置；不提供浏览器写密钥能力。

V10 `platform_monitor_samples`保存实际观测，每60秒采样、保留45天；公开API计数排除内部执行器接口及管理员概览自身，不记录URL/请求正文/用户凭据。此接口无模型调用、修复或链交易副作用。

### 密码规则（2026-12-07用户确认）

新密码至少6位，支持纯数字，不要求大小写或特殊字符；仍保留BCrypt的UTF-8最多72字节限制。统一适用于管理员首次初始化、创建账号、管理员重置密码及个人改密。前后端同规则，现有账号和密码不被重设，登录仍按已有哈希验证。改密/重置后的会话失效机制保持不变。

## 统一人员与权限（2026-12-07）

- `GET /personnel?q=&projectId=&role=&enabled=&page=1&size=20`：管理员可全局查询，其他成员必须指定可访问项目；搜索、项目/角色/状态及分页均在服务端完成。角色为ADMIN/OWNER/EDITOR/REVIEWER/VIEWER。返回`items,total,page,size`，人员为`username,displayName,role,enabled,assignments`；授权包含`projectId,projectName,role`。非管理员只返回所选项目授权，平台role为null，不暴露其他项目。
- `POST /personnel`：仅ADMIN，提交`username,displayName,password,role:ADMIN|MEMBER,enabled,assignments:[{projectId,role}]`；创建账号与授权在同一事务完成，返回原用户公开投影及201。最多100个不同项目，不能指定OWNER；密码沿用原校验。错误或重复不留下部分账号/授权。
- `PUT /personnel/{username}/projects`：`{projectId?,base:[{projectId,role}],assignments:[{projectId,role}]}`。ADMIN可管理全量授权；非管理员必须指定自己拥有的projectId，两个列表均不得越界。base必须与当前范围的授权一致，否则409；OWNER只能原样保留，不允许转移所有权。空目标列表代表移除范围内成员关系，不改变账号或其他项目。
- 更新按项目ID排序加锁，再锁目标账号；旧成员增删接口也锁相同目标账号，避免全量与单项修改相互覆盖。已归档项目仍允许IAM维护；停用账号可移除授权，但不能新增或修改为其他项目角色。
- 原用户资料/启停/重置密码/删除、项目成员和文件策略接口保留，委托同一既有业务实现。前端菜单统一“人员与权限”，旧`page=members`兼容进入同一组件并预选项目；不再维护第二套成员页面。

## 项目工作概览（2026-12-07）

`GET /api/v1/projects/{id}/overview?days=7|30`，默认7天；其他周期400，未登录/无当前项目权限拒绝。只读，不调用模型或链服务，不新增迁移。

- 返回`projectId、role、viewMode、days、timezone、today、generatedAt、metrics、trend、stages、assets、activity`；`timezone`固定业务时区`Asia/Shanghai`。
- `metrics`包含`assetTotal、pendingPlanTotal、pendingReviewTotal、archivedAssetTotal、archiveTotal、evidenceConfirmedTotal、processedTaskTotal`。处理任务数是期间已完成计算任务数，不能称为修复准确率。归档记录数与已归档资产数分别计数。
- `trend`完整零填充7/30日`date、imported、archived`；`stages`统计全项目非删除资产，各阶段数量合计等于`assetTotal`。
- `assets`最多12项，按评审/确认/执行/最近处理排序，包含当前输入、候选、采用版本及方案标识；不拿旧输入的候选替代当前输入。`activity`最多8项；禁止归档读取时不返回归档标识和交易哈希。
- 当前项目REVIEWER且非全局ADMIN返回`REVIEW`；其余返回`OPERATIONS`。访客可以读取已授权概览，修改/导入继续由各Java写接口独立校验。
- 前端模型仍经授权文件接口加载，缩略图详情请求上限5项；15秒可见刷新、不重叠，过期请求取消。401/403/404清除作用域数据。Agent完成时间来自对应任务`COMPLETED.updatedAt`及候选评审决定，不用当前时间或其他输入/后续方案的时间补齐。

冻结日期：2026-12-05。product/backend/ai 共同实现，主 Agent 维护。变更先通知其他调用方并修改本文；不得依靠前端 mock 掩盖不一致。整仓任务状态见 [TODO](../../product/docs/TODO.md)。

## 通用约定

- Web根路径 `/api/v1`；会话Cookie认证；写请求先获取 `/auth/csrf` 并发送返回的headerName/token。登录为表单请求，不是JSON。
- 成功JSON统一 `{data: ...}`；204无响应体；失败 `{error:{code,message}}`，401未认证、403无权/CSRF失败、404不存在或不在授权范围、409版本/状态冲突、400输入错误、413过大、503服务未启用。
- 列表分页统一 `{items:[],total,page,size}`，page从1开始，size由服务端限制。既有`GET /projects`保持授权数组兼容。
- 新业务JSON使用camelCase；既有`GET /jobs/{id}`可保留snake_case兼容，但前端使用新增camelCase。
- 所有ID由服务端产生；文件contentUrl是受会话鉴权的同源URL，不是永久S3密钥或任意外链。

## 归档区块链存证（V9）

仅功能开启后的新ADOPT归档同事务创建存证任务，不追补旧归档。状态`NOT_REQUESTED|PENDING|PROCESSING|CONFIRMED|FAILED`；关闭时不创建任务并暂停已有队列。原归档接口不等待外部链，目标链/合约/账户随记录冻结。

| 方法与路径 | 权限与行为 |
|---|---|
| GET `/archives/{id}/evidence` | 项目及ARCHIVE读取；返回archiveId/status/enabled/canRetry与已有摘要、chainId/groupId/contractAddress/recorder/transactionHash/blockNumber/recordedAt/attempts/nextAttemptAt/errorCode/errorMessage/verifiedAt |
| GET `/archives/{id}/evidence/payload` | ARCHIVE及快照所含全部文件类别，返回原始UTF-8 evidence.json附件，no-store |
| POST `/archives/{id}/evidence/verify` | CSRF、ARCHIVE、严格空JSON；只读查链并核对冻结材料/文件，当前文件策略强制，返回chainStatus/filesStatus/checkedFiles/checkedAt/message |
| POST `/archives/{id}/evidence/retry` | CSRF、ARCHIVE、ADMIN/OWNER/REVIEWER、严格空JSON；仅既有FAILED重排队，封存项目可维护；历史/进行中/已确认409，EDITOR/VIEWER403 |

`chainStatus=MATCH|NOT_FOUND|MISMATCH|UNAVAILABLE`；`filesStatus=MATCH|MISMATCH|UNAVAILABLE|FORBIDDEN`。服务不可用不判为篡改，无权文件不读取。客户端不能指定摘要、合约或链配置。`GET /archives`新增`evidenceStatus`，单次SQL关联。

payload包含schemaVersion/kind/hashAlgorithm/archiveId/projectId/assetId/candidateVersionId/decisionId/archivedBy/archivedAt/manifest，原始序列化字节冻结。SHA-256不包含可变任务状态/回执。archiveKey=`SHA256(UTF8("reform:archive:v1:"+archiveId))`；assetKey前缀为`reform:asset:v1:`。sourceHash取SOURCE唯一source文件，resultHash取采用候选唯一candidate文件。SHA为64位小写hex，ABI参数加0x。

合约见`backend/contracts/fisco/README.md`。WeBASE `POST /trans/handle`使用固定ABI及服务器签名账户；实际bytes32返回兼容base64://及hex，FISCO2.9时间按毫秒解析。回执status=0、事件账户/摘要/目标合约及getEvidence一致才确认；无事件幂等交易恢复首次区块回执。租约120秒，文件检查/网络步骤/回执分页续租，丢失租约不提交。最多5次尝试，间隔10秒/30秒/2分钟/10分钟，人工重试保留原材料和目标。

ZIP新增`evidence.json`，确认后附`blockchain-receipt.json`；原manifest不变，bundle-index的supportingFiles记录路径/大小/hash。export-info计入附件，原files索引仍列模型与参考文件。存证不代表修复质量或完整真值。

## 认证、账户与用户

| 方法与路径 | 输入 | 输出 / 行为 |
|---|---|---|
| GET /auth/csrf | 无 | headerName、token |
| POST /auth/login | 表单username、password，含CSRF | 登录成功建立会话；失败统一反馈，不泄露用户是否存在 |
| GET /auth/session | 无 | authenticated、username、displayName、role（ADMIN/MEMBER） |
| POST /auth/logout | CSRF | 204，失效会话 |
| POST /auth/password | currentPassword、newPassword | 校验原密码；更新并撤销旧授权 |
| GET /users | q、page、size、enabled、role | 分页items，每项username/displayName/role/enabled/createdAt |
| POST /users | username、displayName、password、role | ADMIN；创建并返回非敏感用户资料 |
| PATCH /users/{username} | displayName、role、enabled | ADMIN；允许的字段更新，保护最后管理员 |
| DELETE /users/{username} | 无 | ADMIN；处理关联与自锁约束 |
| POST /users/{username}/reset-password | password | ADMIN；新密码校验、撤销旧会话 |

密码规则和失败限制由后端返回可读错误，前端同步校验但不代替服务端。用户响应绝不含密码或哈希。用户停用、角色变更、删除、改密/重置后旧权限必须失效。非ADMIN不能调用用户管理。

## 项目与成员

| 方法与路径 | 输入 / 输出 |
|---|---|
| GET /projects | 授权项目数组；id、name、description、ownerUsername、createdAt、currentRole |
| POST /projects | name、description；创建者OWNER |
| PATCH /projects/{id} | name、description；OWNER/ADMIN |
| DELETE /projects/{id} | OWNER/ADMIN；有资产/活动记录的项目拒绝或按明确软删除规则处理，不能级联误删原始数据 |
| GET /projects/{id}/members | 授权成员列表与role |
| PUT /projects/{id}/members/{username} | role=EDITOR/REVIEWER/VIEWER；项目OWNER/ADMIN |
| DELETE /projects/{id}/members/{username} | OWNER/ADMIN；最后所有者保护 |

项目currentRole=OWNER/EDITOR/REVIEWER/VIEWER。EDITOR可上传/分析/规划/执行；REVIEWER可评审采用/驳回；VIEWER只读；OWNER/ADMIN兼有操作和评审。服务端逐资源鉴权。

## 资产与文件

| 方法与路径 | 输入 / 输出 |
|---|---|
| GET /assets | projectId、q、page、size、source、stage；完整项目集合筛选及分页摘要 |
| POST /assets | multipart：projectId、name、units=mm/cm/m、upAxis=Y/Z、file；创建SOURCE资产版本并排队ANALYZE_MODEL |
| GET /assets/{id} | id、projectId、name、status、units、upAxis、currentVersionId、versions、plans、tasks、decisions |
| GET /files/{id}/content | 同源授权文件内容；可用于Blob预览或下载；不接收客户端提供对象key/URL |
| POST /assets/{id}/analyze | 对当前源/输入版本重新分析；返回job的id/status |

版本字段：`id,kind(SOURCE/CANONICAL/CANDIDATE),sourceVersionId,status,files,analysis,quality`。文件字段：`id,role,name,format,byteSize,sha256,contentUrl`。原始SOURCE字节保持不变，canonical/preview/candidate/patch/report为独立文件。

支持单文件OBJ/STL/GLB几何。外部OBJ材质、ZIP或GLB外链不应悄悄加载；明确拒绝不支持组合或提示几何限制。单位/up轴必须显式记录。上传失败不产生可用资产假象；重复提交和重试须明确处理。

受控贴图GLB：静态单mesh实例、单OPAQUE PBR材质、一张bufferView内嵌PNG/JPEG颜色贴图、float TEXCOORD_0；最大8MiB/4096px单边/16777216像素。不支持节点变换、多材质、外部或dataURI纹理、复杂PBR纹理通道与texture transform。canonical角色允许OBJ或GLB；带贴图时使用canonical.glb，并在执行payload记录m/Y-Up。PREVIEW GLB保留候选贴图，candidate OBJ仍为几何导出，两者同属候选版本权限，不能以预览绕过文件访问策略。几何焊缝后保留逐面角UV，补片UV按连续局部图块或已确认对称先验推断；quality.appearance标记INFERRED_NOT_CAPTURED及纹理hash，不宣称找回原纹理。

## 分析、方案与执行

| 方法与路径 | 输入 / 输出 |
|---|---|
| POST /assets/{id}/plans | `{goal}`；使用当前真实analysis生成AGENT_PLAN；返回计划记录id/status，客户端GET计划轮询 |
| GET /plans/{id} | 草案状态、goal、assetVersionId、结构化draft、关联task/run与错误 |
| POST /plans/{id}/approve | `{assumptionsConfirmed:true,parameters?:object}`；批准并提交REPAIR_MODEL，返回修复job的id/status |
| GET /jobs | 授权任务分页/筛选，供任务中心 |
| GET /jobs/{id} | 状态、type、输入/关联信息、阶段、result/errorCode；按项目权限 |
| POST /jobs/{id}/cancel | 权限与任务归属检查；QUEUED直接取消，RUNNING进入CANCEL_REQUESTED并使回传失效 |

批准即确认本次执行。相同参数重复批准返回原job；不同参数、旧输入/分析、已变更目标或manual_review计划必须拒绝。原局部方法在多边界缺损中通过`parameters.boundaryLoopId`明确选择；镜像需要确认对称面参数。新增环向成对范围见下文，仅该策略使用`boundaryLoopIds`，不允许任意代码或工具名。

生产规划payload：

```text
projectId, assetVersionId, goal,
analysis: <Java保存的真实网格分析>,
evidenceSource: MESH_ANALYSIS
```

保留既有`POST /agent/plans`和USER_PROVIDED_SUMMARY联通探针作为兼容路径，但生产工作台不得把用户摘要当实算分析。

方案结构包括assetVersionId、strategy、assumptions、requiresHumanConfirmation=true、usesGPU=false、candidateCount、rationale；strategy仅登记方法或manual_review。生产版本和分析上下文必须由Java装配、由Harness读取，不能由浏览器伪造质量事实。

## Worker协议

所有内部Worker请求使用WORKER_TOKEN。Harness使用独立HARNESS_TOKEN与`/internal/harness/`。任务能力严格分开；不能跨类型领取/回传。

```text
ANALYZE_MODEL payload:
  assetVersionId, inputFormat, units, upAxis

REPAIR_MODEL payload:
  assetVersionId, inputFormat, units, upAxis,
  planId, strategy, parameters, assumptionsConfirmed:true
```

| 方法与路径 | 行为 |
|---|---|
| POST /internal/worker/tasks/claim | workerId、capabilities；返回id/type/payload/leaseToken/leaseSeconds/attempt，空队列204 |
| GET /internal/worker/tasks/{id}/input | Header `X-Task-Lease`；验证当前租约与任务类型后返回绑定输入字节 |
| POST /internal/worker/tasks/{id}/artifacts | multipart：leaseToken、role、file；role为canonical/preview/candidate/patch/report；返回fileId |
| POST /internal/worker/tasks/{id}/heartbeat | leaseToken；续租；取消/过期409 |
| POST /internal/worker/tasks/{id}/complete | leaseToken、result；校验当前尝试、输入版本和产物归属后发布 |
| POST /internal/worker/tasks/{id}/fail | leaseToken、errorCode；保存失败，禁止原始provider错误或凭据 |

分析complete：

```text
result = {
  kind: MESH_ANALYSIS, assetVersionId,
  artifacts: {canonical?, preview, report},
  analysis: <真实分析对象>
}
```

修复complete：

```text
result = {
  kind: MESH_REPAIR, assetVersionId,
  artifacts: {preview, candidate, patch, report},
  quality: <独立质量检查对象>
}
```

artifacts中的值均为本次有效任务通过上传网关获得的fileId。不同任务/尝试/资产的fileId不能发布。修复结果要保留原始区，canonical/preview的单位与变换可追溯；产物上传不等于候选已发布。

分析对象至少包含面/顶点、尺寸、单位、边界/连通/退化/非流形和方法前提。质量对象至少区分计算项、未检查项、原始区变化、方法/版本和无真值限制。精确字段由AI与后端对齐后追加，前端不能猜造指标。

### 已冻结的几何字段

```text
analysis = {
  kind: MESH_ANALYSIS, schemaVersion: 1, assetVersionId,
  units: mm, upAxis: Y,
  bounds: {min:[3],max:[3],center:[3],dimensions:[3]},
  vertexCount, faceCount, boundaryEdgeCount, nonManifoldEdgeCount,
  degenerateFaceCount, connectedComponents, watertight, consistentWinding,
  boundaryLoops: [{
    id:B001, vertexIndices:[...], points:[[x,y,z],...], center:[3],
    perimeterMm, edgeCount, planarityResidualMm
  }],
  repairable, warnings:[string], supportedStrategies:[methodId],
  conditionalStrategies:[methodId], hasGroundTruth:false,
  source:{
    format,sha256,units,upAxis,scaleToMm,exactDuplicateVerticesMerged,
    geometryOnly:true,texturesPreserved:false
  },
  algorithmVersion: reform-cpu-geometry-1.1
}

quality = {
  kind:MESH_QUALITY,schemaVersion:1,assetVersionId,algorithmVersion,strategy,
  before:<topology>,after:<topology>,
  observedVerticesMaxDeltaMm,observedFacesPreserved,patchFaceCount,fit,
  hasGroundTruth:false,shapeAccuracy:NOT_EVALUATED,
  requiresHumanReview:true,usesGPU:false,usesGroundTruth:false,checksPassed,
  checks:[{id,status:PASS|FAIL|NOT_EVALUATED,value?,message}],elapsedSeconds
}
```

`topology`仅包含vertexCount、faceCount、boundaryEdgeCount、nonManifoldEdgeCount、degenerateFaceCount、connectedComponents、watertight、consistentWinding。

canonical/candidate/patch文件为mm、Y-Up OBJ，preview为m、Y-Up GLB。GLB源文件本身采用m、Y-Up，不能再按用户输入重复缩放。OBJ/STL按上传单位/轴转换，精确重复顶点归并数与geometryOnly限制明确记录。

参数采用：

```json
{
  "boundaryLoopId": "B001",
  "symmetryPlane": {
    "normal": [1, 0, 0],
    "offsetMm": 0,
    "source": "user_confirmed"
  }
}
```

原方法的boundaryLoopId在多个边界时必填，单边界允许自动绑定；镜像需要显式确认平面且法向指向缺失侧。平面边界离面、圆柱邻域拟合残差与缺损弧等方法前提由Worker严格检查，失败不自动更换方法。

新增`radial_shell_patch_v1`（CPU可选依赖）：仅接受`{"boundaryLoopIds":["B001","B002"]}`，恰好两个不同真实ID，不得混用boundaryLoopId/symmetryPlane。分析中的两个边界均须存在该方法eligible=true及相同实测配对。当前只支持规则Y轴截面和一对径向单值内外壳；两条均须在冻结的selectionContext里保存为REPAIR，不接受空上下文或功能开口。Java和Worker独立复核适用性/范围/版本/修订，非法形状400、不满足实测或保存前提409。方法依赖缺失时不列入supportedStrategies。

新修复产物均在导出GLB后重新解析、检查拓扑/重复面；失败为`CANDIDATE_EXPORT_ROUNDTRIP_CHECK_FAILED`。新质量报告可含`exportRoundtrip:{checksPassed,topology,scope}`；不追补旧历史字段，不据导出成功声明缺失形状准确。

较大的analysis由独立JSON产物和受限DB字段保存，ANALYZE_MODEL回传限额须满足合理边界规模；送入Harness的摘要必须删除points/vertexIndices，只保留真实量化摘要和边界ID，不能把完整点列或原始文件发送给语言模型。

每个boundaryLoop新增methodEligibility，以完整策略ID为key，值为`{eligible,reasonCode,fit,requiresHumanConfirmation}`。平面fit包含最大离面残差、平面原点/法向与阈值；圆柱fit包含radiusMm、axis、axisPointMm、最大/均方径向残差、arcDegrees、邻域面/顶点数、normalAxisMaxAbsDot与阈值。分析只执行只读拟合，不能偷偷修复后用候选结果证明方法可行。

supportedStrategies仅列实算拟合通过的方法；conditionalStrategies仅提供需先验的候选。mirror的CONFIRMED_SYMMETRY_PLANE_REQUIRED不是已验证通过，必须有具体用户确认平面才能提出并批准；平面/圆柱不能以另一个边界eligible=true替代当前选区检查。

Harness工具传输副本会把IEEE负零规范成普通零，以满足上游严格无损JSON要求；有限非零实测值不舍入，NaN/Inf及非JSON值拒绝。原始观测、数据库分析与报告不因传输适配而改写。

## 评审、归档与审计

| 方法与路径 | 行为 |
|---|---|
| POST /assets/{id}/decisions | candidateVersionId、decision=ADOPT/REJECT、note；OWNER/REVIEWER/ADMIN，绑定本资产和有效候选 |
| GET /archives | projectId、q、page、size；授权分页 |
| GET /archives/{id} | 不可变归档详情、关联文件、质量与人员决定 |
| GET /archives/{id}/manifest | 下载本次归档流程清单；文件仍经授权contentUrl读取 |
| GET /audit | ADMIN，q/page/size搜索分页真实审计 |
| GET /system/resources | 非敏感配置与资源状态；只返回configured/model等，不返回Key |

资产补充接口为`PATCH /assets/{id} {name}`、`DELETE /assets/{id}`及`POST multipart /assets/{id}/versions`。删除由OWNER/ADMIN执行，有活动任务或已归档记录时拒绝；新源版本创建后旧草案失效，原始文件保留。计划状态为GENERATING/DRAFT/APPROVED/FAILED/STALE/CANCELLED，GET计划返回draft、taskId、taskStatus、errorCode、approvedParameters等，批准即执行按输入快照幂等。

必须分别表达“执行完成”“质量指标/限制”“待评审”“采用/驳回”。采用后能下载实际候选、补片与流程元数据；归档不被后续重试覆盖。任务列表、审计列表、资产元数据更新和资源配置状态等补充查询由后端与前端沟通后同步本文，不可只做无数据页面。

## 原生运行台合同

`GET /agent/console/authorize?projectId`仅返回当前有效ADMIN身份、projectId、`readOnly:true`及`scope:GLOBAL_ADMIN_DIAGNOSTICS`；`GET /agent/console/status?projectId`返回enabled/available/reason/profile/entryUrl；`POST /agent/console/launch {projectId}`经CSRF及相同授权后记录审计。固定entryUrl为`/harness-native/{projectId}/`，浏览器拒绝外部域名、查询参数、hash或其他项目路径。

Python网关仅转SESSION给Java，不缓存或转发上游Cookie给原生。原生Peer为非owner，少量只读资源/流和脱敏settings描述在精确白名单内。每HTTP/WS握手、上行帧及约5秒周期检查当前身份，撤权关闭连接。原Web负责真实会话与工具轨迹显示；三维工作台仍负责规划目标、人工批准、修复和归档。原生JSONL原字节保留，包含实际任务及输入版本关联，测试记录只进临时目录，接入前日志不补造。

## 版本选区与参考资料合同

下表前缀为`/assets/{assetId}/versions/{versionId}`，仍使用同源会话与CSRF：

| 方法与路径 | 输入与行为 |
|---|---|
| GET `/context` | 返回`{assetVersionId,revision,selectionContext,references,readOnly}` |
| PUT `/context` | `{revision,selections,protectionNote}`，保存本版本人工说明 |
| POST `/references` JSON | `{revision,kind,title,description,dimensions}`，kind为NOTE或DIMENSION |
| POST `/references` multipart | `revision,title,description,file`，上传真实PNG/JPEG |
| PATCH `/references/{id}` | `{revision,title?,description?,dimensions?}`，修改参考说明 |
| DELETE `/references/{id}?revision=...` | 解除当前版本引用；保留历史方案的图片字节 |
| GET `/references/{id}/content` | 逐项目鉴权的图片预览，`?download=true`下载原图 |

`selectionContext`含`assetVersionId,revision,selections,preserveObservedGeometry:true,protectionNote,source:"USER_PROVIDED"`。`selections`最多20项，每项`{boundaryLoopId,role,name?,note}`必须对应本版本实算边界；role为REPAIR或OPENING，同一边界不能重复。F代表全部已观测几何的保护规则，不代表已绘制空间保护区。原策略一次只针对一个实际边界；环向方法仅允许实算适用的一组成对内外壳，并逐一检查两条REPAIR。OPENING或未指定区域不得自动并入。

每版本最多12条参考，每条都有`id,assetVersionId,kind,title,description,dimensions,source:"USER_PROVIDED",visualAnalysisPerformed:false`。DIMENSION包含1—12项`{label,value,unit}`，value为有限正数且不超过100万，unit为mm/cm/m；其余类型不带尺寸。图片上限8MiB、每边8192px、总像素2000万，服务端核验格式签名和完整解码，拒绝SVG/HTML/外链及伪造图片。文件记录名称、格式、MIME、实际字节数、SHA256、宽高和平台授权contentUrl。

写操作只允许ADMIN或项目OWNER/EDITOR，且版本须为当前已分析工作版本。所有修改需准确非负整数revision；成功后递增revision并让该输入的GENERATING/DRAFT草案失效，冲突返回409。前端保留未提交内容并提供明确重读，不静默覆盖服务端。

生成方案时，Java把当时的`contextRevision,selectionContext,references`冻结到方案和规划任务；批准时再次校验版本、修订、角色及尺寸声明冲突。执行任务和归档保留同一`contextSnapshot`，后续编辑不修改既有执行或归档。历史候选只读取它对应方案的快照，缺失时明确显示未记录，不借用其他方案或当前资料。

Harness只接收参考说明与文件元信息，不接收图片字节或contentUrl；只读工具区分`USER_PROVIDED_REFERENCE`与`MESH_ANALYSIS`。同名尺寸转换单位后冲突则转人工复核，尺寸不替代扫描实测、不直接缩放网格。Worker复核冻结版本、revision与边界角色。参考图自动识别和任意空间画笔仍未实现。

## 项目生命周期（V4）

项目新增`status:ACTIVE|ARCHIVED`、`revision`（初始0）及归档操作者、时间、原因；元数据更新成功后也递增revision。`GET /projects?status=ACTIVE|ARCHIVED|ALL&q=...`默认ALL，仅返回当前身份有权访问的项目。

| 接口 | 输入 | 行为 |
|---|---|---|
| POST `/projects/{id}/archive` | `{revision,reason?}`，原因最多500字 | ADMIN/OWNER将项目内容归档为只读；有QUEUED/RUNNING/CANCEL_REQUESTED任务则409 |
| POST `/projects/{id}/restore` | `{revision}` | ADMIN/OWNER恢复为ACTIVE并递增revision |

revision为严格非负整数，不能缺失、取字符串/布尔/小数；旧值冲突返回409。项目归档与新的任务/资产写入使用一致项目锁串行处理，不能只在前端禁用按钮。归档后模型、版本、选区、参考资料、方案、批准、评审、模板和项目元数据写入均拒绝；成员授权管理保留OWNER权限，便于撤销历史访问。历史模型、任务、方案、归档、模板和授权下载继续可读，恢复不改历史内容。

## 项目方案模板（V5）

首版为可版本化的目标文字配方；不保存或直接套用资产/边界/模型文件、已批准参数或镜像平面。模板的约束是供规划阅读的人工说明，不代表算法已支持任意空间硬约束。

前缀`/projects/{projectId}/repair-templates`，使用现有会话和CSRF：

| 接口 | 行为 |
|---|---|
| GET `/` | `q,enabled=true|false,page,size`；默认全部未删除模板，返回标准PageResult |
| POST `/` | 创建模板，revision为1 |
| GET `/{id}` | 读取本项目模板详情 |
| PATCH `/{id}` | 必须带当前revision及至少一个修改字段，可编辑或启停；成功后形成新版本 |
| DELETE `/{id}?revision=...` | 软删除；保留修订与已产生方案的快照 |
| GET `/{id}/revisions` | 分页读取不可变版本历史，历史访问仍按项目权限 |

字段为`id,projectId,name,description,goal,constraints,enabled,revision,deleted,createdBy,createdAt,updatedBy,updatedAt`。name必填、最多80字，同项目未删除名称trim后不区分大小写唯一；description最多500字，goal必填最多1600字，constraints最多300字。请求拒绝未知字段与非法修订值。OWNER/EDITOR及ADMIN可维护和应用；REVIEWER/VIEWER可查询。归档项目模板只读，跨项目ID不能读取或应用。

原工作台应用模板前确认替换或合并目标，随后允许编辑实际目标；清除模板关联不自动清掉用户目标，也不套用另一个物体的选区或批准。`POST /assets/{id}/plans`可选增加成对`templateId,templateRevision`。Java验证同项目、启用、未删除和准确revision，再把当时完整`templateSnapshot`冻结到方案、规划任务、执行任务和归档；实际goal仍独立保存用户最后编辑值。创建新方案时模板过期返回409，保留用户输入便于重新选择。

后续修改、停用或删除模板不改既有方案快照，不自动使已经冻结的方案过期；输入版本/选区上下文变化仍按原规则失效。无模板的历史方案保持null。内部任务传输给Harness/Worker的副本去掉templateSnapshot，实际目标和选区仍经原严格协议；模板来源在Java任务/方案/归档中保留，不将模板元数据冒充网格分析。
## 本轮新增上传协议（2026-12-06，V6已验收）

原multipart上传继续兼容。新增`/api/v1/upload-sessions`，必须当前登录、本人会话及当前项目权限；写操作需要OWNER/EDITOR/ADMIN且项目ACTIVE。V6已实际应用，原UI续传和独立API验收见TODO。

- `POST /upload-sessions`：`{projectId,name,filename,sizeBytes,sha256,units,upAxis,idempotencyKey}`；201返回session。同用户+项目+key同元数据复用，冲突409；取消/过期的key不复活。
- `GET /upload-sessions?projectId=&status=OPEN|COMPLETED|CANCELLED|EXPIRED|ALL&page=1&size=12`：本人会话PageResult；`GET /upload-sessions/{id}`读取当前状态。
- `PUT /upload-sessions/{id}/chunks/{index}`：multipart `file`及`sha256`，index从0。8MiB块，末块严格余数，重复块须相同hash。
- `POST /upload-sessions/{id}/complete`：空JSON对象，200返回既有AssetRecord；整文件hash校验成功后只创建一次资产和分析任务。已完成时重复调用只读同结果，归档项目仍可读取既有结果。
- `DELETE /upload-sessions/{id}`：204取消并清理暂存；完成态409。
- session字段：`id,projectId,name,filename,sizeBytes,sha256,units,upAxis,status,chunkSizeBytes,chunkCount,uploadedBytes,uploadedChunks:[{index,sizeBytes,sha256}],assetId,taskId,createdAt,expiresAt,updatedAt`。
- GLB、STL 的源文件上限为 256 MiB，其他格式为 200 MiB，均包含上限。会话有效期 24 小时，每用户最多 10 个未过期 OPEN 会话，hash 为 64 位小写十六进制。会话不授予额外文件访问权限，权限撤销立即生效。暂存清理不删除正式源模型。
- PLY1.0有面网格支持ASCII及binary little/big endian，首批三角与平面简单凸四边面；纯点云、复杂多边形、非平面或凹四边面需先在原厂软件转三角网格。颜色/法线不随几何规范化保留，不冒充点云重建。

## 完整归档ZIP导出（已验收）

- `GET /api/v1/archives/{id}/export-info`：当前项目读取权限，返回`{archiveId,fileCount,totalBytes,maxBytes,maxFiles,includesReferenceImages,snapshotOnly:true,format:"zip"}`；只计算不可变快照文件清单，不读取后续新增的参考或模板。
- `GET /api/v1/archives/{id}/export`：当前读取权限，`application/zip`附件、`Cache-Control:no-store`。项目已归档仍可读取，成员撤权后拒绝。正式文件和参考图片均经过当前授权和原快照SHA-256/大小复核，完整构建后才响应；对象缺失或损坏409，不交付半包。
- 包含`manifest.json`（原不可变流程快照）、`bundle-index.json`（每个安全包内路径、fileId、assetVersionId、原始文件名、role、byteSize、sha256）、`README.txt`，及去重后的`models/`、当时引用的`references/`。文件名使用编号和受限role/format生成，用户文件名只保存在索引里，不能影响解压路径。
- 默认未压缩文件合计最多512MiB、128文件，超限413；同时最多2个导出构建/传输，繁忙429。使用私有临时文件，构建失败、完成或客户端中断均释放。`ARCHIVE_EXPORT_PREPARED`审计记录“准备成功”，不把准备记录宣称为用户已成功收取。
- 历史归档缺少有效文件清单时明确拒绝，不从最新资产补造归档材料。此ZIP为资产/流程交付包，不替代MySQL与对象存储联合备份。

## 项目文件访问策略（V7，已验收）

`GET /projects/{id}/download-policy`返回`projectId,revision,rules,effective`及维护能力；`PUT`必须完整提交`{revision,rules}`。rules包含OWNER/EDITOR/REVIEWER/VIEWER，每角色完整包含SOURCE/WORKING/CANDIDATE/REPORT/REFERENCE/ARCHIVE六个严格布尔值，拒绝缺失、未知字段和错误类型。初始revision0、全部允许。OWNER/ADMIN管理，归档项目仍可维护；项目锁、修订与审计避免丢失更新。ADMIN内容读取按OWNER规则，无隐式文件绕过；即使拒绝自身内容，仍能修复授权。

内容分类优先按文件role=report使用REPORT，其余依据版本SOURCE/CANONICAL/CANDIDATE映射SOURCE/WORKING/CANDIDATE；参考图片内容为REFERENCE，归档详情/清单/ZIP为ARCHIVE。已有业务元信息继续按项目view可读。`export-info`增加`requiredCategories`，按实际快照所含类别计算；导出前后及各文件校验当前策略，任一必要类别拒绝则整包拒绝，不交付删减但仍声称完整的ZIP。Worker/Harness已有租约读取保持独立内部授权。

前端缓存范围包含账户/项目/角色/策略revision，权限变动清除模型/图片并重新检查；后台定期刷新，401/403/404/429停止自动重试。保存冲突保留本地草稿和旧base revision，只有用户明确丢弃或确认重新处理才改变草稿。策略控制后续访问，不声称能撤回已经下载或缓存至客户端之外的文件。

## 可选参考图理解（V8，已验收）

默认`HARNESS_VISION_ENABLED=false`及`HARNESS_VISION_PROXY_SUPPORTED=false`。仅显式启用、Harness启用、proxy配置完备且当前模型图像能力经过验证后才创建任务；DeepSeek文字路线不据此推定支持图片。`GET /system/resources`增加`referenceVision:{enabled,available,provider:"proxy",model,proxyImageSupported,reason,maxImageEdge:768,maxThumbnailBytes:393216,maxManualNoteChars:1600}`。模型名最多120字符。

| 接口 | 输入与结果 |
|---|---|
| POST `/assets/{a}/versions/{v}/references/{r}/vision-requests` | 严格`{revision,consent:true,idempotencyKey,expectedProvider:"proxy",expectedModel}`；201返回RequestView，幂等重放仍201 |
| GET `/assets/{a}/versions/{v}/references/{r}/vision-requests` | `page,size`；该图的PageResult，历史保留 |
| GET `/assets/{a}/versions/{v}/vision-requests` | `page,size`；本版本所有历史，含已移除原图 |
| GET `/vision-requests/{id}` | RequestView；逐当前project view及REFERENCE授权 |
| POST `/vision-requests/{id}/apply` | `{revision,description}`；200返回`{request,context,referenceId}`，仅明确人工发布为NOTE |
| GET `/internal/harness/tasks/{id}/vision-image` | 独立Harness认证及`X-Task-Lease`；JPEG二进制及`X-Source-Sha256/X-Image-Sha256/X-Image-Width/X-Image-Height` |

创建要求当前OWNER/EDITOR/ADMIN、ACTIVE项目、当前已分析CANONICAL/READY版本、未移除IMAGE及准确context revision，并有REFERENCE权限。任意资产活动任务存在时拒绝；当前参考已达12条时拒绝，为人工引用保留空间。`expectedProvider/expectedModel`精确绑定界面本次同意的目标，配置变化409且不入队；未知响应使用原key和原目标核对，不能静默切模型。key为16—128位安全字母数字/下划线/连字符；同项目+同操作者+同key只能复用同资产/版本/原图/修订/模型请求，不复活终态。

RequestView包含`id,projectId,assetId,assetVersionId,referenceId,taskId,idempotencyKey,sourceSha256,contextRevision,provider,model,requestedBy,consentAt,createdAt,status,errorCode,normalization,result,applicable,appliedReferenceId,appliedBy,appliedAt,appliedDescription,appliedContextRevision`。normalization记录`sha256,width,height,byteSize,mimeType:"image/jpeg",alphaBackground:"WHITE",metadataStripped:true,exifOrientationApplied:false`；原图不改写，派生图最长边768、最多384KiB，白底、去元信息，不自动旋转EXIF。

`REFERENCE_VISION`只由双开关启用的proxy Harness认领，CPU不能认领。maxAttempts=1，模型请求和图像各最多1次、2048输出token、无工具、无自动模型重试；取消/丢失租约结束子进程组。取图、心跳、发布均独立核对当前权限、项目状态、版本、原图hash、context revision、配置模型、完整11字段任务快照与有效租约。输出严格为`observations`1—6条、`uncertainties`0—6条、`limitations`1—6条，每条1—500字符。没有尺寸测量、隐藏原貌或修复成功保证。

尚未人工引用的结果按REFERENCE保护，通用job详情同样鉴权，列表剥除所有原始/camel/解析result字段，资产任务摘要不携结果。视觉SDK临时HOME/附件/JSONL不复制到全局Native Viewer；旧文字AGENT_PLAN的真实历史保留路径不变。图片移除后可读历史，但不可新识别或初次引用。

人工引用description最多1600字，首次引用还需当前revision等于原请求revision、源图/hash与版本未变。Java通过原contexts.create保存固定标题“人工引用AI识图建议”的USER_PROVIDED NOTE，附请求号/提供商/模型/原图SHA、非实测/非硬约束说明，并递增revision使旧草案失效。界面需先明确：**发布后是普通项目文字资料，项目可见成员可读，原图权限不再保护这段已公开文字**。相同请求/文字重复引用返回原NOTE，不新增修订；不同文字409。以后删除NOTE不自动恢复。原计划仍只接文字与元信息，不自动读取未引用视觉结果或图片像素；含视觉来源NOTE的完整ZIP额外列REFERENCE为必需类别。
