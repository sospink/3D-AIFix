# 部署模板

## 当前云端直接部署（2026-12-07）

按用户要求使用[systemd轻量部署](native/README.md)，入口`http://106.75.139.179:3000/`。本项目未部署容器，复用服务器既有MySQL、MinIO和Nginx；Java21为项目私有运行时，不改其他应用的Java8。首次数据恢复、真实CPU任务、原归档及链/文件核验、浏览器上传/三维显示和增量更新已实测。新AI模型按用户安排暂不配置。下方Compose及容器恢复保留为既往可选路径，不代表本次采用。

## FISCO BCOS归档存证（V9）

本机已连接用户既有FISCO BCOS2.9.1/WeBASE-Front，chainId/groupId均1。私有`.env.local`配置`BLOCKCHAIN_ENABLED`、`BLOCKCHAIN_FRONT_URL`、`BLOCKCHAIN_CHAIN_ID`、`BLOCKCHAIN_GROUP_ID`、`BLOCKCHAIN_CONTRACT_ADDRESS`及`BLOCKCHAIN_SIGNER_ADDRESS`。签名地址为WeBASE已有账户的公开地址，项目不保存或导出链私钥。

新环境默认关闭；开启必须填写合法目标和地址，否则启动拒绝。当前本机目标及部署回执在[合约部署记录](../contracts/fisco/deployments/group1/deployment.json)。合约写入者固定为部署者，更换账户需部署新合约；已有任务仍绑定旧目标，不自动迁移历史存证。

仅开启后的新采用归档创建任务，关闭后暂停队列且不补录期间的归档。Java内部定时处理，不引入MQ；5次有限重试，结果未知先查询链，失败由有权人员重试。归档不等待链服务；文件损坏、目标不符和链上冲突停止自动写入。详情页显示链/文件独立核验结果。

Compose显式将`BLOCKCHAIN_ENABLED`默认设为false，避免恢复沙箱或普通构建意外发送链交易；正式启用时在Compose执行环境明确提供该变量。新镜像需重建后再部署，本次实跑的是宿主机API及真实外部链。

V9表会被现有动态全库备份自动包含，并新增存证→归档/项目/资产关联检查。运维代码58项测试通过、旧V8备份兼容；**V9的Web/API及运维校验镜像与容器恢复尚未重新验收**，旧镜像会安全拒绝不认识的关系。恢复后先保持关闭、核对已确认记录和原目标，再按需启用既有待办。

独立合约检查：`npm ci --prefix backend/contracts/fisco --ignore-scripts`、`npm test --prefix backend/contracts/fisco`。实际新修复链可先用`python3 backend/scripts/acceptance.py --case lid`，再对其新归档运行`python3 backend/tests/integration/blockchain_evidence.py --archive-id <新归档ID>`；前一步会进行一次实际模型推理，后一步只读链并核验文件、临时账号权限及导出，不向历史归档补存证。

当前日常环境为宿主机Web/API/Worker/Harness，复用本机MySQL与Docker MinIO。V8已完成四镜像真实构建，以及基于实际冷备恢复的隔离容器业务联通；证据见下方。Compose的`agent` profile提供可选Harness；本地模型代理的容器访问地址需单独配置，不能使用容器自身的127.0.0.1。

Compose提供未来容器化模板，复用宿主机已有中间件，不创建MySQL/MinIO，也不修改其他容器。运行前需为容器来源网段配置独立、受限数据库账号，不能直接依赖localhost-only本机开发账号。先更新私有配置，再执行构建。

```sh
docker compose --env-file .env.local -f backend/deploy/compose.yml config --quiet
# 确认专用账号、端口和镜像后再执行：
docker compose --env-file .env.local -f backend/deploy/compose.yml up --build
```

Web容器入口3001，API8080；不要与本机API同时占用8080。对象存储签名地址若用于浏览器，后续需单独配置浏览器可达endpoint；不能把host.docker.internal交给外部云API。

生产镜像在交付时锁定摘要；TLS在入口终止，启用Secure Cookie，私密变量由部署环境注入，不打入镜像。

## 私有冷备与校验

工具只针对`reform_aifix`和`reform-aifix`，没有任意目标覆盖恢复命令。先准备独立运维环境：

```sh
UV_PROJECT_ENVIRONMENT="$PWD/.local/ops-venv" uv sync --project backend/scripts/ops --python 3.12 --group dev --locked
docker build -f backend/scripts/ops/Dockerfile -t reform-aifix-ops:0.1.0 backend/scripts/ops
```

