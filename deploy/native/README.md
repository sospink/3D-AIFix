# 云服务器直接部署

目标主机`106.75.139.179`，入口`http://106.75.139.179:3000/`。使用已有MySQL、MinIO及Nginx，不创建容器，不修改其他网站。Java21使用项目目录内的独立Ubuntu运行包，服务器默认Java8保持不变；复用系统Node22和Python3.12。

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
| `reform-harness` | 可选规划服务；按用户安排暂不启用，等待后续模型配置 |

API仅监听127.0.0.1:18090，运行台网关18091，原生Viewer13081；浏览器统一经Nginx3000。MySQL使用独立`reform_aifix`账号/数据库，MinIO使用仅限`reform-aifix`桶的服务凭据；不复用存储管理员凭据作为应用身份。既有区块链目标与归档材料保持原值，WeBASE链私钥不复制。

## 后续增量发布

在本机项目根执行：

```sh
bash scripts/deploy_native.sh
```

使用现有SSH身份；密码只在SSH本机终端提示输入，脚本不保存登录密码。如已建立SSH复用连接，可指定`REFORM_SSH_CONTROL_PATH`为该连接socket路径。

默认先运行完整检查。源文件指纹未变时跳过Web或Java构建；rsync只传变化文件，用上一版hardlink建立独立版本目录，切换`current`后重启本项目服务。新版本先临时阻止新公共请求，检测仍有活动任务就退出，不取消任务。API健康检查失败时恢复上一版代码链接；数据库迁移不自动回滚。部署保留旧版本，确认后再按具体ID清理。

`REFORM_SKIP_CHECKS=1`仅供同一工作树刚通过完整检查时使用。`REFORM_STAGE_ONLY=1`只准备源码和构建产物，适合首次导入数据前暂存。代码更新**不会复制或覆盖数据库、对象、私有配置和Agent轨迹**。

查看状态和日志：

```sh
sudo systemctl status reform-api reform-worker reform-console
sudo journalctl -u reform-api -n 100 --no-pager
sudo journalctl -u reform-worker -n 100 --no-pager
```

代码回滚需先确认旧代码兼容当前数据库，再对明确版本执行：

```sh
sudo bash /opt/reform-aifix/releases/<发布ID>/source/deploy/native/activate.sh \
  /opt/reform-aifix/releases/<发布ID>
```

## 首次数据迁移

仅首次安装使用`bootstrap.py`，需要项目目录/运行账号已建立、私有种子JSON和现有MinIO环境；遇已有配置、库或桶即停止。它生成独立数据库/存储/执行器凭据，不接受明文凭据命令参数。

本机停止API及执行器，使用现有`backup.py create --quiesced`创建冷备，之后恢复本机服务。通过SSH将该快照与真实Native轨迹送至云端私有目录。对**空目标**运行：

```sh
sudo /opt/reform-aifix/runtime/python/bin/python \
  /opt/reform-aifix/releases/<发布ID>/source/deploy/native/restore_initial.py \
  /opt/reform-aifix/shared/migration-backups/<快照ID>
```

恢复程序先验证快照、逐表指纹和全部对象SHA256；目的地非空则拒绝，不提供覆盖开关。核验后仅清除不可迁移的浏览器会话和本机执行器在线登记，账号、角色、模型、方案、任务、参考资料、归档及链凭据保留。后续需要重新迁移数据时，必须先明确云端新增数据的合并/覆盖策略，不能直接重跑首次恢复。

## 后续模型接入

按用户安排，云端`HARNESS_ENABLED=false`、视觉理解关闭，无云端模型Key，也不建立到Mac的反向代理。原有方案/真实轨迹可读取，上传与CPU分析可用；新AI规划等待配置。

管理员通过本机安全方式编辑云端私有环境文件，配置模型路由、Key、模型名称及`HARNESS_ENABLED=true`，然后重启`reform-api`并`systemctl enable --now reform-harness`。保留独立HARNESS_TOKEN，参考图理解只在单独验证所选模型后开启。先验证一次真实规划再认为模型已可用。

当前按无域名要求使用IP/HTTP入口；后续绑定域名和TLS时，同步Nginx、`HARNESS_PUBLIC_ORIGIN`和`COOKIE_SECURE=true`。公网来源必须精确配置，不允许通配Host或绕过只读/同源校验。
