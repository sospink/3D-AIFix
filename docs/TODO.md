# RE:FORM 开发任务与验收台账

- [x] HARNESS-COLLAB-01 项目会话归属、资产版本绑定、历史任务映射和读写授权；验证两个项目隔离及连接中角色变更。
- [x] HARNESS-COLLAB-02 项目共享修复会话、操作员续写、成员只读订阅；独立资产咨询、真实模型回答及刷新恢复。
- [x] HARNESS-COLLAB-03 各角色导航 Agent 入口、原生 Web 输入框/消息流/历史定位、管理员插件配置和持久化。
- [x] HARNESS-COLLAB-04 五角色端到端实测、管理员插件启停、旧归档核验；本机和云端结果分别记录。权限矩阵及具体验收场景见 PLAN。

- [x] SCULPTURE-WORKFLOW 登记受限研究用途局部对应部件策略，从已导入残缺资产执行实际规划→批准→Worker→评审→归档/存证并验文件链；归档75170dc5，11份文件及链摘要MATCH，历史失败保留。
- [x] LOGIN-OVERVIEW 各角色显式登录成功后默认进入对应workspace；保持登录取消及已认证深链接行为，清理上一账号资产路由，五种角色真实浏览器验证通过，QA账号/项目已清理。

- [x] COMPLEX-STATUE-VIEW 将雕像残缺输入和实验补建结果作为两份明确命名的外部模型导入本机研究项目；真实分析、下载SHA256和正式工作台/资产库查看通过。未伪造正式修复候选、采用、归档或上链。

- [x] COMPLEX-STATUE-EXPERIMENT 公开雕像扫描模型的人工上肢缺损已实测局部对应部件补建：新增38260面，原几何保持、局部交叉/导出拓扑通过；接缝P95约32.4°，独立形状误差P95约8.7mm，尚不满足精细原貌恢复。GPT两轮自拒绝，失败与许可均保留，真实研究对照页可查看。
- [ ] COMPLEX-STATUE-REFERENCE 继续开发参考部件姿态/尺寸约束和局部配准、结构控制点、多候选及推测重建模式。当前复杂部件方法未登记正式策略；无参照独有部件、断头、纹饰和任意姿态仍未验收。
- [x] COMPLEX-P0-SCAN 原预处理链路已增加保边双边法向平滑、累计位移预算与轴向矩阵，实际工作版本、原文件hash及合成平面降噪/边界/UV保护通过；真实扫描精度另验。
- [x] COMPLEX-P0-FREEFORM 受控局部自由曲面薄板样条/四折观测留出与三角化、正式规划批准和原面板可调参数已实现；非周期倾斜输入实际HTTP通过，保留外轮廓与原几何，折叠/投影重叠明确拒绝。
- [x] COMPLEX-P1-QUALITY 接缝角、新增面非共享顶点局部交叉/预算及有限邻面采样间距已实现，导出再查；局部范围通过不等于全局精度/壁厚或制造性。
- [x] COMPLEX-P1-FEEDBACK V12真实任务反馈草案最多两轮、幂等/权限/并发/版本修订均测试；真实GPT反馈→批准→新候选通过，本例选择相同参数/几何，未宣称提升。
- [x] COMPLEX-ACCEPT P0–P1受控范围完整检查/构建、smoke、真实GPT/新算法/反馈链、角色/非法/冲突/失败恢复、桌面/390px通过；唯一方案与证据同步，真实设备扫描另验，雕像精细还原未冒充完成。
- [x] LOCAL-RADIAL-EXPERIMENT 仅从同源残缺花瓶推断环向结构并补全内外侧壁；GLB重新导入零开放边/非流形/退化面、原顶点和面保留，独立缺失区P95约0.106824mm。记录首版导出失败，展示最终实验候选与Tripo对照；33项Demo测试和完整检查通过。
- [x] LOCAL-RADIAL-INTEGRATE 当前受控环向方法已接入Worker/Java/Harness及原工作台，显式成对REPAIR范围、可选依赖就绪、病态/规模/留出拒绝、GLB重新读取门禁均实施；同源花瓶实际GPT规划→批准→Worker→S3候选→下载hash通过。本机已加载，云端未部署此升级。
- [ ] LOCAL-RADIAL-SCAN 对带噪声、非整齐截面、任意轴、非周期隐藏细节和真实扫描数据继续验证及改造；当前环向方法不作为通用物品修复算法。
- [x] REPAIR-UPSTREAMS 拉取PoinTr/AdaPoinTr、MeshXL、DiffComplete官方源码固定快照，保留许可证和提交索引；未安装预训练模型运行环境或声称已使用其权重。
- [x] GPT-ALGORITHM-TRIAL 使用现有gpt-6.1-sol实际生成Python算法并在无网络CPU容器运行：独立首版自检拒绝、GPT＋现有算法候选通过独立合成评价（缺失区P95约0.104998mm）；反馈改进请求408未自动重发。现有算法P95约0.106824mm，单例差异不作泛化结论。
- [ ] GPT-ALGORITHM-PUBLISH 将“GPT提出新算法→隔离验证→代码审阅→版本化登记”设计为正式功能；当前正式Harness仍只能规划已登记策略，禁止将独立代码实验冒充已启用的任意代码执行。
- [x] NATIVE-CLOUD-01 指定云主机直接部署：私有Java21/Python环境、既有MySQL/MinIO独立权限、Nginx3000和systemd自启动，不部署Docker或修改其他项目。
- [x] NATIVE-CLOUD-02 一致性冷备及首次空库/桶恢复，27表/27对象逐表指纹和SHA校验；五个账号、三组正式模型/归档/存证、真实Agent轨迹保留；迁移会话及旧Worker在线登记清除。
- [x] NATIVE-CLOUD-03 真实云端API上传/CPU分析/产物、浏览器四步分块上传、归档三维与ZIP、链与文件核验、匿名/角色隔离；校正HTTP UUID/SHA256及隔离子进程模块路径，693项完整检查通过。
- [x] NATIVE-CLOUD-04 实际增量发布复用上一版文件，仅传变化；约50MB Java包本次0字节传输。工作版本/私有环境/数据库/对象不由代码更新覆盖，活动任务门禁与失败回退保留。精确清理两个临时项目及资产，范围外指纹一致。
- [ ] NATIVE-CLOUD-MODEL 按用户后续指定模型配置云端规划；当前明确NOT_CONFIGURED，不宣称云端已完成新AI推理。
- [ ] NATIVE-CLOUD-TLS 用户提供域名后配置TLS、Secure Cookie及准确公网Origin；当前按要求使用IP/HTTP。

- [x] TRIPO-DEMO 新建独立实验目录，生成复杂合成缺损GLB及完整对照；网页手动选择GLB/OBJ/STL/PLY→本地预览→按钮提交云端分割/补全→实际结果对比下载。Key仅在忽略的私有环境文件，上传不触发付费调用；优先云服务器项目MinIO独立前缀与2小时签名GET，已验证下载摘要一致/匿名403。云端效果验收单独待完成。
- [ ] TRIPO-INTEGRATE 暂缓，用户选择自有本地算法主线。云端MinIO签名通道的真实分割/补全与候选下载已成功；当前花瓶输出尺寸改变约5.6–6.1倍，缺失/保留区距离及顶点保留失败，`NOT_ACCEPTED_FOR_INTEGRATION`。保留实验，不按接口成功认定精密修复通过。
- [x] TRIPO-LOCAL-COMPARE 同一损坏花瓶经本地正式上传/Worker分析/真实Harness规划复测；明确单边界后仍manual_review，原因是实测平面/圆柱不适配及无镜像先验。未启动CPU修复、未生成本地候选，不把拒绝执行记为修复成功；资产与方案保留供用户查看。

