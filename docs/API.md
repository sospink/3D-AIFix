# API 入口与运行约定

存证中心使用 `GET /api/v1/evidence-center/overview` 读取当前账号可查看的归档统计、最近记录和 WeBASE-Front 区块高度。`GET /api/v1/evidence-center/transactions/{hash}` 接收完整交易哈希，返回可读归档和已验证的回执字段。文件与链上记录分别核验，沿用 `POST /api/v1/archives/{id}/evidence/verify`。

业务列表从第 1 页起查询。`GET /projects/page` 接受 `q`、`status`、`page`、`size`，返回当前账号可见的 `items` 和 `total`。`GET /assets/{id}/studio/history/{kind}` 分页读取 `versions`、`candidates` 或 `tasks`，工作台当前选择由 `GET /assets/{id}/studio` 单独读取。归档展示目录支持 `page` 和 `size`，同时返回当前发布指针及个人草稿。管理员概览通过 `nodePage`、`attentionPage`、`size` 分别指定节点和关注事项明细，两个指标均为完整范围内的数量。

展示版本沿用 `/api/v1`、用户会话、CSRF 和项目文件策略。`GET /projects/{id}/exhibits/lookup` 根据采用版本定位归档。`GET` 和 `POST /archives/{id}/exhibits` 分别读取目录和创建或恢复当前用户的草稿。`PUT /exhibits/{id}` 保存，子路径 `/files` 上传，`/publish` 发布，`/restore` 恢复旧版。文件下载使用 `/exhibits/{id}/files/{file}/content` 并重新鉴权。

`GET` 和 `POST /showcase-versions/{id}/stages` 分别查询和提交生成阶段。提交需提供草稿修订号、明确确认和幂等键。同一操作网络中断后沿用原键。阶段的 `/cancel`、`/resume`、`/reconcile` 分别取消、续办和关联已核实的供应商任务。普通浏览、切换原件和发布历史均不调用供应商。授权、持久化和 Worker 校验说明见 [CONTRACTS.md](CONTRACTS.md)。

`multi_boundary_patch_v1` 沿用资产分析、保存选区、方案批准及候选评审接口。批准时须给出已保存为 REPAIR 的全部目标 ID 和退化面清理参数。每个其余实测环须保存为 OPENING，候选及重新导入的导出模型均复核这些开口。质量字段及范围见 [CONTRACTS.md](CONTRACTS.md)。

2026-12-07追加：现有规划/批准/执行/采用/归档接口支持受限研究策略
`local_symmetry_patch_v1`，须有保存的REPAIR范围、人工确认平面及RESEARCH_HYPOTHESIS用途。
局部/导出检查不通过不可采用；参数边界和精度限制见CONTRACTS。
登录API协议不变，前端显式登录成功统一进入角色工作概览，已认证深链接正常使用。

更新：2026-12-07。完整字段和跨端协议以 [CONTRACTS.md](CONTRACTS.md) 为准；本文件只说明入口、认证与能力范围，避免维护两份冲突合同。

本机P0–P1新增`freeform_patch_v1`局部薄板样条补全、保边预处理/位移预算/显式旋转，
以及`POST /assets/{id}/repair-feedback`，由真实终态修复报告产生待批准的新草案（最多两轮）。
原工作台展示可调约束、接缝角/局部交叉/采样间距和反馈来源；全局自交、壁厚和隐藏原貌仍未评估。
接口鉴权、输入边界、预算及历史兼容见合同V12部分；云端未部署本轮升级。

本机Worker新增可选CPU环向内外壳方法`radial_shell_patch_v1`，仍经现有规划/批准/任务/候选接口执行。两条实际边界必须均已保存为REPAIR、实测方法适用并明确确认成对范围；依赖缺失时不列为支持方法。GPT生成新程序仅在隔离实验中验证，未新增公开代码执行接口；三个开源参考模型也未标为已启用后端。参数与质量字段见合同的CPU修复部分。

## 比赛模式

`POST /internal/worker/tasks/{id}/progress`：沿用 Worker 内部鉴权，提交 `{leaseToken, stage, repairedLoops}`。仅允许正在运行、租约有效的 `multi_boundary_patch_v1` 修复任务。重复相同快照返回成功，拒绝回退、越界及取消后的回传。`GET /api/v1/jobs/{id}` 及工作台任务摘要增加可空 `repairStage`、`repairedLoops`、`repairLoopTotal`。阶段依次为 `READING`、`ANALYZING`、`PATCHING`、`CHECKING`、`EXPORTING`、`VERIFYING`、`PUBLISHING`；允许采样跳过短阶段，终态始终读取 `status`。不提供虚构的总进度百分比。

`GET /api/v1/system/status` 新增 `presetMode`。启用后 `/system/resources` 以 `preset` 标明规划来源。模型和展示云配置只读，提交修改返回 409。Harness 领取任务时在 capabilities 中加入 `PRESET_V1`，与 API 的模式不符时不分配任务。

