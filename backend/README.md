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

### 配置数据库和存储

分机只改 `backend/.env.local`，不要把整仓的 `.env.local` 复制过来。保持 `AIFIX_PRESET_MODE=true`，保留内部 `WORKER_TOKEN`、`HARNESS_TOKEN` 即可。比赛不需要外部模型、TokenHub 或腾讯 COS 密钥。若改完配置没有生效，检查当前终端是否已经设置同名变量；终端变量优先。

| 项目 | 首次准备 |
| --- | --- |
| MySQL | `init` 默认用本机 MySQL 客户端经 TCP 连接 `127.0.0.1`，通常为 3306。若 Ubuntu 的 root 只支持本机 socket 登录，或数据库在另一台机器，请让数据库管理员创建 `reform_aifix` 和仅限该库的账号，再按 `.env.example` 创建私有配置，填写 `DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USERNAME`、`DB_PASSWORD`。 |
| 管理员与配对 | 正常用 `init` 自动创建。手工配置时另填 `APP_ADMIN_USERNAME`、`APP_ADMIN_PASSWORD`、两个不同且各不少于 32 字符的随机内部令牌。首次登录用此管理员账号，已有数据库沿用原密码。 |
| MinIO | 上传、修复和归档必需。可在系统设置中配置，或按下面的例子填写本机文件后重启。`--minio-container` 只尝试读取已有容器的凭据，不安装服务，不改变端口映射。 |
| 区块链 | 展示真实上链时设 `BLOCKCHAIN_ENABLED=true`，按已部署网络填 `BLOCKCHAIN_FRONT_URL`、`BLOCKCHAIN_CHAIN_ID`、`BLOCKCHAIN_GROUP_ID`、`BLOCKCHAIN_CONTRACT_ADDRESS` 和 `BLOCKCHAIN_SIGNER_ADDRESS`。签名私钥保留在 WeBASE。关闭时仍可修复、评审和归档。 |

以下为已有桶的示例。请替换两处占位值；端口使用 **S3 API**（通常 9000），不要使用管理控制台端口。若桶尚未创建，可提前创建，或给账号建桶权限并设 `S3_CREATE_BUCKET=true`。桶需允许该账号检查桶、上传和读取项目对象。

```dotenv
S3_ENABLED=true
S3_ENDPOINT=http://127.0.0.1:9000
S3_REGION=us-east-1
S3_BUCKET=reform-aifix
S3_ACCESS_KEY=替换为本机MinIO访问标识
S3_SECRET_KEY=替换为本机MinIO访问密钥
S3_CREATE_BUCKET=false
```

### 启动和配对

```sh
python3 run.py check
python3 run.py pair
python3 run.py start
```

`pair` 只生成 `.local/worker.env.local`，通过私密渠道单独交给 AI 同学。已有配对文件不重复生成，轮换令牌时先移走旧配对文件并重新配对。不要把后端 `.env.local` 发给其他人。

`start` 启动已构建的 Java 和两个 Harness 进程，Ctrl+C 关闭本组。Java 单独开发可用 `dev`；修改 Java 后运行 `build` 再 `start`。独立测试用 `test`。服务检查 `http://127.0.0.1:8080/api/v1/system/status`，未接入 Worker 时修复不可用是正常的。

## 三台机器如何相连

在后端系统上准备 SSH 服务和受限学生系统账号，产品岗需要本地与远程转发，AI 岗需要本地转发。保持脚本使用的 8080、8091、3000 默认端口，后端机的 3000 要留给产品岗回送网页。局域网只需开放 SSH；无需暴露数据库、存储、API 或网关。给另两人各自的 SSH 登录名、后端可达地址及端口。Ubuntu 虚拟机可使用桥接地址，或将宿主机端口如 2222 转发到虚拟机的 SSH 端口 22。SSH 系统账号与平台登录账号是两套账号。

`check` 只核对本机配置和构建文件。三岗启动后查看 [实际状态](http://127.0.0.1:8080/api/v1/system/status)：`api`、`database`、`storage`、`worker`、`harness` 均为 `UP`，`presetMode`、`repairAvailable` 均为 `true`。若 `storage` 为 `NOT_CONFIGURED`，先启用存储；若为 `DOWN`，检查端口、桶和权限。另请 AI 岗核验试拼件，产品岗实际上传一次。

产品岗连接后，后端机在 `http://127.0.0.1:3000/` 打开网页。AI 岗启动 Worker 后，在系统概览确认加入。创建参与人员、分配项目权限，确认原始文件、工作模型和候选文件可读。只有管理员、所有者或评审员可以采用。若设置了区块链，采用归档才会提交真实存证。

硬件同学使用扫描仪原厂软件导出文件，交给有上传权限的同学，通过网页导入；打印前下载已采用的完整模型交给切片软件，核对单位、尺寸、壁厚与支撑。平台不直接驱动打印机。
