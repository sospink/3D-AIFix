# API 入口与运行约定

更新：2026-12-06。完整字段和跨端协议以 [CONTRACTS.md](CONTRACTS.md) 为准；本文件只说明入口、认证与能力范围，避免维护两份冲突合同。

## Web

同源根路径 `/api/v1`，Java使用HttpOnly会话Cookie。写请求先GET `/auth/csrf`，再发送返回的headerName/token。登录采用表单username/password；其他业务通常为JSON，模型上传采用multipart。成功返回 `{data:...}`，错误返回 `{error:{code,message,requestId}}`，204无响应体。

| 路由组 | 当前能力 |
|---|---|
| /auth | 登录、登出、会话、CSRF、当前账户改密 |
| /users | 管理员用户搜索分页、创建、部分更新、启停、删除、密码重置 |
| /projects、/projects/{id}/members | 项目搜索与状态过滤、归档/恢复与revision、OWNER/EDITOR/REVIEWER/VIEWER成员授权 |
| /projects/{id}/repair-templates | 项目文字方案模板CRUD、搜索分页、启停、软删除与不可变修订历史 |
| /assets、/assets/{id}/versions | 单文件模型上传、不可变源版本、元数据、规范化分析、历史 |
| /assets/{id}/versions/{versionId}/context、/references | 版本选区说明、文字/尺寸/图片参考、修订校验及授权图片读取 |
| /files/{id}/content | 通过项目权限读取实际文件，不暴露S3永久凭据 |
| /assets/{id}/plans、/plans/{id} | 使用真实网格分析生成草案，查看计划，人工批准并提交修复 |
| /jobs | 当前授权任务分页、详情、取消 |
| /assets/{id}/decisions、/archives | 候选采用或驳回、不可变归档及清单下载 |
| /audit | 管理员审计搜索与分页 |
| /system/status、/system/resources | 实际连接、工作能力与非敏感模型配置状态 |

`/system/status`的mode为PILOT，repairAvailable由数据库、S3及在线REPAIR_MODEL Worker能力共同推导；它不代表任意上传物品都能恢复。草案完成、修复完成、检查通过、人员采用是不同状态。

## 内部任务

Worker使用WORKER_TOKEN访问 `/internal/worker/`；Harness使用独立HARNESS_TOKEN访问 `/internal/harness/`。这些变量只存在于本机私有环境文件。普通会话不能代替内部认证，两个内部令牌也不能混用。

Worker下载绑定输入时用Header `X-Task-Lease`，上传产物时带当前leaseToken，Java再次验证任务类型、尝试、输入版本与产物归属。过期、取消、重复或跨资产发布均拒绝。

实际任务为SYSTEM_PROBE、ANALYZE_MODEL、AGENT_PLAN、REPAIR_MODEL。任务通过MySQL认领，无MQ。模型调用有界且不自动重试未知付费结果；CPU几何任务在独立进程中执行。

## 模型与数据限制

首期为OBJ/STL/GLB单文件几何，100MiB上传限制；Worker最多50万三角面、100万顶点，复杂输入先预检，不静默降精度。规范化工作数据为mm/Y-Up；GLB源始终按标准m/Y-Up，预览GLB也为m/Y-Up。

规划使用MESH_ANALYSIS及每条边界的实算methodEligibility。平面/圆柱需要测量符合前提，镜像只能以conditionalStrategies加具体人工确认平面提出。不能把EXPERIMENTAL目录项直接视为方法已适用。

项目ARCHIVED时保留授权读取、下载与成员管理，拒绝内容写入；存在活动任务不能归档，恢复不改变历史产物。应用模板仅提供目标文字起点，生成方案可携带准确templateId/templateRevision，由Java冻结templateSnapshot到方案、任务和归档；不套用几何/边界或人工批准。完整合同见CONTRACTS。

原始材质/贴图未保留，未执行全局自交/壁厚及真实扫描精度验收。报告必须区分NOT_EVALUATED和无真值，不显示未经计算的原貌误差。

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
