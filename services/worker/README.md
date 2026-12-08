# RE:FORM CPU Geometry Worker

## 高分辨率 GLB 与退化面清理（1.7）

GLB 允许最多 100 万三角面和 100 万顶点，超过 50 万面的几何工作版本采用索引 GLB。
`topology_cleanup_v1` 处理精确重合顶点归并后产生的重复角索引零面积面。执行前逐面识别，
预测删除后的闭合边拓扑，并验证退化面、非流形边、开放边和不一致绕序均归零。
批准参数为 `{"removeDegenerateFaces":true}`，一次最多移除 4096 面，沿用人审采用流程。
产物包括候选 OBJ、预览 GLB 和质量报告。报告以从 0 开始的原面编号列出删除项，
核对全部输入顶点及有效面保持原序，并重读 GLB 对比逐面顶点坐标和闭合边拓扑。

## 受限局部对应部件重建（1.6.1）

第六种策略`local_symmetry_patch_v1`只用于有明确对应先验的研究重建：
已保存REPAIR边界、人员确认平面、`reconstructionMode:RESEARCH_HYPOTHESIS`均必需。
支持无贴图且仅实际使用一个材质的模型，保留原顶点/面和观测面材质/UV；
局部及导出交叉检查必须PASS。参数与门禁见主项目`docs/CONTRACTS.md`。
GLB 按原顶点和 UV 建立索引。GLB 和二进制 STL 均支持最多 100 万个三角面，其他格式最多 50 万个三角面。二进制 STL 每次解码 16,384 个三角面，按浮点坐标精确合并重复顶点，保留面顺序和绕序。100 万顶点的预算按合并后的顶点数计算。
已完成雕像正式归档，不代表真实缺失形状精度通过。

## 局部曲面与保边处理（1.5）

`freeform_patch_v1`从目标缺口周围的实际观测拟合薄板样条，验证单值局部图表、
四折观测留出、折叠/投影重叠/规模，再保边约束三角化。允许调整平滑、
观测留出容差和补片目标边长；原顶点/面保持不变。运行依赖与1.4环向方法共用
`--extra radial`（SciPy/Triangle），缺失时分析明确不可用。
这不是雕像断肢或任意语义部件生成器；完整范围和参数见`docs/CONTRACTS.md`。

预处理增加保边双边法向平滑、累计位移上限与手动X/Y/Z旋转，始终派生新输入。
候选和重新读取的GLB均有接缝二面角、受预算限制的新增面局部交叉、
有限采样间距检查；共享顶点面对及原面之间的交叉不在检测范围，
采样距离不等于真实壁厚。正式质量报告不宣称缺失原貌或扫描精度。

Python 3.12独立环境：在主项目根执行 `uv sync --project services/worker --python 3.12 --extra dev --locked`。运行 `pnpm dev:worker`，单次领取执行 `python3 scripts/dev.py worker --once`。

支持 `SYSTEM_PROBE`、`ANALYZE_MODEL`、`REPAIR_MODEL`。Java负责权限、业务状态和持久化；Worker只通过受租约限制的HTTP网关获取本任务输入、上传产物、续租和回传，不直连数据库，不持有永久S3凭据。

## 环向内外壳方法（1.4）

`radial_shell_patch_v1`已登记为受控CPU方法。本机Mac启用可选依赖：

```sh
uv sync --project services/worker --python 3.12 --extra dev --extra radial --locked
```

没有可选依赖时，原三种方法继续可用；双边界分析明确返回`RADIAL_DEPENDENCIES_NOT_CONFIGURED`，不会把该方法标为适用。Linux/aarch64缺Triangle对应PyPI wheel，需另从固定官方源码构建再配置；本次未更新云端运行环境或镜像。隔离实验的构建证据见Demo sandbox，不默认将实验镜像作为生产Worker。

方法仅适用于Y轴规则截面、径向单值、能从观测区识别稳定周期的一对内外壳。最多10万顶点/20万输入面、256个合格截面、每边界2000顶点；三角化前面积预算、条件数、四方向观测遮挡验证、壳归属和采样壁间距检查均须通过。不读取完整真值，不使用预训练权重。

