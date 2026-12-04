# API 基础契约

Java 地址默认 `http://127.0.0.1:8080`，Web 同源前缀 `/api/v1`。成功返回 `{"data":...}`；错误返回 `{"error":{"code":"...","message":"...","requestId":"..."}}`。

## 浏览器接口

| 方法 | 路径 | 状态与权限 |
|---|---|---|
| GET | `/api/v1/auth/csrf` | 获取 token 和 headerName，匿名可用 |
| POST | `/api/v1/auth/login` | 表单 username/password，需 CSRF；成功写入 HttpOnly 会话 |
| GET | `/api/v1/auth/session` | 当前账号与登录状态，匿名返回 authenticated=false |
| POST | `/api/v1/auth/logout` | 需 CSRF，成功 204 |
| GET/POST | `/api/v1/projects` | 登录后查询本人项目或创建真实项目，创建 201 |
| GET | `/api/v1/projects/{id}` | 只能读取本人项目，其他项目返回 404 |
| GET | `/api/v1/system/status` | 基础服务状态，不返回 endpoint/凭据；repairAvailable 固定 false，直到真实业务接入 |
| POST | `/api/v1/system/storage-probe` | 登录与 CSRF，写读并清理本项目专用测试对象 |
| POST | `/api/v1/jobs` | 仅允许 SYSTEM_PROBE；其他任务类型拒绝，不伪造修复 |
| GET | `/api/v1/jobs/{id}` | 仅创建者可读 |
| POST | `/api/v1/jobs/{id}/cancel` | QUEUED→CANCELLED；RUNNING→CANCEL_REQUESTED |

CSRF 在登录后可能轮换，写请求前重新获取。前端公共客户端位于 `apps/web/src/shared/api/client.ts`，不会把会话或永久凭据存到 localStorage。

项目创建参数：`name`（必填，最长120）、`description`（最长2000）。系统探针参数：`{"type":"SYSTEM_PROBE","payload":{}}`，payload 最大8192字符。

## Worker 内部接口

所有 `/internal/**` 使用 `Authorization: Bearer <WORKER_TOKEN>`，不创建浏览器会话。仅此无状态内部链不使用 CSRF；浏览器写接口仍启用 CSRF。

| 方法 | 路径 | 用途 |
|---|---|---|
| POST | `/internal/worker/heartbeat` | workerId + capabilities，登记活跃状态 |
| POST | `/internal/worker/tasks/claim` | 同上；无任务204，有任务200 |
| POST | `/internal/worker/tasks/{id}/heartbeat` | leaseToken 续租 |
| POST | `/internal/worker/tasks/{id}/complete` | leaseToken + result |
| POST | `/internal/worker/tasks/{id}/fail` | leaseToken + errorCode |

任务租约默认30秒，Worker 每约10秒续租；空闲轮询默认2秒。领取在短事务中使用 `FOR UPDATE SKIP LOCKED`，执行不占用行锁。过期任务最多重试3次，旧租约和取消后的回传返回409。重复完成不重复发布结果。

状态：QUEUED、RUNNING、CANCEL_REQUESTED、CANCELLED、COMPLETED、FAILED。该模块只验证框架任务，不代表资产、方案或模型候选已实现。
# Harness规划接口（2026-12-05）

`POST /api/v1/agent/plans`：需要登录、CSRF、项目所有者权限和 `HARNESS_ENABLED=true`。

```json
{
  "projectId": "已存在且属于当前用户的项目ID",
  "assetVersionId": "调用方版本引用",
  "goal": "补齐侧壁并保护开口",
  "analysisSummary": "用户提供的文字摘要，不代表服务端已经分析网格"
}
```

返回201：`{data:{id,status:"QUEUED",evidenceSource:"USER_PROVIDED_SUMMARY"}}`。关闭时503，无项目权限404，输入超限400。资产版本模块尚未落地，当前只绑定引用字符串，不声称已验证网格所有权或版本存在性。

`GET /api/v1/jobs/{id}` 复用所有者隔离的查询，`POST /api/v1/jobs/{id}/cancel` 取消。成功任务仅表示规划成功；结果 `status=DRAFT_REQUIRES_REVIEW`，`draft.requiresHumanConfirmation=true`。尚无自动批准、执行或采用接口。

内部Runner使用独立 `HARNESS_TOKEN`：

- `POST /internal/harness/tasks/claim`：只领取AGENT_PLAN，最多执行一次。
- `POST /internal/harness/tasks/{id}/heartbeat`：续租；过期或取消返回409。
- `POST /internal/harness/tasks/{id}/complete`：Java校验输入版本和草案字段后保存。
- `POST /internal/harness/tasks/{id}/fail`：失败码；不接受原始provider异常或凭据。

请求字段与Worker租约接口相同，两个网关的令牌及可处理任务类型隔离。`/api/v1/system/status` 新增 `harness` 状态；原 `repairAvailable` 仍为false。
