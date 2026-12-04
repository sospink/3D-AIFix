# RE:FORM Python Worker

使用Python3.12独立环境：`uv sync --python 3.12 --extra dev`。

主项目根运行 `pnpm dev:worker`，单次运行 `python3 scripts/dev.py worker --once`。在本目录执行 `.venv/bin/python -m pytest`。

目前只处理SYSTEM_PROBE，报告真实运行时环境，不生成修复模型。HTTP客户端负责认证、领取、心跳、完成和失败；没有数据库依赖。算法、输入输出S3授权和Harness按后续任务增加，禁止直接接入业务数据库或开放任意shell工具。