参数只能为`{"boundaryLoopIds":["B001","B002"]}`，不得混用单边界/镜像参数。两条边界必须都已保存为REPAIR，经Java批准冻结；OPENING、未保存、重复或未知范围由Java/Harness/Worker分别拒绝。全局自交、制造壁厚和隐藏非周期细节仍未验收，采样壁间距不等于完整壁厚证明。

1.4也为所有修复方法增加GLB导出后重新解析的拓扑/重复面检查；失败不发布候选。生产质量报告新增`exportRoundtrip`，原历史报告和归档不改写。GPT生成代码实验在独立无网络容器中进行，正式Worker只执行已登记代码，不直接运行模型返回的任意Python。

## 实际处理链路

- 接收单文件OBJ/STL/GLB/PLY面网格几何，验证格式、资源引用、有限坐标、索引与规模。
- OBJ不加载外部材质；GLB外链与required扩展拒绝。标准GLB按米/Y-up读取，其他格式按显式mm/cm/m及Y/Z轴归一化到mm/Y-up。
- PLY支持1.0 ASCII、binary little-endian与big-endian，x/y/z标量和整数vertex_indices/vertex_index列表；三角面原序保留，简单凸共面四边面按固定对角线拆为两三角。大于4边、凹/自交/非共面四边面明确拒绝，需先在原厂软件三角化；没有面的点云拒绝，不伪造曲面重建。颜色、法线和额外标量不保留，source记录ignoredPlyProperties及属性保留状态。注释中的纹理路径从不解析。
- PLY头最多256KiB、单行64KiB、每元素64属性，只接受vertex后face；list仅允许面索引。声明数量、实际三角数、标量类型范围、有限性、索引、行字段数量、截断与多余数据均受检；不会先交给通用解析器再处理超限。
- 精确重复顶点归并以处理STL及UV接缝，记录输入SHA、变换和归并数量。原始上传字节保持不变。
- 计算真实顶点/面/尺寸、连通分量、开放边界、非流形、绕序和退化面；每个边界给出稳定B001编号和三维点。
- `inputQuality`另给未引用顶点、同向循环等价重复面、反向重复面组、唯一边长及三角面积的min/p05/median/p95/max/mean；每个边界给采样边长摘要。`diagnostics`明确INFO/WARNING/ERROR、真实数量及是否阻止自动修复；`automaticRepairBlockers`与repairable、方法eligible/supported/conditional及执行入口一致。
- 未引用顶点原样保留并提示WARNING，多个正常连通部件仅INFO，不一概视为坏网格；重复面、非流形、退化、绕序不一致或分叉边界则转人工处理。重复面检查包括普通边计数和绕序可能漏过的反向重叠薄片；候选发布前再独立复查。所有指标描述输入网格结构与采样，不代表真实扫描噪声、扫描精度、自交或原貌误差。
- 对每个边界只读测量平面/圆柱局部拟合，保存methodEligibility、实际残差/轴/半径/弧角和拒绝原因；预检查不三角化、不新增几何、不生成候选。执行时复用同一拟合逻辑。
- 分析任务导出canonical OBJ、浏览器GLB预览及完整analysis JSON。
- 批准后的修复任务现场执行指定策略，导出candidate OBJ、patch OBJ、带新增面着色的GLB预览和quality JSON。不存在预存候选回填。

## 算法与限制

| 策略 | 前提与拒绝条件 |
|---|---|
| planar_patch_v1 | 简单闭合边界，最大离拟合平面残差≤0.02mm；非简单边界或退化三角化拒绝 |
| cylindrical_patch_v1 | 邻接已观测面满足圆柱先验，拟合半径有效、最大径向残差≤0.2mm、缺损弧<180°；不适配拒绝 |
| mirror_patch_v1 | 必须由人员确认单位法向及平面偏移，法向指向缺失侧；仅单边界，观测不对称或可能新增重叠时拒绝 |

几何实现版本`reform-cpu-geometry-1.2`修复粗采样边界的补片细分预算误判：边界不可拆时，边长L要求邻接三角形另外两边不能都小于L/2。内部边名义目标仍为2mm，实际目标取`max(2mm,0.75×最长受保护边界参数边长)`，在三角不等式下界上留余量；不改变平面/圆柱拟合前提，不移动原顶点、不拆原边、不放松独立质量检查。质量fit.patchSampling报告名义/实际目标、边界采样、0.75系数及参数空间度量；这是网格细分策略，不是扫描精度或缺失形状分辨率保证。极端复杂形状仍保留原计算预算和明确拒绝。

