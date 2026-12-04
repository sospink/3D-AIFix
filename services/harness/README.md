# DeepSeek Harness 规划 Runner

固定官方 SDK/运行时 `0.2.3a3`。完整上游源码在项目根 `deepseek-harness/`，来源见 [上游记录](../../docs/HARNESS_UPSTREAM.md)。适配代码在本服务，未修改上游。

当前流程：登录用户提交摘要与目标 → Java 校验项目所有者 → MySQL `AGENT_PLAN` → 独立 Runner 领取 → 官方 Harness 原生工具调用与模型规划 → Python 与 Java 双重校验 → 保存待人工评审的草案。

资产版本模块尚未落地，因此 `assetVersionId` 当前只是调用方引用；分析一律标注 `USER_PROVIDED_SUMMARY`。不声称引用对应已入库网格，不接收原始模型内容，不执行修复，不自动采用结果。现有工作台仍是演示；前端仅增加 API 适配函数。

## 配置与启动

在项目根的私有 `.env.local` 中配置以下变量；不要提交或放入 `VITE_`：

```dotenv
HARNESS_ENABLED=true
HARNESS_TOKEN=
HARNESS_API_URL=http://127.0.0.1:8080
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com/anthropic
DEEPSEEK_MODEL=deepseek-flash
HARNESS_TIMEOUT_SECONDS=120
```

`HARNESS_TOKEN` 是与 Worker 不同的至少32字符随机服务令牌。模型ID需按账号 `/models` 返回值核对。这里使用 Messages API，不能把 OpenAI Chat Completions SSE 当作相同协议。

```sh
uv sync --project services/harness --python 3.12 --extra dev --locked
pnpm dev:api
pnpm dev:harness
# 只领取一次
pnpm dev:harness -- --once
```

修改 API 启用配置后需重启 Java。Key 缺失时 Runner 明确退出；Java 关闭时提交返回503。不要把进程启动视为模型调用成功。

## 已落实的执行限制

- 独立 Bearer 认证与 `/internal/harness/` 网关，仅能处理 `AGENT_PLAN`。CPU Worker 无法领取规划任务。
- 默认 shell、文件工具、会话日志上传、插件清单上传与自动模型重试关闭。
- 原生工具仅 `get_asset_analysis`、`get_repair_methods`，上下文绑定本次输入版本。摘要未经验证；工具不提供修复接口。
- 最多4次模型请求、8次工具调用，每次最多2048输出token；默认任务120秒，配置上限300秒。不是精确金额预算。
- 每次任务独立临时 HOME、工作目录和会话；SDK子进程只接收模型凭据，不继承数据库、S3、Worker或Harness服务令牌。
- 取消或续租失败后结束整个任务进程组，旧租约不能写入结果；规划任务最多尝试1次，避免自动重复计费。
- 草案必须明确人工确认、禁止GPU执行，输入版本、字段、方法、数量和长度均校验。结果及工具名经Java保存，原始临时会话在结束后删除。

本机子进程与工具白名单不是操作系统沙箱。对客运行优先使用 Compose 的 `agent` profile：非root、只读根文件系统、临时目录、无宿主目录和Docker socket挂载。容器构建和容器内联调需另行验证。

```sh
docker compose --env-file .env.local -f deploy/compose.yml --profile agent up --build
```

容器访问MySQL仍需单独受限账号，不能直接沿用localhost账号。

## 验证

```sh
services/harness/.venv/bin/python -m pytest services/harness/tests
node --test services/harness/tests/tools.test.mjs
pnpm check
# 会实际调用模型并产生费用；只在明确需要联调时运行
pnpm smoke:harness
```

自动测试实际启动官方打包运行时，使用本机 Messages SSE 测试服务，验证工具暴露、工具结果回传及结构化草案；不把测试服务标成DeepSeek云调用。真实调用证据记录在项目实现状态和私有 `.run/harness-smoke-result.json`。
