# 正式链路验收输入

这里仅保存受控合成模型的残缺输入，来源于工作区 `experiments/repair-validation-20261202/cases/`。它们不是扫描仪实测数据。原始实验目录只读，未复跑或覆盖基线。

OBJ单位mm、Z-Up；GLB遵循m、Y-Up。上传时必须填写对应单位/坐标。Worker只得到残缺输入，不能读取完整参照或历史输出。

- `storage-lid-damaged.obj`：局部近平面缺损。
- `pen-holder-damaged.obj`：圆柱侧壁缺损。
- `paperweight-damaged.obj`：需要用户确认x=0对称面；不能靠观察推断唯一真实缺失侧。
- `storage-lid-damaged.glb`：同一缺损几何的另一格式输入。

正式验收必须实际上传、分析、规划、修复并下载新产物。不能复制旧候选充当本次处理结果。隐藏非对称反例与真实扫描样件另行检验；水密不代表恢复真实形状。