参数为 `boundaryLoopId` 或 `symmetryPlane:{normal:[x,y,z],offsetMm,source:"user_confirmed"}`。有多个边界时不自动填全部；需明确选择目标，其他功能开口保留。开放边界不自动等于破损。

新版REPAIR任务携带冻结的selectionContext和contextRevision；Worker执行前复核版本、revision、真实边界与角色。非空选区只允许REPAIR目标，OPENING或未指定边界拒绝；保护说明指保留全部已有观测几何，不是自由画笔。参考图片metadata、说明及声明尺寸只供来源审计，不识图、不替代实测、不按用户尺寸缩放已有网格。旧任务无上下文仍可按原协议执行。

analysis.supportedStrategies仅列出至少一边界真实fit通过的局部曲面策略；单边界时conditionalStrategies可登记mirror_patch_v1，但其methodEligibility仍为未确认先验，不自动视为适用。批准还需校验所选边界及用户确认。拟合通过不等于隐藏形状正确。

修复前必须 `assumptionsConfirmed=true`。独立检查原规范化顶点位移为0、原面顺序与索引不变、目标边界减少、无新增非流形/退化面且绕序一致；失败不发布候选。无完整真值时形状精度为NOT_EVALUATED，全局自交/壁厚和可制造性亦未验收。几何补全不等于恢复真实原貌。

任务在独立临时目录和进程组中处理，子进程不继承服务凭据。200MiB输入、500000面、1000000顶点、100m尺寸上限；复杂边界、补片细分、stdout和文件大小另有限制。120秒墙钟和CPU限制，租约丢失/取消会终止进程组。不是任意模型的通用生成式修复服务。
子进程JSON请求上限为2MiB，可容纳有数量/字段限制的中文参考资料快照，超限明确拒绝；原始模型仍经文件通道处理。

## 验证

```sh
services/worker/.venv/bin/python -m pytest services/worker/tests
services/worker/.venv/bin/ruff check services/worker/src services/worker/tests
```

`tests/fixtures/`是从项目受控实验只读复制的三份损坏输入，运行时不读实验目录、不读完整真值。测试对这三份输入分别现场计算平面/圆柱/镜像补片，验证原始区保持、拓扑检查与格式导出；另测多开口保留、STL精确焊接、GLB标准单位及外链拒绝、无效输入、缺少批准与隔离子进程产物。不会改写历史实验基线。

新增`tests/test_ply.py`覆盖三种编码、严格头/属性/尺寸/面数边界、错误索引与截断、点云/不支持面拒绝、带颜色的几何保留说明、真实隔离Worker进程及PLY→分析→CPU补片→OBJ/GLB链路。项目`tests/fixtures/models/ply-open-box-ascii.ply`为8顶点/5个凸四边面的小型合成输入（mm/Y-up），不是扫描样件。粗边界回归覆盖2—1000mm方形、20×0.01mm等细长边界，原边保留且不会陷入不可达的2mm细分目标。三份既有输入独立复跑仍分别新增933/7368/1714面，原观测顶点位移0、原面保留，实验基线未改。

大量独立小部件的边界遍历改为一次插入顺序扫描，保留已有B001等编号及有向顶点序列。合成100万顶点样例本机总处理49.692s→4.596s，输出hash不变；单个实例不能代表所有扫描模型性能。独立Linux/arm64镜像在768MiB真实cgroup、swap=0、1CPU下完成50万面和100万顶点例，以及重复面与3类超限检查，没有OOM。几何与完整HTTP服务联通须分别验收。

从主项目根复现，输出只进入新`.run/performance-20261206/`子目录，不调用模型或读客户文件：

```sh
services/worker/.venv/bin/python scripts/bench_geometry.py
# 需要Docker/Colima；只创建并清理带本次标记的无网络测试容器
python3 scripts/bench_geometry_container.py
```

### 多缺口曲率补全（1.8）

