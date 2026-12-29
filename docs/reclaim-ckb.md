# 独立链上赎回 CKB 指南（无需游戏前端与服务端）

## 为什么前端下线也能取回 CKB？

CellCat 中的每一只猫和每一枚蛋，本质上都是链上由**玩家自己的 Lock Script（钱包锁）**控制的真实 CKB Cell：

- `cat-type` 合约允许任意「1 只猫输入 → 0 只猫输出」的销毁（熔猫）交易；
- `egg-type` 合约允许任意「1 枚蛋输入 → 0 枚蛋输出」的回收交易；
- 销毁后，Cell 内原本锁定的全部容量（押金 + 喂食存入的 CKB）会原样退回到玩家自己的 Lock Script 中，仅扣除极少矿工费（默认 `0.0001 CKB`）。

因此，即使游戏前端网站与后端服务完全下线，玩家依然可以使用开源的独立脚本 [reclaim.mjs](../scripts/reclaim.mjs)，**直连任意公开 CKB RPC 节点**完成资产查询与赎回。

---

## 环境要求

- Node.js >= 20
- 仓库依赖已安装（`npm install`，仅依赖 `@ckb-ccc/shell` 与公开 CKB RPC）

---

## 使用步骤

### 1. 只读查询名下的猫与蛋（无需私钥）

```bash
node scripts/reclaim.mjs --address ckt1... --list
```

该命令会直连 `https://testnet.ckb.dev`（或通过 `--rpc <url>` 指定任意节点），列出该地址下的全部猫、蛋及其可赎回的 CKB 数量。

### 2. 本地预览 / 离线签名校验（Dry Run，不上链）

```bash
node scripts/reclaim.mjs --key 0x你的私钥 --all --dry-run
```

- 只在本地构造并签名交易，打印每笔交易将赎回的 CKB 数量与 `txHash`，**不会向链上广播**。
- 即使钱包里**没有任何零散 CKB**（`0` 可用余额），也能直接从被熔猫 Cell 的容量中扣除 `0.0001 CKB` 矿工费。

### 3. 正式广播上链赎回 CKB

赎回单只指定小猫（OutPoint 可从 `--list` 输出复制）：

```bash
node scripts/reclaim.mjs --key 0x你的私钥 --cat 0x<txHash>:0 --broadcast
```

或一次性熔掉名下全部猫（加 `--eggs` 可同时回收未孵化的蛋）：

```bash
node scripts/reclaim.mjs --key 0x你的私钥 --all --eggs --broadcast
```

> 安全建议：也可以通过环境变量传入私钥，避免留在终端历史记录中：
> `RECLAIM_PRIVATE_KEY=0x... node scripts/reclaim.mjs --all --broadcast`

---

## 在区块浏览器核对结果

广播确认后，终端会打印交易哈希与 CKB Explorer 链接（如 `https://pudge.explorer.nervos.org/transaction/<txHash>`）。打开后可看到：

- **Inputs**：1 个带有 `cat-type`（或 `egg-type`）的资产 Cell；
- **Outputs**：1 个无 `type`、无 `data` 的纯 CKB Cell，锁脚本为玩家自己的地址，容量等于原 Cell 容量减去矿工费（默认 `0.0001 CKB`）。

---

## 关于 JoyID 钱包的补充说明

- 若使用 **secp256k1 私钥**，可直接通过上述 Node.js CLI 脚本完成签名与广播。
- 若使用 **JoyID Passkey**，由于 WebAuthn 签名与浏览器域名绑定、无法在纯 Node.js CLI 中导出私钥，当官方前端下线时，只需将本开源仓库的静态前端（`web/`）在本地或任意静态托管环境启动，并连接公开 CKB RPC 即可完成同样的人机签名与熔猫赎回。
