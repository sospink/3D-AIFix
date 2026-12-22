# 实现状态与验收证据

## 比赛版三目录 · 2026-12-22

- macOS 同机整仓启动与三个独立副本联调通过。产品机只运行网页；后端机运行 Java、Harness 与对话网关，并管理 MySQL、MinIO 和区块链；AI 机只运行几何与动画 Worker。首次移动后发现旧解释器路径和 Harness 入口失效，分别通过兼容原配置和重装锁定运行时解决。
- 隔离副本在同一台 Mac 上经浏览器只上传缺臂主体，项目 `f9079cf2-27c5-4326-90a4-873569cc75db`，修复任务 `4083522a-16fc-42ce-ab91-cb1d9520d8cc`。使用登记的试拼参考并实际补齐 7 处，开放边 70 → 0，候选 `6110d336-386b-484f-8055-1d26737da78a` 为 1,157,968 面，待评审。Linux ARM64 断网容器复算同一输入，GLB 的 SHA-256 同为 `f6245ce431f8d0cb6c169584184e83517e34cdb0ff07b242edd926dda5c12374`。未重复采用或上链。
- `pnpm check` 通过：Web 203、Java 274（另跳过 3）、Worker 199、采集 35、运维 75、Harness 156 及原生界面 7。`pnpm smoke` 验证数据库、对象存储和 Worker。另有合约 7 项通过本地 EVM。日志见 `.run/four-posts/`。Windows 原生和学生现场网络待实机确认，未部署云端。
- 分机网络另用三个隔离 Ubuntu 24.04 容器验证。产品岗的 `connect` 不再依赖网页工作目录。经非默认 SSH 端口，产品机到 API、网关，后端机到网页，AI 机到 API、网页共 5 路连通，断开后手动重连均通过。使用 HTTP 探针验证转发，真实业务验收范围仍为上面的同机联调。
- 单机及三岗 ZIP 分别解压安装。验证独立构建、配对文件只含 Worker 令牌、拒绝重复写入和错误配置、拒绝错误网格、正确素材通过校验。分发包不包含依赖缓存、客户素材与只供研读的上游快照。

## Mesh 1221 · 修复过程实况与回放

本地项目 `1d48b0c7-65d5-4d8d-8544-8ce941b0892d` 两次导入同一个缺臂主体，未再上传前臂。正式工作台触发 `a08f4b4f-64f2-4a66-a46c-a2b090d679ef`，实测读取到 `QUEUED`、`ANALYZING`、`PATCHING`（1、3、5 / 7）、`CHECKING`（7 / 7）、`EXPORTING`、`VERIFYING`、`COMPLETED`，客户端可能跳过短阶段。候选 `abecb32f-3737-4262-a30e-09bba8c95060` 共 1,157,968 面，试拼后开放边 70 → 0，B002 新增 14 面。第二次 `20bf3f70-76b0-440f-b489-700f890a623c` 在排队时跳过、重新查看、暂停动画，计算正常完成且只产生一个修复任务。两次候选 SHA-256 与先前一致，均留待评审。

浏览器核对 1440×820、1360×818、1024×600、390×844 下的关键镜头和控件，实测全屏、跳转、退出、文件请求失败后重试和切回原件，历史回放没有写请求。首轮窄屏前臂出框已调机位；首轮 node 测试无法载入组件 CSS，已改从样式入口引入。`pnpm check`（Java 3 项可选跳过）及 `pnpm smoke` 通过。证据：`.run/arm-motion/` 和 `.run/preset-check/output/playwright/live-motion/`。仅本机比赛分支，未部署云端。

## Mesh 1221 · 比赛分支无模型密钥复演

**当前单件入口。** 空项目 `d01295e6-9468-461b-8b87-b79875270a1c` 只导入 `01-缺臂主体.glb`，资产 `b7371488-0e6f-42a4-b2d2-5d7c7d2dd435`。没有上传前臂，项目内分件列表为空。预置参考来自已用客户实扫右前臂制成的未补孔试拼件。工作台「Agent 识别并补全」提交 `ea775f83-8b14-40cb-b856-00b01a024dbc`，自动衔接识别；预置方案 `e24e196f-02b1-4344-aff8-5088cfc76433`，真实执行 `bd01a5e2-d677-4b81-8e8e-5f6d9d07f1e8`，候选 `13458ab4-8d45-4d8a-9ab7-5f6e166ec6a4`。补齐 B001–B007，试拼网格开放边 70 → 0，输出 1,157,968 面、闭合。下载 GLB 的 SHA-256 `f6245ce431f8d0cb6c169584184e83517e34cdb0ff07b242edd926dda5c12374` 与原双件归档相同。本次停在待评审，未重复提交存证。

解决原始 GLB 在工作台超过百万面预览阈值、首次分析未返回方案、试拼后识别早于新版本可写、轨道反序及中间暂存件混入问题。正式视口仅给获授权、≤32 MiB 的静态索引 GLB 提供最高 150 万面、100 万顶点的额外预算。原始扫描、试拼与候选可独立查看；原件对比按绑定来源及文件权限，不以同项目其他文件替换。浏览器核对桌面、1024×600 与 390×844，记录见 `.run/preset-check/output/playwright/single-final/`。

**此前的双件验证。**

项目 `adbb2d79-92f3-4f4b-bb5f-d462d7695542`。本机移除模型与 TokenHub 访问密钥后，重新上传原面数主体 GLB 和独立前臂 OBJ。浏览器从主体调用预置配准，Worker 校验输入并重新分析未补孔的工作网格。首次只读预检在 MySQL 因请求写锁失败，改用只读角色检查，写请求仍锁定项目并重新校验。适配后按实际工作台重新通过配准、识别、生成和确认。

- 预置：配准关系、七个孔位的部位说明、规划模板、指定参考图的文字和 Harness 会话。识别来源为 `PRESET`，草案模型标识为 `reform-preset-v1`。原生会话实测按资产与问题返回不同说明。旧版按最后一条运行时上下文作答的问题已修正。
- 实算：Worker 任务 `57b882bb-e075-44a4-879e-34afb5c1caf4`，输入 1,157,898 面，新增 70 面，开放边从 70 降至 0。443 对局部相交检查通过，部分接缝夹角较大，未评估全局自交与制造精度。下载件重读闭合，SHA-256 与上次同输入修复一致。
- 管理员复核采用，归档 `09468e3b-52ad-4595-bd9a-128f377362a1`。区块 34，链上摘要与 9 个归档文件核验均为 MATCH，ZIP 内含附加回执共 11 项校验通过。
- 展示阶段使用本地素材，四个阶段 `preset=true`、无供应商任务号。已发布青铜材质、雨后庭院和 16 秒展陈旋转。桌面播放、暂停、恢复及 390px 展厅实测。证据在 `.run/preset-check/`，客户文件保留于仓库外的复演包。

## 秦兵马俑全流程 · 本地试点

- 原始 GLB 共 4,999,820 面，无开放边。首次分析及高精度副本分析曾触发 `GEOMETRY_MEMORY_LIMIT`。Worker 分块计算面法线，按索引读取位置和法线，保留原有 4 GiB 限制。原件独立复测的进程组峰值从 4,251 MiB 降至 3,550 MiB，规范化 GLB 文件摘要一致。
- 高精度工作副本先在平台外去除一对反向重叠的零厚度面，保留原件。再经 Harness 规划、Worker `topology_cleanup_v1` 清理 64 个重复角点退化面。最终 4,999,754 面，逐面核对保留面的坐标、绕序、UV 与内嵌图，非流形边、开放边和退化面均为 0。采用并归档，发布原材质转台。浏览器已验证显示、暂停与恢复。
- 另取减面副本，在左袖移除 12 面作为模拟缺口。正式 `freeform_patch_v1` 补回 12 面，开放边从 12 降至 0。与留出区域双向各抽样 12,000 点，点到对侧三角面距离 P95 分别为 0.0597 和 0.0591 mm。仅说明该减面样件的局部结果，不代表实物测量精度或断臂重建能力。
- 两次采用均以本地管理员账号执行。链上记录和归档文件均核验为 `MATCH`，两份导出包逐项验证通过。运行证据位于 `.run/qin-local/`。

## 存证中心 · 2026-12-10

本机访客通过公共导航查询云石椭圆桌面镇纸的交易哈希，读取第 15 块的 WeBASE-Front 回执，并核验链上记录与 9 个归档文件，两项结果均为 MATCH。可读范围内的归档计数与联盟链当前高度分开显示。桌面与窄屏页面实拍、接口结果保存在 `.run/evidence-center/`。

## 业务列表分页 · 2026-12-10

项目目录、人员授权、工作台版本和候选、执行记录、制作阶段和发布历史均按页查询。归档、审计、模板及资产列表继续使用既有分页接口。管理员关注事项按全部近 24 小时账号事件及实时服务异常计数。固定 7 天、30 天的监控曲线完整保留，表格按页展示。

本机浏览器在 1440px 和 390px 两种宽度下通过审计记录前后翻页验证。展示台另用多页测试数据验证了翻页后保存原选中场景。后端回归覆盖管理员事项超过原 20 条上限、历史候选跨页选择及访问权限。联通测试通过项目 Worker 虚拟环境执行，证据位于 `.run/pagination-release/`、`.run/exhibit-pages/`。

## 展示任务恢复、模型交付与发布回退

待对账请求保留在原草稿，其他项目仍可领取新任务。客户端按提交时的幂等键核对回执。两个浏览器标签页的故障模拟验证了丢回执、其他标签页成功及刷新后恢复，记录在 `.run/exhibit-receipts/`。

材质生成、展厅下载和归档导出都展示实际文件的用途、格式、面数及大小。五百万面样件的展示源有 199,998 面，完整修复原件有 5,004,056 面，鉴权下载后的摘要均与归档一致。参见 `.run/model-inventory/qa.json`。独立质量检查按缺少参照、拓扑条件和计算预算分别给出复核指引。

发布脚本的故障回归覆盖 API 健康检查失败、执行服务启动失败、存在活动任务，以及 Harness 原本开启和关闭两种状态。测试位于 `backend/scripts/ops/tests/test_native_rollout.py`。

## 双侧曲面盲测与统一模型设置（2026-12-09）

工作台按候选对应的执行任务展示结果。重新选择工作输入后，仍可在历史任务中查看未命中参照区的原始失败记录。提交完好部件参照前检查坐标、指定侧别和搜索范围。后台执行时继续按真实网格判断命中部件。

对侧补片与留出曲面各采样 1,024 点，双向距离中较大的 P95 为 0.0186 mm；同一输入的平面补片为 13.0662 mm。对侧候选检测了 1,622 对可能相交的非共顶点三角面，发现 0 对相交。96 条对壁射线均命中，最小采样厚度为 31.925 mm。样件没有指定最低壁厚。历史测量通过输入、候选和补片三个文件摘要与候选关联。详细数据见 `backend/api/src/main/resources/evaluation/verified-donor-candidates.json`。

管理员的模型设置以同一组兼容接口地址、模型名称和服务端密钥供规划、参考图解读与协作聊天使用。腾讯 TokenHub 的默认模型为 `deepseek/deepseek-flash`。有权限的管理员更换已绑定的地址时，需要重新提供对应密钥。

## 展示版本试点（2026-12-09）

