# 暖暖猫舍 · CellCat

**CellCat** 是一个运行在 **Nervos CKB** 上的全链上基因猫游戏。每只猫都是一个真实的 CKB Cell，链上只存 **32 字节 DNA**（显性 + 隐性基因）与成长状态，图像不存链上、由跨端一致的基因库与分层渲染器实时绘制。

- **在线体验（CKB Testnet · Pudge）**：https://cellcat.xyz
- **当前版本**：`v0.2.0-optimistic`
- **演示视频**：https://youtu.be/0fD4570w2S4?is=0ZOvWo7J3-yiqghn

---

## 核心特性

- **真实 CKB 地板价**：每只猫对应链上一个真实 Cell（默认押金 400 CKB = 40 💎）；喂食即向该 Cell 注入 CKB；随时可「熔猫」销毁猫 Cell，锁定在其中的全部 CKB 原样退回玩家钱包（仅扣极少矿工费）。
- **链上可验证基因与防作弊孵化**：Rust（`no_std`）与前端 JS 基因算法逐字节一致，由 **82 条自动化向量**强校验；繁育产蛋后以未来指定区块头哈希作为随机源，链上重算 DNA 防止洗基因。
- **无托管原子集市（`sale-lock`）**：托付挂单直接切换为 `sale-lock`，买家支付足额 CKB 即刻原子成交、卖家随时撤单，资产全程不托管给平台。
- **CCC 多钱包接入**：基于 `@ckb-ccc/ccc` 的 `SignersController` 支持 **JoyID**、MetaMask、OKX、UniSat、UTXO Global 等生态钱包，采用挑战签名登录（`/api/auth/ccc-challenge` + `/api/auth/ccc-login`），并与旧版内测账号体系平滑共存。
- **无前端独立赎回保障**：即使游戏前端与后端完全下线，玩家依然可以使用仓库自带的开源独立脚本 [`scripts/reclaim.mjs`](scripts/reclaim.mjs) 直连任意公开 CKB RPC 节点熔猫/回收蛋取回全部 CKB（详见 [`docs/reclaim-ckb.md`](docs/reclaim-ckb.md)）。

---

## 界面预览（移动端优先）

| 猫舍 | 繁育 | 集市 |
| :---: | :---: | :---: |
| ![猫舍](docs/shots/den.jpg) | ![繁育](docs/shots/breed.jpg) | ![集市](docs/shots/market.jpg) |

---

## CKB Testnet（Pudge）合约部署信息

当前测试网配置见 [`testnet/config.json`](testnet/config.json) 与 [`testnet/deployments.json`](testnet/deployments.json)：

