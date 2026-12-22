# RE:FORM 原厂导出目录同步

可选的本机前台工具：等待原厂软件导出文件稳定，使用平台上传会话上传几何文件，保存断点并显示结果。它不控制扫描仪，不安装常驻服务，也不自动批准或执行修复。

采集命令支持 macOS/Linux，并提供 Windows 文件读取和本地锁适配；Python 3.11–3.13。仅支持 OBJ/STL/GLB/PLY 单几何文件，与平台GLB 和二进制 STL 256 MiB、其他格式 200 MiB、8MiB 分块上限一致。PLY 是有面网格，纯点云仍需先在原厂软件生成网格。OBJ/GLB 外部资源与材质的限制由平台继续检查；此工具不宣称已经同步纹理、MTL 或整个原厂工程。

## 安装与只读检查

在主项目根目录执行：

```sh
uv sync --project backend/capture --python 3.12 --extra dev --locked

uv run --project backend/capture aifix-capture \
  --dry-run --directory "/你的原厂导出目录"
```

`--dry-run` 不登录、不访问平台、不创建本机状态。它会对每个候选文件执行两次 stat 与 SHA-256，确认写入已经稳定。默认两次检查之间等待 2 秒；可用 `--stable-seconds` 调整，范围为 0.1–3600 秒。过大的文件会报告原因，空文件或仍变化的文件等待下一轮，不当成完整模型。

忽略隐藏文件、临时文件、非支持格式、符号链接和符号链接目录。默认不遍历子目录，显式添加 `--recursive` 才遍历实际子目录。每轮最多检查 200 个模型文件，请使用专用导出目录。

## 同步一轮

先在 Web 中建立项目并取得项目 ID。下面的团队账号与项目 ID 都需要换成自己的值。

```sh
uv run --project backend/capture aifix-capture \
  --once \
  --directory "/你的原厂导出目录" \
  --endpoint http://127.0.0.1:8080/api/v1 \
  --project 你的项目ID \
  --username 你的团队账号 \
  --units mm --up-axis Z
```

启动后在终端掩码输入密码。没有交互终端或不能掩码读取时会拒绝运行，不回退为明文输入。不会要求将密码写入参数或配置；密码、会话 Cookie 和 CSRF token 只在本次进程内存中使用。已有本机安全进程环境配置时可读取 `AIFIX_CAPTURE_USERNAME`、`AIFIX_CAPTURE_PASSWORD`，不要将密码写入源码、命令参数、日志或仓库。

远程平台必须使用 HTTPS；HTTP 仅允许 `localhost`、IPv4/IPv6 回环地址。端点不能含账号密码、查询参数或片段；不跟随重定向，不使用进程环境的 HTTP 代理，不关闭 TLS 校验。

`--units` 可选 `mm`、`cm`、`m`，`--up-axis` 可选 `Y`、`Z`。它们是原厂导出约定，工具不会自动猜测。GLB 按格式约定固定为 `m` / `Y`，与 Web 导入一致。其他格式在修改这些设置后会形成不同的上传元数据，不会覆盖旧资产。

`ASSET_CREATED` 只表示文件已经接入并由平台排队分析。实际解析失败、AI 方案、修复确认和评审仍在 Web 工作台处理，不能将“上传成功”称为“修复完成”。

## 前台持续检查

```sh
uv run --project backend/capture aifix-capture \
  --watch --interval 10 \
  --directory "/你的原厂导出目录" \
  --project 你的项目ID --username 你的团队账号 \
  --units mm --up-axis Z
```

同一时刻只传一个文件、一个分块。Ctrl+C 停止当前进程并保留会话；没有安装 launchd、systemd 或后台 daemon。`--interval` 为两轮之间的等待，范围 2–3600 秒。

对网络中断和平台 5xx 每个文件最多尝试 3 次，始终复用原幂等键/会话；达到次数后退出，等待人员检查或重新运行。401、403、404、409、413、429 停止当前批次，不持续重登或循环冲击接口。项目已归档、成员撤权、会话配额和过期等问题需要先处理，再手动运行。

退出码：0 为本轮候选全部接入或已经同步，2 为需要处理的配置/平台/连接错误，3 为 `--once` 中仍有等待稳定或被拒绝的文件，130 为人员中断。`--dry-run` 的退出码0只表示只读检查完成，具体数量仍以输出为准。

## 断点恢复与本机状态

默认状态位于 `~/.local/state/reform-capture/`，目录权限 0700，SQLite 与锁文件 0600；可通过 `--state-dir` 选择其他私有目录。同一状态目录只允许一个工具进程持有锁，避免并行完成同一记录。

记录按规范 API 端点、登录后的用户名、项目和原厂目录隔离。保存相对路径、文件大小、mtime、SHA-256、导入设置、幂等键、上传会话 ID 与创建后的资产 ID；不保存原文件内容、密码、Cookie 或 token。

再次运行时：

1. 重新检查原文件的 stat / SHA-256，与本机记录和服务端会话元数据比对。
2. 读取平台已确认的分块，核对本地对应块 SHA-256，只发送缺失块。
3. 如上次响应丢失，先读取旧会话或用原创建键重取会话，再幂等完成；不会因为网络结果未知而创建不同资产。
4. 上传前、过程中和提交前检查原文件是否变化；变化时不完成该文件，下一轮再等待稳定。旧部分会话保留到平台过期清理。
5. 已完成且内容/路径/设置相同的文件直接显示 `ALREADY_SYNCED`。改动文件内容或导入设置会产生新记录和新资产；不覆盖旧模型。

会话取消或过期不会自动换键复活。人员核对后可在原命令加 `--new-session`，仅为已取消/过期的会话明确申请新会话，已完成资产不重建。

不需要密码即可查看当前账号和目录的本机记录：

```sh
uv run --project backend/capture aifix-capture \
  --status --directory "/你的原厂导出目录" \
  --project 你的项目ID --username 你的团队账号
```

这里是本机记录，不能替代平台当前权限与远端任务状态；用户名应使用登录后平台返回的规范用户名。

## 验证

```sh
uv run --project backend/capture --extra dev python -m pytest backend/capture/tests
uv run --project backend/capture --extra dev ruff check backend/capture/src backend/capture/tests
```

默认测试使用真实临时文件和本机 HTTP stub，覆盖文件稳定、目录边界、断点、未知响应、Cookie/CSRF、限流/鉴权停止和状态权限；不访问业务平台。

已获授权且 API / MySQL / MinIO / Worker 运行时，可显式执行真实验收：

```sh
uv run --project backend/capture python backend/capture/tests/live_acceptance.py
```

此脚本使用主项目本机私有配置，仅为创建隔离的 `capture_*` 测试账号和项目；随后使用测试账号运行真正的 CLI。它会上传合成 PLY、两块 OBJ，验证真实规范化分析、跨进程续传、完成未知恢复、归档门禁；不调用模型、不控制设备、不修改其他项目。结果在忽略的 `.run/capture-acceptance/<runId>/report.json`，测试项目会归档保留来源证据。CLI 自身不会读取主项目管理员配置。
