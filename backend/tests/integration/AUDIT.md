# 独立联调审计记录

日期：2026-12-05。只记录独立审查和执行证据，不将开发Agent自测视为独立验收。

| ID | 发现与证据 | 修复状态 | 独立复核 |
|---|---|---|---|
| INT-001 | TaskService.list最初使用任务owner作为项目任务的可见条件，原任务创建者移出项目后仍可从全局列表获得结果；详情接口却拒绝。静态分支可直接证明权限不一致。 | 后端已改为项目关联任务统一按当前项目权限，owner条件仅用于无项目探针，并增加回归测试。 | 已通过真实API：移除实际上传者后，项目/资产/任务详情均不可读，全局任务列表不再返回其项目任务。 |
| INT-002 | 正确自助改密POST /auth/password在真实Cookie/JDBC会话下超过30秒后超时，API日志记录CannotAcquireLockException；旧实现同一@Transactional内先SQL删会话再HttpSession.invalidate，触发会话行锁等待。真实失败记录：`.run/integration-negative/28d38fe81b/report.json`。 | 后端将业务修改/会话删除放在显式事务中提交，再失效当前HttpSession，并新增真实HTTP+JDBC会话回归。 | 已通过真实API：正确改密204，旧会话读取项目401，新密码重新登录成功；随后删除账号也使会话失效。 |
| INT-003 | 首次迁移后旧admin display_name为空，PATCH仅启停时可能先返回400显示名校验；未造成管理员失效。 | 后端为旧账户添加displayName fallback。 | 全量复跑已验证自锁拒绝后ADMIN角色不变，新增用户仅启停等部分PATCH正确生效。 |
| INT-004 | Java路径username与actor大小写比较，可能与MySQL用户名CI查询不一致；多个ADMIN时需防大写自身路径绕过自锁。 | 后端改为比较数据库canonical username并忽略大小写；H2未知大写路径可404。 | 真实MySQL下临时ADMIN通过自身大写路径停用/降权均被拒绝，其他ADMIN仍可合法管理该用户。未改原始管理员。 |

脚本 `negative_api.py` 使用独立项目和随机账户；只把测试名称、资源ID、状态与错误类别保存到忽略的`.run`，不保存或输出用户密码、服务令牌或模型Key。脚本不调用模型，也不冒领共享队列。

最终完整真实API复跑报告为`.run/integration-negative/7a24fd3e9f/report.json`，13组全部通过：认证/CSRF、管理员自锁、用户唯一/密码规则、真实HTTP失败限流、大小写自锁、身份状态和密码/删除撤销会话、项目角色、非法上传与GLB外链、真实源hash/跨项目文件、移除创建者的任务列表/详情、VIEWER旧权限、内部token/租约、带资产项目删除约束。没有调用模型，也没有冒领共享队列。

独立下载几何复核已对主验收目录`.run/acceptance/0fd0b153b9/`执行：lid原始4925面、候选5858面，新增933面；边界37→0，非流形0，原有向面和顶点保留（比较容差1e-7mm）。报告`.run/integration-geometry-result.json`。该检查只证实几何与拓扑行为，不计算不可见缺失形状真值误差。

## 独立浏览器验收

本子Agent没有iab能力，已实际检查工具inventory，仅Chrome扩展可用；经主Agent确认后使用独立后台Chrome标签，不操作用户已有标签或Key管理页。Mac锁定未阻碍Chrome DOM与截图，无解锁或凭据恢复动作。

本轮截图目录为`.run/ui-independent-20261205-01/`，截图从浏览器实际捕获并保存相同JPEG字节，已打开检查。管理员密码仅从私有环境文件加载到内存，未输出到日志或截图。

