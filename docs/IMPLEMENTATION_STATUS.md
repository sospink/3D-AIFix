# 实现状态与验收证据

更新：2026-12-06。本轮从工程基础推进到有权限、有真实文件和真实计算的内部试点闭环。计划见 [PLAN](PLAN.md)，任务台账见 [TODO](TODO.md)，接口见 [CONTRACTS](CONTRACTS.md)，独立审计见 [AUDIT](../tests/integration/AUDIT.md)。

## 六小时完善批次的当前状态

下文按时间保留历史验收记录；本节与TODO反映当前能力。V1—V8已在源库实际应用并冻结。

- 原四步向导支持8MiB分块、暂停、刷新后重选文件续传和幂等完成。实际17MiB输入经浏览器续传→新分析→一次Harness推理→CPU修复→评审→完整ZIP下载通过；另有PLY实际全链通过。证据见TODO的UPLOAD/PLY条目。
- PLY有面ASCII/binary大小端、输入网格结构与采样诊断、完整冻结流程ZIP、可选原厂导出目录CLI均已实际验收。PLY不等于纯点云曲面重建，目录工具不控制扫描仪。
- V7新增四角色×六文件类别访问策略。Java逐内容接口及ZIP校验当前权限；原成员页保存/恢复/冲突草稿、模型撤权清除与390px内部滚动通过。Java105项、前端82项及构建、独立API12组通过，`.run/download-policy-negative/a1ee065af5/report.json`、`.run/six-hour-20261206/policy-ui-report.json`。原已交付字节无法撤回。
- 最新V8冷备保存24表/220对象/87292366字节，当前四镜像恢复至新建无公开端口internal网络，通过逐表/对象校验、登录/ZIP、实际缺面网格上传→CPU分析→三份产物hash、文件策略、图像路线默认关闭503、CPU探针/Harness注册；源库与源桶未覆盖，沙箱清理。`.run/recovery-v8-final-v2/report.json`。旧校验镜像第一次安全中止的`.run/recovery-v8-final/report.json`保留，重建后同备份通过。运维51项测试；冷备不含私有环境、Native Viewer本机JSONL或原厂工程，需单独保管。
- 已改进菜单、弹层和命令面板的键盘焦点与任务错误反馈；18项实际浏览器检查见`.run/accessibility-ui-report.json`。这不等于完整无障碍认证。
- 直接工作台刷新区分未知会话与访客，不先闪首页/登录弹窗；`.run/six-hour-20261206/session-restoration-ui-report.json`。集中历史导航守卫在根入口卸载前处理浏览器Back/Forward，取消保留当前页和草稿，已管理的历史条目保留前进分支；程序内操作不重复询问。两个回归测试、真实成员页Back取消/确认/Forward及前进到首页取消通过，`.run/six-hour-20261206/history-guard-ui-report.json`。升级前未带索引的旧历史条目采用重建当前条目兼容，可能清除那一段旧前进分支。
- 合成规模基准9例通过。cProfile定位大量独立小边界的字典反复扫描，改为保持原插入顺序的一次遍历。100万顶点/333333独立三角面总处理49.692s→4.596s，分析47.139s→2.104s；该例峰值RSS454426624→498860032字节，仍在768MiB进程预算内。6种有效输入产物hash与几何/警告逐项不变，3种超限输入继续拒绝。Worker73项通过。证据`.run/performance-20261206/boundary-comparison.json`；这是本机单线程进程基准，未证明容器cgroup、真实扫描噪声或浏览器帧率。
- 随后独立构建当前Worker的Linux/arm64镜像，在真实cgroup v2的768MiB硬限制、swap=0、1CPU、只读根、network=none条件下跑6例。50万面4.59s/cgroup峰290.3MiB，100万顶点/333333独立三角6.30s/峰373.5MiB；重复面诊断与3种超限拒绝通过，memory.max/oom/oom_kill事件均未增加，测试容器已清理。证据`.run/performance-20261206/container-20261206-055548-1274b0acc8/report.json`，以外层实际cgroup/Docker采集为准，内层通用测量函数不探测cgroup。该证据覆盖几何pipeline及导出，不代表完整HTTP任务长稳或实扫精度/FPS。