当日云端更新后，「沙丘战场」动画 GLB、封面、参考图、15 个场景构件及镜头均已回读核对。真实浏览器验证了播放、暂停和切回原件。新 COS 凭据在 139 服务器完成私有上传、限时下载与探针清理。平台 MinIO 读写通过，核对雕像原归档时链和文件均返回 `MATCH`。正式规划任务 `25749807-ce01-4bba-a5a6-9617e8853b67` 和布景任务 `de2e279b-1173-4d76-aaba-a6d5b3a73aed` 在云端完成。记录见 `.run/deployment-full-1209/`。下文早期的 COS 403 属于更换密钥前的验收记录。

在雕像归档 `75170dc5-8505-43ad-8ec4-0bd3f96242ff` 发布青铜 Armadillo 后，操作员从同一归档派生草稿，通过正式页面保存了新外观参考和腾讯新步态。Worker 按已采用网格的摘要匹配九关节绑定，检查贴图网格的有向三角面，合并后得到动画 GLB。对已带动作的青铜模型连续换动作，输出均为 17,281,576 字节。证据在 `.run/exhibit-release/p2-browser.log`、`motion-size.json`。托盘项目的操作员实际发布转台版、再发布静态版并恢复转台，访客下载大小为 1,567,512 字节。见 `.run/exhibit-tray-browser.json`。

同一雕像草稿分别生成雨后庭院与晴日柱廊。任务号、布局和去重结果位于 `.run/exhibit-release/{rain-stage,sun-stage}.json` 及 `scene-accept.log`。制作台和访客展厅使用同一播放器。Mac M5 两会话同时浏览时，雕像冷启动 2.406 秒可交互，约 60.1 帧/秒，托盘窄屏为 0.855 秒、约 60.2 帧/秒。三轮切换后旧 WebGL 上下文均已回收。指标来自本机硬件渲染和 390px 桌面浏览器模拟，详见 `.run/exhibit-draw-perf.json`。

正式纹理阶段在上传源模型时失败。腾讯 COS 原生 SDK 对同一组凭据和私有测试前缀也返回 HTTP 403 `InvalidAccessKeyId`。这次没有取得纹理供应商任务号。已发布雕像使用之前验证过的 2K PBR。更换凭据后可继续原草稿。实测范围与剩余验收项见 [TODO](TODO.md)。

新试点机 `139.199.68.121` 上，青铜雕像已发布为 `3d1c4c67-143b-44bd-addb-8c7b488a963f`。云端访客在 1440px 和 390px 视口验证播放、暂停、切换原件和拒绝建稿。该次远程浏览器记录首次就绪约 32 秒，测量包含远程下载与渲染。云端托盘归档 `ea00c741-8c17-41a5-a96b-eca13daaf040` 与本机练习归档使用不同源文件，转台展示直接引用云端 2,137,492 字节的修复原件。两个归档清单核验一致。证据在 `.run/exhibit-cloud/verification.json`、`tray.json` 和同目录浏览器截图。

故障回归覆盖重复提交、接单未知、HTTP 429、转存失败、失效租约、取消后回传、撤权与发布冲突。限流和进程中断采用故障注入。动作生成前由 Worker 预检源网格、当前外观、可用骨架和 Blender。Ubuntu 的 Blender 5 原生 FBX 导入器对试点动作采样得到 150 帧、13 个源关节。

发布同时保存场景构件库版本、视场角、相机位置和观察目标。操作员转动托盘后发布，独立访客的实际 WebGL 视图矩阵与冻结镜头推算值的最大差为 `4.31e-8`，见 `.run/exhibit-release/camera-browser.json`。按用户要求，新试点机沿用原腾讯凭据。该机对专用前缀执行私有对象上传，同样收到 HTTP 403 `InvalidAccessKeyId`。

## Dragon 四孔补全、二进制 STL 与 200 MiB 验收（2026-12-08，本机）

Stanford Dragon 项目中上传的 `dragon-damaged.glb` 含 842109 个面。保存 B001 至 B004 为待修复边界后，Harness 生成方案，人员批准并提交 Worker。候选 `cec66447-772c-4c1f-bccd-7b28da2d7219` 含 851598 个面，其中新增 9591 个补片面，移除 102 个退化面。独立核验确认输入 421275 个顶点位移为 0，842007 个有效观测面全部保留。开放边由 766 条降为 0，导出网格闭合且绕序一致，候选待人工评审。正式任务、产物与浏览器对比证据在 `.run/dragon-multihole/formal/`，源表面核验为 `.run/dragon-multihole/original-surface.json`。

补片冻结后，使用独立留出表面对每个孔双向采样，每孔每个方向 4096 点。取两个方向中较大的 P95 距离，B001 至 B004 分别为 **0.41、15.80、9.86、0.15 mm**。第二、第三处补片与留出形状有明显差异。双向距离和采样条件保存在 `.run/dragon-multihole/withheld-evaluation.json`。

百万面二进制 STL 测试网格含 501501 个唯一位置。解码后已逐三角形复核坐标。871414 面的 Dragon STL 已通过真实分析、规划、拓扑清理及归档，归档编号 `b5ce4b93-e0de-496e-84e2-fff226dffe6d`。证据在 `.run/stl-million/`。

容量测试使用 209715200 字节的有效托盘 GLB。浏览器上传 25 个分块，Worker 分析 7796 个输入面，执行单孔修复后新增 654 面，候选编号 `09223cee-1d2a-41da-8752-775a9e081b41`。对于 209715201 字节的文件，采集 CLI 检查阶段即拒绝；向真实上传会话接口声明相同大小，得到 HTTP 413。证据在 `.run/size-200/`、`.run/dragon-multihole/capture-overlimit.json` 与 `.run/dragon-multihole/api-overlimit.json`。本轮完整 808 项检查及构建通过，日志为 `.run/dragon-multihole/full-check.log`。

## Stanford Dragon 原分辨率拓扑清理（2026-12-08）

指定输入 `dragon-reference.glb` 含 871414 个三角面。原始失败任务保留，正式资产重新分析后，经 Harness 规划、批准及 Worker 执行生成候选 `db8eb380-eb09-4ab1-87c6-c29e0f45efa9`。精确位置归并后有 435545 个顶点，移除 108 个重复角索引的零面积面，有效面 871306 个。独立读取下载的 GLB，与上传原文件逐顶点、逐有向面比对通过。修复后边界边、退化面、非流形边和绕序错误均为 0。归档 `bb74ded4-1a5d-4630-a54c-ab5d1f8964b1`，交付包 7 份文件校验通过，区块 19 的链与文件核验均为 MATCH。本机双视口检查、完整检查及证据分别见 `.run/dragon-reference-check/candidate-compare.png` 与 `.run/dragon-reference-formal/`。

## 雕像正式修复归档及全角色登录概览（2026-12-07）

本节接续下方早期导入与隔离实验；不将历史导入补建资产冒充实际计算结果。
已在项目`c81c29a7-7de0-407e-91c1-6ac6f5d95520`，
从残缺资产`7cfc1f79-5157-44df-b437-b341f061e82a`完成真实链路：
GPT草案→人员批准→Worker执行→检查→研究用途评审采用→归档→链上存证。
第六种受限策略`local_symmetry_patch_v1`已接入原UI、Harness、Java与Worker；
仅支持明确局部对应先验、保存的REPAIR选区和RESEARCH_HYPOTHESIS用途，
单一实际使用的无贴图材质；原顶点/面、观测面材质及UV保留。
没有新增数据库迁移、任意代码执行或外部候选注入。

首轮任务`a38a657e-3de9-4eac-8960-2ab68241eebe`因材质GLB逐面展开超过顶点限制被拒绝。
修复导出为原顶点ID/UV索引复用，未提高50万面/100万顶点上限或简化网格。
保留原失败，通过真实反馈重新生成草案`a34c75f7-3868-49e6-b897-be2ad78039c0`，
批准后任务`a51345d7-48d9-4c34-bc78-e8d483d70fea`成功，
候选`3940e431-f98d-41a2-918d-04ef734f4ef3`共176903顶点/353802面，
新增38260面，原顶点位移0，接缝角P95约32.402°，局部交叉0且导出复查通过。
研究采用并不认证真实缺失原貌；此前独立实验形状P95约8.7mm限制保留，
本次正式质量报告的真实形状精度为NOT_EVALUATED。

归档`75170dc5-8505-43ad-8ec4-0bd3f96242ff`的ZIP共11份文件，
逐项大小/hash与冻结manifest核验一致。链状态CONFIRMED，区块17，
交易`0x9e277f69e543408172d426f07554cbabe04b288ced715f8ea326e8711d309c74`，
chainStatus/filesStatus均MATCH，checkedFiles=11。
实际浏览器已展示采用模型、流程快照及链回执；390px下scrollWidth=390，
检查后恢复正常视口。本机原服务已更新，本轮未更新云端部署或镜像。

各角色从带资产定位的页面登出并使用原dialog重新认证，ADMIN/OWNER/EDITOR/REVIEWER/VIEWER
均实际进入`/?page=workspace`对应既有概览，清除旧项目/资产定位；
已登录资产深链接可正常进入，取消dialog仍留原页。临时4个账号和QA项目已清理，
管理员会话已恢复，不修改既有密码。

最终`pnpm check`共771项通过（Web165/Java211/Worker157/Capture35/Ops70/Harness126/Native7），
类型检查和构建通过；真实smoke验证项目持久化、S3往返及Worker任务COMPLETED，
API/database/storage/worker/harness均UP。
证据：`.run/statue-workflow-indexed-full-check.log`、`.run/statue-workflow-smoke.log`、
`.run/statue-complex-20261207/formal-workflow.json`、`formal-manifest.json`、
`formal-delivery.zip`、`.run/statue-workflow-real.log`、`.run/statue-workflow-real-retest.log`、
`.run/login-overview-browser-check.json`、`.run/login-overview-cleanup.json`。
复核脚本`scripts/statue_workflow_acceptance.py`使用真实业务接口，
已有任务/提交未知状态具备保护；不得为了查看结果再次重跑付费规划或存证。

## 雕像研究文件导入本机系统（2026-12-07）

用户反馈正式资产库中看不到雕像。此前仅在5206独立研究查看器展示；
本次已通过现有Java上传/分析接口，在本机新建
「复杂雕像修复研究 · 残缺与补建对照」项目
`c81c29a7-7de0-407e-91c1-6ac6f5d95520`。
残缺输入资产`7cfc1f79-5157-44df-b437-b341f061e82a`，实际分析315542面；
外部补建结果资产`24ee60af-8b32-4ec5-bc5e-ed9c5cf1050f`，实际分析353802面。
两份源文件均下载核验SHA256与冻结实验产物一致，每份工作版本保存研究来源、许可、
8.7mm误差及另一份资产入口的文字说明。记录在`.run/statue-complex-20261207/system-import.json`。

这是两份外部模型的真实导入与分析，未构造正式REPAIR_MODEL候选、成功规划或归档记录，
没有额外AI调用/链交易，也未同步到云端。浏览器已实际打开系统内的补建模型，
并确认该项目资产库显示两项、可进入原三维工作台；较大的结果模型卡片提示在工作台查看。

## 复杂雕像完整部件缺失实验（2026-12-07，未登记正式策略）

用户追加要求继续解决雕像断肢类复杂缺损。本轮已实际验证局部对应部件路线，
不把原平面封口作为完整部件恢复。Stanford Computer Graphics Laboratory Armadillo
公开重建模型172974顶点/345944面，下载压缩源SHA256
`8b9b56cc36e66d54429b1e1e75bd89e833645bfe0dc7c1afd1205877a7356a3f`。
数据目录声明允许研究，商业产品需另获许可；原件仅存忽略研究目录，未加入源码/客户交付。
测试为公开扫描重建模型上人工截去正X侧上肢，不是现场设备新采集或原始点云验收。