- [x] CONSOLE-READONLY-UX 原生只读首页改为已有记录选择，移除会误触session/create的工作区选择/消息输入；真实3条规划记录的对话与轨迹可读，写操作仍403，596项检查通过。
- [x] PRESENTATION-DATA 旧业务库/对象冷备、验证及清理，正式角色账号与唯一演示项目重建；三组原创带贴图日用品完整实际业务流程、归档ZIP逐文件hash及存证核验通过。
- [x] TEXTURED-GLB 静态单材质内嵌PNG/JPEG、逐面角UV保留，canonical GLB执行契约及候选/归档展示贯通；补片UV明确为推断；限制/安全/纹理接缝/几何保留检查通过。

- [x] MEMORY-IDENTITY 宿主机内存标注“含缓存”，独立展示当前API JVM分配并明确非RSS/非其他服务；人员图标与姓名同一行、用户名下一行。577项检查、6组真实接口、smoke及1280/390px实机验证通过，证据见实现状态。

## 角色分类导航（2026-12-07）

- [x] ROLE-NAV-05 精简模型/对比/导入及配置详情的重复导航入口；统一服务中断反馈，独立代理验证503、重试、恢复和筛选状态保留，桌面/390px检查及完整检查通过。
- [x] ROLE-NAV-01 当前平台/项目角色生成唯一导航目录，管理员/操作员/评审员/访客/所有者显示对应大类及流程入口。
- [x] ROLE-NAV-02 项目下拉只搜索切项目，头像菜单只个人操作；移除重复采集按钮和散落业务入口，命令搜索复用同一权限目录。
- [x] ROLE-NAV-03 缺项目/缺模型提示、归档只读、深链接高亮、项目角色变动关闭菜单；键盘、门户定位、减少动画及390px边界检查。
- [x] ROLE-NAV-04 5类真实登录检查、4个QA账号及空项目清理、完整检查/构建/smoke；无修复模型或链交易。证据见实现状态。

## 人员与权限统一（2026-12-07）

- [x] PEOPLE-PASSWORD 按用户要求统一至少6位、允许纯数字；前端/后端/初始化一致，真实六位创建登录/重置/个人改密和字节上限通过，最终564项检查及smoke通过。

- [x] PEOPLE-01 菜单与页面合并，创建账号时绑定多个项目角色，保留原用户编辑/启停/重置/删除及项目文件策略。
- [x] PEOPLE-02 服务端聚合搜索/项目/角色/状态筛选分页，非管理员项目隔离，批量授权事务与快照冲突保护。
- [x] PEOPLE-03 项目所有者仅维护自己项目的已有账号，禁止创建账号、修改平台权限或移除/转移OWNER。
- [x] PEOPLE-04 9项Java集成测试、8组真实MySQL、桌面/390px弹窗与角色选择/Escape、557项完整检查和smoke通过；临时QA项目/账号已清理，原失败记录保留。

## 管理员平台控制台（2026-12-07）

- [x] ADMIN-OV-01 V10真实监控采样、资源/账户/模型配置摘要、审计关注事项；管理员独立授权、密钥不泄露，真实API5组通过。
- [x] ADMIN-OV-02 原图管理员概览、7/30日及算力/存储/API切换、实际详情入口；遵循后续要求沿用共享导航，不保留专属导航外观。模型/系统配置为只读摘要。
- [x] ADMIN-OV-03 权限失效、NULL历史和分钟趋势、失败恢复、1584×992/1512×860/1280×720/390px；配置卡片完整展示、标签等宽、银白高光。原图并排及573项全仓检查、smoke通过，证据见实现状态。

## 角色工作概览与原型精修（2026-12-07，已验收）

- [x] OVERVIEW-01 项目级真实聚合接口：全量统计、7/30天零填充趋势、当前输入的方案/候选、阶段分布、近期动态；重查当前权限及文件策略，解决真实MySQL混合排序规则与业务时区问题。
- [x] OVERVIEW-02 REVIEWER使用评审工作区；EDITOR/VIEWER/OWNER及ADMIN使用观测台。访客只读，导入受实际权限控制，项目/权限切换隔离请求与模型。
- [x] OVERVIEW-03 原型卡片、按钮、图表、模型空间和缩略图精修；右侧流程接真实完成时间与候选对应方案，已认可的底部卡片保留。1584×992与1280×720桌面概览整页无纵向溢出，390px无横向溢出。
- [x] OVERVIEW-04 真实模型旋转/复位、输入/候选/对比、键盘分界、图表周期/图例/阶段筛选、对比路由刷新与空项目验证。模型切换竞争导致空白的失败已留证，按完整文件/视口/授权作用域修复后连续两轮切换通过。
- [x] OVERVIEW-05 539项`pnpm check`及smoke通过；7组真实接口验收通过。浏览器验收用的6个临时成员关系已移除、4个QA账号已停用，保留明确命名的8个合成CPU分析样件，不将其当作扫描精度或AI补全验收。

证据：`.run/workspace-overview-final-check-v3.log`、`.run/workspace-overview-final-smoke.log`、`.run/workspace-overview/4fee5d37b0/report.json`及`cleanup-report.json`、`.run/workspace-overview-ui/`。视觉对照与边界见工作区`docs/UI设计/工作概览/design-qa.md`。

## 业务页面背景与导航统一（2026-12-07）

- [x] UI-UNIFY-01 所有业务页面底色统一到工作空间`#141617`；归档保留原静态图片底座。
- [x] UI-UNIFY-02 删除概览专属导航外观，所有业务页共用资产库同款；左侧统一立方图标、RE:FORM名称和分隔线。
- [x] UI-UNIFY-03 实际桌面/390px查看、导航切换无样式分叉、名称可见且无横向溢出；535项全仓检查与构建通过，证据见实现状态。

## 归档展厅（2026-12-07）

- [x] ARCHIVE-SHOW-01 归档记录名称进入展厅，深链保存归档ID；读取冻结candidate，禁止回退到最新资产模型；原详情/下载/存证入口保留。
- [x] ARCHIVE-SHOW-02 保留参考首屏原静态底座、本地托管；三维几何独立旋转/缩放/复位和展示材质切换，桌面及390px实际查看。
- [x] ARCHIVE-SHOW-03 首次全仓检查被概览图表类型错误阻断，原记录保留；后续工作区修复后535项完整检查与构建通过，日志见实现状态。
- [ ] ARCHIVE-TEXTURE 通用贴图生成、自动UV与复杂纹理重建；受控GLB和OBJ/MTL资源包的多材质保留已由PILOT-INPUT-01扩展，补片UV仍为有前提的推断。

