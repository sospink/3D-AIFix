# Tripo 独立修复验证

## GPT实际算法实验与正式Worker升级

本轮使用已有gpt-6.1-sol代理实际生成程序，只有损坏几何及可选的既有算法源码进入提示；API Key不进入程序或容器。代码在无网络/无密钥、只读输入、1CPU/1GiB/120秒的独立Docker环境执行，完整真值只在产物摘要冻结后独立评价。

| 条件 | 结果 |
|---|---|
| 固定算法基线 | 缺失区P95 0.106824mm，最大0.192044mm |
| GPT独立程序首版 | 观测区域遮挡P95约7.748mm，自拒绝，无新补片，不算修复 |
| GPT＋现有算法 | 候选通过导出/拓扑；缺失区P95 0.104998mm、最大0.201280mm、原顶点位移0 |
| 独立首版的观测反馈请求 | 代理408，未自动重发，不能据此判断算法能力 |

GPT＋算法的P95仅略低于基线，最大误差略高，不能凭该单例称为普遍提升。其程序增加多方向留出、边界与采样壁间距检查。结果位于`.run/gpt-repair-review-20261207/`，5206现已展示固定算法与GPT组合产物并可下载。此隔离代码生成尚未成为正式Harness工具。

环向算法代码已迁入唯一实现`services/worker/src/aifix_worker/geometry/radial.py`；本Demo CLI只委托该实现。正式本机Java/Harness/Worker链路已真实跑通一组已保存的REPAIR边界，候选在工作台可查看，独立P95约0.106548mm。记录在`.run/worker-formal-pair-20261207/local-project-report.json`。三个参考项目源码保存在`services/worker/upstreams/`，未运行其预训练模型。

### 原有Tripo与独立基线记录

**当前提供本地网页手动上传验证。** 打开`http://localhost:5206/`，选择残缺GLB/OBJ/STL/PLY，预览后点击“开始云端修复”，页面实际提交分割、选择真实部件并补全、下载产物及显示几何对比。上传本身不触发云调用；刷新页面保留任务。云服务器MinIO通道已使实际分割与补全成功并下载候选，但本次几何基线未通过，不进入正式项目集成。

最新实验`manual-20261207T090617Z-0406962a`：Cloudflare输入返回下载/导入失败；换为云服务器项目MinIO签名GET后，分割任务`5e15df8b-6f22-4559-98a4-4c451deff3b5`成功返回9个具名mesh节点。显式选择全部9个真实部件，补全任务`4c5bfb42-d02d-4909-a223-1baa0354dec7`成功，实际下载约1.4MiB的GLB。

原始坐标评估为`NOT_ACCEPTED_FOR_INTEGRATION`：输出/输入三轴尺寸约6.035/5.560/6.067，缺失区表面P95约166.151mm，保留区P95约204.825mm。输出闭合、未增加非流形边，但尺寸/保留顶点门槛失败。独立相机适配会让两模型看似同大，不代表实际尺寸保真；不得把下载成功作为精密修复通过。未做真值配准/缩放以掩盖差异。

## 同一输入的本地正式项目实测

后续复核新增了独立的`observed_ring_sparse_fourier_interpolation_v1`实验，已生成并在5206页面展示本地补全网格；这是新增方法，不是下文现有正式Worker规则的执行结果。用户已决定继续以自有本地算法为主，Tripo不进入默认修复链。

新方法只读损坏输入，从保留的完整环向截面识别稀疏频率，再拟合内外壳和轴向变化；遮挡留出验证使用独立的已观测截面。频率并非写死，额外测试可从另一输入识别3/7模式。运行期间模型文件访问审计禁止外部参照及生成器导入；重建产物SHA256冻结后，独立评估才读取完整/缺失真值。

最终约束三角化版本：43199顶点、86394面，新增30625面，原28112顶点/55769面完全保留。GLB重新导入后开放边/非流形/退化面均0，绕序一致。缺失区面积采样2048点P95=0.106824mm、最大0.192044mm；候选到真值表面P95=0.017622mm；原顶点最大位移0。输出/真值包围盒比例约1.000153/1/1。输出/损坏输入X尺寸约1.0444，是补回损坏输入缺失的外轮廓极值，没有整体缩放。

首版耳切后细分结果在GLB float32导出后出现415条非流形边和46个退化面，**不接受**；旧的仅表面距离通过结论不足以验收。失败版本保留于`.run/radial-review-20261207/audited-candidate/`，最终使用`quality-candidate/`，独立报告与模型均可核对。查看器只发布最终版本，保留Tripo原产物不覆盖。33项独立测试及完整项目检查通过。

