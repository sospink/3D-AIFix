# GPT生成算法的独立CPU实验

此目录不接入正式Harness执行工具。用户已授权的算法实验由`tripo_demo/gpt_experiment.py`运行：
只给GPT损坏网格采样/边界，程序通过`mesh_task.load_input/save_candidate`取得实际数据并输出数组。
组合组额外提供已有算法源码，真值、生成器和业务私有环境不挂载到容器。

运行容器使用`--network none --read-only --cap-drop ALL --security-opt no-new-privileges`，
只读输入/代码、独立输出、非root身份、1CPU/1GiB、64进程和120秒期限。
主进程再验证归档解压预算、类型/索引、原数组前缀、实际新增面、拓扑和GLB重新读取。
模型自拒绝后返回原数组不算修复成功。程序输出、模型响应及失败记录均保留在忽略的`.run/`。

本次镜像名为`reform-gpt-repair-sandbox:20261207`。Dockerfile以已有Worker实验镜像为基底，
独立构建目录`.run/gpt-sandbox-build/`仅有Dockerfile与公开依赖源码，不含项目环境文件。
Linux/aarch64没有Triangle 20250106的PyPI wheel，因此从以下官方固定源码构建：

- `drufat/triangle`：`595b43eb6682992a0b1012b9671bf860c0e6ae56`
- 对应`c`子模块`drufat/triangle-c`：`8b9e1046e5cddab1298d3204f10c93665836cf99`

上游Python包装源码和C源码均完整下载并验证gzip后，解压到构建目录`triangle/`及`triangle/c/`。
不使用不明二进制代理。构建失败及修正重验日志在项目`.run/gpt-repair-sandbox-build*.log`。

```sh
# 在项目根、已准备上述构建目录后：
docker build -t reform-gpt-repair-sandbox:20261207 .run/gpt-sandbox-build
```

实验程序会在发送新GPT请求前检查镜像。每个实验目录只发一次请求；已有响应可恢复执行，
未知请求、超时或已发出但无确认响应时不自动重发。复跑已有脚本不证明重新调用了模型。
生产接入还需要代码审阅、版本化发布及更多样件验证，不能把该目录视为任意代码执行API。
