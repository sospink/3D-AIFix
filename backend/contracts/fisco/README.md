# 修复归档存证合约

`RepairEvidenceRegistry.sol` 是独立的 Solidity **0.6.10** 合约。部署者为唯一写入者，没有改写记录、删除记录或更换写入者的接口。每个归档键只能对应一份内容；相同内容重试返回 `false`，不同内容重试回退。

模型文件、人员资料与流程正文留在平台。合约接收平台计算的 SHA-256 摘要，不能检查文件本身，也不认定修复质量或真实原貌。

## 复现编译与本地 EVM 测试

在项目根目录执行：

```sh
npm ci --prefix backend/contracts/fisco --ignore-scripts
npm run compile --prefix backend/contracts/fisco
npm test --prefix backend/contracts/fisco
```

本工具包不加入前端 pnpm workspace；依赖仅安装到本目录，锁定 `solc 0.6.10`、`ethers 6.16.0` 与 `ganache 7.9.2`。本地 Ganache 为临时内存 EVM，不连接用户的 FISCO 节点。

编译使用 `optimizer.enabled=true / runs=200 / evmVersion=byzantium`，不产生后续 EVM 才支持的指令。`artifacts/` 包含 ABI、创建字节码、运行字节码和包含编译器完整版本、设置、文件 SHA-256 与事件主题的元信息；ABI 同步到 Java classpath 的 `blockchain/RepairEvidenceRegistry.abi.json`。

WeBASE IDE 部署时选择 **v0.6.10**，记录实际使用的优化和编译设置。IDE 设置与本地设置不同时，字节码可以不同，不能以本地字节码哈希冒充实际部署字节码；部署结果由真实地址、交易回执及链上代码核对。

## 接口约定

- `writer() → address`：部署账户。
- `recordEvidence(bytes32 archiveKey, bytes32 assetKey, bytes32 sourceHash, bytes32 resultHash, bytes32 evidenceHash) → bool`：仅写入者可调用，五个值均不得为零。
- `getEvidence(bytes32 archiveKey) → (bool exists, bytes32 assetKey, bytes32 sourceHash, bytes32 resultHash, bytes32 evidenceHash, address recorder, uint256 recordedAt, uint256 recordedBlock)`。
- `EvidenceRecorded` 事件具有三个 topics：签名、归档键、资产键；data 的六个 ABI 字依次为源文件摘要、结果摘要、存证材料摘要、记录账户、区块时间、区块高度。

标准非国密链的事件 topic0：

```text
0x29f5c1da31ebf9d18cc307d49985073dfa7b2ac7a9b39347cc13cb7af1313e3f
```

`recordedAt` 是 `block.timestamp`，`recordedBlock` 是实际首次写入的 `block.number`。相同内容重试不触发新事件，也不更新首次记录时间或高度。合约不保存交易哈希，平台从交易回执获取，必要时从首次写入区块的事件恢复。

目标FISCO BCOS2.9.1的`block.timestamp`单位为毫秒，与本地标准Ethereum EVM测试的秒不同；Java按此目标链毫秒解析。本次通过WeBASE IDE v0.6.10实际部署至group1；地址、区块8回执和IDE创建字节码在[部署记录](deployments/group1/deployment.json)。IDE默认编译与本地优化产物单独保存。