更新：2026-12-07。主Agent协调、审计并同步。建设范围见 [PLAN](PLAN.md)，接口见 [CONTRACTS](CONTRACTS.md)，执行证据见 [实现状态](IMPLEMENTATION_STATUS.md) 与 [独立审计](../tests/integration/AUDIT.md)。

`[x]`表示本轮内部试点已实现并验证；`[ ]`表示剩余工作，不以页面占位或排队成功代替完成。

## Agent运行台项目品牌适配（已验收）

- [x] AGENT-BRAND-01 外层图标、标题、iframe标题、状态和资源文案使用RE:FORM；任务显示为修复Agent规划/图像观察服务。
- [x] AGENT-BRAND-02 项目自有插件占用原生侧栏及空态品牌槽，停用官方品牌插件；启动标题、favicon和加载标识同步，不改上游快照/会话日志/只读权限。
- [x] AGENT-BRAND-03 实际1280px与390px检查SVG加载、旧品牌槽清零、重新连接和原轨迹查看；窄屏标题/状态分行，页面无横向溢出。
- [x] AGENT-BRAND-04 完整514项检查、真实运行台权限负例7组和smoke通过；wheel含品牌插件，不为品牌验收调用模型或上链。

证据：`.run/agent-brand-final-check.log`、`.run/native-console-negative/61361a040b/report.json`、`.run/agent-brand-smoke.log`。本批发布范围包括累计后端规范化、V9存证、品牌资产和开发约束；本机环境、运行数据、备份和IDE目录不入库。具体提交以main记录为准，镜像及V9容器恢复仍单独验收；下文未提交描述属于对应历史检查时点。

## 品牌标识及应用图标（已验收）

- [x] BRAND-01 重构立方SVG母版、RE:FORM轮廓字标、深浅底版本和应用图标，保持原灰黑/黄绿设计。
- [x] BRAND-02 首页、业务导航、登录适配；标签页SVG/16/32/48px ICO、Apple180px、桌面192/512px及manifest。
- [x] BRAND-03 资源访问/格式/尺寸验证，实际桌面/390px首页与工作区、390×600登录焦点/Escape检查，512项完整检查通过。

资源`apps/web/public/brand/`、生成脚本`scripts/generate_brand_assets.mjs`、规范位于工作区`docs/UI设计/品牌标识规范.md`。截图/测量`.run/brand-ui/`，最终日志`.run/brand-final-check.log`。首次旧首页保护因授权品牌更新失败，现仅对明确品牌槽做精确回退规范化，原布局/动画哈希仍严格校验，失败日志保留。运行不依赖sharp或生成器，未提交/推送或重建镜像。

## 后端规范化重构（已验收，接口保持兼容）

- [x] REFACTOR-00 冻结当前工作区与V9基线，现有完整499项检查通过，`.run/backend-refactor-baseline.log`。
- [x] REFACTOR-01 认证、用户、项目及系统：薄Controller、业务Service、真实MyBatis-Plus持久层与明确类型。
- [x] REFACTOR-02 资产、版本、修复、任务、评审及归档：拆分职责，SQL归入Mapper，保留事务/租约/快照。
- [x] REFACTOR-03 上传、上下文、模板、识图、文件策略与存证：持久层迁移及权限/清理/材料哈希兼容。
- [x] REFACTOR-04 统一modules目录、Spotless/AOSP四空格格式、状态类型和5项架构约束；接口字段、错误及分页不变。
- [x] REFACTOR-05 完整检查、实际MySQL/MinIO及执行器联通、三种修复链路与旧归档/存证读取核验。

本轮不改前端协议、不改V1—V9、不补录历史存证、不提交或推送。流式文件、OpenAPI和请求追踪留到下一批。

最终`pnpm check`512项通过（前端95、Java159、Worker73、采集35、运维58、Harness89、原生3），含格式检查和生产构建，`.run/backend-refactor/final-check.log`。Java清理旧编译产物后重新测试通过；新增架构约束、NULL/LEFT JOIN、固定响应及非法产物ID回归。真实38个接口/历史材料hash严格比对PASS；创建验收数据后仅排除新增项目/用户，再核对所有既有值和hash仍PASS，`.run/backend-refactor/public-contract-existing-records-report.json`。

真实负例61组通过：基础权限13组`.run/integration-negative/79b3175ba3/report.json`；分块/PLY13组`.run/upload-sessions-negative/ff24133c97/report.json`（未运行可选到期时间fixture分支）；文件策略12组`.run/download-policy-negative/268fd48a84/report.json`；项目/模板14组`.run/project-templates-negative/e53087068d/report.json`；无模型识图租约9组`.run/reference-vision-leases/9ec2cbdfcb/report.json`。测试仅使用隔离验收数据。

盖板、笔筒实际全链分别PASS，首轮报告`.run/acceptance/17570282fa/report.json`整体FAIL保留：镇纸规划因上游`PI_AI_ERROR / Upstream HTTP/2 stream failed`中断。随后显式单独镇纸重验PASS，`.run/acceptance/f5b74bfda6/report.json`；不修改付费任务自动重试策略。三例均真实上传→分析→Harness→CPU→评审→ZIP。期间仅在API进程关闭自动存证，之后恢复原配置；三份新归档仍NOT_REQUESTED，没有补录。

旧V9交易/区块9未变，链与8文件MATCH，历史payload/manifest hash不变，`.run/backend-refactor/preservation-report.json`。核验仅查询链与文件，经原verify接口更新本机核验元数据，没有发起新链交易或修改旧文件策略。最终源服务smoke通过，API/MySQL/MinIO/Worker/Harness均UP，`.run/backend-refactor/final-smoke.log`；API和Harness已恢复。镜像未重建，此证据不等同新容器或生产部署。

- [ ] REFACTOR-NEXT-01 模型/资源包流式读写与受限并发内存验收，保留下载前后的当前授权检查。
- [ ] REFACTOR-NEXT-02 OpenAPI机器可读契约与接口文档一致性检查。
- [ ] REFACTOR-NEXT-03 请求追踪ID贯穿响应和服务日志，不记录凭据或模型敏感正文。

## FISCO BCOS归档存证（已验收）

- [x] CHAIN-01 Solidity0.6.10合约、源码/ABI/字节码/编译设置、7项真实本地EVM测试，写入者/幂等/冲突/不可改写约束。
- [x] CHAIN-02 指定WeBASE IDE独立reform目录上传、编译、admin部署；链1/群组1，合约`0xe21ee051847765835d0c2174ed3211f6b4704a2f`，部署区块8，真实回执已核对。
- [x] CHAIN-03 V9原子归档任务、不可变材料、固定目标、Java定时领取/续租/超时对账/退避与失败重试；链故障不回滚本地归档，不新增MQ。
- [x] CHAIN-04 状态/材料/核验/重试接口、权限/CSRF/字段白名单、当前文件策略、ZIP材料/回执/索引。
- [x] CHAIN-05 原归档卡片和详情、状态/失败反馈/轮询清理/复制/下载/核验及390px适配，保持原视觉布局。
- [x] CHAIN-06 新盖板实际上传→一次Harness规划→CPU修复→人工采用→归档→自动上链→8文件核验及ZIP；独立真实API7组及浏览器通过。
- [x] CHAIN-07 备份增加V9存证与归档关系检查并保留V8兼容，运维58项测试通过；方案/接口/部署说明同步。
- [ ] CHAIN-DEPLOY-01 发布时重建Web/API与运维校验镜像，补V9容器备份恢复验收；本机服务与链已验收，未声称新镜像已交付。