可选参考图识别V8通过独立API7组、无模型租约负例9组及原UI同意→真实模型建议→人工引用；报告`.run/reference-vision-negative/fddd637562/report.json`、`.run/reference-vision-leases/33cb5d4708/report.json`、`.run/six-hour-20261206/vision-ui-report.json`。原UI请求`321c080e-ae11-484b-9664-075075c41996`保存r3 NOTE，原图/旧归档不变、视觉会话未进入全局Viewer。窄屏折叠卸载弹层的问题已通过稳定宿主修复，1280→390→1280实际保持同一窗口。随后真实API新规划的官方工具读取r3人工NOTE，再经CPU修复与采用归档`fcf35ce2-984f-4c33-9409-fe1e14e1697d`，9份ZIP文件逐项核验，933新增面/边界0/原顶点位移0；`.run/six-hour-20261206/vision-repair-chain/`。不是图像生成3D或真实原貌精度验收。

本批最终`pnpm check`464项及类型检查/构建通过（前端92、Java121、Worker73、采集35、运维51、Harness89、原生3），`.run/six-hour-20261206/final-check.log`。本机源服务已恢复，最终smoke日志`.run/six-hour-20261206/final-smoke.log`；部署边界与外部待办继续见TODO。

## 已实现范围

| 模块 | 实际行为与边界 |
|---|---|
| 认证与账户 | 当前首页内登录dialog、会话恢复/登出、CSRF、失败限制、当前密码校验、改密和旧会话撤销；真实JDBC会话验证 |
| 用户与角色 | 管理员搜索分页、创建/编辑/启停/删除/重置密码；最后管理员、自锁、大小写用户名与敏感字段保护 |
| 项目与成员 | 项目维护、成员与OWNER/EDITOR/REVIEWER/VIEWER；逐资源Java鉴权，移出成员不能再看到原任务 |
| 项目归档 | OWNER/ADMIN归档或恢复，revision冲突和活动任务门禁；归档后内容只读，保留历史下载与成员授权管理 |
| 文字方案模板 | 项目内搜索筛选分页、增改/启停/软删、不可变版本；工作台保存与应用，方案/任务/归档冻结当时模板 |
| 文件与版本 | OBJ/STL/GLB/有面PLY分块上传到本机MinIO，SOURCE原始字节与hash不变，CANONICAL与CANDIDATE独立保存 |
| 文件访问策略 | OWNER/EDITOR/REVIEWER/VIEWER×SOURCE/WORKING/CANDIDATE/REPORT/REFERENCE/ARCHIVE；当前授权、修订冲突与ZIP整包检查 |
| 实际分析 | Worker解析/单位与轴规范化、拓扑/边界/尺寸、每边界方法拟合证据、真实GLB预览及JSON报告 |
| Harness与模型 | 官方0.2.3a3运行时，官方llm-pi-ai适配本地gpt-6.1-sol；真实MESH_ANALYSIS、两个原生只读业务工具、结构化草案 |
| 实际修复 | 人工确认后执行平面/圆柱/已确认平面镜像；独立CPU进程，不读完整真值、不调用任意shell |
| 候选与检查 | 实际candidate/patch OBJ、GLB、质量报告；实算原几何保留、边界/退化/非流形/绕序；无真值明确标记 |
| 评审与归档 | 真实输入/候选比较、采用或驳回、权限检查、SOURCE与完整来源链、计划/模型/执行/报告/决定快照及下载 |
| UI与旧Demo退役 | ProductionApp复用原页面与组件；Live*仅数据/权限控制器；旧独立Demo已删除，旧查询入口回首页，合成fixture仅供测试 |
| 选区与参考 | 真实边界R/O标记、全局几何保留说明、版本revision；图片/文字/尺寸增改删与授权预览，方案/任务/归档冻结快照 |
| 可选图像建议 | 每次同意绑定单图/提供商/模型，官方SDK返回有界观察/不确定性/限制；人工编辑确认后发布普通团队NOTE，不自动规划或执行 |
| 运行状态 | MySQL8.0、已有Docker MinIO、Java、CPU Worker、Harness；PILOT模式，修复可用性来自实际注册能力 |