准备、重建、评价分别运行独立进程。残缺输入315542面、272条开放边，已删除未引用顶点；
重建审计拒绝打开source/，只使用残缺输入中的完好对应部件。
`local_symmetry.py`完成局部反射提取、派生副本少量次级平面切口处理、
受限薄板样条连接区变形、仅副本变形强度退避与Hermite多环拼接。
原157908顶点和315542面是候选的完全相同前缀，没有全局改写或回填完整模型。
单带连接初版接缝P95约100.37°；按已观测接缝与交叉结果试验，保留13/21/22次交叉的失败候选，
最终选择gap=0.5mm、warpStrength=0.5、8个过渡环，接缝P95约32.402°，
局部29659面对未检出交叉，导出后开放边/非流形/退化面均0、绕序一致。
新增38260面，整体353802面。最终GLB SHA256
`5a3c4d2d8a1d4612a2194515cf0091644820827b9d23996be3ce2812f798ae8b`。

候选冻结后才读取完整参考独立评价，不配准、不重缩放；1024个缺失区采样点
P95=8.732047mm、最大13.344270mm、平均3.178637mm。
因此仅证明能从已观测对应部件补建复杂三维部件，**没有达到精细原貌还原验收**。
左右姿态/形态不一致仍需要额外参考约束；没有依据时必须标为推测补建。
原始保留区不变及局部拓扑通过不能替代形状质量。

GPT＋算法确实调用两轮，真实用量44401/54849 tokens；
生成程序都在无网络/无密钥/只读输入、1CPU/1GiB/120秒容器运行。
首轮因对应部件多切口拒绝；第二轮处理了次级切口，但3组连接区尝试触发
DONOR_FACE_FLIP_OR_COLLAPSE，仍主动返回原输入。主进程统一标REJECTED，
不将原输入回填当候选；未触发第三轮或把拒绝包装成模型修复成功。
程序/响应/诊断位于`.run/statue-complex-20261207/{gpt-assisted,gpt-assisted-refined}/`。

证据：`input-provenance.json`、各attempt冻结报告、`reconstruction-access-audit.json`、
`experimental-local-report.json`及`experimental-local-evaluation.json`均在同一忽略实验目录。
`ai/scripts/statue_repair_experiment.py`提供prepare/repair/evaluate/inspect-gpt/publish阶段。
现有5206研究查看器增加`/sculpture?run=statue-research-20261207`，
展示真实残缺/补建网格、相同尺度/联动相机/下载/8.7mm误差与研究许可；
没有生产修复/采用/归档或链交易。浏览器1280桌面和390×740实际查看，
无页面横向溢出。复杂方法尚未注册到正式Worker/Harness按钮，也未部署云端。

后续方向为参考部件的实际姿态/尺寸约束与局部配准、可编辑结构控制点、多候选比较，
并为无参照的大缺失明确“推测重建”模式。不得据本例宣称任意雕像、断头或独有纹饰已可还原。

## P0–P1局部自由曲面与质量反馈（2026-12-07）

Worker升级`reform-cpu-geometry-1.5`：保边双边法向平滑固定边界/UV/材质缝/锐边，
具有累计位移预算；显式X→Y→Z轴向旋转记录矩阵，均经原工作版本协议派生，
不改变原始模型。新`freeform_patch_v1`只使用已观测局部邻域，薄板样条、
四折留出、单值/重叠/法向门禁和约束三角化；参数可在原Agent面板修改后重新确认。
复杂折叠、语义部件大面积缺失不冒充已解决。

新增接缝二面角分布、涉及新增面且不共享顶点的局部三角面对交叉检测，
以及有限邻面采样间距；预算未完整时如实INCOMPLETE/NOT_EVALUATED。
GLB重新读取后再次检查局部交叉。全局自交、真实壁厚与隐藏形状误差继续未评估。
Java/Harness/Worker分别核验参数与已保存REPAIR范围。

V12新增反馈关系，冻结终态REPAIR_MODEL结果/错误码、输入/上下文、参数及模板。
原页面“依据检查改进方案”生成AGENT_PLAN，人工批准后才生成新候选。
资产锁下幂等、防分支、最多两轮、当前角色及CANDIDATE/REPORT访问策略均验证。
历史方案、归档JSON和原始字节不重写。

实际HTTP项目`0eb28ecf-3325-43bc-8703-250fb508eafe`，
资产`cdb81947-4a6b-46b0-8ebf-857d04c8508c`，
输入`c9f23122-5b8b-4709-8983-b057e98258fb`；`backend/scripts/complex_repair_acceptance.py`
仅生成非均匀采样、倾斜的非周期残缺曲面，删除未引用顶点，不向GPT/Worker提供真值。
真实上传→降噪/旋转→GPT选择自由曲面→批准→候选→真实质量反馈GPT→批准→第二候选通过。
两版各新增60面，开放边164→128（外轮廓保留），原顶点位移0、原面保留；
观测留出P95约0.002721mm、接缝角P95约1.334°，
局部范围检查10面对未检出交叉。输入/全部候选文件下载SHA核验通过。
两次GPT选择相同参数，两版候选几何摘要一致，不宣称反馈提升了质量；
无完整真值，不给缺失形状误差。未采用、归档或上链。

实测报告`.run/complex-p0-p1/report.json`，首轮完整检查744项与构建通过
（Web162/Java208/Worker142/Capture35/Ops70/Harness120/Native7），
`.run/complex-full-check.log`；新增合成平面噪声用例随后单独通过，
软件降噪有效性不外推真实扫描精度。smoke实际MySQL/S3/Worker通过，
`.run/complex-smoke.log`。迁移前冷备27表、39对象/46475881字节，
`.run/complex-pre-migration-backup.log`。V12本机实际加载。
浏览器实看候选补片、质量证据及预处理表单；390×740无页面横向溢出，
弹层可滚动到底部且Escape返回原页。云端部署与镜像未更新。

追加合成噪声、复杂部件内核、大模型局部保守包围盒筛选及冻结参数历史展示测试后，
最终752项完整检查与构建通过
（Web163/Java208/Worker149/Capture35/Ops70/Harness120/Native7），
`.run/complex-statue-review-final-check.log`；研究Demo另35项通过
`.run/statue-demo-final-tests.log`。冷备中39个既有对象在本轮后逐文件重取并验hash不变，
`.run/complex-original-objects-verification.json`。当前计划详情已实际读取feedback来源任务及第1轮元数据；
本机API重启加载最终资源，Worker每次受控子进程读取当前算法源码，云端及镜像保持未更新。

收尾修正：候选与历史方案的自由曲面参数优先展示当时approvedParameters，
不会被当前草稿编辑或当前反馈轮次覆盖。最终smoke再次通过，
`.run/complex-statue-final-smoke.log`，API/MySQL/S3/Worker/Harness均UP。

## GPT算法实测、参考源码与正式Worker升级（2026-12-07）

按用户要求实际调用现有`gpt-6.1-sol`代理，而非先验否定其修复参与能力。三组实验仅给损坏几何/边界；组合组额外给已有算法源码，均不给完整真值。生成代码保存在忽略目录，使用1CPU/1GiB/120秒、无网络、只读输入、无业务密钥的Docker环境执行；母进程独立校验NPZ规模/索引/原几何前缀、拓扑及导出重新读取，不将原输入重新保存当作修复成功。正式Harness仍是已登记策略规划器，未启用任意代码执行。

| 条件 | 实际结果 | 独立评价 |
|---|---|---|
| 原固定环向算法 | 已有冻结基线 | 缺失区P95 0.106824mm、最大0.192044mm |
| GPT独立生成首版 | 稀疏样条/周期曲面程序实际运行；观测遮挡P95约7.748mm后主动拒绝，未新增面 | 无修复候选，不计算缺失区真值误差；不能据一轮认定GPT独立修复不可能 |
| GPT＋现有算法 | 实际生成改进程序、增加多方向留出/边界/壁间距检查；43187顶点/86370面，导出后零开放边/非流形/退化面 | 缺失区P95 0.104998mm、最大0.201280mm，原顶点0；P95稍降但最大值稍增，不称显著提升 |
| 独立组观测反馈再试 | 代理HTTP408，原请求保留，未自动重复 | 不计模型算法失败或成功 |

证据在Demo`.run/gpt-repair-review-20261207/{independent,assisted,independent-refined}/`，包括私有请求/响应、生成脚本、运行日志、脚本/产物SHA256及冻结后独立评价。请求用量由代理真实返回，独立首版45201 tokens、组合48005 tokens；不据此虚构费用。最初沙箱依赖缺Linux/aarch64 wheel及缺setuptools的构建失败保留，最终以官方Triangle及其C子模块固定源码构建；程序执行前检查镜像，不再因环境未就绪发送新模型请求。

三个官方源码快照已拉取并保存原始许可证：PoinTr `4603257ed3db9e7dad349b712e1b2fe0da207015`（MIT），MeshXL `1bfbf568ee188291f7d0bf021506b90d6f282c21`（MIT），DiffComplete `73563f0e14d67c9201bdec468f9d1ee73ca259a4`（Apache-2.0）。位于`ai/worker/upstreams/`，索引sources.json；不加入Worker包依赖、未下载权重、未执行三个预训练网络，不标为模型融合已实现。

正式Worker `reform-cpu-geometry-1.4`新增受控环向方法，实验CLI改为委托唯一Worker实现。结构采样/完整截面/条件数/四方向留出/成对壳归属/采样壁间距及预三角化规模均实测检查。原图像材质映射未支持时明确拒绝该方法；`radial`可选依赖未配置时分析标NOT_CONFIGURED，不影响原方法。Java、Harness和Worker分别核验两条实际ID、适用性及已保存REPAIR角色，OPENING/重复/未知/跨版本或未保存目标不能执行；原单边界协议不变。所有候选新增GLB重新导入拓扑/重复面门禁。

真实本机链路：项目`da071eeb-3188-46a0-b7b3-d85e496d77f0`、资产`f061f464-24cc-4400-8a41-3236dcdaab14`、输入`64adad63-b59a-44dd-b851-bf081aee5e85`、GPT方案`ccdff76b-e6cc-44cd-b79c-59981123925d`、REPAIR任务`e1feb6b5-147e-4230-9956-5b39066e6b00`，候选已发布并逐文件下载验hash。43172顶点/86340面、原顶点位移0、原面保留；导出后开放边/非流形/退化面均0。冻结产物后独立评价P95=0.106548mm、最大0.224351mm；正式报告无完整真值，shapeAccuracy仍为NOT_EVALUATED。用户查看用项目和候选保留，未采用/归档/上链。

完整712项检查通过（前端160、Java203、Worker131、采集35、运维65、Harness111、原生7），`.run/worker-upgrade-final-check.log`；Demo额外33项通过。首次smoke因外部WORKER_PYTHON指向无本项目模块的解释器失败，原日志保留；显式指定本项目venv重验后MySQL/S3/Worker通过，`.run/worker-upgrade-smoke-retest.log`。浏览器实看正式候选、成对范围、原面/顶点和455→0边界；1280桌面与390窄屏检查，窄屏DOM无横向溢出。修正API外部创建的已有范围方案因缺少UI文字后缀被误标陈旧的问题，目标/版本/上下文修订检查保留。

本机源码服务已重启加载，云端服务及镜像未更新。当前限制为规则环向、径向单值内外壳；尚非任意复杂扫描生成器。GPT代码提出→隔离验证→人工代码审阅→版本化登记的正式发布功能、三个预训练模型推理、真实扫描噪声与隐藏非周期细节继续待实现/验收。

