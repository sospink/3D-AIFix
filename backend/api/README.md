# RE:FORM Java API

Java21 + Spring Boot4.1.3 + MyBatis-Plus3.5.18，按业务模块分层的单体。Java管理权限、事务和持久化；Python Worker执行几何计算，Harness负责模型推理和受控规划。重构验收状态以项目TODO和实现状态为准。

```text
com.reform.platform/
├── config/                         Spring Security与基础配置
├── common/                         错误、兼容工具与明确的响应类型
├── infrastructure/storage/         S3接口和MinIO适配
└── modules/
    └── <业务模块>/
        ├── controller/             HTTP绑定与响应，不写SQL或业务事务
        ├── service/                业务规则、权限、事务和流程编排
        ├── mapper/                 MyBatis-Plus与具名SQL操作
        ├── entity/                 数据库映射，复合键使用显式操作
        ├── dto/                    请求和内部命令
        ├── vo/                     固定响应投影
        └── domain/                 实际使用的角色、状态和类别枚举
```

模块目录按实际职责创建，不为每个模块生成空目录或无职责接口：

| 模块 | 职责 |
|---|---|
| auth / user | 认证、会话、密码策略、用户管理、管理员保护 |
| project | 项目、成员、生命周期和角色文件访问策略 |
| asset / upload | 模型、版本、文件、分块续传与暂存清理 |
| reference / vision / template | 选区、参考资料、显式同意识图、文字模板和快照 |
| repair / task / worker / agent | 方案确认、任务编排、租约、计算产物和内部执行协议 |
| review / archive / blockchain | 候选决定、不可变归档、ZIP及异步链上存证 |
| system / console | 审计、服务状态、管理员只读Harness诊断 |

常规持久化实际使用BaseMapper；关联查询、权限过滤、条件更新及`FOR UPDATE SKIP LOCKED`等锁语句在`src/main/resources/mapper/`的XML中。Mapper不接受客户端SQL，不引入通用SQL转发器。Controller只依赖业务服务，不直接使用Mapper/JdbcTemplate。

固定字段用DTO/VO和实体表达。算法报告、参数及既有归档快照保留动态JSON；若旧接口兼容需要多表Map投影，在明确的转换边界处理，不把数据库实体直接当公开用户对象。历史冻结材料不经过新DTO重新序列化。

从主项目根运行 `pnpm dev:api`，脚本加载忽略的私有配置；直接在本目录运行 `./mvnw test` 无需本机数据库，使用测试H2。

数据库演进只添加Flyway迁移。本机V1—V9已应用并冻结，后续从V10开始；本轮结构重构不改历史迁移或业务数据。生产部署需要通过环境传入私密配置，不能使用测试凭据。

V2增加用户元数据、项目成员、资产/不可变版本/文件、计划、评审与归档。内部文件网关同时验证Bearer、任务类型、输入版本、租约、产物角色与任务归属。规划批准即提交执行，相同参数重复批准返回原任务，manual_review或旧输入拒绝。质量失败的候选可驳回，不能采用。

首期按几何处理：不保留OBJ材质/贴图，不读取GLB外链；GLB源按标准m/Y-Up记录，规范化OBJ为mm/Y-Up。重复手工上传建立独立资产或版本，不能覆盖已有原始字节。单文件超过200MiB返回413；网格解析/方法前提不满足由Worker返回失败，不把队列成功视为修复成功。

测试使用H2和独立内存对象适配器，验证HTTP/权限/状态/文件发布约束。它不替代本机MySQL/MinIO、真实模型服务与几何算法全链路验收；最终证据由项目主验收脚本记录。完整接口以项目 `backend/docs/CONTRACTS.md` 为准。

## 维护和检查

- 四空格Java格式由固定版本Spotless/AOSP维护：`./mvnw spotless:apply`，`./mvnw test`在validate阶段检查格式。
- 架构测试检查Controller不持有事务/持久层、不调用其他Controller，业务SQL不越过Mapper边界。测试数据准备和Spring Session自身的JDBC不在禁止范围。
- MyBatis保留NULL字段和全NULL的LEFT JOIN行，查询缓存限定到单语句并关闭二级缓存，避免当前权限/租约复核复用旧结果。
- 项目根目录`node backend/tests/integration/backend_contracts.mjs capture|compare`保存/比较既有授权接口和冻结材料hash；私有结果只在`.run/backend-refactor/`。capture拒绝覆盖已有基线，必须在重构前执行。
- 验收新增隔离数据后可用`compare --existing-records-only`，只排除新增项目/账号，既有记录和材料仍需完全一致；报告单独记录排除数量。`backend_preservation.mjs <验收报告>...`核验既有链记录/材料和测试归档未补录，不提交链交易；原verify接口会更新本机核验元数据。
- 改造事务时保留既有隔离级别、锁顺序和影响行数判断。外部链调用保持在事务外；归档及存证任务原子创建。S3写入失败的补偿和上传暂存清理不得因拆分服务丢失。
- 流式文件处理、OpenAPI和请求追踪未纳入本轮结构重构，继续按后续任务单独验收。

## 原生 Harness Web 的授权

原三维工作台仍为主界面。首版原生Web仅供ADMIN查看全局原生会话诊断；传入projectId是现有项目权限校验上下文，不表示共享原生home已经按项目隔离。

- `GET /api/v1/agent/console/authorize?projectId=...`：有效Java会话、当前ADMIN身份和指定项目权限；只返回username/role/projectId/readOnly/scope，禁止缓存，没有启动票据或服务密钥。
- `GET /api/v1/agent/console/status?projectId=...`：返回enabled/available、固定同源entryUrl、只读与全局范围声明；只对固定本机gateway探测受限profile健康状态，失败不宣称可用。
- `POST /api/v1/agent/console/launch`：JSON `{projectId}`、ADMIN与CSRF；就绪后返回 `/harness-native/{projectId}/` 并记录审计。客户端不能指定上游URL、命令、端口或native token。

私有配置 `HARNESS_WEB_ENABLED=true` 启用，`HARNESS_WEB_GATEWAY_URL` 默认为 `http://127.0.0.1:8091`，仅允许无凭据、无查询、无路径的loopback HTTP origin。默认关闭时authorize/launch返回503。gateway的 `/_health` 必须同时声明 `profile=reform-console`、`nativeUi=true`、`authentication=java-session`、`toolsRestricted=true` 且ready才视为可用；Java探测不发送Cookie或Authorization，不跟随重定向，并限制响应大小和超时。

Java不直接代理原生HTTP/WebSocket，不提供默认全权限Web入口。`backend/harness`的前置gateway负责每个HTTP/WS与连接存活期间重新调用authorize，剥离JavaSESSION后才访问native服务；原生peer、RemoteAccess和工具只读限制由该服务实施并单独验证。不要用页面隐藏替代服务端权限，也不能通过此入口执行修复、采用候选或跳过原工作台确认。

## 时间返回约定

API时间使用UTC `Z`，浏览器只做一次本地显示。既有JDBC配置与MySQL服务器会话时区不同：业务时间由Java Instant绑定，而审计及用户createdAt由数据库默认时间生成。后两类通过MySQL原生epoch读取后规范化，避免驱动把服务器本地时间误标成UTC；历史业务时间和原始数据库值保持不变。不要在客户端再统一加减8小时，也不要直接切换连接会话时区后重新解释历史业务记录。
