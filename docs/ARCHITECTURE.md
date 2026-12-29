# CellCat 当前架构（权威速览）

> 更新：2026-11-24。本文描述**当前代码**；`docs/design.md` 是早期设计稿，README 里的美术版本段落是历史记录。

## 运行目标

官方 CKB 测试网（Pudge）为当前部署目标。本地 devnet 仍可用于合约调试，但 JoyID 在 devnet 不可用（Type ID hash 无法本地复现）。

| 入口 | 说明 |
|---|---|
| `node testnet/start.mjs` | 测试网游戏服务，默认 5179，强制 `DISABLE_DEV_ACCOUNTS=1` |
| `node scripts/serve.mjs` | 通用服务：静态资源 + `/rpc` 代理 + `/api/*`；配置由 `CELLCAT_CONFIG_FILE` 指定 |
| `node testnet/deploy.mjs` | 幂等部署合约并生成 `testnet/config.json` |

## 分层

- **链上**：Rust 合约 `cat-type`（猫状态机）、`egg-type`（繁育/孵化）、`sale-lock`（原子挂单）、`config-type`（治理参数）。RISC-V，裸 `ckb_std::syscalls`，禁止引入 `ckb-types`（A 扩展指令）。
- **共享逻辑**：`web/tx-builder.js` 构造所有交易；`web/gene.js` / `crates/gene` 双实现，由 `fixtures/genes.txt` 保证逐字节一致；`web/cobreed.js` 实现双方各自签名的结亲协议（浏览器与 bots 共用）。
- **服务端**：`scripts/serve.mjs` 负责路由、静态资源、市场索引与 RPC 白名单代理；鉴权 / 社交 / 结亲 API 分别拆到 `scripts/lib/{auth-api,social-api,cobreed-api}.mjs`，通过依赖注入由 serve 汇总。`scripts/lib/{beta-store,social-store,treasury,audit-log}.mjs` 负责持久化与金库。私钥只在旧账号体系里由服务端签发，迁移方案见 `docs/joyid-migration.md`。
- **前端**：原生 JS 无构建步骤，`web/game.js` 只保留状态、数据同步、页签渲染与绑定；入住 (`entry-ui`)、家谱/合影 (`pedigree-ui`)、交易确认与链上操作 (`market-actions-ui`)、结亲 (`cobreed-ui`)、社交 (`social-ui`)、装扮 (`decor-ui`)、图鉴 (`album-ui`) 均为注入依赖的独立模块。`web/art5/cat.js` 是默认分层渲染器。

## 测试

```bash
npm run lint           # 全部 JS/MJS 语法门禁
npm run test:core      # 纯逻辑：基因/编解码/鉴权/经济参数
npm run test:beta      # 安全防线（mock RPC，无需链）
npm run test:store     # beta/social 状态跨进程读-改-写无丢失
npm run test:config    # ConfigData 布局：JS ↔ Rust 向量 + 越界校验
npm run test:pedigree  # 家谱/隐性基因筛选逻辑
npm run parity:check   # JS/Rust 基因一致性向量
npm test               # cargo gene 测试
npm run test:contract  # 编译 RISC-V 合约 + 30 项 ckb-testtool 集成测试
npm run test:cobreed   # 官方测试网结亲协议层；加 CELLCAT_COBREED_BROADCAST=1 真上链
npm run test:ui        # Playwright 真浏览器 UI 冒烟（默认 5179，需已运行服务）
npm run test:all       # 除合约/测试网/UI 外的全部本地门禁
```

CI（`.github/workflows/ci.yml`）分三档：`test` 跑全部本地门禁与基因向量，`contracts` 跑 RISC-V 编译与 ckb-testtool 集成测试，`network` 默认跳过——需要仓库 Variables `NETWORK_TESTS=true` 与 Secret `CELLCAT_TEST_WALLETS_JSON`（已 funded 的 3 个测试网钱包）才跑真浏览器的 UI 冒烟与结亲协议。

## 状态持久化

`beta-state.json` / `social-state.json` 的读-改-写统一走 `withState` / `withSocialState`：进程内用 Promise 链串行，进程间用 `scripts/lib/file-lock.mjs`（基于原子 `mkdir` 的跨进程锁，锁超过 60 秒按失效接管）。`scripts/invite.mjs` 的离线兜底也走同一把锁。社交状态原先的 1.5 秒防抖整包快照会覆盖别的进程的写入、且进程正常退出时丢数据，已改为每次修改即时落盘。锁等待超时可用 `CELLCAT_LOCK_TIMEOUT_MS` 调整。

## 配置布局

64 字节 `ConfigData` 的字段偏移只在 `scripts/lib/config-layout.mjs` 定义一次；`scripts/deploy-v2.mjs` 与 `scripts/update-config.mjs` 都用它编码。Rust 侧由 `scripts/config-parity.mjs` 生成 `fixtures/configs.txt`，`crates/cat-common` 的测试逐字段校验，改偏移必须同时更新生成器与合约解析。

## 已知边界

- `web/game.js`（约 4.7k 行）与 `scripts/serve.mjs`（约 1.5k 行）仍偏大，但已按领域拆出 7 个 UI 模块与 3 个 API 模块；剩余主要是页签渲染与共享状态，继续拆分前先跑 `npm run test:core` 的模块实例化门禁。
- 旧账号的 `playerPayload()` 仍返回私钥；JoyID 迁移完成后删除。
- 模拟器的默认参数现在来自 `scripts/lib/econ-params.mjs`（链上 ConfigCell + treasury），不再硬编码。
