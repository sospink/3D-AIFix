# 上游源码

主项目根目录的 `deepseek-harness/` 是从官方仓库完整导出的固定源码快照，无本地修改、无嵌套 Git 仓库。MIT 许可与第三方许可保留在原目录。

- 仓库：`https://github.com/deepseek-ai/deepseek-harness`
- 提交：`841f76d3c51966375ebed9b25512ebce4ac02079`
- 标签：`dsh-v0.2.3-alpha.3`
- 获取日期：2026-12-05
- 运行依赖：PyPI `deepseek-harness-sdk==0.2.3a3`，附带同版原生运行时。

业务适配在 `../services/harness/`，不修改上游，也不把上游 monorepo 加入前端 pnpm workspace。完整源码供审阅和后续定制；本轮未构建上游 TypeScript 全仓，使用官方同版发行运行时。更新必须同时核对 SDK、运行时、profile 行 ID 和适配测试。