## 新增本地环向补全实验与路线选择（2026-12-07）

用户要求复核并看结果后，在独立Demo新增`radial_repair.py`，未修改正式Worker方法或绕过Java批准。输入仍为同一损坏GLB。重建从已观测完整环向截面检测模式、分离内外壳、拟合轴向系数，再以保留原边界的约束三角化添加补片；频率由输入推断，另有3/7模式测试，未写死当前样例的1/6/18。模型文件访问审计只允许损坏输入及本次输出，不读完整真值或生成器；完成后先冻结产物摘要，`radial_evaluate.py`再独立读取真值，不进行配准或缩放。不是通用大模型生成三维，也不是现有正式任务已经执行成功。

最终`quality-candidate/`模型SHA256为`f5139949a9c5f7beeb730543c604bb4c1a56edf7c77039597aec793bcf0e82af`；43199顶点/86394面，新增30625面，原28112顶点/55769面保留。内存及导出GLB重新导入的开放边、非流形和退化面均0，绕序一致。独立缺失区2048点面积采样P95=0.106824mm、最大0.192044mm；候选到真值表面P95=0.017622mm，原顶点最近距离最大0。输出/真值尺寸比约1.000153/1/1；输出/损坏输入X比例1.0444源于补回缺失轮廓极值，并非整体放大。结论只为SYNTHETIC_EXPERIMENT_PASSED。

首次环境缺Pillow/Scipy的失败日志保留；首版耳切后细分的内部检查及表面距离虽通过，导出float32重新归并发现415条非流形边/46退化面，旧候选**不接受**，不因其早期距离报告标PASS而采信。根据导出问题改用受约束质量三角化，保留旧目录和失败证据，不用真值误差来调本次拟合参数。

证据位于Demo`.run/radial-review-20261207/quality-candidate/`的模型、重建报告、访问审计与独立评估；查看器发布副本SHA256一致，原Tripo模型不覆盖。浏览器实际显示残缺/Tripo/本地实验三组网格，可旋转、下载，绿色标出新增面。33项测试通过（`.run/radial-review-tests.log`），完整`pnpm check`通过（`.run/radial-review-project-check.log`）；未触发新云模型调用、业务归档或链交易。

用户随后决定继续“AI+本地Worker”的自有算法路线，Tripo集成暂缓。新增环向方法仍未注册正式Java/Harness/Worker、未部署到云端，不宣称正式修复按钮已支持；下一步为显式先验、双壳范围、负面样例/噪声/非周期缺损与真实HTTP链路接入验证。真实扫描、任意形状、全局自交/壁厚/可制造性仍未验收。

## 云端直接部署与数据迁移（2026-12-07）

已按用户指定主机106.75.139.179、无Docker/无域名要求部署，公网`http://106.75.139.179:3000/`。复用服务器已有MySQL8、MinIO19000和Nginx，项目独立数据库账号与受限存储凭据；不接管已有80端口网站、其他项目库/桶或容器。原默认Java8保持不变，独立Java21位于`/opt/reform-aifix/runtime/java`，Python3.12环境复用固定hash依赖。systemd启动`reform-api/reform-worker/reform-console`，API18090/运行台18091/原生13081只监听loopback；新AI规划按用户明确安排暂不配置，`reform-harness`关闭，系统如实显示NOT_CONFIGURED。本机服务及模型配置保留。

本机API与执行器停写冷备后恢复运行，快照`.run/native-deploy/source-backup.json`记录27表、27对象、29390606字节。云端首次恢复仅接受空库/桶，逐表行指纹和关联、每个对象SHA256完全匹配后，仅清除浏览器会话与旧Worker在线登记；正式账号/角色、三模型/三归档/链凭据和3组原始JSONL与诊断标签迁移。恢复记录`.run/native-deploy/cloud-restore-retest.log`，云端私有快照保留于`shared/migration-backups/`。

实际独立接口9组通过，`.run/native-deploy/cloud-verification.json`：五个账号登录、401/403、核心服务UP、模型待配置、三正式资产、三份manifest及ZIP逐文件hash、只读运行台、云端真实模型上传→MySQL任务→Linux隔离CPU分析→S3产物下载核验。另在公网浏览器实际四步上传PLY，源文件hash一致、分析10面/4开放边，模型可显示；1280px和390px检查正常，无页面横向溢出。归档展厅默认贴图及原静态底座保留；原生Viewer能读取迁移的真实对话和工具轨迹。三份存证再次只读核验均chainStatus/filesStatus=MATCH，`.run/native-deploy/blockchain-verification.json`，无新AI调用或链交易。云端`smoke.py`实际持久化、S3往返与SYSTEM_PROBE通过，`.run/native-deploy/cloud-smoke-retest.log`。

完整693项检查及构建通过，`.run/native-deploy/full-check-final-retest.log`（前端157、Java201、Worker123、采集35、运维65、Harness105、原生7）。已处理实测问题：Ubuntu MySQL客户端不支持源机器的no-login-paths选项，首次导入在任何建表前中止，兼容后重验通过；CPU子进程清除PYTHONPATH导致模块不可见，以项目私有venv的path-only `.pth`连接当前源码，保持密钥隔离，已存在的失败任务保留证据后显式重新分析成功；IP/HTTP不提供randomUUID/subtle，改为getRandomValues生成标准UUID和有界分片SHA256，独立向量/取消检查及真实浏览器上传通过。首次错误报告和重验日志均保留。公网上一次大量短连接验证出现连接超时，后续接口核对通过现有SSH转发同一Nginx完成；公网实际页面、登录、模型和上传另由浏览器验证。

实际增量发布报告`.run/native-deploy/incremental-deploy.log`：约197MB源码集合仅传26个变化文件、约2.36MB实际新内容；50140527字节Java包未传输。版本目录与current切换、systemd恢复、活动任务门禁及代码回退机制在`backend/deploy/native/`，私有环境、数据库、对象和轨迹保持独立。临时2项目/2资产及4任务按UUID台账清理，范围外数据库与对象指纹不变，云端`shared/deployment-cleanup.json`为PASS。部署账号不能读取mysql.user，S3列表只显示项目桶，私有`shared/isolation-verification.json`为PASS。

后续由用户决定云端模型路由并完成一次真实规划验证；当前不声称云端新AI修复已启用。域名/TLS与长期异地备份未包含本次无域名直接部署，不沿用历史容器恢复来冒充本次部署证据。

## 同源残缺花瓶的本地正式项目实测（2026-12-07）

按用户要求将Tripo实验的同一份`input.glb`经本机正式Java API上传；SHA256核验一致，独立项目`4ddb1b84-3852-46a4-9fe5-c4f6926d55c8`、资产`b189266d-02ea-41d1-bcd2-50dca6ae9ced`、实算工作版本`8cee0ff4-7013-4062-b44b-409f39d805ef`。现有model_operator仅在此项目获EDITOR以查看结果，没有新增账号或改全局角色。未调用Tripo新任务、未读取完整真值供修复、未采用/归档/上链；原三个正式展示资产不变。

Worker实际分析55769面、28112顶点、455条开放边、两条缺损边界。B001/B002平面最大残差14.162361/13.115463mm，超过0.02mm；圆柱均因`CYLINDER_NEIGHBOUR_NORMAL_AXIS_INCONSISTENT`拒绝，法向/轴最大绝对点积约0.548/0.554。supportedStrategies和conditionalStrategies均为空；repairable=true表示存在可检查边界，不代表已登记方法适用。

两次真实Harness规划：首次`5541d091-e95c-4541-b011-65f25a15aefd`基于两条标记；再明确仅B001，更新上下文后规划`91d91812-507b-45ea-91e8-54c35868561e`仍为manual_review，并明确“目标明确但方法不适配”。无确认对称平面、无登记镜像路径，不强制批准。最终`NO_EXECUTABLE_LOCAL_REPAIR`，repairExecuted=false/candidateProduced=false；不能生成本地修复对比网格，不能把输入重命名为候选或声称优于Tripo。

报告在Demo的`.run/manual-20261207T090617Z-0406962a/local-project-report.json`；首轮适配脚本把任务摘要taskType误读为type的失败保留在`.run/tripo-local-project-run.log`，修正后复用已创建资产和分析，没有重复上传；首次/单目标规划记录和恢复日志分别保留。浏览器已实际显示同源模型、两条实算边界及人工复核方案；本地正式工作台可继续查看。完整`pnpm check`通过，`.run/tripo-local-project-check.log`。本轮不运行无关生产smoke。

## Tripo云端MinIO通道与真实候选（2026-12-07）

按用户要求复用已部署服务器MinIO，仅写项目桶`reform-aifix/tripo-demo/inputs/`独立前缀，私有凭据0600且忽略，未复制SSH密码到配置、未修改桶匿名策略/正式业务文件/云端服务。每次提交签名GET有效2小时；签名URL只在私有状态，页面不接触存储或模型Key。公网签名GET实测1007360字节、SHA256与损坏输入一致，匿名GET403。证据为Demo的`manual-20261207T090617Z-0406962a/minio-verification.json`。

同一损坏花瓶经Cloudflare提交的旧分割任务`296f6a99-59f9-4aed-9777-c34aa0b061d9`为FAILED / failed to download and upload file from url；改MinIO后分割`5e15df8b-6f22-4559-98a4-4c451deff3b5`为SUCCEEDED，实际GLB包含9个具名部件。显式选择9个真实部件，补全`4c5bfb42-d02d-4909-a223-1baa0354dec7`为SUCCEEDED并实际下载约1.4MiB候选。补全按官方示例省略版本，未混传分割v2；此结果更新下文“尚无成功补全产物”的历史状态，不代表质量通过。

原始坐标、无真值配准或缩放的评估为`NOT_ACCEPTED_FOR_INTEGRATION`：尺寸比约6.035/5.560/6.067，缺失区表面P95为166.151mm、保留区204.825mm，原顶点保留失败；闭合和不新增非流形边通过。独立视口构图让模型看似同大，不能据此断言尺寸保持。真实结果在浏览器左右对比可见并可下载。保留所有失败记录，未接入正式Worker/归档/链交易。

31项Demo测试通过（`.run/tripo-demo-minio-tests.log`），含限定桶/前缀、仅输入上传、私有签名记录及HTTP只允许显式MinIO输入来源；凭据文件已通过Git忽略检查。完整项目检查通过（`.run/tripo-minio-project-check.log`）；未运行与本次隔离Demo无关的生产业务smoke。

## Tripo独立样件与手动验证（2026-12-07，历史过程）

`demo/tripo-repair/`新增隔离CLI和手动上传Three.js对照页；未修改正式业务API、Worker修复路径或历史模型。网页选择残缺文件后先本地解析和预览，用户点击后才提交云端分割/补全，支持真实部件选择、轮询、失败恢复及真实产物下载。按用户要求生成180mm高、名义壁厚3mm、六瓣扭转空心花瓶，真值63744面、缺损输入55769面，移除约12.51%；GLB米/Y-up。手动文件在`demo/tripo-repair/models/`，完整真值只用于本地对比。

22项独立测试通过，`.run/tripo-demo-tests-v2.log`。测试覆盖接口路径/参数层级、GLB真实mesh名称、重复与未知提交禁止重发、失败任务显式恢复、Key不跨主机转发、路径隔离和场景变换/距离单位。实际云端记录分别保存在demo的忽略`.run/`：早期400源于提交路径错误，不能据此判断OSS支持性；修正后v1任务被服务告知停用，改用实际允许的v2.0-20260430。v2分割任务`ac42dd03-80f9-46aa-a018-bc29ae6f7576`最终FAILED / InternalError / model import timed out；完整真值未上传、补全未提交、无成功候选，不宣称修复已验收。