| 步骤 | 实际操作与结果 | 证据 / 状态 |
|---|---|---|
| 1 登录 | Chrome独立新标签从未登录页输入现有管理员凭据，实际登录后读取团队项目；登录字段和视觉示意标识清楚 | `01-login-1512.jpg`；通过 |
| 2 项目 | 从项目菜单进入管理，真实新建“浏览器独立验收-LID-719364”，进入空项目引导 | `03-project-workspace-1512.jpg`；通过 |
| 3 上传接力 | Chrome原生filechooser.setFiles被扩展“Allow access to file URLs”权限阻挡，未改扩展权限、未用API或页面注入伪造文件选择。主Agent在IAB中对同一项目实际执行文件选择→命名→mm/Z→核对→上传分析，然后交回assetId | Chrome阻碍截图`04-upload-file-picker-limit-1512.jpg`；IAB接力截图`.run/ui-acceptance/08-real-upload-analysis.jpg`已只读打开复核；不能称为子Agent独自完成上传 |
| 4 分析与边界 | Chrome导航到真实新资产，看到4925面/2482顶点/37条开放边；选择B001并填写保护原几何的平面修复目标 | `07-real-analysis-boundary-1512.jpg`；通过 |
| 5 AI草案 | 仅点击一次生成，等待真实Harness任务完成，返回绑定版本的planar_patch_v1与实算平面依据；阅读假设并勾选确认 | `08-ai-draft-confirmed-1512.jpg`；通过 |
| 6 实际执行 | 点击确认方案并执行，观察排队和真实任务完成；新候选出现琥珀补片，质量记录新增933面、边界37→0、原顶点位移0，并明确无真值/未做壁厚自交 | `09-real-candidate-quality-1512.jpg`；通过 |
| 7 对比 | 点击对比评审，双视口真实显示缺损输入与新候选；在左视口拖拽后两侧相机同步变化 | `10-comparison-1512.jpg`、`11-comparison-camera-sync-1512.jpg`；通过 |
| 8 矮窗与窄屏 | 1024×600面板收起后双模型与底部工具/轨道可见；390×844采用输入/候选切换，展开评审后能填写意见并看到完整采用按钮 | `12-comparison-1024.jpg`、`13-comparison-390.jpg`、`14-review-form-390.jpg`；通过 |
| 9 采用归档 | 在390窄屏填写明确合成验证意见，点击采用并归档、再次确认；UI变为已采用/已归档并出现只读意见 | `15-adopt-confirmation-390.jpg`、`16-archive-list-1512.jpg`；通过 |
| 10 归档核对 | 打开归档详情，实际渲染JSON包含原始/工作/候选血缘、修复任务、规划执行、gpt-6.1-sol、Harness0.2.3a3、工具名和人员意见；只从渲染pre提取副本，不做HTTP fetch | `17-archive-details-1512.jpg`、`archive-manifest-rendered-ui.json`；通过 |
| 11 下载边界 | Chrome点击实际下载清单链接后，waitForEvent(download)超时；随后官方locator.downloadMedia也超时，已停止尝试。不能据此宣称Chrome下载落盘成功；交主Agent在IAB补正常UI下载验证 | Chrome下载事件不可观察，明确保留限制；没有改权限或以脚本fetch冒充UI下载 |
| 12 用户只读 | 真实22条用户记录翻至第2页；搜索qa_7a24fd3e9f后返回4条并回第1页；打开资料查看并取消，没有创建/修改角色/密码 | `05-users-search-1512.jpg`、`06-user-details-readonly-1512.jpg`；通过，用户写操作另由真实API负测覆盖 |

业务标识：

```text
projectId: 317d74f9-74fd-4f19-8ef2-b00f424cdd58
assetId: bb7dc690-fa60-4457-bc79-763917ad1447
sourceVersionId: d8769cf6-1762-47fd-8af4-a9a3f11970aa
inputVersionId: f23bb5cc-6392-4e73-8e81-a124a93a110a
planId: 3e1973ce-9219-4606-80b6-3e46bca52eed
repairTaskId: bbbdceda-8ba3-4a39-b3e3-a91f6047fd03
candidateVersionId: 4955bdd7-1115-4cba-af12-05336c79f8c3
archiveId: b7d7a847-fa9f-4a6e-ac0c-c417c8cd1117
```

最终浏览器页为`http://localhost:3000/?page=archives&project=317d74f9-74fd-4f19-8ef2-b00f424cdd58`。临时viewport已reset，不保留对用户其他标签的控制。

发现的UI问题：

- Dialog最初贴左上角（截图02、06）。前端修复后，390×844采用确认框为x16/y302.8/宽358/高238.4，1512×740归档详情居中且能滚动（截图15、17）。已独立复核修复。
- 候选待评审时右上角显示原枚举`AWAITING_REVIEW`（截图09–14），已交主Agent补中文映射，不能将当时截图说成已修复版本。
- 本次观察了字段标签、明确的必填/禁用反馈、focus外观和原生`:modal`状态；没有完成全键盘、读屏或完整无障碍合规验收。