`GET /api/v1/assets/{assetId}/versions/{versionId}/preset-assembly` 返回 `{applicable, builtinReference, fragments: [{assetId, name}]}`。命中登记主体且 `builtinReference=true` 时，`POST` 同路径只提交 `{requestId}`（操作 UUID）使用内置参考。兼容旧客户端传入 `fragmentAssetId`，此时仍须是同项目已完成分析且源文件匹配的前臂。返回 `{id, taskId, status}`。查询 `/jobs/{taskId}` 完成后重新读取当前工作版本，再走原识别、规划、执行和采用接口。工作台快照及历史版本摘要中的 `presetStage` 区分 `STAGING`（暂存）与 `JOINED`（试拼），`presetSourceVersionId` 绑定该次原始扫描。原件仍按文件策略授权，不使用最新上传文件替代。

## Web

同源根路径 `/api/v1`，Java使用HttpOnly会话Cookie。写请求先GET `/auth/csrf`，再发送返回的headerName/token。登录采用表单username/password；其他业务通常为JSON，模型上传采用multipart。成功返回 `{data:...}`，错误返回 `{error:{code,message,requestId}}`，204无响应体。

| 路由组 | 当前能力 |
|---|---|
| /auth | 登录、登出、会话、CSRF、当前账户改密 |
| /users | 管理员用户搜索分页、创建、部分更新、启停、删除、密码重置 |
| /personnel、/personnel/{username}/projects | 统一人员与项目角色查询、创建账号并事务分配项目、快照冲突保护的项目授权；OWNER只操作自己项目 |
| /projects、/projects/{id}/members | 项目搜索与状态过滤、归档/恢复与revision、OWNER/EDITOR/REVIEWER/VIEWER成员授权 |
| /projects/{id}/repair-templates | 项目文字方案模板CRUD、搜索分页、启停、软删除与不可变修订历史 |
| /assets、/assets/{id}/versions | 单文件模型上传、不可变源版本、元数据、规范化分析、历史 |
| /assets/{id}/working-versions | 继续修复、历史输入恢复、显式预处理；派生独立工作版本并重新分析 |
| /assets/{id}/versions/{versionId}/context、/references | 版本选区说明、文字/尺寸/图片参考、修订校验及授权图片读取 |
| /files/{id}/content | 通过项目权限读取实际文件，不暴露S3永久凭据 |
| /assets/{id}/plans、/plans/{id} | 使用真实网格分析生成草案，查看计划，人工批准并提交修复 |
| /jobs | 当前授权任务分页、详情、取消 |
| /assets/{id}/decisions、/archives | 候选采用或驳回、不可变归档及清单下载 |
| /audit | 管理员审计搜索与分页 |
| /system/status、/system/resources | 实际连接、工作能力与非敏感模型配置状态 |
| /system/admin/overview?days=7或30 | 仅ADMIN：节点/账号、配置摘要、日聚合与最近分钟监控、服务异常及近期账号审计事项 |

`/system/status`的mode为PILOT，repairAvailable由数据库、S3及在线REPAIR_MODEL Worker能力共同推导；它不代表任意上传物品都能恢复。草案完成、修复完成、检查通过、人员采用是不同状态。

## 内部任务

Worker使用WORKER_TOKEN访问 `/internal/worker/`；Harness使用独立HARNESS_TOKEN访问 `/internal/harness/`。这些变量只存在于本机私有环境文件。普通会话不能代替内部认证，两个内部令牌也不能混用。

Worker下载绑定输入时用Header `X-Task-Lease`，上传产物时带当前leaseToken，Java再次验证任务类型、尝试、输入版本与产物归属。过期、取消、重复或跨资产发布均拒绝。

实际任务为SYSTEM_PROBE、ANALYZE_MODEL、AGENT_PLAN、REPAIR_MODEL。任务通过MySQL认领，无MQ。模型调用有界且不自动重试未知付费结果；CPU几何任务在独立进程中执行。

## 模型与数据限制

支持 OBJ、STL、静态 GLB、有面 PLY 及单 OBJ 材质 ZIP。GLB、STL 单文件最大 256 MiB，其他源文件最大 200 MiB。超限返回 HTTP 413。静态 GLB 和二进制 STL 接受最多 500 万个源三角面，其他格式最多 50 万面。来自已验证工作版本的内部几何输入可达 506 万面和 512 MiB。规范化工作数据为 mm/Y-Up，GLB 源及预览均为 m/Y-Up。

规划使用MESH_ANALYSIS及每条边界的实算methodEligibility。平面/圆柱需要测量符合前提，镜像只能以conditionalStrategies加具体人工确认平面提出。不能把EXPERIMENTAL目录项直接视为方法已适用。

项目ARCHIVED时保留授权读取、下载与成员管理，拒绝内容写入；存在活动任务不能归档，恢复不改变历史产物。应用模板仅提供目标文字起点，生成方案可携带准确templateId/templateRevision，由Java冻结templateSnapshot到方案、任务和归档；不套用几何/边界或人工批准。完整合同见CONTRACTS。

