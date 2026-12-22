# RE:FORM｜后端工程师

后端机独立运行 Java API、Harness 规划服务、原生对话网关。MySQL、MinIO、区块链、内部令牌、项目账号、备份和发布归后端管理。**这台机器不运行 Worker，也不需要客户的试拼文件。**

| 目录 | 职责 |
| --- | --- |
| `api/` | Java 21，登录、项目权限、审批、归档、进度、存证接口 |
| `api/src/main/resources/db/migration/` | Flyway 增量迁移，首次启动自动建表，勿手动重放历史 SQL |
| `contracts/fisco/` | Solidity 0.6.10、ABI、编译测试和部署记录 |
| `harness/` | 规划、预置咨询、对话网关；安装锁定的 SDK 即可 |
| `capture/` | 可选的原厂导出目录同步工具，非平台启动前提 |
| `docs/`、`scripts/`、`tests/`、`deploy/` | 接口契约、运行脚本、联调和整仓部署；跨岗测试与发布在整仓执行 |

分机包保留项目适配代码，略去仅供研读的上游完整源码。`setup` 按 `harness/uv.lock` 安装官方 SDK 及原生运行时，不依赖前端或 AI 岗文件。

## 第一次准备

准备 JDK 21、Python 3.10+、uv、本机 MySQL 8 和 `mysql` 命令、MinIO 或其他 S3 兼容存储。推荐 Ubuntu 24.04 虚拟机，Windows 也提供 `run.cmd`。本节从 **backend 文件夹** 启动。Windows PowerShell 把 `python3 run.py` 换成 `.\run.cmd`，确保 `java`、`mysql`、`uv`、`py` 或 `python` 在 PATH。

```sh
python3 run.py setup
python3 run.py init
```

`setup` 构建 API 并安装 Harness；首次需要联网。`init` 掩码输入本机 MySQL root 密码，新建项目专用数据库用户和 `.env.local`。如果 MinIO 已在本机 Docker 容器中，首次可改用 `python3 run.py init --minio-container 容器名`。已有私有配置不会被覆盖。已有环境也可手填 `.env.example` 中的字段并保存为 `.env.local`，使用两个各不少于 32 字符且不同的内部令牌。

在 `.env.local` 核对 `AIFIX_PRESET_MODE=true`。填写 `S3_ENABLED=true`、S3 地址、桶名及访问密钥，或在启动后由管理员在系统设置完成并按提示重启。首次创建桶需有建桶权限。可选的链服务另填 `BLOCKCHAIN_*` 并确认合约与签名账户匹配。比赛预置不需要在线模型密钥。管理员账号和首次密码在本机 `.env.local`，已有数据库不会重置密码。

```sh
python3 run.py check
python3 run.py pair
python3 run.py start
```

`pair` 只生成 `.local/worker.env.local`，通过私密渠道单独交给 AI 同学。已有配对文件不重复生成，轮换令牌时先移走旧配对文件并重新配对。不要把后端 `.env.local` 发给其他人。

`start` 启动已构建的 Java 和两个 Harness 进程，Ctrl+C 关闭本组。Java 单独开发可用 `dev`；修改 Java 后运行 `build` 再 `start`。独立测试用 `test`。服务检查 `http://127.0.0.1:8080/api/v1/system/status`，未接入 Worker 时修复不可用是正常的。

## 三台机器如何相连

在后端系统上准备允许端口转发的 SSH 服务与受限学生系统账号。默认只开放 SSH，不把数据库、存储、8080、8091 或 3081 暴露给局域网。给另两人各自的 SSH 登录名、后端可达地址及端口。Ubuntu 虚拟机可使用桥接地址，或只将宿主机的一个端口转发到虚拟机的 SSH 端口。SSH 系统账号与平台登录账号是两套账号。

产品岗连接后，后端机在 `http://127.0.0.1:3000/` 打开网页。AI 岗启动 Worker 后，在系统概览确认加入。创建参与人员、分配项目权限，确认原始文件、工作模型和候选文件可读。只有管理员、所有者或评审员可以采用。若设置了区块链，采用归档才会提交真实存证。

硬件同学使用扫描仪原厂软件导出文件，交给有上传权限的同学，通过网页导入；打印前下载已采用的完整模型交给切片软件，核对单位、尺寸、壁厚与支撑。平台不直接驱动打印机。