更新运维源码或新增数据库关系检查后，须重新执行上面的校验镜像构建。既有同名tag不能证明它包含当前源码；旧校验器遇到新关系清单会安全中止恢复。

创建前停止本项目API及写入执行器，确认没有QUEUED/RUNNING/CANCEL_REQUESTED任务，并排除其他人工写库/写桶操作。工具会检查API不可达和无活动任务；`--quiesced`是操作者对写入已静止的明确声明，不会自动停止其他程序。

```sh
.local/ops-venv/bin/python backend/scripts/ops/backup.py create --quiesced
# 成功后即可恢复本项目API/Worker/Harness；后续验证不要求源服务停机。
.local/ops-venv/bin/python backend/scripts/ops/backup.py verify .local/backups/你的备份目录
```

备份包含SQL、全桶对象、SHA-256清单、逐表行指纹和关键关联校验。默认目录`.local/backups/`，目录0700/文件0600，不包含`.env.local`或明文服务Key。SQL本身包含团队账号哈希、会话及业务资料，仍属私密数据，须由部署方保管。当前仅支持未启用版本历史的bucket；Enabled/Suspended会拒绝，避免遗漏对象历史。

校验拒绝缺文件、多余文件、路径逃逸、符号链接、大小/hash不符；SHA校验针对完整性，不替代可信来源和私有保管。

## 隔离恢复与四容器联调

`rehearse`只新建带本次唯一标签的Docker MySQL和MinIO：内部网络、无发布端口、随机私有凭据、只读挂载备份。数据库/桶名称保持相同，但不接触源实例。恢复后逐表行指纹和每个对象hash复核，结束按精确标签清理自身容器/卷/网络，不运行全局清理。

```sh
.local/ops-venv/bin/python backend/scripts/ops/backup.py rehearse .local/backups/你的备份目录
```

本机ARM和amd64恢复MySQL镜像digest在工具中分别固定，需要事先下载对应官方digest。不能拿amd64缓存镜像在ARM上模拟成功；工具不会覆盖现有MySQL/MinIO标签或实例。

要同时验证应用镜像，先构建四服务（各Dockerfile基础镜像已锁定digest，Python运行依赖由uv锁导出并逐包验证hash）：

```sh
docker build -f backend/api/Dockerfile -t reform-aifix-api:pilot-20261206 .
docker build -f ai/worker/Dockerfile -t reform-aifix-worker:pilot-20261206 .
docker build -f backend/harness/Dockerfile -t reform-aifix-harness:pilot-20261206 .
docker build -f product/web/Dockerfile -t reform-aifix-web:pilot-20261206 .
.local/ops-venv/bin/python backend/scripts/container_smoke.py .local/backups/你的备份目录 --report .run/recovery/四容器验证.json
```

report父目录必须属于当前用户且为0700；已有报告不覆盖，应使用新路径。脚本在同一个恢复沙箱内启动Web/API/Worker/Harness，真实测试恢复账号登录、Web代理、既有归档ZIP、新缺面网格上传/CPU分析/产物hash、文件策略默认值、V8图像路线默认关闭503及CPU探针，随后登出及清理。恢复沙箱数据库root仅用于这次隔离演练，不能当作生产应用账号方案。Harness只验证注册/鉴权，不调用云模型或宣称生成式算力已经验收。

MySQL/对象联合备份不包含私有`.env.local`、全局Native Viewer的本机JSONL或原厂扫描工程文件；这些资源需另行制定私有保管和备份策略。业务方案、任务、人工引用、质量与归档快照已在数据库/对象范围内。

V6真实证据：`.run/six-hour-20261206/container-recovery-v2-report.json`，22表/186对象/84237339字节一致，四容器联通通过，源库/源桶未覆盖，沙箱清理完成。源冷备在`.local/backups/backup-20261205T205453Z-d0d81036`；初始失败记录保留。后续业务迁移和镜像修改后应针对最新冻结版本再演练。

最新V8冷备`.local/backups/backup-20261206T035319Z-48b4c34e`为24表/220对象/87292366字节，恢复及上述完整容器探针通过`.run/recovery-v8-final-v2/report.json`。原先旧校验器安全中止的`.run/recovery-v8-final/report.json`保留；按当前源码重建运维镜像后，同备份通过。镜像具体ID记录在成功报告中，不能仅凭tag名称认定版本一致。

当前完成的是本机联合备份与隔离恢复验证；正式主机、定期/异地备份、TLS、生产凭据和告警仍需部署决策，不能用这次沙箱验证代替全部生产运维。