真实上链交易`0x321a6c619d66b626ec4ba93bdd75ab3f50a8ec294cea9ceb8979ad365f3510af`，区块9，归档`ee9d24d0-eafc-4c04-91ea-65b7969a237f`。证据`.run/blockchain-evidence/ba5b7c0071/report.json`7组PASS、链/文件MATCH，原manifest不变。历史不补录，私钥只留WeBASE。

最终`pnpm check`499项通过（前端95、Java146、Worker73、采集35、运维58、Harness89、原生3），`.run/evidence-final-check.log`；合约另7项通过。最新API重启后smoke通过，`.run/evidence-final-smoke.log`；独立再核验7组PASS，`.run/blockchain-evidence/f0c9974187/report.json`，仍为首次区块9/原交易，未新增链交易。数据库16条归档仅1条CONFIRMED。首次全量检查暴露H2毫秒精度舍入导致的立即领取偶发空读，已按TIMESTAMP(3)截断时钟重验，原失败日志保留。V1—V9已冻结，后续V10。

## 最新本机跟进（2026-12-06）

- [x] 登录弹窗去除线框与多余说明，保留原页面弹出和焦点交互。
- [x] UI-CORNER-01 工作概览/待办/项目/归档行列表裁切悬停背景，首尾行继承内缘圆角并保留内侧键盘焦点；来源筛选统一14px外框/10px按钮，搜索框与模型卡片绘制层圆角对齐。实际桌面悬停、来源切换、紧凑列表、390px工作概览和下拉浮层检查通过，无页面横向溢出；`pnpm check`466项及最终构建通过，日志`.run/corner-polish-check.log`、`.run/corner-polish-build.log`。
- [x] 按用户要求维护本机管理员密码并撤销旧会话；已存在管理员时不再因未使用的初始化密码校验阻止启动，新管理员仍校验初始化要求。实际重启和登录通过。
- [ ] RELEASE-LOCAL-01 若发布最新本机改动，先提交推送，再重建并复验受影响的Web/API镜像；本次进度审计不执行推送或发布。

最新完整`pnpm check`466项通过（前端92、Java123、Worker73、采集35、运维51、Harness89、原生3）及类型检查/构建，日志`.run/admin-password-full-check.log`；实际服务smoke通过，`.run/admin-password-smoke.log`。六小时批次已推送至main的`0dfef24a565f42382c042e5f9b92febbbe4335f0`，随后登录样式与管理员启动修复尚未提交；已有V8容器验收不覆盖这些最新本机改动。

## 六小时完善批次（已交付）

用户授权：2026-12-06，按当前方案/计划/TODO持续完善六小时。工作按完整链路验收，不以耗时或测试数量替代实际能力；外部硬件/算力依赖保留边界。

- [x] UPLOAD-01 V6上传会话、当前权限与归档门禁、本人隔离、hash元数据与幂等键冲突、过期/取消及暂存清理。
- [x] UPLOAD-02 分块大小/index/hash校验、重复块一致性、缺失块恢复、并发完成只创建同一资产/任务、整文件hash复核。
- [x] UPLOAD-03 原四步导入接真实进度/暂停/取消/恢复，刷新后重选原文件并按用户/项目隔离草稿；加载、网络失败、会话失效与过期恢复。
- [x] PLY-01 有面PLY ASCII及binary大小端真实解析、前端几何预览、单位/轴向和实际规范化分析；点云/非法或超限网格拒绝。
- [x] PLY-02 三角与受限四边面实际算法链路、颜色/法线保留边界、独立格式负例与真实上传/下载复核。
- [x] EXPORT-01 不可变归档ZIP含来源、输入、候选、补片、报告、方案、决定、参考与索引；hash/大小校验和安全路径。
- [x] EXPORT-02 当前权限/归档可读、历史引用一致性、丢失/损坏文件失败、规模/并发限制、下载UI与实际ZIP独立复核。
- [x] INPUT-QA-01 重复三角面/绕序/退化等真实结构诊断、未引用顶点/多部件说明、边长/面积/边界采样分位数；Java与Worker均阻止坏网格自动修复，原工作台展示证据。
- [x] CAPTURE-01 可选macOS/Linux原厂导出目录CLI，稳定性检查、显式单轮/持续运行、只读检查、私有断点与文件变化/权限/未知响应处理；不控制设备。
- [x] PILOT-OPS-01 当前V8四服务镜像构建与隔离联通、联合备份恢复工具及真实源数据演练；后续变更仍需重新构建和演练。
- [x] A11Y-01 已明确的导航菜单/命令/弹层键盘焦点、登录错误关联，以及实际任务失败中文原因与恢复入口；不等于完整无障碍认证。
- [x] POLICY-01 V7项目角色×文件类别访问矩阵、当前权限独立强制、revision/审计及已归档项目安全策略维护。
- [x] POLICY-02 原成员页矩阵与有效权限、模型/参考/完整ZIP权限反馈、失败/冲突/缓存清理及独立负例/GUI验收。
- [x] VISION-01 显式同意后单张参考图经官方Harness识图，严格结构化建议、当前权限/租约/源hash/revision与取消门禁，不写入全局原生查看日志。
- [x] VISION-02 原参考区域查看历史、人工编辑并明确引用为NOTE；结果不自动用于规划，幂等、防冲突、撤权与删除后历史只读，实际调用及GUI验收。
- [x] PERF-01 合成规模基准、定位已确认瓶颈并保持边界编号和原几何语义，独立比较优化前后；不外推真实扫描/容器内存或浏览器帧率。
- [x] SIXH-AUDIT-01 本批新增模块独立API/浏览器验收、完整检查与smoke、文档/限制/剩余任务一致；外部样件/GPU/生产部署范围保持未完成。

最终`pnpm check`464项通过（前端92、Java121、Worker73、采集35、运维51、Harness89、原生工具3）及类型检查/生产构建，`.run/six-hour-20261206/final-check.log`。私有配置、备份与运行数据仅留本机，不纳入源码提交。原Kin页面、导航、模型空间、面板和动效继续复用。

最终源服务`pnpm smoke`通过，任务`70695685-ce6e-41ca-912b-787df15ead1a`实际COMPLETED，MySQL/S3/API/Worker/Harness均UP、repairAvailable=true；`.run/six-hour-20261206/final-smoke.log`。前端3000、API8080及执行器均已恢复运行。

首批代码检查278项通过（前端71、Java90、Worker68、Harness47、原生工具2），日志`.run/six-hour-20261206/phase1-check.log`。后续目录工具35项、运维41项、前端键盘与失败反馈76项分别验证；最终总数以本轮冻结后的完整check为准。

真实证据：上传14组`.run/upload-sessions-negative/3d0aadd185/report.json`；旧归档ZIP两份`.run/archive-export-independent/cac40941a6/report.json`；终态27个上传会话MinIO暂存前缀均为空`.run/six-hour-20261206/staging-physical-cleanup-report.json`；目录同步6组`.run/capture-acceptance/c8dda21f9e/report.json`。V6已实际应用并冻结。