## 三组真实整链

最终批量报告为 `.run/acceptance/90e7bdcaef/report.json`，状态PASS，项目ID `cd643c21-4fcf-4aa2-89ad-c2cb0c197c39`。每组重新上传损坏输入，经实际分析、真实Harness/GPT规划、人工确认、实际算法、评审归档后下载新产物；未使用历史修复文件代替运行。

| 合成输入 | 方法 | 输入面→候选面 | 新增面 | 边界边 | 原始顶点最大位移 |
|---|---|---:|---:|---:|---:|
| 收纳盒盖 | planar_patch_v1 | 4925→5858 | 933 | 37→0 | 0mm |
| 笔筒 | cylindrical_patch_v1 | 19860→27228 | 7368 | 90→0 | 0mm |
| 椭圆镇纸 | mirror_patch_v1，用户确认x=0平面 | 4238→5952 | 1714 | 114→0 | 0mm |

三组quality均checksPassed=true、observedFacesPreserved=true、hasGroundTruth=false、shapeAccuracy=NOT_EVALUATED。这些数值来自受控合成输入，不能外推为MetroY Ultra扫描精度或不可见原貌误差。

## 测试与独立审计

- 首轮`pnpm check`通过75项测试与构建，历史日志`.run/verified-final-check.log`；本轮原UI和原生Web接线后的最终检查为100项，见下方最终检查及`.run/final-ui-harness-check.log`。
- 独立真实API负例13组通过，证据 `.run/integration-negative/7a24fd3e9f/report.json`，未调用模型。覆盖认证/CSRF、用户与项目角色、密码及会话撤销、MySQL大小写、自锁、非法上传、跨项目文件、成员移除、内部令牌与租约。
- 独立几何脚本重新解析三组下载OBJ，计数、原有向面与顶点保留均通过；隐藏非对称评估发现镜像候选与隐藏参照至少6mm极值点距离下界，并非P95或完整表面距离。证据在 `.run/integration-geometry-result.json`、`.run/integration-hidden-asymmetry.json`。
- STL与GLB也完成真实multipart上传、hash和规范化分析验证，证据 `.run/format-acceptance/report.json`。
- Chrome与IAB接力完成实际登录、上传、规划、确认执行、比较、采用归档；IAB经正常UI下载候选与清单并登出，证据 `.run/ui-acceptance/browser-download-report.json`。1512×740、1024×600、390×844布局复测通过；Chrome文件权限及下载事件限制保留在AUDIT中。
- MySQL V1—V5迁移已在本机执行且冻结；后续变更必须V6起。服务重启后，既有资产、任务与归档仍可读取。

## 审计中实际发现并修复

1. 已移出成员通过自己创建的任务列表仍可读项目结果：统一按当前项目权限，并补列表/详情一致测试。
2. 正确改密在真实JDBC会话中锁等待：业务事务先提交，再失效当前HttpSession，真实HTTP与多个CookieJar回归通过。
3. MySQL用户名大小写与路径比较不同造成自锁绕过：使用canonical身份比较；未改原始管理员密码。
4. 浮动评审面板遮挡候选、窄屏未收起、READY文案及长诊断代码溢出：浏览器复测修正；后续弹窗居中由独立UI检查。
5. 原分析只有方法目录，未给圆柱拟合量化依据，GPT正确返回manual_review：新增只读拟合测量，与执行复用同一拟合逻辑，算法版本1.1。
6. 轴向`-0.0`被上游严格无损JSON守卫拒绝：仅在传输副本规范为普通零，保留非零实测值与原始报告，真实原生运行时测试工具结果成功。旧拒绝记录保留，不伪装为成功。

