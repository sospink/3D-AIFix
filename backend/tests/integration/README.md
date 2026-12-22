# 独立业务验收

`negative_api.py` 是独立真实API负面测试，补充主Agent的三组正向修复验收。它使用已有本机私有环境配置，创建独立 `qa_<runId>` 用户和项目，不触碰其他测试或用户数据，不调用模型，不把凭据写入报告。

在API、MySQL、MinIO和Worker已启动且主Agent确认可联调后，从项目根执行：

```sh
backend/harness/.venv/bin/python backend/tests/integration/negative_api.py
```

覆盖：未认证与CSRF、管理员自锁保护、用户名/密码验证、角色/启停/改密/删除使旧会话失效、项目成员权限、非法上传和GLB外链、真实原始文件哈希、跨项目文件读取、移除成员后的任务列表/详情、降为VIEWER后的旧权限、内部令牌隔离、失效租约读取与回传、带资产项目的删除约束。

结果写入忽略目录 `.run/integration-negative/<runId>/report.json`。完整浏览器交互、真实AI规划/修复、取消中的进程终止、服务重启恢复和真实扫描仪输入需单独验证；本脚本不能代替这些结论。

`check_geometry.py` 独立解析主验收下载的candidate OBJ，重新计算面与边，验证原始有向面和顶点保留、新增面确实存在、边界减少、非流形不增加，且quality JSON与真实几何计数一致。它不读取历史修复输出或完整真值，不把拓扑检查当作缺失形状误差。

```sh
python3 backend/tests/integration/check_geometry.py .run/acceptance/<实际runId>
```

`check_hidden_asymmetry.py` 仅在独立评估阶段读取受控实验的两份完整参照，确认正常样例和隐藏非对称反例的损坏输入完全相同，再比较下载候选与隐藏参照的X极值。它给出隐藏形状偏差的几何距离下界，不冒充P95或完整表面距离，也不会把真值发送到Worker或模型。

```sh
python3 backend/tests/integration/check_hidden_asymmetry.py .run/acceptance/<含paperweight的实际runId>
```

`context_api.py`创建独立用户、项目、实际模型和纯色PNG/JPEG，验证版本上下文、角色、revision并发、三类参考、图片解码/限额、跨版本隔离、删除保留与历史只读；不调用模型。`verify_context_snapshot.py --asset-id <实际资产ID>`只读核验已完成的方案/任务/归档、真实原生工具轨迹和下载几何。两者报告写入忽略的`.run/`，不输出凭据：

```sh
backend/harness/.venv/bin/python backend/tests/integration/context_api.py
backend/harness/.venv/bin/python backend/tests/integration/verify_context_snapshot.py --asset-id <实际资产ID>
```

`reference_vision_api.py`验证可选单图理解。默认不运行；需要已明确配置并验证支持图片的proxy、V8 API和Harness，以及显式开关。脚本只生成一张64px纯红PNG，创建新隔离项目与临时测试成员，实际调用一次模型，核验明确同意/提供商模型绑定、权限、幂等、未自动加入上下文、人工NOTE来源/冲突/幂等与删除原图后的只读历史。失败不会自动重新创建付费任务，测试账号结束后停用，历史保留。

```sh
backend/harness/.venv/bin/python backend/tests/integration/reference_vision_api.py --allow-model-call
```

报告在`.run/reference-vision-negative/<runId>/`；它不能代替真实客户图片准确率、图像生成三维、几何修复或浏览器交互验收。
