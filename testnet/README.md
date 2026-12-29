# CellCat — CKB 官方测试网（Pudge）独立部署目录

该目录将官方测试网的**合约部署记录、运行配置、用户状态与挂单数据**与本地 devnet 彻底隔离，同时复用同一套前端与服务端代码（`web/`、`scripts/`），避免维护两份源码。

## 目录结构

- `deploy.mjs` — 幂等部署 `config-type`、`ConfigCell`、`cat-type`、`egg-type`、`sale-lock` 到官方测试网，并生成 `config.json`
- `deployments.json` — 官方测试网已部署合约的 `codeHash` 与 `outPoint`
- `config.json` — 供游戏前后端读取的测试网链配置（不含私钥）
- `migrate.mjs` — 把 v1 旧合约的猫/蛋迁移到 v2 安全合约（每只资产一笔交易，需资产持有人与治理方双签）
- `start.mjs` — 一键启动测试网游戏服务（默认端口 `5179`，不与本地 devnet `5178` 冲突）
- `invite.mjs` — 管理测试网实例的邀请码
- `data/` — 测试网运行期数据（`beta-state.json`、`social-state.json`、`listings.json`、`.admin-token`，已被 `.gitignore` 忽略）

## 常用命令

```bash
# 1. 部署合约到官方测试网（幂等，已部署的合约会自动跳过）
node testnet/deploy.mjs

# 2. 启动官方测试网游戏服务（默认 http://localhost:5179）
node testnet/start.mjs

# 3. 生成内测邀请码
node testnet/invite.mjs gen 5 --note "testnet"
node testnet/invite.mjs list

# 4. v1 -> v2 迁移（先 dry run 看有哪些存量资产）
node testnet/migrate.mjs --dry
node testnet/migrate.mjs --apply
```

## v2 迁移说明

- 新合约修掉了 C1–C4 / H1；旧猫仍以旧 type script 存在于链上，**不会被自动替换**。
- 迁移是「消费旧 cell、生成数据完全相同的新 cell」，DNA / 代数 / 父母 / 容量都原样保留。
- CKB 的 lock 仍要求**资产持有人签名**。`migrate.mjs` 会从 `data/` 与 `testnet/data/` 下的 `testnet-wallets.json` / `beta-state.json` 收集全部私钥（去重），逐个匹配存量 cell 并签名；若仍有资产对应不上本地私钥，会明确报出。
- 每笔迁移还需要一个 `migration_lock_hash`（治理 lock）的 input 授权，由部署钱包提供；资产本身属于治理钱包时不需要额外授权 cell。
- 处于**旧 sale-lock 挂单**中的猫会先自动撤单（用挂单 args 里嵌的 owner lock hash 找到对应私钥），再进入迁移。撤单与迁移各占一笔链上交易。
- 迁移工具一笔交易只迁一个资产（已部署的 v2 合约按首个旧-code input 做匹配）；源码里已修成支持批量迁移，下次重新部署后会自动变成批量。

## 常用环境变量

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `PORT` | `5179` | 监听端口 |
| `CKB_RPC` | `https://testnet.ckb.dev` | 官方测试网 RPC（也可切换为自建节点） |
| `TREASURY_PRIVATE_KEY` | 读取 `data/testnet-wallets.json` 第 1 个钱包 | 金库/部署私钥 |
| `HEALTH_MIN_TREASURY_CKB` | `10000` | `/api/health` 金库余额预警阈值（CKB） |