用户澄清“手动上传”为在本地Demo中选择文件并调用Tripo，已调整5206网页；不需要去云平台手动操作。重新逐项读取官方分割/补全文档，发现分割v2不能盲传给补全；补全按官方示例默认省略版本。网页依据公网model_url要求使用显式授权的临时HTTPS，私有OSS仅保留CLI实验，不作为已验证能力；当前无运行隧道或新云任务。没有真值的上传只报告几何变化与人工评审要求。尚不正式集成；本轮未调用生产修复/采用/存证，也未提交推送。

上传交互实测：在5206页面通过真实文件选择器上传示例损坏GLB，已显示缺损网格、READY、可用修复按钮和未提交任务；未点击付费提交。390px视口DOM宽度检查无横向溢出。新增无真值评估、上传不调用云端、跨站请求拒绝、未知/重复提交与独立补全版本等回归；日志`.run/tripo-demo-web-tests-final.log`。完整`pnpm check`通过，日志`.run/tripo-demo-project-check.log`。不运行生产smoke以避免无关业务写入，本机Demo HTTP接口由隔离测试验证。

## P1实现与实际验证（2026-12-07）

本批在原页面和既定架构上实现PILOT-INPUT/MESH/UX/EDIT/AGENT，不新增中间件，不修改上游Harness快照。V11新增来源登记和工作版本操作关系；迁移前停止写入并冷备26表、27对象，`.run/p1-20261207/pre-migration-backup.json`为PASS。本机源代码服务已加载V11，镜像和生产部署未更新。

| 能力 | 实现与证据边界 |
|---|---|
| 输入 | 静态GLB活动场景的层级TRS/矩阵、多mesh实例、多材质，负尺度同步绕序/UV；安全单OBJ+MTL+相对PNG/JPEG ZIP。最多32材质/图像、图像总量32MiB、单张8MiB/4096px；不支持骨骼动画、外链及复杂纹理通道 |
| 预处理 | 显式最大部件保留、绕序修正、有限平滑与保护边界/材质/UV缝的简化；独立输入和前后报告。达不到目标明确targetReached=false，不保证扫描去噪或精度提升 |
| 版本 | 通过质量门禁的候选继续修复、从历史输入派生恢复；Java检查角色、文件策略、项目状态、活动任务、CAS与操作者/请求绑定幂等，原文件和归档不可覆盖 |
| 资产/失败 | 全量来源/阶段筛选先于分页，三次目录SQL及批量文件；前端不再逐资产读详情。贴图/ZIP/UV/预处理错误分组和下一步入口 |
| Agent | 原方案区域显示目标边界、依据、风险及下一步；精确规划任务深链、业务标签搜索；删除重复summary，记录实际提示字节和服务商token，无虚构费用降幅 |

`backend/tests/integration/p1_workflow.py --execute`通过13组真实MySQL/MinIO/Worker/Harness检查，`.run/p1-20261207/report.json`：仅使用5个现有账号创建独立QA项目，ZIP(cm/Z)规范化80×4×60mm、两材质/两孔/两部件，去孤岛实际删除4面；层级TRS/双mesh/双材质GLB实算30×6×160mm。两次真实规划与CPU修复使开放边24→12→0，候选派生后重新分析、重新选区与确认；恢复历史输入再次2孔，14个历史下载文件hash不变。额外平滑最大位移0.519615mm；目标4面受到保护条件限制，实际1304面且明确未达到。含VIEWER/REVIEWER403、跨资产404、CAS409、幂等与size=1跨页来源/阶段过滤。已驳回筛选正例由Java集成测试覆盖，本轮API脚本未创建新评审/归档或链交易。

676项完整检查通过，`.run/p1-20261207/full-check-retest.log`：前端153、Java201、Worker123、采集35、运维65、Harness92、原生7，包含类型、Spotless、架构和生产前端构建。首轮`.run/p1-20261207/full-check.log`因最后新增Java测试未格式化失败，格式化后完整重验通过；另保留Harness工具undefined字段导致JSON guard拒绝的首次失败及修正重验。`pnpm smoke`实际持久化/对象往返/Worker通过，`.run/p1-20261207/smoke.log`。

原生运行台、工作台结构化方案和真实预处理报告已通过浏览器查看；准确深链打开对应新规划，展开“查找其他规划记录”可按胡桃木等业务名搜索旧轨迹并只读切换。既有3份真实历史只增加诊断侧车标签，不改JSONL；旧任务不补造token。新两次规划初始提示791/792字节，旧重复上下文构造基线12213/8324字节；`.run/p1-20261207/planning-metrics.json`保留服务商实际usage，字节减少不等于总token或费用同幅减少。

1280×720桌面和390×700窄屏检查资产来源空态、自定义下拉、版本文件/预处理dialog、禁用确认和取消；窄屏页面宽度390px无横向溢出，弹窗内容内部滚动。原四步向导实际选择ZIP，显示未解包/待分析，不虚构尺寸、面数或模型，单位/方向需人工确认。浏览器隔离127.0.0.1账号，未修改用户localhost会话或三组正式资产。

临时数据按报告精确ID清理：2项目、2资产、11任务、28个QA对象和2组QA轨迹；无采用、归档或上链。首次清理事务已成功，但范围外校验中`NOT(含nullable task_id的OR)`漏计3个正式SOURCE文件，报指纹不符；原失败`.run/p1-20261207/cleanup-result.json`保留，不重复删除或伪改PASS。修正维护脚本NULL谓词后，额外3项SQL回归及只读MySQL计数验证通过，`.run/p1-20261207/null-predicate-tests.log`及`null-predicate-regression.json`；独立只读工具`verify_p1_preservation.py`对照迁移前冷备，完整24个正式文件表记录一致、27个原对象逐项SHA256一致、其他范围外数据库记录与3份manifest摘要和旧原生轨迹全部一致，`.run/p1-20261207/preservation-verification.json`为PASS。最终5用户/1项目/3资产/9版本/3方案/9任务/3归档，无QA工作版本关系残留。

最终API、Worker、Harness及原生Web网关已恢复并加载源码；只读运行复核`.run/p1-20261207/final-runtime.json`确认API/MySQL/S3/Worker/Harness均UP、正式归档资产3项，未重复运行smoke以制造额外探针数据。未提交、推送、重建镜像或部署生产。

## P1实施前的进度复核与优化评估（2026-12-07，历史基线）

本次对照唯一方案、PLAN/TODO、源码、既有真实报告与当前服务做只读复核，未重新调用AI、修复模型或链交易。`/system/status`显示API/数据库/存储/Worker/Harness均UP；资源接口显示OBJ/STL/GLB/有面PLY、100MiB限制、proxy/gpt-6.1-sol及已启用的单图观察能力，gpuConfigured=false。服务在线与功能配置可用分别记录，不视为本次新完成推理或实物验收。最近一轮完整检查仍为`.run/readonly-console-fix-check.log`的596项通过。

| 范围 | 当前判断 | 尚需完成 |
|---|---|---|
| 用户/项目/权限与后端分层 | 内部试点已实现并验证 | 更大团队/企业组织等仍属扩展，非当前闭环缺口 |
| 上传/目录同步/分析/版本 | 受控文件输入已跑通 | 真实扫描、多材质资源包、节点变换、规模与预处理 |
| Agent规划/参考资料 | 真实文本规划；可选图像观察有独立能力边界 | 业务命名与定位执行轨迹、用量基线和重复上下文精简 |
| CPU几何修复 | 平面/圆柱/确认对称三条规则已实跑 | 非规则大缺损、任意局部编辑、多候选及三维生成后端 |
| 材质和贴图 | 单内嵌PNG/JPEG GLB保留与补片UV推断已实跑 | 通用UV、多材质、多通道、跨复杂图块及真实纹理重建 |
| 评审/归档/存证 | 不可变快照、ZIP逐文件hash、3份链与文件MATCH | 更完整几何/外观检查；当前不含全局自交、壁厚与真实原貌误差 |
| 部署与交付 | 当前本机服务可用，有既往冷备及隔离恢复证据 | 本轮源码仍有未提交改动，当前镜像/恢复复验及正式部署未完成 |

新增优化依据均来自源码：`LiveAssetsPage`每页列表后逐资产请求详情，来源/阶段筛选只覆盖当前页；`taskFailures`尚未细分新TEXTURE/TEXTURED_GLB/UV错误；`ObjectStorageService.get`、文件响应和ZIP路径存在整文件byte[]读入；规划输入同时包含analysis与analysisSummary，并通过工具读取上下文，适合先测量再精简；schema允许candidateCount但实际执行仍一次一候选，不能据此标为批量生成。管理员配置入口是只读摘要，完整Web配置编辑未实现。

已同步TODO中的分阶段优先级，修正旧“贴图整体未完成”条目为“受控链已完成、通用资源仍待完成”。建议下一批围绕真实扫描输入与实际操作反馈推进，再做编辑/质量扩展和独立生成式路线；不为此增加MQ或替换既定技术栈。此评估不等于完成这些新增功能，也不包含本次性能压测或新的完整浏览器体验审计。

## Agent只读运行台入口修正（2026-12-07）

截图中的session/create 403是只读网关正确阻止写操作，但原生首页的工作区选择器仍引导创建会话，产品入口与权限不一致。通过现有官方Slot扩展将空白首页替换为已有规划记录选择器、输入区替换为只读说明；选择记录调用原生uiWorkspace.openSession，继续复用原生对话及轨迹。后端未放开create/prompt/cancel，也未添加浏览器模型凭据、改写上游或历史JSONL。

前端运行台“就绪”要求原生应用框架和只读历史界面均已加载，不以iframe onLoad或框架挂载单独认定。无记录时展示真实空态，规划与修复仍通过三维工作台发起。浏览器用127.0.0.1隔离管理员会话实测首页列出3条记录，点击后成功读取真实规划对话及工具轨迹，桌面1280px无横向溢出，窄视口仍可读取；不再出现创建入口和消息编辑框。临时验证页已关闭、视口已恢复。

实际网关复核session/create、session/prompt、session/cancel均403，session/list成功返回3条记录，证据`.run/readonly-console-real-check.json`；业务清点仍5用户/1项目/3资产/9任务/3归档，未新建模型任务或执行AI调用。新增只读Slot导航/空态/保留原生历史及就绪门禁检查，完整596项检查通过，`.run/readonly-console-fix-check.log`。仅重启Agent Web网关与原生只读Viewer，Java/Worker/Harness规划服务保持运行；未推送或重建镜像。

## 正式演示数据与受控贴图修复（2026-12-07）

按用户要求冷备并校验本项目数据库和存储后清理历史业务。最初旧库26张表、48项目、64资产、338对象共105987752字节；保留Flyway迁移与外部区块链历史。原始完整备份`.local/backups/backup-20261207T052522Z-e846ab68/`，校验manifest摘要`f3bb726da748200b958cad250e950161cf1db8d0263771354ad55b73bf455b1d`，原Agent轨迹单独移入私有备份。`backend/scripts/presentation/reset_workspace.py`要求API停止、无活动任务、当前库/桶与已验证快照相同，按外键顺序事务删除本项目业务表，再删除快照登记对象并核查空状态，不禁用全局外键或删除迁移历史。