这仅验证了理想、分层环向采样、径向单值内外壳的合成花瓶，不代表任意扫描件。未知缺损上的非周期细节、扫描噪声、全局自交与制造壁厚尚未验收。正式Worker/Harness/Java策略、人工确认与正式页面按钮接入仍待实现，不能将实验展示标为正式在线修复。

已通过本机正式Java API上传相同SHA256的损坏GLB，实际Worker分析及Harness模型规划完成。保留项目“修复效果对比 · 扭转花瓶”、资产`b189266d-02ea-41d1-bcd2-50dca6ae9ced`，当前操作员可访问；没有采用、归档或上链。完整真值未交给Worker或Planner。

实算55769面、28112顶点、455条开放边、B001/B002两条边界。平面拟合残差分别14.1624/13.1155mm（门槛0.02mm），圆柱方法均因邻域法向/轴不一致拒绝，镜像既无确认平面也无登记的条件路径。第一次规划标记两个缺损，第二次明确仅B001以排除多目标歧义；两次真实Agent均返回`manual_review`。最终`NO_EXECUTABLE_LOCAL_REPAIR`，未启动REPAIR_MODEL、无本地候选。不能以保留原输入冒充“本地修复更好”。

可复查本机`http://localhost:3000/?page=studio&project=4ddb1b84-3852-46a4-9fe5-c4f6926d55c8&asset=b189266d-02ea-41d1-bcd2-50dca6ae9ced`。完整实测报告在`.run/manual-20261207T090617Z-0406962a/local-project-report.json`。脚本`tripo_demo/local_project.py`复用正式API和私有登录配置，通过已保存ID恢复；重跑已有实验不创建新模型请求。明确修改目标会保留前次规划并创建新的规划，需按任务授权使用。

这是用户授权新建的云端实验工具，位于`demo/tripo-repair/`。不恢复旧业务Demo、不修改正式业务接口、不把本地预计算结果当作云端产物。网页通过仅监听本机的Python服务调用云端；Key留在后端私有环境文件。

## 运行

在`3D-AIFix/`执行：

```sh
uv sync --project demo/tripo-repair --python 3.12 --extra dev --locked
demo/tripo-repair/.venv/bin/python demo/tripo-repair/run.py prepare --case complex-vase
```

命令输出新的实验目录；下面用`RUN`代指该目录，执行时替换为真实路径，不要输入字面量`RUN`。

```sh
# 只读检查，不创建生成任务；随机任务返回UNKNOWN不代表模型权限已验收。
demo/tripo-repair/.venv/bin/python demo/tripo-repair/run.py probe

# 提交一个分割任务：存在提交记录时默认拒绝再次提交。
demo/tripo-repair/.venv/bin/python demo/tripo-repair/run.py submit --run RUN --stage segment
demo/tripo-repair/.venv/bin/python demo/tripo-repair/run.py wait --run RUN --stage segment

# 多部件时，必须从实际GLB节点选择；仅一个部件时可以省略--parts。
demo/tripo-repair/.venv/bin/python demo/tripo-repair/run.py submit --run RUN --stage completion --parts ACTUAL_MESH_NODE_NAME
demo/tripo-repair/.venv/bin/python demo/tripo-repair/run.py wait --run RUN --stage completion
demo/tripo-repair/.venv/bin/python demo/tripo-repair/run.py evaluate --run RUN
demo/tripo-repair/.venv/bin/python demo/tripo-repair/run.py serve --run RUN --port 5206
```

浏览器查看`http://localhost:5206/`。上面的CLI命令用于单独调试；网页使用时只需启动最后的`serve`命令，选择文件并点击修复，不必先手动执行submit/wait。鼠标旋转/滚轮缩放；页面每4秒读取本机任务状态，云端按20秒间隔轮询。多部件分割后需手动选择缺损所在部件，单部件自动继续。输入、候选和真值分别构图，不自动调整模型文件坐标或尺寸。依赖主项目已有的Three.js文件，无额外在线CDN。

支持GLB（米）、OBJ/STL/有面PLY（明确选择毫米或米），输入及转换产物上限150MB/100万三角面；非GLB转换为GLB后上传。暂不支持外部贴图资源包、GLB外链资源或纯点云。可点击“使用残缺花瓶示例”进行仅本地预览。任意上传没有完整真值时，只计算几何变化，标记需人工评审，不宣称恢复真实原貌。

## 配置与鉴权