## 初轮验收时的未完成范围（后续推进见顶部）

- MetroY Ultra真实扫描样件、噪声/薄壁/大规模处理性能和精度验收。
- 任意缺损的生成式补全、GPU、纹理/MTL资源保留、点云/PLY、ZIP和分块续传。
- 全局自交、壁厚、可制造性和无真值时的原貌误差。
- 任意空间画笔、复杂几何参数模板、企业组织/SSO/MFA、生产备份恢复演练。
- Docker镜像构建与容器内联调；当前只验证Compose语法，本机链路已实跑。

当前为团队内部验证的规则修复试点；正常开口不能自动视为缺损，拟合不满足前提或缺少先验时必须拒绝或转人工处理。

## 原Demo直接接线复核

上一轮业务链路通过，但另写的正式UI未满足产品设计。本轮直接复用TopNavBar、WorkspacePages、AssetLibraryPage、ImportWizardPage、AnalysisPage、StudioPage、RunDetailPage、ComparePage及其磁吸/空间/面板/工具/版本组件，不再维护另一套业务页面视觉。

浏览器在原四步向导上传新的残缺盖板，实际完成分析、边界选择、gpt-6.1-sol规划、人工批准、CPU补片、对比评审、采用归档和原生下载。证据`.run/ui-parity-20261205/ui-flow-report.json`及同目录截图/下载副本。候选5858面、新增933面、边界37→0；下载SHA256为`178c88568013c0fe997018400b103fa4318d983f633b8f7adda46fefb305bd41`，归档清单包含源文件、规划执行和完整来源链。

1512×740、1024×600、390×844复测无页面横向溢出；窄屏对比切换输入/候选，面板和版本轨道可操作。修复选区导致滑块布局无限更新、几何锚点遥测反馈和已归档模型进入分析时的版本选择。来源链隔离、原组件业务绑定、控制台路径与实际启动判定加入默认测试，当前前端33项通过；原生Web独立验收见下节。

## 官方Harness Web验收与最终检查

已接入原装Web的会话树、对话与工具轨迹，通过原项目导航进入ADMIN全局只读诊断。新实际规划任务`d16baf17-d656-40a4-8fe2-7809ccfb2143`产生官方v4 JSONL；浏览器实际显示`get_asset_analysis`、`get_repair_methods`结果及gpt-6.1-sol草案，重启Viewer后仍可读取。证据`.run/ui-parity-20261205/native-ui-report.json`与`23-native-harness-after-restart-1280.jpg`。该调用仅生成草案，未批准第二次修复。

独立实际负测通过：匿名/MEMBER/无效项目/CSRF/非法来源/路径与RPC混淆被拒绝；脱敏设置描述只读、不泄漏私有值，真实设置/会话/工作区变更拒绝；管理员降权后既有idle WebSocket约5秒关闭。报告`.run/native-console-negative/1095ad32b1/report.json`，直接原生权限报告`.run/native-profile-negative/8dcd2f9631/report.json`。

原Web客户端实际激活才显示就绪；修复禁用基础插件导致的启动失败，保留原框架所需服务但不授予修改权。原生进程按完整进程组退出，同端口重启与启动取消清理通过真实测试。iframe本身不作为安全隔离依据；限制来自固定原装资源、Java当前身份和网关/原生权限。

最终`pnpm check`已通过前端33、Java35、Worker14、Harness17、原生工具1，共100项测试及生产构建。日志`.run/final-ui-harness-check.log`。审计/用户的数据库默认时间改按MySQL实际epoch返回UTC，修复与归档相差8小时，不修改历史记录或数据库连接时区；实际API时间复核通过。

## 选区与参考资料实际验收（2026-12-06）

