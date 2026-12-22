# RE:FORM｜产品经理

这台电脑负责项目介绍、视觉设计、网页和三维交互。只拿 `product` 文件夹即可开发和构建，不安装 Java、MySQL、MinIO、Harness 或 Worker。

## 现场怎么讲

扫描仪能记录残存表面，但一份缺臂扫描本身交代不了手指和握拳的形状。RE:FORM 让操作员核对实扫参考，确认方案后由计算节点补面，再由评审人员并排核对原件与结果。采用后形成归档；启用区块链时，能用交易哈希核对归档摘要。

本次 Mesh 1221 的前臂来自客户提供的另一份扫描。预置模式提前登记了试拼网格，现场只上传 `01-缺臂主体.glb`，不要减面或重新导出。识别、规划、咨询使用预置内容，补孔、检查、评审与归档实际执行。画布上方是任务实况，下方是动画时间。演示时可从“检查 → 回放修复过程”进入全屏，重点看袖口、握拳、放大镜中的真实补片。

## 哪些文件由我维护

| 路径 | 用途 |
| --- | --- |
| [设计规范](design/DESIGN.md)、[界面参考](design/reference/) | 色彩、材质、动效与页面构图 |
| [建设计划](docs/PLAN.md)、[任务表](docs/TODO.md)、[验证记录](docs/IMPLEMENTATION_STATUS.md) | 目标、进度与现场可以展示的证据 |
| [前端](web/) | React、TypeScript、Three.js，`web/src/features` 按业务页面组织 |
| `web/src/three/repairMotion/` | 浏览器展示实扫参考与补片；几何计算由 Worker 完成 |
| `scripts/generate_brand_assets.mjs` | 品牌资源生成工具，正常启动无需运行 |

## 分机启动

安装 Node.js 22.12+（22.x）、pnpm 10.30.2 和 SSH 客户端。下列命令在 `product` 下执行，Windows、Ubuntu 和 macOS 均可用。首次安装需要网络。

```sh
node run.mjs setup
```

后端同学启动服务并给出 SSH 登录名、地址和端口后，终端一执行以下示例，把 `student@192.168.1.20` 换成现场实际账号和地址。非默认端口作为最后一个参数，例如 `2222`。

```sh
node run.mjs connect student@192.168.1.20
```

终端二执行：

```sh
node run.mjs start
```

打开 `http://127.0.0.1:3000/`。Windows 也可用 `.\run.cmd setup`、`.\run.cmd connect student@192.168.1.20`、`.\run.cmd start`。连接窗口需要一直开着。后端与 Worker 就绪后才可以完整操作；只做界面开发时可以单独启动和构建。

SSH 将后端的 8080、8091 转到本机，并将本机 3000 转回后端。三台电脑都使用同一个本地网址。默认无需 `.env.local`。若已有其他授权代理，在 `web/.env.local` 设置 `API_PROXY_TARGET`、`HARNESS_PROXY_TARGET`，浏览器仍用同源 `/api/v1` 和 `/harness-native`，不要将业务令牌写进前端。

自检：`node run.mjs check`、`node run.mjs test`、`node run.mjs build`。构建产物为 `web/dist`。