- Key只保存到忽略的`.env.local`，权限0600；参考`.env.example`，不得提交或放入浏览器。
- 使用业务空间域名的`/api/v1`，不是文本模型的`/compatible-mode/v1`。
- 分割版本通过`TRIPO_MODEL_VERSION`配置。首次实际分割返回v1停用、仅允许`v2.0-20260430`，因此分割默认采用该实际允许版本。补全独立使用`TRIPO_COMPLETION_MODEL_VERSION`，默认不传，遵循官方示例；补全文档仅列v1，不可把分割v2复制到补全。
- 提交路径为`/services/aigc/video-generation/3d-generation`；补全任务的`original_model_task_id`放input，`part_names/completion_mode/model_version`放parameters。
- 结果从`output.results[]`读取；分割优先`seg_model_url`，补全读取`model_url`。原始响应与带签名产物链接仅存在0600的实验私有状态，不进入网页报告。

## 上传

官方Tripo分割要求公网`model_url`或同账号成功的前序3D任务ID。网页优先使用项目已有的云服务器MinIO：点击修复后上传损坏输入至`reform-aifix/tripo-demo/inputs/<runId>/<sha256>.glb`，生成2小时有效的GET签名地址，并下载核对SHA256后交给Tripo。桶保持私有、不设置匿名策略、不改业务对象；完整/缺失区真值不上传。新Demo对象暂保留用于复核，签名过期不等于删除对象。

云端MinIO私有配置位于本目录忽略的`.run/minio-credentials.private.json`（0600），或用`TRIPO_S3_CONFIG_FILE`指定私有JSON。仅含`S3_ENDPOINT/S3_BUCKET/S3_REGION/S3_ACCESS_KEY/S3_SECRET_KEY`，复用项目专用桶凭据，不使用存储管理员身份。当前服务器原有入口为HTTP19000，仅允许这一显式配置的HTTP来源用于输入摘要核验；不会放宽云端产物的HTTPS校验。签名地址是临时持有者凭据，完整链接只写私有文件，不进页面/日志。

CLI保留早期私有临时OSS实验路径（`/uploads`与`oss://`资源解析），但Tripo接口文档没有承诺该通道，且实际导入超时，不再作为网页默认通道。

如提供`TRIPO_MODEL_URL`，工具先下载并核对SHA-256，确保URL与本地损坏输入完全相同，再提交；不允许拿其他完整模型或公开样例冒充本次输入。

未配置云端MinIO时才提供Cloudflare临时链接选项，必须显式勾选。此前该通道实际返回`failed to download and upload file from url`，不能视为可用通道。`host-input`只开放带SHA路径的残缺输入，支持HEAD/Range；其他路径、真值、状态与凭据均404。网页服务仍仅监听127.0.0.1。

## 防重复及失败恢复

- 提交意图先落盘，再发送POST；POST无自动重试。超时/未知提交保留`SUBMISSION_UNCONFIRMED`，不能用重试标志重发。
- 有任务ID时继续`wait`。首次查询至少间隔10秒，随后20秒查询；401/403/429立即停止。
- `--retry-rejected`只用于明确4xx拒绝、未创建任务的人工修正。
- `--retry-terminal`只用于已经GET确认FAILED的任务，显式创建新任务且保留旧ID/错误，可能产生新费用。不会因程序重启自动执行。
- 部件名直接解析分割GLB的具名mesh节点；猜错/重复名称在付费提交前拒绝。多部件不默认全部补全。

## 样件与验收

默认样件是新生成的六瓣扭转花瓶：高180mm、名义壁厚3mm、63744个真值三角面；内外侧壁制造不规则缺损，移除约12.51%的面，功能瓶口保留。GLB为米、Y-up。可选`lid/holder/paperweight`只复制原实验基线，不修改它。

完整真值与缺失区域真值只参与本地评估。报告在原始坐标中计算缺失区表面距离、保留区表面距离、原顶点最近距离、尺寸比例、位移、闭合性与非流形边。没有用真值配准或缩放来掩盖云端变形。界面独立构图不代表尺寸一致。

合成基线沿用缺失区P95≤0.25mm、原顶点保留及闭合等门槛；任何未满足项均不能标为可接入验收通过。真值距离是采样估计，全局自交/壁厚/可制造性及真实扫描泛化仍未验收。

## 检查

```sh
demo/tripo-repair/.venv/bin/python -m pytest demo/tripo-repair/tests -q
```

测试覆盖接口路径和参数层级、结果字段、真实部件提取、无自动付费重试、失败任务恢复、Key不泄漏/不跨主机转发、文件服务器路径隔离、米/毫米与场景变换。测试替身只存在单元测试，不作为真实云端成功的证据。

官方参考：

- https://help.aliyun.com/zh/model-studio/tripo-segmentation-api-reference
- https://help.aliyun.com/zh/model-studio/tripo-mesh-completion-api-reference

实际运行证据保存在本目录忽略的`.run/`，任务ID、失败记录、报告与模型分别留存。正式接入必须在取得真实云结果并通过评审后另行推进。
