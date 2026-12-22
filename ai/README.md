# RE:FORM｜人工智能工程师

**只运行一个 Python Worker。** 负责网格分析、真实几何补孔、复核、进度回传和已支持的动画计算。规划和问答由后端机的 Harness 提供，画布特效由浏览器渲染。这里不安装 Java、MySQL、MinIO、Harness 或前端，不收集任何外部模型密钥。

分机包已包含运行和测试所需的 Worker 源码，略去仅供研读的 `worker/upstreams`。请单独领取试拼网格和配对文件。

## 第一次准备

推荐使用 Ubuntu 24.04 虚拟机或 Windows 的 WSL2 Ubuntu。请在 Linux 文件系统（例如 `~/reform/ai`）解压，避免复制另一台机器的 `.venv`。macOS 使用本机终端。Worker 使用 POSIX 进程组和资源限制，Windows 入口 `run.cmd` 调用 WSL，不是原生 Windows Python。

准备 Python 3.10+、uv、CMake 3.20+、C++20 编译器、make、curl、tar 和 SSH 客户端。Ubuntu 可先执行：

```sh
sudo apt update
sudo apt install -y build-essential cmake curl ca-certificates openssh-client
```

安装好 `uv` 后，在 **ai 文件夹** 中执行：

```sh
python3 run.py setup
python3 run.py pair ~/worker.env.local
python3 run.py material ~/assembly.glb
python3 run.py check
```

`setup` 下载锁定的 Python 依赖并编译 PMP、gltfpack；只在首次安装或更换环境时执行。第二步使用后端岗单独提供的 Worker 配对文件。第三步使用比赛素材包中的 `运行素材/assembly.glb`，文件放在别处时替换命令中的路径。它是未补孔试拼件，不能当成待修复主体上传。`check` 校验内部令牌、解释器、原生程序和材料摘要。已有 `.env.local` 不会被覆盖。

## 比赛当天

没有试拼网格也可 `start` 处理普通任务。Mesh 1221 复演前必须完成 `material` 与 `check`，再启动 Worker。已存在但摘要不符的试拼网格会阻止启动。

终端一使用后端同学提供的 SSH 登录信息建立隧道。以下为示例，非默认 SSH 端口可放到命令最后。

```sh
python3 run.py connect student@192.168.1.20
```

终端二启动 Worker：

```sh
python3 run.py start
```

保持两个窗口运行，Ctrl+C 退出。Worker 通过本机转发的 `127.0.0.1:8080` 获取任务，不接收其他机器的入站连接。产品岗已连接时，可在同系统浏览器访问 `http://127.0.0.1:3000/`。若已有 HTTPS 后端，可在本目录的 `.env.local` 改 `WORKER_API_URL`，填服务根地址，不带 `/api/v1`。

`worker/src/aifix_worker/geometry/` 是修复算法；`geometry/progress.py` 是进度通道；`exhibit_motion.py` 和 `exhibit/` 是兼容资产的动画处理。`python3 run.py test` 可在没有后端时跑几何测试。实扫复演时只需在网页上传登记过的 `01-缺臂主体.glb`。前臂来自实扫参考；检查时可回看真实补片，不能将演出误作通用断臂生成能力。