原工作台已接版本选区R修复/O保留开口/F全部已观测几何保护说明，及图片、文字、尺寸参考的真实增改删、预览和下载。MySQL V3实际迁移成功；并发写通过revision拒绝覆盖，读取保持一致快照。参考资料修改使旧草案失效，已执行方案、任务与归档保存原始快照；老计划未记录快照时明确返回null并要求重新规划。前端未提交选区草稿按账户/资产/版本恢复，收起面板不丢失，离开有提示。

`pnpm check`通过155项测试与构建，日志`.run/final-context-check.log`。独立真实服务验收12组通过，报告`.run/context-negative/8fa98f6fd9/report.json`。原页面实际上传资产`43d81a06-6f90-4406-9bf2-027d6893c7db`，三类参考进入一次真实gpt-6.1-sol/Harness规划，人工批准后CPU修复并采用归档`9f428539-5700-4ba1-bff2-87f09a31dc22`。独立只读核验6组通过：规划、执行、归档均为r6三参考；当前移除图片引用后为r7两参考，历史原图哈希不变。下载网格独立复算4925→5858面、新增933面、边界37→0、已有顶点位移0。证据`.run/context-snapshot/7efc66c451/report.json`及`.run/context-ui-20261206/`。

原生工具轨迹实际包含参考ID/hash/版本和`USER_PROVIDED_REFERENCE`标记，未发送图片像素、图片地址或图像输入。当前没有自动识图与任意空间保护画笔；尺寸为人工声明，不替代实测，不据此修改扫描几何。

## Kin OS 首页与业务视觉（2026-12-06）

用户明确指定Kin OS为新视觉基准。`/`现展示复制的完整原首页，四段滚动、点云、交互和文案保留；Sign in/主CTA连接真实工作区/导入，认证完成后保持目标入口。首页以独立文档运行，业务与Demo按需加载。源文件完整性有检查，原CDN素材依赖保留。

现有业务组件通过`kin-theme.css`、`KinNav.css`统一为灰黑玻璃导航、黄绿按钮、柔和卡片和连续圆角风格；表单、下拉、弹窗、标签、Tab和资产陈列同步调整。三维场景/补片色和用户权限/版本接口保留；Demo继续可对照。1512×740、1280×720、1024×600、768×650、390×844实际页面检查无水平溢出，参考图片、历史快照和工作台轨道可读可操作。首页点云实际显示、四段导航和Memory键盘切换通过，两个CTA均跳出首页到真实业务；页面未发现控制台错误。

最终`pnpm check`158项测试、类型检查和构建通过，`pnpm smoke`通过；日志`.run/final-kin-check.log`与`.run/final-kin-smoke.log`。截图与浏览器记录在`.run/kin-ui-20261206/`。当前规范见工作区DESIGN.md V1.2。

用户随后授权只更换首页文字，已适配RE:FORM的扫描模型接入、Agent规划、人工确认、几何修复候选及资产归档；保留布局、样式、资源、模型、动画逻辑与全部数值参数，示例图表明确标注。结构指纹与原模块校验确认仅显示字符串改变；桌面1280与窄屏320实际查看，中文标题无水平溢出，日/周/月切换和当前标签色保留。新一轮`pnpm check`158项通过，日志及截图`.run/home-copy-20261206/`。

## 项目归档与文字方案模板验收（2026-12-06）

V4保存项目状态、修订及归档人/时间/理由，归档与业务写统一先锁项目，活动任务阻止封存；业务写使用局部READ_COMMITTED事务，版本上下文读取仍保持REPEATABLE_READ一致快照。归档后Java拒绝上传、分析、规划、执行、评审、选区/参考与模板等内容变更，读取/下载和成员权限管理继续按当前授权执行。V5保存模板及不可变历史，计划冻结模板快照；同项目有效名称唯一，更新/删除严格核对revision。软删除后历史保留，有模板历史的项目不可删除。