原UI对17MiB合成盖板先确认8MiB再暂停，刷新、重选原文件后仅补缺失块，进入真实分析、一次Harness规划、CPU修复、评审归档并实际下载ZIP。资产`c60f7ac7-410f-40d4-aa16-6e36fe6feae0`、归档`7df9c1d6-74a3-435d-97c0-1cbefa7c39d8`；8个文件逐项校验，候选5858面/边界0，报告与桌面/手机截图`.run/six-hour-20261206/ui-flow-report.json`及同目录。另一次PLY实际模型调用/修复/评审/ZIP通过`.run/acceptance/d0d44ef20d/report.json`。超长OBJ注释被拒绝的失败记录保留，不伪装成功。

真实冷备`.local/backups/backup-20261205T205453Z-d0d81036`保存22表/186对象/84237339字节，目录0700/文件0600；V6恢复+四容器联调PASS报告`.run/six-hour-20261206/container-recovery-v2-report.json`。所有恢复对象位于新建internal网络，无公开端口；逐表行指纹和对象hash一致，再验证恢复后登录、既有归档ZIP、容器CPU探针与Harness注册，未调用容器云模型。源库/源桶未覆盖，沙箱已清理。首次工具权限和204解析失败证据保留。

V7已应用并冻结。Java105项、前端82项及构建通过；独立真实API12组通过`.run/download-policy-negative/a1ee065af5/report.json`。原成员页实际保存OWNER的WORKING/ARCHIVE拒绝，工作台canvas清零、归档明细/清单/ZIP入口不可用；恢复后canvas重新加载。双标签真实revision冲突保留未保存草稿，390px矩阵内部滚动且页面无溢出，最后恢复测试项目全部允许r14。证据`.run/six-hour-20261206/policy-ui-report.json`及同目录`policy-*.jpg`。已交付到客户端的字节不能撤回，前端不作此承诺。

合成规模9例通过；cProfile确认字典遍历瓶颈，100万顶点独立三角面处理49.692s→4.596s，输入、几何/警告和产物hash保持一致，Worker73项通过。进程峰值RSS该例454426624→498860032字节，本机报告不等同容器或真实扫描。`.run/performance-20261206/boundary-comparison.json`。另以当前Worker镜像在真实768MiB cgroup/swap0/1CPU/无网络中完成6例，50万面与100万顶点及超限拒绝通过，没有OOM，`.run/performance-20261206/container-20261206-055548-1274b0acc8/report.json`；未测实扫精度/FPS或HTTP任务长稳。

V8已实际应用并冻结，SHA256=`6a5b749aba29ed526dc415ed910dc73dde0db3ce453b0346306f0fdac7468a1e`。完整Java121项、最新定向16项、Harness89项及原生工具3项通过；前端92项及构建通过。独立真实API7组`.run/reference-vision-negative/fddd637562/report.json`：仅创建一次合成红图模型请求，成功返回三组建议，验证明确同意/目标模型、幂等、REFERENCE与通用job旁路、人工引用及图片移除后的历史。

原UI请求`321c080e-ae11-484b-9664-075075c41996`经checkbox同意后执行；人工草稿Back取消仍保留，明确公开确认后生成NOTE`3935fe8a-40c8-47ff-97ca-f962afec2ba4`、上下文r3。独立只读`.run/six-hour-20261206/vision-ui-snapshot-before-plan.json`确认原图hash不变、旧归档仍r1/0参考、全局原生Viewer无视觉会话。已修复缩放时Agent折叠连带卸载弹层：稳定LiveStudio宿主在1280→390→1280保持同一识图窗口，页面宽390无溢出；`.run/six-hour-20261206/vision-ui-report.json`。人工编辑在Back取消时保留，未额外调用模型来重验草稿编辑中缩放。

后续真实API链将r3人工NOTE送入一次新Harness规划，官方工具轨迹核对NOTE/request来源且没有图片输入块，再经CPU修复、采用与归档`fcf35ce2-984f-4c33-9409-fe1e14e1697d`；9个ZIP文件逐项核验，补片933面、边界0、原顶点位移0，旧归档不变。`.run/six-hour-20261206/vision-repair-chain/report.json`及`native-tool-proof.json`。

无模型真实租约负例9组通过，`.run/reference-vision-leases/33cb5d4708/report.json`：CPU/令牌/租约隔离、取图SHA/JPEG/no-store、REFERENCE撤权后仍可按编辑权取消、取消/自然过期终态、旧上下文/删源拒绝、同key不复活。自有4任务attempt=1、result=null且全部终态，账号停用、无残留活动任务。首次断言把删源404限制为409的FAIL及清理报告保留，修正后fresh全量通过。

最终V8冷备`.local/backups/backup-20261206T035319Z-48b4c34e`保存24表/220对象/87292366字节；最新四镜像恢复联通PASS为`.run/recovery-v8-final-v2/report.json`。除逐表/对象校验，还真实验证容器缺面网格上传→CPU分析→三份产物hash、文件策略默认值、图像路线默认关闭503、恢复登录与既有ZIP、CPU探针及Harness注册。无公开端口、不调用容器模型，源库/源桶未覆盖，沙箱已清理。首次旧运维校验镜像不识别新关系而安全中止的证据`.run/recovery-v8-final/report.json`保留；重建校验镜像后同备份通过。Native Viewer本机JSONL、私有环境和原厂工程不包含在数据库/对象冷备中，需另行保管。

## 最新UI调整：原页登录、导航统一与Demo退役

- [x] AUTH-UI-01 独立登录页改为当前页面Modal，保留首页iframe实例、地址与滚动位置；关闭/Escape回原处，成功后才进入保存目标。
- [x] AUTH-UI-02 账号自动聚焦、焦点限制、验证中防重、登录失败就地提示；清除整屏黑底与重复焦点边框，桌面和390窄屏可用。
- [x] NAV-UI-01 首页图标与工作台补足间距；业务导航采用首页48px玻璃条/40px控件/14px圆角，去除整行背景及额外描边/阴影。
- [x] DEMO-REMOVE-01 删除独立App、模拟会话与菜单入口，退役旧查询入口；保留正式复用组件、三维能力与仅供测试使用的合成输入。

184项测试及构建通过（前端55、Java64、Worker16、Harness47、原生工具2），日志`.run/signin-dialog-check.log`；比上批少的2项为随旧Demo会话源码删除的专属测试。实际浏览器验证首页滚动到3024px后开关弹窗，地址与滚动位置不变；错误账号提示正确，临时测试账号成功登录后进入原`?page=import`目标，测试账号已清理。业务导航实测外层透明、绝对悬浮、玻璃条48px且无边框/阴影；390px页面无横向溢出。截图`.run/project-templates-ui-20261206/07-signin-on-current-home.jpg`、`08-business-navigation-transparent.jpg`、`09-mobile-signin.jpg`。历史章节中的旧Demo保留描述仅反映当时验收，不代表当前仍有演示入口。

## 首轮分工与验收记录（历史）