使用`admin`、`project_manager`（林知远）、`model_operator`（陈予安）、`quality_reviewer`（周书宁）、`asset_viewer`（许清和）五个正式角色账号，密码统一使用用户指定值且只从私有配置读取。项目“案上 · 日用物品数字修复”由负责人创建并授权，其余业务分别由操作员、评审员与访客完成。当前实际清点为5用户、1项目、3资产、9版本、3方案、9个COMPLETED任务、3归档、24模型/报告文件、9参考资料、27对象；没有残留旧测试项目或额外探针任务。报告`.run/presentation-data-inventory.json`。

原创样件与纹理、目标及算法参数位于`tests/fixtures/presentation/`，生成源码`backend/scripts/presentation/`：胡桃木托盘200×24×120mm、7796输入面、平面补654面；青釉笔筒76×114×76mm、12552输入面、圆柱补6544面；云石镇纸约100×48×74mm、9536输入面、确认X=0镜像补448面。均为设计生成的受控局部删面输入，非实物扫描；完整设计真值隔离于`.local/presentation-ground-truth/`，不上传给Agent或修复器。

Worker增加独立appearance读取/导出/推断模块，静态单mesh、单OPAQUE材质、单内嵌bufferView PNG/JPEG颜色贴图及逐面角UV；最多8MiB、4096px单边、16777216像素。复杂材质/外链/dataURI/节点变换/复杂UV图块明确拒绝。几何焊缝保留逐角UV，有纹理canonical为GLB；Java继续以现有角色/租约/文件授权发布，GLB执行payload为m/Y-Up。候选OBJ为几何，候选PREVIEW GLB保留观测贴图，补片外观显式为INFERRED_NOT_CAPTURED。工作台与归档优先当前/冻结同版本GLB，展厅默认原材质，橙色补片独立作为修复范围提示。

`backend/scripts/presentation/seed_workflow.py`实际完成三组分块上传、源字节hash、实算分析、选区与尺寸/文字/图片参考、版本模板、配置模型的Harness规划、操作员确认、CPU规则修复、评审员采用和访客ZIP下载。三组观测顶点最大位移0、原面保留、边界减少、候选纹理bytes与源贴图hash一致；三个ZIP逐文件校验通过。最终真实记录`.run/presentation-workflow/report.json`；三份存证已CONFIRMED且`/evidence/verify`链上与文件均MATCH，`.run/presentation-evidence-verification.json`。初轮联调已完整跑通，随后为使前两组缺口清晰调整背面/内壁UV材质分区，保留初轮报告及备份并清理后使用最终输入重建；未重写已归档材料，外部链历史不删除。

当前完整595项检查通过（前端138、Java188、Worker82、采集35、运维58、Harness89、原生5），包括9项新增Worker贴图检查、Javacanonical GLB输入契约及前端文件选择/冻结版本检查，日志`.run/presentation-final-check.log`。联通预检`.run/presentation-preparation-smoke.log`通过，探针数据在最终重建前清理；最终实际业务报告中API/MySQL/存储/Worker/Harness均UP。浏览器实际检查三资产带贴图缩略图、操作员工作台与候选质量资料、归档中心及原材质展厅，原静态底座保留。API/Worker/Harness及原生运行台均已重新启动加载源码；未推送、重建镜像或发布生产。

## 内存口径及人员信息行修正（2026-12-07）

曲线、图例、悬停提示和明细表统一为“物理内存占用（含缓存）”，保持原宿主机历史数据。新增当前API JVM堆已用/已提交/上限/非堆数据，主图展示堆已用，监控弹窗说明范围。JVM指标不冒充全部进程RSS，也不含Worker、Harness或其他程序；无数据不显示0。API已重启加载新字段，无新增迁移或依赖。

人员列表原`live-row-title`受同优先级的通用`display:block`覆盖，造成图标独占一行。改为独立`personnel-identity`内联flex，图标与显示名称中心差实测0，用户名在下一行并与姓名文本对齐；窄屏保持表格内部滚动，页面宽度390px不溢出。

577项完整检查通过（前端130、Java187、Worker73、采集35、运维58、Harness89、原生5），`.run/memory-personnel-check.log`；新增测试覆盖未知/零内存和字节单位、JVM与宿主机历史隔离。6组真实接口验收通过，`.run/memory-personnel-real-api.log`，临时QA账号已软删除；smoke通过，`.run/memory-personnel-smoke.log`。实际检查人员列表、1280×720概览及监控详情、390×844读数和标签，截图`.run/memory-personnel-ui/`；短屏页脚底部708px、配置无需滚动。未执行模型推理、修复、链交易或推送。

## 导航精简与服务中断反馈（2026-12-07）

按用户反馈，模型工作台、模型查看、候选对比评审、重复的导入入口不再占用子菜单；从资产列表、模型页或采集页进入。模型服务/系统配置详情从管理概览卡片进入，子菜单保留主要功能目的地。深链接仍可访问，工作台和导入页归属对应导航大类，角色授权不变。

共用错误界面改为简洁图标、说明及防重复点击的重试按钮。网络中断与5xx使用连接恢复文案，401/403/404/409等不混为服务中断。项目内服务中断时集中显示恢复界面，避免文件策略告警与页面报错叠加；暂时隐藏但保留业务页挂载状态，权限错误仍走原授权失败分支，文件策略失败仍默认拒绝读取。

通过3001独立Vite与18317本机转发代理，将真实API请求临时返回503，未停止8080业务服务。实际观察断线时仅一处恢复界面、重试失败仍有明确操作入口；恢复转发后自动回到原资产页并保留“盖板”筛选。首次恢复发现旧项目请求错误分支卸载业务页，已修正并重验；连接状态也不再将请求失败前的缓存显示为绿色。临时代理/前端验证进程已停止，390px视口已恢复。新增4项错误分类/网络/取消/503检查，完整检查通过，日志`.run/navigation-recovery-final-check.log`。未推送或重建镜像。

## 页面文案与连接入口整理（2026-12-07）

项目导航、工作概览、资产列表、导入、方案模板、审计、人员项目选择、任务与归档等展示位置统一去除名称中的“验收 / UI验收”标记及其前置分隔符；使用共享展示函数，编辑草稿、存储记录、文件名及冻结交付材料保留原值。导航连接入口改为无底色小状态点，保留连接详情。清理旧连接组件中已过时的“演示工作区、业务待接入”说明。实际浏览器检查审计页、资产卡片、390px导航和连接弹层，截图所示项目名称已无“UI验收”，资产标题已无“验收”。

## 按角色分类导航（2026-12-07）

共用原TopNavBar品牌与玻璃材质，主导航改为大类触发器和流程子菜单；项目下拉仅搜索切换项目，头像菜单只保留账号与安全/相机帮助/退出，重复采集快捷按钮与散落业务入口删除。ADMIN使用平台总览/项目业务/平台管理，EDITOR使用项目工作/模型修复/成果归档/协作信息，REVIEWER使用评审工作台/成果归档/项目协作，VIEWER使用资产浏览/成果归档/项目协作，OWNER补充协作管理。菜单和命令搜索共享唯一领域目录，不扩大Java授权。

未选项目或模型时禁用相应流程并提示，管理员平台页面不再隐式选择首个项目；归档项目隐藏导入，保留历史与IAM。角色/项目/版本上下文变化关闭旧菜单，修复/对比/归档和平台panel深链接保留。子菜单用固定门户防止导航裁切，保留磁吸与共享滑块、减少动画偏好；支持方向键/Home/End、Escape/Tab退出与焦点恢复。快捷命令打开时关闭导航菜单，避免高层弹层重叠。

实际使用ADMIN及4个临时项目账号登录OWNER/EDITOR/REVIEWER/VIEWER检查，浏览器观察与对话截图确认角色主菜单、操作员修复流程、评审员比较入口、访客只读入口、所有者有“添加已有账号”而无“创建用户”。390×700下4类主菜单均可见，子菜单坐标在视口内，无页面横向溢出；Escape返回项目业务触发器，Ctrl+K命令面板打开后menu数量0。原localhost管理员会话与127.0.0.1的QA会话隔离，QA已登出，视口恢复。独立空项目与4个账号已清理，`.run/role-navigation-qa.json`的cleaned=true；准备/清理脚本`backend/tests/integration/role_navigation.py`。没有改既有账号、模型或归档。

10项新角色目录检查和更新后的共享导航SSR检查通过。首次SSR因Node不能读取组件CSS而失败，`.run/role-navigation-tests.log`保留；测试仅隔离Vite负责的样式加载，生产CSS未绕过，角色与语义断言保留。最终574项完整检查通过（前端128、Java186、Worker73、采集35、运维58、Harness89、原生5），含类型/格式/架构及构建，`.run/role-navigation-release-check.log`。服务连通检查`.run/role-navigation-smoke.log`通过。源码与方案/设计规范/约束已同步，未提交、推送、重建镜像或发布生产。

## 管理员概览与实际监控（2026-12-07）

ADMIN工作概览已独立于项目业务概览，没有选定项目也能展示资源、默认模型和系统摘要。复用共享导航，不保留本批最初添加的专属导航外观。模型/系统入口是只读启动配置摘要，人员和审计复用既有实现，不宣称完成浏览器配置编辑。

V10保存API宿主机CPU/内存、已发布文件登记容量及公开API请求/5xx计数，每60秒采样、保留45天。7/30日按上海日期聚合，未采集字段保留NULL。日历史不足两天时展示最近24小时内最多60条真实分钟记录和最新读数；轮询不重播曲线动画。登记容量不代表磁盘/MinIO剩余容量，执行器在线不代表上游模型调用成功，密钥仅返回配置状态。

8项新增Java集成测试及5项架构检查通过；真实接口5组PASS，覆盖401/403、停用会话、周期校验、持久化分钟数据与密钥不泄露，临时账号已软删除。证据：`.run/admin-overview-api-tests-v4.log`、`.run/admin-overview-real-api.json`。最终当前工作树573项检查通过（前端127、Java186、Worker73、采集35、运维58、Harness89、原生5），含并行更新后的共享导航和密码策略；`.run/admin-overview-final-check-v3.log`。smoke再次通过，`.run/admin-overview-final-smoke.log`。未调用修复模型、发起链交易、推送或构建镜像。

实际检查1584×992、1512×860、1280×720及390×844：桌面配置卡片无内部滚动，短屏底部操作可见，窄屏纵向阅读且无页面横向溢出；三个标签等宽，卡片与按钮提亮银白高光。原图与迭代位于工作区`docs/UI设计/工作概览/管理员控制台/`。早期SQL保留字、停用状态测试预期、分钟字段热更新及导航测试类型/CSS加载失败日志保留。

## 密码规则调整及人员功能最终检查（2026-12-07）

按用户明确要求改为至少6位，支持纯数字且无字符组成要求；前端创建/重置/个人改密、Java PasswordPolicy及首次BootstrapAdmin使用相同规则，BCrypt UTF-8最多72字节不变，既有密码与会话保护不被重设。初始化管理员存在时仍跳过未使用的初始化密码检查。

临时账号以六位数字完成真实创建/登录、管理员重置及个人改密后的再次登录；未修改既有账号密码，9组人员/权限真实MySQL检查PASS且临时账号/项目全部清理，`.run/personnel-password-real-api.log`及`.run/personnel-api-report.json`。浏览器确认创建密码minlength=6及“至少6位，可使用纯数字”提示；创建表单已提供管理员/操作员/评审员/访客四种默认角色，选择评审员后新增项目实际继承评审员，可逐项目调整。

