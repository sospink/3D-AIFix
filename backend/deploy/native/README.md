# 云服务器直接部署

目标主机`139.199.68.121`，入口`http://139.199.68.121/`。主机运行 Ubuntu 26.04 LTS，MySQL 8.4、MinIO 和 Nginx 均作为原生系统服务运行。Java 21 和 Python 3.12 供项目使用，系统默认 Python 保持原版本。

## 目录与进程

| 路径/服务 | 用途 |
|---|---|
| `/opt/reform-aifix/releases/<发布ID>/source` | 完整项目源码；排除依赖缓存、Git历史、运行日志、本机环境和历史备份 |
| `/opt/reform-aifix/releases/<发布ID>/web`、`api.jar` | 本机构建的前端静态文件与Java可执行包 |
| `/opt/reform-aifix/current` | 当前版本符号链接 |
| `/opt/reform-aifix/runtime` | 项目独立Java21、Python依赖环境、pip缓存及部署状态 |
| `/opt/reform-aifix/shared/.env.local` | 云端私有配置，root:reform-aifix，0640；不随代码发布 |
| `/opt/reform-aifix/shared/harness-traces` | 已同步及后续真实Agent轨迹 |
| `reform-api`、`reform-worker`、`reform-console` | systemd自动启动与故障重启 |
| `reform-harness` | 云端规划服务，通过内部 HTTP 领任务并调用配置的模型 |

API仅监听127.0.0.1:18090，运行台网关18091，原生Viewer13081；浏览器经 Nginx 的 80 或 3000 端口。MySQL使用独立`reform_aifix`账号/数据库，MinIO使用仅限`reform-aifix`桶的服务凭据；不复用存储管理员凭据作为应用身份。既有区块链目标与归档材料保持原值，WeBASE链私钥不复制。

## 展示版本的启用与恢复

1. 发布前备份 MySQL、归档和展示对象，并保留上一版本目录。API 启动时由 Flyway 执行待处理的迁移。迁移后核查归档目录、当前发布指针和文件下载。
2. 通过受保护的管理连接，在「系统设置 → 展示生成」启用服务。各项目的制作人员可对已采用归档的模型发起生成。配置 TokenHub Key、COS 地域、桶、可读写的专用前缀、SecretId 和 SecretKey。场景另外需要「AI 大模型」中的兼容接口地址、模型名称和 Key。密钥输入框留空保留已有值。保存后重启 API，并确认设置不再提示等待重启。
3. 平台不限每日生成次数。可按服务器容量设置同时执行的任务数，范围为 1–8。Worker 执行动作合并需要可运行的 Blender 及 FBX 导入能力。
4. 出现失败时先看阶段。COS 拒绝上传时，核对凭据与前缀权限，修正后手动重试。已取得供应商回执时使用「继续」恢复原阶段。接单未知时先核对供应商记录，已确认的 3D 任务号可由管理员关联并续查。取消阻止迟到产物写回草稿，供应商已接单部分按其计费规则处理。
5. 如需撤回作品，由有制作权限的人员在归档制作台的版本历史中恢复上一发布版。应用程序回滚前核查数据库与对象备份，保存试点期间产生的新记录。原件核验继续使用原归档摘要。

## 后续增量发布

在本机项目根执行：

```sh
bash backend/scripts/deploy_native.sh
```

使用现有SSH身份；密码只在SSH本机终端提示输入，脚本不保存登录密码。如已建立SSH复用连接，可指定`REFORM_SSH_CONTROL_PATH`为该连接socket路径。

默认先运行完整检查。源文件指纹未变时跳过 Web 或 Java 构建。rsync 只传变化文件，用上一版 hardlink 建立独立版本目录。发布前记录四个服务的运行和开机自启状态，备份当前服务单元及 Nginx 配置。检测到活动任务时退出。切换后任一服务启动或健康检查失败，会恢复先前代码、配置及服务状态，并复查 API 健康。恢复未完成时保留维护标记，日志给出配置快照路径。数据库迁移的回退需要单独评估。

`REFORM_SKIP_CHECKS=1`仅供同一工作树刚通过完整检查时使用。`REFORM_STAGE_ONLY=1`只准备源码和构建产物，适合首次导入数据前暂存。代码更新**不会复制或覆盖数据库、对象、私有配置和Agent轨迹**。

查看状态和日志：

```sh
sudo systemctl status reform-api reform-worker reform-console
sudo journalctl -u reform-api -n 100 --no-pager
sudo journalctl -u reform-worker -n 100 --no-pager
```

代码回滚需先确认旧代码兼容当前数据库，再对明确版本执行：

```sh
sudo bash /opt/reform-aifix/releases/<发布ID>/source/backend/deploy/native/activate.sh \
  /opt/reform-aifix/releases/<发布ID>
```

## 首次数据迁移

仅首次安装使用`bootstrap.py`，需要项目目录/运行账号已建立、私有种子JSON和现有MinIO环境；遇已有配置、库或桶即停止。它生成独立数据库/存储/执行器凭据，不接受明文凭据命令参数。

本机停止API及执行器，使用现有`backup.py create --quiesced`创建冷备，之后恢复本机服务。通过SSH将该快照与真实Native轨迹送至云端私有目录。对**空目标**运行：

```sh
sudo /opt/reform-aifix/runtime/python/bin/python \
  /opt/reform-aifix/releases/<发布ID>/source/backend/deploy/native/restore_initial.py \
  /opt/reform-aifix/shared/migration-backups/<快照ID>
```

恢复程序先验证快照、逐表指纹和全部对象SHA256；目的地非空则拒绝，不提供覆盖开关。核验后仅清除不可迁移的浏览器会话和本机执行器在线登记，账号、角色、模型、方案、任务、参考资料、归档及链凭据保留。后续需要重新迁移数据时，必须先明确云端新增数据的合并/覆盖策略，不能直接重跑首次恢复。

## 后续模型接入

2026-12-09 试点已启用云端 Harness。修复规划和提示词布景已通过正式任务验证。模型请求由服务器直接发起，Mac 可以离线。腾讯 TokenHub 和 COS 的业务密钥保存在云端私有设置中。数据库、MinIO、内部执行器的账号和密钥使用该主机自己的配置。

管理员通过本机安全方式编辑云端私有环境文件，配置模型路由、Key、模型名称及`HARNESS_ENABLED=true`，然后重启`reform-api`并`systemctl enable --now reform-harness`。保留独立HARNESS_TOKEN，参考图理解只在单独验证所选模型后开启。先验证一次真实规划再认为模型已可用。

当前按无域名要求使用IP/HTTP入口；后续绑定域名和TLS时，同步Nginx、`HARNESS_PUBLIC_ORIGIN`和`COOKIE_SECURE=true`。公网来源必须精确配置，不允许通配Host或绕过只读/同源校验。