## 三组下载几何独立复核

对`.run/acceptance/90e7bdcaef/`重新解析实际下载的OBJ，而非只信质量JSON：

| 输入 | 原始面→候选面 | 新增面 | 边界边 | 非流形边 | 原有向面/顶点 |
|---|---:|---:|---:|---:|---|
| lid | 4925→5858 | 933 | 37→0 | 0→0 | 保留 |
| holder | 19860→27228 | 7368 | 90→0 | 0→0 | 保留 |
| paperweight | 4238→5952 | 1714 | 114→0 | 0→0 | 保留 |

位置比较容差1e-7mm；实算计数与报告before/after一致。证据`.run/integration-geometry-result.json`。本检查不计算原貌或制造精度。

隐藏非对称评估在独立阶段只读完整参照，未发送Worker/模型，也未运行历史实验：03与04的损坏输入字节完全相同；线上镜像候选maxX=22mm，隐藏参照maxX=28mm。因此隐藏参照最右极值点到任一候选点的几何距离至少6mm（X方向极值下界），不是P95或完整表面距离。候选仍是水密网格，production正确标记`hasGroundTruth=false`、`shapeAccuracy=NOT_EVALUATED`。证据`.run/integration-hidden-asymmetry.json`，证明“水密”不能替代缺失形状真实性。

对170份第一方源码和当前文本日志进行了真实私密值的内存精确比较，未发现输出模型Key、服务令牌或本机密码；只输出文件数/泄漏文件名列表，不输出值或秘密哈希。私有`.env.local`权限600。截图经实际查看未出现密码或Key。

## 主Agent补充：正常UI下载与退出

Chrome下载事件限制保留；主Agent随后在IAB通过正常归档UI分别下载清单与候选OBJ。清单解析包含source、planningExecution及版本来源链；候选236723字节，有实际面数据，SHA256为`178c88568013c0fe997018400b103fa4318d983f633b8f7adda46fefb305bd41`。本机证据为`.run/ui-acceptance/browser-download-report.json`及相邻下载副本，不以脚本fetch代替浏览器下载。之后点击登出，页面回到登录页。中文“待评审”映射已由主Agent补入源码，原截图仍反映修正前状态。

## 原Demo接线与原生Web补充验收

本轮主Agent在IAB通过原Demo组件完成新的真实上传/分析/规划/确认/修复/采用/归档及正常下载，证据`.run/ui-parity-20261205/`；新资产`4b04ab4e-9b59-4341-9119-2875dabed5cb`，归档`70ba048a-b7a4-43de-8866-a545e8c0c27b`。原UI已复测1512/1024/390窗口，原滑块选区无限更新与锚点反馈在实际操作发现后修复。独立源码复核确认正式入口确实渲染原页面，不是另写外壳或调用演示完成逻辑；新增来源链4项行为回归。

原生Web独立负测脚本`native_profile_negative.py`绕过前置网关，验证官方运行时非owner身份拒绝真实prompt、cancel、会话/工作区/设置写；文件、终端和插件修改不可访问。`settings/describe`只读元数据用于原版客户端启动，其响应内存扫描未发现私有值。报告`.run/native-profile-negative/8dcd2f9631/report.json`。

真实Java/网关测试`native_console_negative.py`覆盖ADMIN/MEMBER/匿名/CSRF、当前项目有效性、来源/Host/路径/RPC混淆、内部凭据隔离及已连接idle WebSocket降权撤销，最终报告`.run/native-console-negative/1095ad32b1/report.json`。临时用户与项目清理，原管理员凭据未改，无模型调用或队列领取。修复了共享HTTP cookie jar可能串会话，以及RPC路径白名单不匹配原生路由两处问题。

主Agent随后从原工作台发起一次实际gpt规划，在官方Web对话与轨迹查看真实输入、`get_asset_analysis`、`get_repair_methods`与草案，最终Viewer重启后仍能读取同一原生会话。证据`.run/ui-parity-20261205/native-ui-report.json`及`23-native-harness-after-restart-1280.jpg`。旧任务日志未补造，测试会话未混入实际历史。iframe不是强安全隔离边界，本次限制依据Java有效身份、固定原装代码与网关/原生RemoteAccess。