模板只提供可编辑的文字目标和约束起点，不携带几何、其他模型边界、文件、算法参数或人工批准。工作台复用原页面、共享弹层和自绘下拉；覆盖目标需确认，应用/清除会撤销本机旧方案确认。历史展示使用当时快照，模板后续变更不会改写旧方案。Harness/Worker执行传输剔除templateSnapshot，实际目标文本正常传递。

最终`pnpm check`186项测试通过：前端57、Java64、Worker16、Harness47、原生工具2；类型检查和生产构建通过，仅保留现有Three包体积提示。`pnpm smoke`真实MySQL/MinIO/Worker探针通过，日志`.run/project-templates-20261206/final-check.log`、`final-smoke.log`。V1—V5冻结，后续迁移从V6起。

独立实际服务验收23组通过：核心API14组（含21类归档内容写拒绝）、排队/并发门禁3组、GUI结果只读复核6组。报告`.run/project-templates-negative/ddad6e5313/report.json`、`.run/project-templates-negative/39c89c48d4/report.json`、`.run/template-snapshot/a0dd4412de/report.json`。覆盖成员撤权、跨项目、模板历史、旧修订、归档/新任务竞争与并发上下文一致性。

原UI创建项目`9233858a-6f76-48b7-ae89-315f8be76e26`与资产`f2c0eed6-082b-4d27-a770-7aa1bb4724a8`，上传合成盖板、保存REPAIR边界、应用r1模板并真实规划。模板停用为r2后仍用原r1方案人工批准，CPU产生候选；归档项目验证只读后恢复，再对比评审采用，生成归档`e69577c9-1441-47fd-ac81-9d3d193e4d4b`。独立核对方案、两个任务及归档均冻结r1；原生v4轨迹实际读取网格，模型为gpt-6.1-sol。下载OBJ重新解析4925→5858面，新增933面，边界37→0，原面保留、原始顶点位移0；没有完整真值，不声明原貌精度。桌面1280×720与390×844截图在`.run/project-templates-ui-20261206/`。

用户追加要求已落实：首页导航的时钟、“修复 Agent 协作”状态及对应分隔线删除，业务顶栏时钟同步删除；无时钟节点不再创建定时器。实际首页与业务导航确认已无两项显示，首页点云、滚动与其他导航行为保留。

## 原页登录弹窗、统一导航与Demo删除（2026-12-06）

按用户追加要求，独立SignInPage改为共享Modal。首页一直由同一ProductHome实例承载，业务CTA只暂存目标，不改变地址或刷新iframe；真实认证成功后才写入目标路由。关闭/Escape保留原页滚动位置，忙碌、错误和会话连接失败都在弹窗内显示；移除误铺满屏的黑色外层和重复焦点描边。

首页九点图标与工作台链接新增间距。业务导航采用首页48px玻璃条、4px内距、40px控件、14px圆角，删除额外边框/阴影及重复字标；外层透明悬浮，内容保留导航安全空间，手机两行布局不溢出。原磁吸滑块、项目菜单、账号与采集行为继续保留。

旧独立`app/App.tsx`、Demo会话代码与专属测试、菜单入口均已删除；`?demo=1`只显示产品首页。合成数据迁入`test-fixtures`，正式组件不再导入演示项目列表。正式三维组件与用于实际上传验收的三组输入继续保留。历史验收章节描述旧演示的当时状态，不作为当前入口说明。

最终184项测试和生产构建通过，日志`.run/signin-dialog-check.log`；删除的2项是已移除Demo会话的专属测试。实际浏览器检查桌面与390px手机：滚动3024px后开关弹窗地址/滚动不变，错误认证反馈正常；临时MEMBER账号真实登录后才跳到原导入目标，账号已删除。正式导航computed style确认外层透明、绝对定位，玻璃条48px、border0、box-shadow none；窄屏scrollWidth等于clientWidth。截图在`.run/project-templates-ui-20261206/`的07—09文件。