最终564项完整检查通过（前端118、Java186、Worker73、采集35、运维58、Harness89、原生5），`.run/personnel-password-check.log`；smoke五类源服务UP，`.run/personnel-password-smoke.log`。API已重启加载规则。源码和文档更新，未提交/推送、构建镜像或发布生产。

## 人员与权限统一（2026-12-07）

项目成员与团队用户合为“人员与权限”，共用原UsersPage，旧成员DOM实现删除；`page=members`仍进入同一页面并预选项目。管理员可全局搜索/项目/角色/状态筛选和分页，创建用户时同一事务绑定多个项目角色并选择启停；资料、密码、删除仍委托既有用户服务。项目所有者可添加启用的已有账号、调整或移除自己项目角色，不能创建平台账号或修改平台角色。模型文件策略仍复用原组件，为筛选项目独立提供权限上下文，切项目保留未保存策略离开提示。

聚合接口不返回密码或存储信息，非管理员只见范围内授权、平台角色为null。批量授权按项目排序锁与目标账号锁串行，旧成员接口使用相同账号锁；base快照冲突409，不覆盖并发修改。OWNER不可移除/降级或转移，归档项目仍可维护IAM，停用账号不能新增/改授角色。复用现有用户/成员表，无新增账号持久层或中间件。

9项新增Java集成测试覆盖跨项目/越权、重复与非法创建、停用初始账号、所有者保护、陈旧快照及两线程空base竞争（仅一份授权成功）；8组真实MySQL检查PASS，`.run/personnel-api-report.json`及`.run/personnel-real-api.log`，临时QA项目/账号已软删除清理。首次测试fixture遗漏created_at导致7项setup失败，`.run/personnel-java.log`保留；补齐fixture后通过，未放宽生产约束。

实际1280px/390px查看统一列表、创建弹窗、项目自定义下拉和评审员选择、Escape返回/焦点，窄屏无页面横向溢出，表格内部滚动。浏览器只检查表单与选择，不在真实项目中创建测试授权。557项完整检查通过（前端115、Java182、Worker73、采集35、运维58、Harness89、原生5），包含类型/格式/架构与构建，`.run/personnel-check.log`；smoke项目持久化/存储/Worker正常且五类源服务UP，`.run/personnel-smoke.log`。本地API已重启加载新接口，未提交/推送或重建镜像；未调用修复模型或链交易。

## 本次源码发布检查（2026-12-07）

累计工作概览、归档展厅、原静态底座、统一背景及品牌导航纳入本次源码提交。提交前当前工作树539项完整检查通过（前端113、Java166、Worker73、采集35、运维58、Harness89、原生5），包含类型/格式/架构检查与前端构建；日志`.run/release-20261207-check.log`。`pnpm smoke`验证项目持久化、存储往返和Worker任务完成，API/数据库/存储/Worker/Harness均UP，日志`.run/release-20261207-smoke.log`。只发布源码，镜像重建及生产部署不计为完成。

## 角色工作概览当前状态（2026-12-07，已验收）

原工作概览现根据当前项目角色显示评审工作区或资产观测台。Java提供一次聚合接口；React仍通过原WorkspacePages展示，Live控制器只负责数据、权限与动作。数量覆盖项目全部非删除资产；趋势按Asia/Shanghai统计7/30天；候选、方案和Agent时间均绑定实际输入/执行记录，归档与存证动态遵守当前权限。

两种布局已按选定图逐区精修：统计层级、玻璃材质、圆角与内缘、按钮、图表渐变/虚线网格/提示、单层当前关注、模型构图及右侧状态时间列。桌面按窗口高度分配空间，底部动态/优先处理不再被整页面板撑走；390px正常纵向滚动。真实模型、数量、名称、时间和待办与概念图不同，未用概念图数字、照片或预计算演示替代正式数据。

完整检查539项通过（前端113、Java166、Worker73、采集35、运维58、Harness89、原生5），`.run/workspace-overview-final-check-v3.log`；smoke确认API/MySQL/MinIO/Worker/Harness均UP，`.run/workspace-overview-final-smoke.log`。实际接口7组PASS，`.run/workspace-overview/4fee5d37b0/report.json`；四角色、空项目、筛选、真实模型、对比刷新与响应式证据在`.run/workspace-overview-ui/`。浏览器最终验收复现过模型模式切换空白，现已修正旧解析资源作用域与新视口竞争；原错误与两轮无错误重验分别在`model-switch-before-fix.json`、`model-switch-after-fix.json`，不掩盖失败记录。

6个临时成员关系移除、4个QA账号停用，`cleanup-report.json`确认未修改历史资产、未调用模型或创建链交易。开发源服务运行当前代码；镜像及生产发布继续独立验收。原图及视觉报告位于工作区`docs/UI设计/工作概览/`。

## 统一背景与品牌导航（2026-12-07）

所有业务页面底色收敛到`--kin-page-background: #141617`，不再由旧页面实色和归档黑色渐变分别覆盖；卡片/浮层/几何材质保留层次，归档底座继续使用原静态图片。三维地平线读取同一变量。概览的`appearance/is-overview`导航分支已删除，统一资产库同款；左侧为立方标识、粗体RE:FORM和分隔线，窄屏保留名称，项目菜单保持可访问。

实际1280×720及390×700检查：资产库、工作概览、模型工作台与归档展厅背景正常；资产库与概览导航均只有一个header、0个旧外观分支，桌面条高48px。390px平台名可见，品牌区与操作区无重叠，无页面横向溢出，视口已恢复。535项全仓检查通过（前端109、Java166、Worker73、采集35、运维58、Harness89、原生5），`.run/unified-background-check.log`、`.run/unified-navigation-check.log`；最终前端构建`.run/unified-navigation-build.log`。此前归档检查失败记录保留，后续工作区类型问题已消除。本轮未调用修复模型、发起链交易或发布镜像。

## 归档展厅当前状态（2026-12-07）

归档名称现可进入`?page=archives&project=…&archive=…`展厅。模型只来自冻结采用版本，文件受ARCHIVE及CANDIDATE策略控制；切换作用域卸载模型，保留既有归档详情/流程清单/ZIP与存证组件。参考首屏静态底座已按用户要求原图本地保存为`product/web/public/archive-showcase/plinth.webp`，删除Three.js替代底座；模型、霓虹文字与展示材质独立呈现，材质不写回模型、不冒充扫描贴图。

已实际查看1280×720及390×700首屏，原底座图片显示、真实笔筒归档几何和材质切换正常；窄屏页内滚动可查看归档材料。前端109项测试与构建通过，日志`.run/archive-showcase-test.log`、`.run/archive-showcase-build.log`。完整检查未通过：`.run/archive-showcase-check.log`记录工作概览`OverviewTrendChart.tsx`的config.type联合类型和字体weight字符串两处既有错误，未擅改并行工作区文件。未执行模型修复、存证交易或发布；贴图能力仍待开发。

更新：2026-12-07。本轮从工程基础推进到有权限、有真实文件和真实计算的内部试点闭环。计划见 [PLAN](PLAN.md)，任务台账见 [TODO](TODO.md)，接口见 [CONTRACTS](../../backend/docs/CONTRACTS.md)，独立审计见 [AUDIT](../../backend/tests/integration/AUDIT.md)。

## Agent运行台品牌当前状态（2026-12-06，已验收）

运行台统一为RE:FORM现有立方标识和项目名称。项目自己的`profile/reform-brand`双端插件注册原生品牌槽并停用`ui-brand-official`；侧栏/空态logo、网页标题、favicon、加载标识和外层文案已适配。底层技术依赖、上游版权和原始会话内容保留，没有修改固定上游快照或只读授权。

实际1280px/390px查看通过：项目SVG加载、旧官方品牌槽0、会话标题使用RE:FORM后缀，原轨迹/工具记录可读；窄屏标题和状态分行，无横向溢出。完整514项检查（前端95、Java159、Worker73、采集35、运维58、Harness89、原生/品牌5）及构建通过，`.run/agent-brand-final-check.log`；真实运行台负例7组PASS，`.run/native-console-negative/61361a040b/report.json`。wheel含插件，smoke确认源服务UP，`.run/agent-brand-smoke.log`。无额外模型或链交易。累计源码纳入本次main发布，具体提交以Git记录为准，镜像/容器恢复保持独立待办；下文未提交状态对应历史检查时间点。

## 品牌标识当前状态（2026-12-06，已验收）

正式项目已接入重构立方、RE:FORM轮廓字标、深浅底与应用图标。同一母版生成SVG、16/32/48px多帧ICO及180/192/512px PNG；主HTML和独立首页声明相同favicon、Apple图标和manifest，旧favicon地址保持同图兼容。首页导航/品牌信息、工作区入口及登录欢迎区域统一，原点云、布局与动效保留。

实际图片加载、桌面/390px首页和工作区、390×600登录及Escape通过，`.run/brand-ui/report.json`与截图；512项完整检查通过，`.run/brand-final-check.log`。首次首页保护失败后仅对授权品牌槽做精确规范化，其他结构和动画仍校验原哈希。资源`product/web/public/brand/`，规范见工作区`docs/UI设计/品牌标识规范.md`。仅改静态品牌与前端接入，未重跑模型/上链或发布镜像。

## 后端规范化当前状态（2026-12-06，已验收）

Java已整理为`modules/<业务>/controller、service、mapper、entity、dto、vo、domain`和`infrastructure/storage`。固定ApiResponse/错误类型、请求/响应VO、22张业务表的实体与实际使用的Mapper已落地；复合主键使用显式操作，不伪造单字段主键。普通CRUD实际使用BaseMapper，复杂关联/权限/锁/条件更新在具名XML中，生产源码无业务JdbcTemplate、通用SQL转发器或Controller SQL/事务。原Workflow保留兼容编排入口，实际职责分到资产、文件、方案、任务产物、评审和归档服务。

四空格由固定Spotless/AOSP检查，5项架构约束防止Controller持有事务/持久层、Controller互调、SQL越界和遗留无主Mapper XML。MyBatis保留NULL及全NULL联接行，关闭二级缓存并限制一级缓存到单语句，保留当前权限/租约复核。固定边界明确类型；动态模型报告和历史快照保留受控Map，旧HTTP/Python契约不变。未修改V1—V9、前端或上游Harness源码。

最终完整检查512项通过（前端95、Java159、Worker73、采集35、运维58、Harness89、原生3），`.run/backend-refactor/final-check.log`，包含类型检查/构建、格式与架构测试。38个真实MySQL接口和材料hash先严格比对通过，验收新增记录后再次比对所有既有记录与材料通过，`.run/backend-refactor/public-contract-existing-records-report.json`。首次比较的JS负零在保存JSON基线时归一化，比较器已按相同JSON域处理；不可变材料仍独立比较原始字节SHA-256，没有改应用数值或历史数据。复审发现非法产物ID强转会变500，已恢复400门禁并用数字/数组/对象/NULL负例验证任务不完成。

真实API额外61组通过：基础权限13、分块/PLY13、文件策略12、项目/模板14、识图租约9，报告路径见TODO。识图租约测试期间临时暂停Harness，结束后恢复。真实盖板/笔筒全链PASS；首轮`.run/acceptance/17570282fa/report.json`因镇纸上游HTTP/2流失败整体FAIL，原证据保留；镇纸单独重验`.run/acceptance/f5b74bfda6/report.json`PASS。三例都执行真实分析/模型规划/CPU修复/评审/ZIP，不采用预计算输出或伪造模型结果，也没有修改自动重试策略。

