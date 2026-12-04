# RE:FORM Java API

Java21 + Spring Boot4.1.3，模块化单体，尚未实现完整修复业务。

- auth/config：数据库账号认证、JDBC会话、CSRF与内部Worker认证。
- project：MyBatis-Plus项目持久化与所有者边界。
- task/worker：MySQL任务表、租约领取、心跳、完成/失败/取消与恢复。
- storage：ObjectStorageService接口与S3适配，复用现有MinIO。
- system/common：基础状态、探针和统一API结果。

从主项目根运行 `pnpm dev:api`，脚本加载忽略的私有配置；直接在本目录运行 `./mvnw test` 无需本机数据库，使用测试H2。

数据库演进只添加Flyway迁移。现有V1已经应用到本机reform_aifix，不修改已执行文件。生产部署需要通过环境传入私密配置，不能使用测试凭据。
