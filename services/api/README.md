# RE:FORM Java API

Java21 + Spring Boot4.1.3，模块化单体。实现账户、权限、资产输入、受控任务、方案批准、候选评审与归档；几何计算和模型推理由独立Worker/Harness执行，Java保存真实状态。

- auth/config：数据库账号认证、JDBC会话、CSRF、失败节流、改密与账号CRUD；管理员保护、即时账号复核与服务端项目角色。
- project：项目增删改查、成员与OWNER/EDITOR/REVIEWER/VIEWER权限。ADMIN管理全部项目。
- asset：单文件OBJ/STL/GLB输入、不可变文件哈希与来源链、真实分析与候选版本、AI草案及确认执行、人员采用/驳回和归档清单。
- task/worker：MySQL任务表、租约领取、心跳、完成/失败/取消与恢复。
- storage：ObjectStorageService接口与S3适配，复用现有MinIO。
- system/common：真实基础状态、非敏感资源配置、授权审计查询与统一API结果。

从主项目根运行 `pnpm dev:api`，脚本加载忽略的私有配置；直接在本目录运行 `./mvnw test` 无需本机数据库，使用测试H2。

数据库演进只添加Flyway迁移。现有V1与V2已经应用到本机reform_aifix并冻结，后续从V3开始，不修改已执行文件。生产部署需要通过环境传入私密配置，不能使用测试凭据。

V2增加用户元数据、项目成员、资产/不可变版本/文件、计划、评审与归档。内部文件网关同时验证Bearer、任务类型、输入版本、租约、产物角色与任务归属。规划批准即提交执行，相同参数重复批准返回原任务，manual_review或旧输入拒绝。质量失败的候选可驳回，不能采用。

首期按几何处理：不保留OBJ材质/贴图，不读取GLB外链；GLB源按标准m/Y-Up记录，规范化OBJ为mm/Y-Up。重复手工上传建立独立资产或版本，不能覆盖已有原始字节。超过100MiB返回413；网格解析/方法前提不满足由Worker返回失败，不把队列成功视为修复成功。

测试使用H2和独立内存对象适配器，验证HTTP/权限/状态/文件发布约束。它不替代本机MySQL/MinIO、真实模型服务与几何算法全链路验收；最终证据由项目主验收脚本记录。完整接口以项目 `docs/CONTRACTS.md` 为准。

## 原生 Harness Web 的授权

原三维工作台仍为主界面。首版原生Web仅供ADMIN查看全局原生会话诊断；传入projectId是现有项目权限校验上下文，不表示共享原生home已经按项目隔离。

- `GET /api/v1/agent/console/authorize?projectId=...`：有效Java会话、当前ADMIN身份和指定项目权限；只返回username/role/projectId/readOnly/scope，禁止缓存，没有启动票据或服务密钥。
- `GET /api/v1/agent/console/status?projectId=...`：返回enabled/available、固定同源entryUrl、只读与全局范围声明；只对固定本机gateway探测受限profile健康状态，失败不宣称可用。
- `POST /api/v1/agent/console/launch`：JSON `{projectId}`、ADMIN与CSRF；就绪后返回 `/harness-native/{projectId}/` 并记录审计。客户端不能指定上游URL、命令、端口或native token。

私有配置 `HARNESS_WEB_ENABLED=true` 启用，`HARNESS_WEB_GATEWAY_URL` 默认为 `http://127.0.0.1:8091`，仅允许无凭据、无查询、无路径的loopback HTTP origin。默认关闭时authorize/launch返回503。gateway的 `/_health` 必须同时声明 `profile=reform-console`、`nativeUi=true`、`authentication=java-session`、`toolsRestricted=true` 且ready才视为可用；Java探测不发送Cookie或Authorization，不跟随重定向，并限制响应大小和超时。

Java不直接代理原生HTTP/WebSocket，不提供默认全权限Web入口。`services/harness`的前置gateway负责每个HTTP/WS与连接存活期间重新调用authorize，剥离JavaSESSION后才访问native服务；原生peer、RemoteAccess和工具只读限制由该服务实施并单独验证。不要用页面隐藏替代服务端权限，也不能通过此入口执行修复、采用候选或跳过原工作台确认。

## 时间返回约定

API时间使用UTC `Z`，浏览器只做一次本地显示。既有JDBC配置与MySQL服务器会话时区不同：业务时间由Java Instant绑定，而审计及用户createdAt由数据库默认时间生成。后两类通过MySQL原生epoch读取后规范化，避免驱动把服务器本地时间误标成UTC；历史业务时间和原始数据库值保持不变。不要在客户端再统一加减8小时，也不要直接切换连接会话时区后重新解释历史业务记录。