`multi_boundary_patch_v1` 处理含 1–8 条简单闭合边界的模型，单环最多 512 个顶点。操作员将每条边界保存为待修复 `REPAIR` 或功能开口 `OPENING`，至少选择一个待修复边界，批准参数 `boundaryLoopIds` 只列出待修复项。`removeDegenerateFaces:true` 允许清理重复角索引的零面积面。PMP 在每个断口的观测邻域内三角化、细分并平滑曲面。如交叉检查未通过，Worker 将有向环起点移到对侧，重新计算一次，也可尝试仅作三角化。每次均检查补片与原面、先前补片及自身非邻接面的交叉。原顶点和有效原面须保持原序，功能开口须在计算后和 GLB 重读后逐条匹配有向边。`perLoop` 记录各次尝试的交叉结果、最终方法、邻域面数及接缝。支持几何或单一实际使用的无贴图材质；真实缺失形状的误差需独立参考数据评估。

对单环模型，该策略用于超过 50 万个输入面的网格；其他单孔采用既有平面、圆柱等策略及其适用性判定。从主项目根目录安装 SciPy 和本地程序。需要 CMake 3.20+、C++20 编译器。首次配置按 SHA-256 校验固定源码包。Worker 只运行安装在自身 Python 解释器旁的 `aifix-pmp-fill`。

```sh
uv sync --project services/worker --python 3.12 --extra dev --extra radial --extra infill --locked
cmake -S services/worker/native/pmp -B .local/pmp -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$PWD/services/worker/.venv"
cmake --build .local/pmp --parallel 2
cmake --install .local/pmp
services/worker/.venv/bin/python -m pytest services/worker/tests/test_multi_boundary.py
```

构建固定使用 [PMP 1c0820b](https://github.com/pmp-library/pmp-library/tree/1c0820b19bfbd6eb1e92859f5194e477e044c848)。所用网格及补洞源码为 MIT，构建时限制最终翻边只能作用于新增边，同时开放仅三角化重试。包内 Eigen 5.0.1 主要使用 MPL-2.0，构建启用 `EIGEN_MPL2_ONLY`。安装目录 `share/aifix-pmp/` 保留两个项目的许可证，分发时需随包保留，并向接收方提供固定版本的 Eigen 源码获取位置。容器通过多阶段构建安装相同程序。历史 1.8 报告中的 MeshLib 方法标识和产物按原记录保留。

离线对照脚本在同一损坏模型、同一有向环和同一组邻域面上，对 PMP 和 CGAL 返回的补片分别计算接缝角及局部交叉。CGAL Polygon Mesh Processing 的补洞模块采用 `GPL-3.0-or-later OR LicenseRef-Commercial`；对照脚本从单独的解释器加载固定版本 Python 绑定，Worker 镜像仅安装 PMP。CGAL 绑定没有返回 C++ 的公平化完成标记，记录的指标来自实际返回的补片。

```sh
uv venv --python services/worker/.venv/bin/python .local/cgal-offline
uv pip install --python .local/cgal-offline/bin/python cgal==6.0.1.post202410241521
services/worker/.venv/bin/python scripts/compare_hole_fill.py input.glb .local/cgal-offline/bin/python comparison.json
```

大于 100 万面的版本以完整 GLB 保存 `canonical` 或 `candidate`，另用 meshoptimizer 0.25 生成 `preview`。在安装完 Worker 环境及 CMake 后，从主项目目录执行 `scripts/build-meshoptimizer.sh`。安装脚本校验源码包 SHA-256，把 gltfpack 及 MIT 许可安装到 Worker 解释器旁边。源文件和全分辨率结果保留原始几何，预览保留开放边界，目标为 20 万面。目标面数受模型结构与误差条件影响。Linux 服务配置的 8 GiB 内存预算适用于单个大型任务，准备部署时应给数据库和存储另留空间。

需要离线复现学习算法对照时，从主项目目录执行 `scripts/run-semigcn-offline.sh <新实验目录>`。脚本在独立 Python 环境中运行固定版 SeMIGCN 的无真值训练入口，只读入已封口的初始网格、缺损原件、光顺网格和掩码。训练结束后再利用留出曲面做双向距离和观测点位移评估。
