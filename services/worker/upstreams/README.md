# 修复方法参考源码快照

按用户要求拉取三个官方仓库，仅作为方法审阅、协议适配和独立验证的输入。
不加入Worker包依赖、不自动执行安装脚本、不下载或冒充已加载模型权重。
源码保留原始LICENSE与NOTICE；实际修改在本项目受控实现中进行，上游快照不直接修改。

| 目录 | 官方仓库 | 固定提交 | 许可证 |
|---|---|---|---|
| PoinTr | https://github.com/yuxumin/PoinTr | `4603257ed3db9e7dad349b712e1b2fe0da207015` | MIT |
| MeshXL | https://github.com/OpenMeshLab/MeshXL | `1bfbf568ee188291f7d0bf021506b90d6f282c21` | MIT |
| DiffComplete | https://github.com/JIA-Lab-research/DiffComplete | `73563f0e14d67c9201bdec468f9d1ee73ca259a4` | Apache-2.0 |

PoinTr、MeshXL由固定Git提交导出；DiffComplete由该提交的官方codeload归档导出。
不含模型权重；原仓库的外部数据/子模块链接不等于依赖已经安装。
当前未执行三项目的预训练模型推理，也未据此认定其效果或CPU/GPU兼容性。

本轮优先验证现有GPT接口提出/改进算法、由隔离CPU执行器运行的能力。
它与直接运行三个仓库的预训练网络是不同实验；前者成功不标记后者已集成。
具体进度与验收统一记录在项目docs/PLAN.md、TODO.md和IMPLEMENTATION_STATUS.md。