静态GLB支持活动场景节点层级、TRS/矩阵、多mesh实例和多材质，保留逐面材质、逐面角TEXCOORD_0与基本PBR参数；负行列式变换同步调整绕序与UV。最多32个材质/图像，图像总量32MiB、单张8MiB、单边4096px。PNG/JPEG需内嵌bufferView，不支持外链、骨骼动画、复杂通道或任意UV重建。OBJ ZIP只接受一个OBJ、关联MTL及相对路径PNG/JPEG，不解压执行或获取外链，路径、资源、压缩膨胀和复杂度不支持时明确拒绝。

有外观信息时canonical角色为GLB，执行输入仍按glTF标准m/Y-Up；几何计算报告为mm/Y-Up。候选OBJ是几何，PREVIEW GLB保留外观。补片UV仍受局部材质与图块前提约束，quality.appearance记录保留情况及INFERRED_NOT_CAPTURED，不代表恢复实物原纹理。

列表`source/stage`对完整项目集合筛选，并返回预览/尺寸/当前阶段摘要，前端无需逐条读取详情。来源SCAN为采集声明，不代表已核验设备或扫描精度。版本操作字段、CAS/幂等及预处理参数见[合同V11](CONTRACTS.md#工作输入与资产目录v11)。

未执行全局自交/壁厚及真实扫描精度验收。报告必须区分NOT_EVALUATED和无真值，不显示未经计算的原貌或纹理恢复误差。

原 `/agent/plans` 用户摘要探针仍保留兼容，但正式工作台使用资产绑定的真实分析规划，不能把旧摘要路径算作已分析真实网格。

## 官方Harness Web

| 路由 | 行为 |
|---|---|
| GET `/agent/console/authorize?projectId=...` | 当前有效ADMIN及指定项目检查；供网关复核，无票据或密钥 |
| GET `/agent/console/status?projectId=...` | 固定本机网关受限profile状态，返回同源入口、只读及全局诊断范围 |
| POST `/agent/console/launch` | `{projectId}`，ADMIN、CSRF及就绪检查，通过后保存审计并返回固定入口 |
| `/harness-native/{projectId}/...` | 经同源网关载入官方Web资源、只读RPC与WebSocket；不是Java业务接口前缀 |

首版是全局管理员只读诊断，不能解释为项目成员会话隔离。原生owner登录、prompt、cancel、会话/工作区/设置/插件/文件写均拒绝，少量脱敏设置描述用于原版客户端启动。连接持续复核身份；模型凭据与内部原生认证不交给浏览器。后续真实规划JSONL被保留，旧任务不补造历史。
## 六小时完善批次已验收接口（V6/V7）

新增V9存证：`GET /api/v1/archives/{id}/evidence`、`GET .../evidence/payload`、`POST .../evidence/verify {}`、`POST .../evidence/retry {}`。仅新归档自动创建任务，历史不补录；权限、字段及状态机见[CONTRACTS的V9约定](CONTRACTS.md)。完整ZIP可包含原始存证材料与已确认回执，export-info计入附件。

上传：`POST/GET /api/v1/upload-sessions`，`GET/DELETE /api/v1/upload-sessions/{id}`，`PUT /api/v1/upload-sessions/{id}/chunks/{index}`，`POST /api/v1/upload-sessions/{id}/complete`。8MiB分块、整文件hash和幂等会话，完整字段/权限以[CONTRACTS](CONTRACTS.md)为准。

归档：`GET /api/v1/archives/{id}/export-info`查询冻结文件数量/总大小；`GET /api/v1/archives/{id}/export`下载完整流程ZIP。包含来源/输入/候选/补片/预览/报告、原清单及当时参考图片，逐文件hash验证；与项目备份不同。

文件策略：`GET /api/v1/projects/{id}/download-policy`返回项目当前矩阵与调用者有效权限；`PUT`由OWNER/ADMIN提交完整四角色×六类别矩阵及当前revision，更新有审计和冲突检查。文件内容按当前类别校验；归档明细/清单/ZIP需要ARCHIVE，整包另按其`requiredCategories`校验，不允许通过ZIP绕过单文件拒绝。已归档项目仍可维护此授权，内部Worker租约通道不受成员下载矩阵替代。

## 可选参考图理解（V8，已验收）

`POST /api/v1/assets/{a}/versions/{v}/references/{r}/vision-requests`需要`{revision,consent:true,idempotencyKey,expectedProvider:"proxy",expectedModel}`，只对准确同意的单图/模型创建任务；默认双开关关闭。版本/ref同路径GET返回分页历史，`GET /api/v1/vision-requests/{id}`读取当前授权建议。`POST /api/v1/vision-requests/{id}/apply {revision,description}`经人工编辑和明确确认，保存普通团队文字NOTE；结果不会自动加入规划。

JPEG规范化、REFERENCE策略、未知响应幂等、租约/取消、历史来源与公开文字边界详见[合同V8](CONTRACTS.md#可选参考图理解v8已验收)。视觉任务不进入全局原生查看日志，不等于单图生成三维或真实尺寸测量。