| 工作流 | 负责人 | 状态 | 验收依据 |
|---|---|---|---|
| 计划、接口与实现审计 | 主Agent | 本轮完成 | 模块划分、接口合同、三组实际闭环、浏览器接力验收及文档同步 |
| 前端 | frontend | 本轮完成 | 原Demo直接接真实接口、33项测试、构建、三种视口与实际浏览器流程 |
| Java后端 | backend | 本轮完成 | 35项测试、MySQL/MinIO实跑、V1/V2迁移冻结 |
| 几何与Harness | ai | 本轮完成 | Worker14项、Harness17项、原生工具1项；实际gpt-6.1-sol与原生Web轨迹 |
| 独立联调 | integration_test + 主Agent | 本轮完成 | 13组真实API负例、三组下载几何复核、隐藏非对称反例、浏览器操作与原生下载 |

## M0 计划与环境

- [x] ENV-01/02 核查工程与能力边界；代理配置仅保存在忽略且权限0600的`.env.local`。
- [x] ENV-03 `/models`与真实推理均200，gpt-6.1-sol返回AIFIX_OK，首次约2.4秒。
- [x] PLAN-01/TEAM-01/API-01 编写模块计划、划分四个专业Agent职责并维护统一合同。
- [x] TEST-01 建立实际整链脚本、独立负例/几何复核脚本与私有证据目录。

## M1 认证、用户与项目

- [x] AUTH-01/02 正式登录、字段校验、提交状态、会话恢复/登出、未认证跳转与失效处理。
- [x] AUTH-03/04 当前密码校验、改密撤销会话、登录节流、CSRF及服务端鉴权；真实HTTP/JDBC回归通过。
- [x] USER-01/02 搜索分页、详情、创建/编辑、用户名唯一及密码规则；敏感字段不返回。
- [x] USER-03/04 停启/删除/重置密码、关联约束、最后管理员/自锁/大小写保护及负例。
- [x] PROJ-01/02 项目搜索/创建/编辑/上下文恢复；成员添加/改角色/移除与所有者保护。
- [x] PROJ-03/RBAC-01 项目删除关联约束、OWNER/EDITOR/REVIEWER/VIEWER服务端逐资源授权；移除成员后旧任务也不可读。项目独立归档状态见下方PARCH批次。

## M2 资产、上传与实际分析

- [x] FILE-01 OBJ/STL/GLB实际multipart上传，单位/upAxis、内容/扩展名/大小校验；三格式均实跑。
- [x] FILE-02 不可变S3源文件、哈希/大小、DB版本关系及上传失败补偿。重复手工上传建立独立记录，不覆盖源。
- [x] FILE-03/04 授权预览/下载、租约文件网关；非法网格/外部资源/规模限制/跨项目及旧租约检查。
- [x] ASSET-01 资产搜索分页/项目过滤/元数据编辑/版本详情及刷新恢复。
- [x] ANALYSIS-01/02 MySQL分析任务、能力领取/续租、受限输入与产物；实际解析和mm/Y-Up规范化。
- [x] ANALYSIS-03/04 实算拓扑/尺寸/边界、各方法拟合前提、规范化GLB与分析报告，绑定输入ID/hash。
- [x] VIEW-01/02 真实模型三维预览/线框/尺寸/复位/边界选择；1512×740、1024×600、390×844检查与遮挡修正。

## M3 AI规划与实际修复

- [x] HARNESS-01/02 官方固定版本与原生适配器调用本地代理；分析工具只读，禁用默认shell/日志上传，限制调用/超时/输出，保留DeepSeek路线。
- [x] PLAN-02/03/04 目标、边界、方法与确认平面绑定当前输入/分析；结构化schema双重校验、草案/假设/限制/调用状态及过期处理。
- [x] APPROVE-01 人员显式确认，Java校验角色/版本/依据；同参数重复批准返回原任务。
- [x] REPAIR-01/02/03 平面补片、圆柱拟合、具体用户确认平面镜像实际执行；前提不满足拒绝。
- [x] REPAIR-04 多边界只处理选定loop，测试保留其他开口。
- [x] REPAIR-05 输出实际candidate/patch OBJ、GLB和质量JSON；发布绑定本次输入的候选。
- [x] TASK-01/02 列表/详情/阶段/失败/取消、租约过期恢复与重复回传保护；取消/失联终止计算或模型子进程。
- [x] REPAIR-06 三组完整实际链路及隐藏非对称反例；历史实验基线未改动。

失败后的人工重做通过重新分析或生成新方案进行；没有独立“一键重试已批准任务”接口，不自动重复付费调用。每次修复实际产生一个候选，不能将schema中的数量字段解读为批量多候选已实现。

## M4 检查、评审与归档

- [x] QUALITY-01/02 实算边界/退化/非流形/连通及原几何保留；无真值与未执行自交/壁厚明确标记。
- [x] REVIEW-01/02 真实输入/候选/补片、共享相机/比例；采用/驳回/意见与角色/资产/完成状态/重复决定检查。
- [x] ARCHIVE-01/02 不可变归档包含来源链、计划/模型/工具/执行/质量/人员决定；搜索/详情与授权下载。
- [x] AUDIT-01/RES-01 真实审计查询与动态服务能力；采集说明保持原厂文件导出，不声称SDK控制。

## M5 联调与交付审计

- [x] E2E-01/02 实际账户与项目、上传持久化、分析→Harness→确认→计算→比较→采用→归档→下载。
- [x] E2E-03/04 三组新下载OBJ独立重解析、计数/哈希/原几何核对；保留拟合证据不足与负零协议的真实失败记录。
- [x] SEC-01 独立13组真实API负例，覆盖认证、CSRF、用户/项目权限、撤销会话、跨资源及内部网关。
- [x] BROWSER-01/02 Chrome与IAB接力真实操作，完成上传/规划/执行/比较/采用/归档；IAB正常UI下载清单与候选并登出；三视口复核。
- [x] OPS-01 本机服务重启后既有会话、资产、任务及归档可恢复读取；不等同生产备份恢复演练。
- [x] TEST-02 `pnpm check`通过75项测试及前端生产构建；最终日志`.run/verified-final-check.log`。
- [x] DOC-01/AUDIT-02 同步README、API、实现状态、计划与台账；区分真实在线计算、旧Demo及尚未验证能力。

主要证据：

| 验收 | 本机证据 |
|---|---|
| 三组实际在线全链 | `.run/acceptance/90e7bdcaef/report.json` |
| STL/GLB实际上传与分析 | `.run/format-acceptance/report.json` |
| 独立13组负例 | `.run/integration-negative/7a24fd3e9f/report.json` |
| 三组候选独立几何核对 | `.run/integration-geometry-result.json` |
| 隐藏非对称反例 | `.run/integration-hidden-asymmetry.json` |
| 浏览器接力与原生下载 | `.run/ui-independent-20261205-01/`、`.run/ui-acceptance/browser-download-report.json` |

## 后续扩展