期间只在API进程临时禁用新存证，原私有配置未改；已恢复原自动存证，新测试归档保持NOT_REQUESTED。`.run/backend-refactor/preservation-report.json`确认旧交易、区块9、payload/manifest hash不变，链与8文件MATCH；verify仅更新本机核验元数据，不发新交易。最后smoke通过且API/MySQL/MinIO/Worker/Harness均UP，`.run/backend-refactor/final-smoke.log`。源码未提交/推送，镜像未重建；流式文件、OpenAPI、请求追踪仍为下一批，未计入完成。

## FISCO BCOS存证当前状态（2026-12-06）

已实现并实际验收：新候选采用后，归档与V9存证任务同事务创建；Java经WeBASE-Front提交FISCO BCOS2.9.1。历史不补录，链故障保留归档，有限退避后可人工重试。固定ABI、当前权限/文件策略、冻结JSON/SHA-256、租约续期/丢失门禁、未知结果先查后写及首次回执恢复均已实现。模型正文仍在MinIO，私钥未进入项目。

合约通过内置浏览器IDE v0.6.10实际上传、编译并以admin部署至`0xe21ee051847765835d0c2174ed3211f6b4704a2f`；chainId/groupId均1、区块8、部署交易`0xcb9fa10471c5bd7e99b23bcf9db0194b6493f01b84ee012c0e8d176a0b037543`。源码和本地优化产物在`backend/contracts/fisco/`；实际IDE创建字节码与回执另存`deployments/group1/`，不冒充与本地优化产物相同。

盖板真实上传/规划/CPU修复/采用/归档报告`.run/acceptance/b09501a890/report.json`通过；归档`ee9d24d0-eafc-4c04-91ea-65b7969a237f`自动存证交易`0x321a6c619d66b626ec4ba93bdd75ab3f50a8ec294cea9ceb8979ad365f3510af`在区块9确认。独立真实API`.run/blockchain-evidence/ba5b7c0071/report.json`7组PASS：链/8文件MATCH、材料/ZIP哈希一致、修改本地副本可检出、跨项目和下载策略强制、原manifest不变。不是实物精度或任意补全验收。

原归档页状态/详情/复制/核验已实际操作，390px页面和dialog无横向溢出，`.run/blockchain-ui/report.json`及截图。最终检查499项通过，另7项真实本地EVM测试通过，`.run/evidence-final-check.log`；首次时钟精度失败已修复，原日志保留。最新API重启后smoke通过，`.run/evidence-final-smoke.log`；独立再核验7组PASS，`.run/blockchain-evidence/f0c9974187/report.json`，原交易/区块不变。16归档仅1条存证，历史未补录。源库V9已冻结；运维58项验证V9关系及旧备份兼容，V9镜像/容器恢复未重新验收，V8报告只对应历史基线。

## 最新本机跟进（2026-12-06）

圆角细节已补齐：原工作概览、待办、项目及归档行列表使用统一裁切边界与首尾行内缘圆角，防止悬停底色露出矩形角；整行按钮键盘焦点在边界内沿19px圆角显示。来源筛选外14px/内10px，搜索框与模型卡片绘制层对齐，保持现有布局与动效。已实际检查桌面悬停、来源切换、紧凑列表及390px工作概览/下拉浮层；466项完整检查和最终构建通过，`.run/corner-polish-check.log`、`.run/corner-polish-build.log`。本次为前端调整，未重新执行模型修复或生产部署。

登录弹窗已去除线框和多余说明；本机管理员维护后实际重启、登录与smoke通过。BootstrapAdmin在账号已存在时跳过未使用的初始化密码校验，新建管理员仍执行原初始化要求；两项回归测试通过。最新完整检查466项通过（前端92、Java123、Worker73、采集35、运维51、Harness89、原生3）及类型检查/构建，证据`.run/admin-password-full-check.log`和`.run/admin-password-smoke.log`。

六小时批次已推送main的`0dfef24a565f42382c042e5f9b92febbbe4335f0`；此后的登录样式与管理员启动修复仍为本机未提交改动。下文V8镜像及隔离恢复证据对应当时基线，受影响的Web/API镜像需在发布最新改动前重建复验。

## 六小时完善批次的验收状态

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

## 2026-12-08 项目共享 Harness 原生会话

本机通过五个角色的真实 Java 会话和原生 Web 验收。操作员在托盘历史会话输入问题，约五秒后收到模型答复，独立访客浏览器读取了相同的新增问答。评审、访客和所有者的共享页显示只读提示。针对两个资产的个人咨询均收到实际模型回答，切换账号或资产会进入独立记录。管理员通过原生插件接口停用、重启验证并复原内置消息反馈插件，访客请求管理接口返回 403。首次联调的缺失模型适配器与等待失败保留在本机日志，最终真实调用通过。

原始雕像归档与冻结清单一致，链和 11 份文件均为 MATCH。完整检查 780 项通过。业务基线、原生共享发言、个人咨询、插件复验及归档证据分别位于 `.run/harness-collab/full-check.log`、`.run/harness-collab-shared-ui-record.json`、`.run/harness-collab/accept-verified.log`、`.run/harness-collab/second-asset.log`、`.run/harness-collab/admin-plugin-result.json` 和 `.run/harness-collab/archive-check.json`。此次实现及实测范围为本机。

## 500 万面原分辨率修复与局部参照验收（2026-12-08，本机）

使用同一有两个缺口的合成曲面，分别从正式浏览器导入 5,000,000 个三角面的 GLB 与二进制 STL。下表为正式 API 下载的最终候选。耗时分列为浏览器上传、Harness 规划任务、Worker 正式修复任务，从打开对比页面到两个视口载入的本机耗时均约 4 秒。

| 原件 | 上传 | 规划 | 修复 | 候选面数 | 归档 ID |
|---|---:|---:|---:|---:|---|
| GLB，90,002,232 字节 | 4.82 秒 | 25.90 秒 | 约 22 秒 | 5,004,056 | `0b636539-ca9c-48de-a7a4-6ca0bca5048d` |
| STL，250,000,084 字节 | 12.35 秒 | 39.50 秒 | 20.48 秒 | 5,004,054 | `e7a477b4-ad35-4880-b1bf-2dcfd2923901` |

两份归档 ZIP 都经重新下载，完整 GLB、独立预览及归档摘要校验通过。STL 全部 500 万个原始三角面的有向坐标经独立复核，GLB 米制 float32 序列化最大误差约 0.00000185 mm。M5 32 GiB 独立 Worker 运行时，两格式分析用时 7.46/10.94 秒，修复 18.22/21.23 秒，修复进程峰值约 1.89/1.97 GiB。500 万面加 1 的两个源文件均被预检拒绝，闭合后的候选允许超过输入上限。另对 Stanford XYZ RGB 手稿做原生不规则扫描导入验证，下载文件含 4,305,818 面，转为 GLB 后全量分析通过，未提供自动修复方法。证据目录 `.run/five-million/` 内的 `formal-glb/`、`formal-stl/`、`direct-intent-glb/` 和 `manuscript/` 分别保留正式、保护开口与扫描件结果。

对历史 Dragon 四孔采用 PMP 后，新增 9,483 面，四孔双向较差 P95 为 0.39、15.86、9.75、0.06 mm。独立 Bunny 扫描按预先固定的四处各留出 80 面，逐处双向较差 P95 为 0.074、0.295、0.106、0.071 mm，接缝法向角 P95 为 5.53°、23.66°、39.92°、6.17°。Bunny 是有天然开口的原始网格，这项对照仅覆盖固定的四处局部曲面。CGAL 和 PMP 在同一邻域上的结果见 `pmp-cgal-5m.json`。Docker 构建的 Linux arm64 Worker 已断网执行本地 PMP 程序并生成补片。

在另一个有干扰部件的合成样件上，操作员点选对侧参照后，盲测双向较差 P95 为 0.0183 mm，平滑平面补片为 13.08 mm。正式候选 `2fb04ecb-c531-49d0-b7ad-2ac0f67475ff` 的来源报告记录了参照区域和实际对应几何。另一个无可用参照的正式任务被拒绝，未发布候选。证据见 `.run/donor-benchmark/`。

在隔离环境中运行固定版 SeMIGCN，以 PMP 初始补片及已观测区域为输入，对半径 10 mm 的球体遮挡区域训练 100 轮。冻结输出后，两个方向各采样 4096 点。双向较差 P95 从 0.308 mm 降至 0.267 mm，但预测将原有观测点移动了最多 0.323 mm。该路径保留为离线实验，结果在 `.run/five-million/research/blind/evaluation.json`。生产补洞采用原面保护与局部相交门禁。

## 修复 Agent 自动识别（2026-12-09，本机）

操作员在已有工作台依次点击「Agent 识别并补全」「生成修复方案」「确认并执行」。识别建议读取当前工作版本的几何分析，保留功能开口和用途不确定的部位。生成时保存选区及其修订号，Harness 根据允许的方法和参数提出草案，Worker 产出通过检查的候选后送审。

新建操作员账号在项目 `38e47966-7775-43de-ab76-1198c262ac7f` 完成两次浏览器验收。资产 `a0b8efdb-22c5-4657-8284-f13f823fcfc6` 采用默认建议，补齐一处缺口并保留 80 条外缘边。资产 `0345a89f-fa12-48bc-9988-443cc5ac0e17` 原有四处边界，操作员将第三处改为保留，首轮规划失败，显式重试后批准范围保留。导出候选复核显示前两处已补，后两处保留。两件资产均进入待评审状态。证据见 `.run/recognition/mixed-tray/verified-api.json` 与 `.run/recognition/four-boundaries/verified-api.json`。同项目的「四区域试件 · 自行体验三步修复」保留初始状态。

## Agent 高级参数、视口联动与分角色归档（2026-12-09，本机）

项目「修复 Agent · 高级参数与归档验证」实际导入了合成样件。操作员从工作台识别待补区域，左侧显示建议选区并自动对焦。生成方案时，Harness 调用模型读取当前版本的测量结果和支持的方法，在逐项许可的范围内填写执行参数。对称面与参照点有实测支持时记录为 `measured_candidate`，供操作员核对形状假设。自由曲面高级表单、批准请求、Worker 回执和归档清单中的数值已逐项比对。

| 样件 | 归档方法 | 新增三角面 | 归档 ID |
|---|---|---:|---|
| 四处开口试件 | 多孔局部修补，保留外缘 | 33 | `7aacccf6-9176-4787-aeaf-d8311bb0f05e` |
| 曲面试件 | 自由曲面 | 160 | `cf35c6fb-5ef8-490d-98cd-28734d16f675` |
| 鞍形曲面 | 自由曲面 | 154 | `2d08eb1f-9f9b-45af-b2a6-bfef75cbf25c` |
| 内外壳试件 | 径向内外壳 | 30571 | `8d7bfd6e-3890-4c53-a7ec-a7359db8ee5c` |
| 带干扰部件的对称试件 | 局部对应补建 | 1926 | `eb36792e-49b3-42a2-b4bd-41467b220e4b` |

对称件首次执行因规范化 OBJ 转换产生的约 2.6×10⁻¹³ mm 舍入差而失败。修复比较精度后，从该资产失败记录重新生成方案，无需重新填写参数，执行通过。五份候选均由独立评审账号在浏览器对比页采用。访客账号读取归档并验证每包 8 个文件的大小及 SHA-256，尝试提交评审决定时收到 403。模型响应、批准值、Worker 输入、生成文件摘要及冻结参数的验收记录在 `.run/advanced/` 下各样件目录的 `role-acceptance.json`。归档中的拟合容差是计算设置，缺失原形的精度需另用独立参照验证。