| 合约 / Cell | `code_hash` | 部署交易（Explorer） |
| :--- | :--- | :--- |
| `cat-type` | `0x7815f4ad420b827668031be017140f9ef5442d79bc3c21b74a2906a764d64846` | [`0x03cf9956...59cf`](https://pudge.explorer.nervos.org/transaction/0x03cf99561519b7d0505a437b62165bf6d119a2bea6409150efb9124a5e6259cf) |
| `egg-type` | `0xc73a4a09aa7131b2cdfb80af3b23dbbff5a6dbf3682ef1d7fb817637755020b7` | [`0x46a0fdd9...eddb`](https://pudge.explorer.nervos.org/transaction/0x46a0fdd9b01a41eb61a45d37418e3a3b90404047ffb584d2d53ec3d6845ceddb) |
| `sale-lock` | `0xd701ffbe36bb3c715116c2e1b2f8c49e138fb15888e1ce34138535aeaaaa9433` | [`0x5958c471...db67`](https://pudge.explorer.nervos.org/transaction/0x5958c4715a852b015e036eacc994d7cd86d23557ff392eb1068e5b9b2a85db67) |
| `config-type` | `0x99f55803a4d7e1a91111f9d0c2ad12365b33b30315263f9e7ca88516e1dad1a9` | [`0x1d799371...8319`](https://pudge.explorer.nervos.org/transaction/0x1d7993713c5d61e19665ee7426619117c020ff2a80fcd816bbe9be89a5bd8319) |
| `ConfigCell` | `scriptHash`: `0x3e72fb32e5585619b6bb69d5871e01c711eebd054b5e19acd701a94ac9ba374a` | [`0x5807a39b...45d8`](https://pudge.explorer.nervos.org/transaction/0x5807a39b9b491d53067cbfa62c02bff1ba421760974f0d86ac823d76eb4045d8) |

---

## 快速开始（本地运行与测试）

### 1. 环境准备

- **Node.js** >= 20
- **Rust**（稳定版，如需编译 RISC-V 合约需安装 `riscv64imac-unknown-none-elf` target）

```bash
npm ci
npm run vendor   # 打包前端 CCC 钱包依赖到 web/vendor/ccc.js
npm run build    # 打包压缩生产前端资源到 web/dist/
```

### 2. 运行全量自动化测试

```bash
# 全量本地门禁（11 项套件：lint / core / ccc / public-beta / listings / beta / store / config / pedigree / parity / cargo test）
npm run test:all

# Playwright 真浏览器 CCC 钱包登录与 CSP E2E 冒烟测试（零外部链依赖）
npm run test:ui:ccc

# 编译 4 个 RISC-V 合约 + 运行 30 项 ckb-testtool 集成测试 + Rust 基因测试
npm run test:contract
```

> Windows 上如未安装 MSVC Build Tools，可指定 GNU 工具链运行 Rust 测试：
> `CARGO_TOOLCHAIN=stable-x86_64-pc-windows-gnu npm run test:all`

### 3. 启动游戏服务

连接 **CKB Testnet（Pudge）** 运行（默认监听 `:5179`）：

```bash
# 需通过环境变量提供测试网金库私钥（用于公测迎新发钻与低保）
export TREASURY_PRIVATE_KEY=0x<your_testnet_private_key>
node testnet/start.mjs
```

或使用通用服务入口（读取 `CELLCAT_CONFIG_FILE` 或回退 `testnet/config.json`）：

```bash
npm run dev
```

生产环境（systemd + Caddy / Nginx + 定时备份）完整部署指南请见 [`deploy/README.md`](deploy/README.md)。

---

## 无前端独立链上赎回 CKB

无需启动游戏服务端或打开网站，直连公开 CKB RPC 即可查询并熔猫/回收蛋取回全部 CKB：

```bash
# 只读查询某地址下的猫、蛋与可赎回 CKB（无需私钥）
node scripts/reclaim.mjs --address ckt1... --list

# 本地预览并签名（不上链）
RECLAIM_PRIVATE_KEY=0x... node scripts/reclaim.mjs --all --dry-run

# 广播上链赎回全部猫（加 --eggs 同时回收蛋）
RECLAIM_PRIVATE_KEY=0x... node scripts/reclaim.mjs --all --broadcast
```

详细原理、Explorer 对账与 JoyID 用户说明见 [`docs/reclaim-ckb.md`](docs/reclaim-ckb.md)。

---

## 仓库目录结构

```text
contracts/               # 4 个 RISC-V 链上合约（纯手写字节布局 + 裸 ckb_std::syscalls）
  cat-type/              # 猫状态机（创世、孵化、繁育、喂食、改名、熔猫）
  egg-type/              # 猫蛋状态机（繁育产蛋、跨脚本强校验、废蛋回收）
  sale-lock/             # 无托管原子挂单锁（买断成交 / 卖家撤单改价）
  config-type/           # 64 字节治理配置 Cell（费用、冷却、金库地址等）
crates/
  gene/                  # 基因算法 Rust 实现（no_std，与 web/gene.js 逐字节一致）
  cat-common/            # 合约共享数据结构与共识 since/header 封装
tests-integration/       # 30 项 ckb-testtool 合约集成测试（cat_type / egg_type / sale_lock）
fixtures/                # 跨语言一致性向量（genes.txt 82 条、configs.txt 15 条、feenonce.txt）
web/                     # 前端（原生 ES Module + esbuild 生产打包）
  game.js                # 主入口与状态同步
  entry-ui.js            # 欢迎页、公测 PoW 入住、CCC 多钱包连接面板
  wallet.js / actions.js # CCC SignersController、交易签名、UTXO 预热与费率保护
  tx-builder.js          # 前端与脚本共享的 CKB 交易构造器
  gene.js / loci.js      # 32 基因座 × 16 等位基因算法（与 Rust 逐字节一致）
  art5/ & art2/cut/egg/  # 分层猫渲染器与猫蛋素材
scripts/                 # 后端服务、运维脚本与测试套件
  serve.mjs              # HTTP 服务、静态/Brotli 分发、RPC 白名单代理、健康检查
  reclaim.mjs            # 无前端独立链上熔猫赎回 CLI
  lib/                   # 鉴权（CCC / 公测 PoW / 邀请码）、社交、金库批量发钻、文件锁
  sim/                   # 经济仿真引擎（npm run sim）
  bots/                  # 自动化链路压测机器人
testnet/                 # CKB Testnet 部署脚本、配置与启动入口
deploy/                  # 生产部署模板（systemd / Caddy / Nginx / 备份脚本）
docs/                    # 架构文档、独立赎回指南、JoyID 迁移方案与美术迭代史
```

---

## 相关文档

- 架构与测试速览：[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- 生产服务器部署清单：[`deploy/README.md`](deploy/README.md)
- 独立链上赎回 CKB 指南：[`docs/reclaim-ckb.md`](docs/reclaim-ckb.md)
- 测试网部署与运行说明：[`testnet/README.md`](testnet/README.md)
- 美术资产迭代记录：[`docs/art-history.md`](docs/art-history.md)

> **合约开发提醒**：四个 CKB 合约禁止引入 `ckb-types`（其间接依赖 `bytes` 会引入 RV64A 原子指令 `amoadd.d`，CKB-VM RV64IMC 上链将报 `InvalidInstruction`），均直接使用 `ckb_std::syscalls` 手写解析。