- [ ] NEXT-01 MetroY Ultra实际扫描样件、噪声/薄壁/尺度与性能验收。
- [ ] NEXT-02 复杂纹理通道、通用UV及纯点云重建仍待完成；静态GLB多材质/节点变换、单OBJ+MTL+PNG/JPEG ZIP、PLY有面网格、分块会话、目录同步及归档ZIP已完成受控验证。
- [ ] NEXT-03 任意空间画笔、复杂几何约束与图像条件三维生成；可选单图观察/人工NOTE引用、文字方案模板和项目归档已完成。
- [ ] NEXT-04 一条GPU/生成式大缺损路线的效果/保形/成本独立验证，以及真正的多候选批量生成。
- [ ] NEXT-05 企业组织、SSO/MFA和完整无障碍验收；V7角色文件访问策略已完成，最新V8联合备份及隔离恢复已实跑，生产定期备份、异地保管及灾备运维仍需部署决策。

## 下一轮优化与P1实施结果（2026-12-07）

优先推进NEXT-01真实扫描验证，以现场样件与导出资源决定后续格式和算法范围；不将设计样件成功作为真实扫描指标。用户批准的P1已完成下列受控范围；质量扩展、自由编辑及实物去噪效果仍单独保留。

- [x] PILOT-INPUT-01 静态GLB层级TRS/矩阵、多mesh/材质及安全单OBJ/MTL/贴图ZIP规范化；实际上传的cm/Z资源包及变换GLB校核，源文件只读保留。
- [x] PILOT-MESH-01 显式最大连通部件保留、绕序修正、有限平滑与受保护简化，生成独立工作版本并报告实际删除/翻面/位移/未达目标。设计样件实算通过；真实扫描去噪和精度仍属NEXT-01。
- [x] PILOT-UX-01 全量服务端来源/阶段搜索分页与批量预览摘要，移除前端逐资产详情N+1；真实size=1跨页、权限和浏览器空态验证通过。
- [x] PILOT-UX-02 贴图/UV/ZIP/预处理失败按业务原因提示修正路径；任务跳回分析或规划，结构化方案说明下一步；重试保留请求ID，重新确认当前版本时生成新ID。
- [x] PILOT-EDIT-01 原工作台增加继续修复/恢复历史输入/预处理dialog，质量门禁、当前版本CAS及幂等；实际两孔分两轮修复到0边，再恢复两孔输入，14份历史文件hash不变。自由画笔及任意几何编辑仍属NEXT-03。
- [x] PILOT-AGENT-01 通过受控工具一次读取实算上下文，删除重复summary；记录提示字节基线及服务商实际token，业务标签可搜索，原生轨迹精确定位规划任务。无费用降幅或真实扫描结论。
- [ ] PILOT-QUALITY-01 按真实物品用途增加自交/壁厚/曲面接缝及纹理拉伸检查，明确适用前提、耗时、未检查项与判定阈值；结构闭合不代替真实原貌或制造质量。

P1证据：完整676项检查及构建`.run/p1-20261207/full-check-retest.log`（前端153、Java201、Worker123、采集35、运维65、Harness92、原生7）；真实13组`.run/p1-20261207/report.json`，仅2次实际规划，无新归档或链交易；联通`.run/p1-20261207/smoke.log`。首轮Spotless检查失败与修正后重验均保留。V11已应用；本机源服务更新，未重建镜像、提交推送或生产部署。桌面/390px原页面验证与精确QA清理、历史材料复核见实现状态。

发布前继续完成REFACTOR-NEXT-01/02/03、RELEASE-LOCAL-01与当前schema/依赖版本的镜像及恢复复验。NEXT-04生成式路线待实物缺损类型与评估标准明确后独立验证，现有文本/图像代理不计为已接入三维生成算力。
- [x] NEXT-06 当前V8四镜像构建、恢复沙箱与实际容器业务联通已完成；生产主机/TLS/正式凭据与长期运维仍待部署决策。

## 历史开发批次：项目归档与方案模板

本轮继续NEXT-03中的两个可独立验收模块；任意空间画笔、复杂约束/参考图、其他NEXT范围不随本轮自动完成。前端遵守DESIGN V1.2及原组件约束，完整流程和服务端权限验收后再勾选。

- [x] PARCH-01 V4项目状态/修订/归档原因与操作者记录，列表筛选、归档和恢复。
- [x] PARCH-02 归档内容只读、运行任务门禁、并发归档/新任务隔离；读/下载/IAM权限仍有效。
- [x] PARCH-03 原项目页/导航/工作台/导入/评审状态接线与加载、失败、无权、冲突恢复。
- [x] PARCH-04 真实服务角色/跨项目/并发与浏览器归档→历史读取→恢复验收。
- [x] TPL-01 V5项目模板完整CRUD、搜索筛选分页、名称唯一、启停、软删与不可变版本历史。
- [x] TPL-02 原工作台保存/应用模板、目标覆盖确认、可编辑与清除、不套用几何或批准。
- [x] TPL-03 版本校验及方案/规划任务/执行任务/归档冻结templateSnapshot，历史不借最新数据。
- [x] TPL-04 完整权限、跨项目、旧修订、禁用/删除、归档项目、历史快照与并发测试。
- [x] TPL-05 真实API和原UI实际操作、快照联调、全套检查与文档同步。

V4/V5已在本机实际应用并冻结，后续迁移从V6起。最终`pnpm check`186项通过（前端57、Java64、Worker16、Harness47、原生工具2）及生产构建，`pnpm smoke`通过，日志`.run/project-templates-20261206/final-check.log`、`final-smoke.log`。

独立验收23组通过：核心API14组、排队/归档门禁3组、GUI结果只读复核6组。证据`.run/project-templates-negative/ddad6e5313/report.json`、`.run/project-templates-negative/39c89c48d4/report.json`、`.run/template-snapshot/a0dd4412de/report.json`。其中21类内容写在真实归档状态下被拒绝，并发归档/任务创建只能一方成功。

原UI验收新资产`f2c0eed6-082b-4d27-a770-7aa1bb4724a8`：应用r1文字模板→一次真实Harness规划→模板停用为r2→人工批准CPU修复→项目归档只读→恢复→对比评审采用→归档`e69577c9-1441-47fd-ac81-9d3d193e4d4b`。方案、规划任务、修复任务及归档均保留r1；独立下载复算4925→5858面、新增933面、边界37→0、原始顶点位移0。桌面1280×720与窄屏390×844截图`.run/project-templates-ui-20261206/`。模板只复用文字目标与约束，不构成几何硬约束。

## 本轮复核记录

已修复成员移除后任务列表越权、JDBC改密事务锁等待、MySQL大小写自锁绕过、比较面板遮挡和弹窗定位。圆柱方法增加与执行共用的只读拟合实测依据；Harness传输副本规范负零以通过上游JSON守卫，原始几何/非零测量不变。失败证据仍保留。

三组合成模型均保留已观测顶点与面，质量检查通过；隐藏非对称参照与镜像候选至少有6mm极值点距离下界，证明水密不等于恢复真实原貌。本轮完成的是有人工确认的规则修复内部试点。

## UI接线纠偏：直接复用已确认Demo

用户指出上一轮另写的正式UI丢失原Demo的交互与细节；上一轮业务链路验收不等同产品UI还原验收。本轮直接在原页面、组件接后端，`Live*`仅保留数据控制职责，不维护第二套页面视觉。

- [x] UI-01 正式入口复用原TopNavBar及磁吸导航、项目菜单、账号菜单。
- [x] UI-02 全局搜索复用原CommandPaletteModal；项目列表复用原WorkspacePages。
- [x] UI-03 原ImportWizardPage四步导入接实际上传/分析，保留单位轴向与错误反馈。
- [x] UI-04 原StudioPage、ComparePage接真实网格/分析/方案/任务/质量/评审，保留Dock、方向球、磁吸Tabs、边界标注与版本轨道。
- [x] UI-05 原AssetLibraryPage、WorkspacePages、RunDetailPage接实际资产/概览/任务/归档/资源；删除旧独立资源/来源页面。
- [x] UI-06 正式导航复用原组件，移除全局字体/链接覆盖；新增用户/成员/安全页沿用原令牌与弹层。
- [x] UI-07 1512×740、1024×600、390×844浏览器复核；原四步向导实际上传新盖板并完成分析→真实规划→人工确认→计算→评审→归档→正常UI下载。

本轮UI证据在`.run/ui-parity-20261205/`：新资产`4b04ab4e-9b59-4341-9119-2875dabed5cb`，归档`70ba048a-b7a4-43de-8866-a545e8c0c27b`；实际下载5858面OBJ，新增933面，边界37→0。原导航/陈列/列表切换/分析入口/任务详情/归档及新增管理页均经浏览器查看。修复了边界选中触发SlidingTabs无限更新、锚点数组导致重复遥测、已归档资产独立分析误选候选；新增来源链、原组件业务绑定与控制台路径测试，前端30项通过。

## Harness原生Web接入

- [x] HW-01 确认固定官方Python运行时自带原Web及预构建资源；不重建或修改上游快照。
- [x] HW-02 原项目壳内增加运行台入口及同源路径校验，原Web承担会话/工具轨迹呈现。
- [x] HW-03 Java增加ADMIN及当前项目状态检查、启动授权/审计；服务凭据不进浏览器。
- [x] HW-04 原生非owner只读profile、受Java会话保护的HTTP/WS网关、撤权及拒写实测；保留客户端必要基础服务，设置写仍拒绝。
- [x] HW-05 新真实规划`d16baf17-d656-40a4-8fe2-7809ccfb2143`保留原生v4 JSONL，在原Web实际查看对话、两个工具结果及模型草案；重启后仍可读，旧日志不补造。
- [x] HW-06 原生Web实际插件激活、权限负例、同端口重启/启动取消清理及全套检查通过；启动与限制见Harness README。

最终`pnpm check`通过100项测试：前端33、Java35、Worker14、Harness17、原生工具1，以及前端生产构建，日志`.run/final-ui-harness-check.log`。独立实际控制台负测报告`.run/native-console-negative/1095ad32b1/report.json`，直接原生拒写报告`.run/native-profile-negative/8dcd2f9631/report.json`。浏览器证据`.run/ui-parity-20261205/native-ui-report.json`与`23-native-harness-after-restart-1280.jpg`。发现并修复旧会话/归档时间与审计时间相差8小时的问题，保留历史数据不改写。

## 2026-12-06 控件与方案上下文补齐

- [x] SELECT-01 全部第一方原生select替换为共享StudioSelect，覆盖真实页面与Demo。
- [x] SELECT-02 深色自绘菜单、琥珀选中、键盘/类型查找、点击外部/Escape、禁用、搜索和表单接口；弹窗内保持原生dialog焦点范围。
- [x] SELECT-03 浏览器验证实际筛选、弹窗菜单不裁切、Escape不误关弹窗、390窄屏菜单不越界。证据`.run/select-20261206/`。
- [x] CTX-01 版本绑定选区命名、REPAIR/OPENING标记、已观测几何保留说明与revision冲突处理。
- [x] CTX-02 真实图片/文字/尺寸参考资料增删查、授权预览下载、原卡片/弹层与历史只读。
- [x] CTX-03 保存上下文进入规划/执行/归档快照；修改使旧草案失效，已归档记录不可变。
- [x] CTX-04 Harness工具真正接收用户参考与选择，区分声明与实测，拒绝修复功能开口。
- [x] CTX-05 权限/冲突/非法图片/快照独立测试、原UI浏览器操作及真实规划验证，文档同步。

本机V3已实际应用；`pnpm check`通过155项测试（前端45、Java45、Worker16、Harness47、原生工具2）与构建，日志`.run/final-context-check.log`。独立实际MySQL/MinIO/Worker验收12组通过，报告`.run/context-negative/8fa98f6fd9/report.json`。原UI实际新增资产`43d81a06-6f90-4406-9bf2-027d6893c7db`，保存R/F和三类参考，经一次真实模型规划、人工批准、CPU修复及采用归档；37条边界→0、新增933面、原始顶点位移0。规划快照为r6/三参考，当前删除图片引用后为r7/两参考；历史候选仍可查看r6三参考和原图。证据`.run/context-ui-20261206/`。修正了阶段切换强行切回输入、历史候选错用其他方案、面板重建丢稿及同revision重读不清稿。

## 2026-12-06 Kin OS 首页与视觉迁移

用户明确指定`prototypes/kin-os/`为新首页与业务视觉基准，覆盖此前炭灰/琥珀界面方向，现有业务能力保留。

- [x] KIN-01 完整复制首页源码，保留四段滚动、3D、交互及原文案，接产品首页与业务入口。
- [x] KIN-02 业务导航采用Kin玻璃条、图标方块、分隔和控件风格，保留项目/权限/搜索/账户行为；时钟按用户后续要求移除。
- [x] KIN-03 卡片、按钮、标签、输入、下拉、弹层及Tab统一Kin视觉令牌；几何与状态保留真实语义。
- [x] KIN-04 桌面/窄屏实测首页与业务页、登录/返回首页、模型操作，构建检查与截图交付。
- [x] KIN-05 按用户后续“只改文字”指示替换为RE:FORM项目文案；页面结构、样式、点云、资源和动画参数不变。同步打字提示、无障碍标题与图表文字，示例数据明确标注。结构指纹及全部158项检查通过，证据`.run/home-copy-20261206/`。
- [x] KIN-06 按用户指示移除首页导航时钟及“修复 Agent 协作”状态和对应分隔线，同时移除业务顶栏时钟；无时钟时不启动计时器。首页与业务导航经实际浏览器确认，点云与滚动动效保留。

完整17份首页源文件进入`apps/web/public/kin-os/`；仅修改两处CTA目标，不改文案，源码完整性检查纳入测试。首页与业务lazy拆分。业务主题在`kin-theme.css`，导航在`KinNav.css`，原组件结构/接口与几何颜色保留。浏览器验证首页Hero/OS/Memory/Agents、Day/Week键盘切换、首页↔真实工作区/导入、资产卡/筛选/管理弹窗、1280/1024/768/390布局以及1512×740真实工作台。新主题下历史r6选区与三参考正常读取，原图仍可预览。截图在`.run/kin-ui-20261206/`。最终`pnpm check`158项通过（前端48、Java45、Worker16、Harness47、原生工具2）及构建；`pnpm smoke`通过。日志`.run/final-kin-check.log`、`.run/final-kin-smoke.log`。根DESIGN已更新V1.2。
