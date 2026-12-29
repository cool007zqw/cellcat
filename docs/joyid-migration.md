# JoyID 迁移方案（v2 大版本）

> 决策日期：2026-11-24 · 状态：已定方案，待实现
>
> 目标：**彻底移除服务端持有的玩家私钥**。JoyID 上线后，旧邀请码 + 暗号体系只作为过渡，
> 到硬截止日一律停用。不要在旧体系上叠加新的客户端 keystore 方案——那是会被丢弃的中间工程。

---

## 1. 时间线（明确 deadline）

| 阶段 | 时间 | 状态 |
|---|---|---|
| 现在 → v2 发布 | 2026-11-24 ~ 2026-12-31 | 仅旧账号，内测封闭运营 |
| v2 发布 → 共存期结束 | 2026-12-31 ~ 2027-01-31 | 双轨：JoyID 新账号 + 旧账号可迁移 |
| 硬截止 | **2027-01-31 23:59 UTC** | 旧邀请码 / 暗号登录与入住全部停用 |

配置（服务端环境变量，前端从 `/api/config` 的 `migration` 字段读取并显示横幅）：

- `JOYID_ENABLED=1`：开启 JoyID 登录按钮（官方测试网 / 主网可用；本地 devnet 因 Type ID hash 无法复现而不可用）
- `JOYID_CUTOFF_DATE=2027-01-31`：硬截止日。到期后 `/api/auth/join` 与 `/api/auth/login` 返回 403；
  `/api/auth/me` 仍可用，保证已登录用户能完成迁移。

**如果 v2 延期超过 2027-01-31**：不要静默延长。重新评估是否改做"客户端加密 keystore"过渡方案，
并把截止日显式改到新日期。

---

## 2. 为什么不能直接切

- 老用户的猫 / 蛋是链上 Cell，lock 是 secp256k1。JoyID 是另一套 lock script，**资产必须逐用户签一笔链上交易搬过去**，服务端无法代劳（代劳等于私钥问题没解决）。
- 社交状态（`social-state.json` 的昵称、爪印、礼盒、结亲单、日常任务）以 lockArgs 为 key，迁移后要整体改写 key。
- 市场挂单的 `sale-lock` args 内嵌卖家 lock hash，迁移前必须撤单，否则旧账号的挂单会变成孤儿。

---

## 3. 迁移流程（用户视角）

1. 进「我的 → 绑定 JoyID」，用 JoyID 签一条声明（地址 + 时间戳 + 小屋门牌号）。
2. 服务端校验签名，把 `oldLockArgs → joyIdLock` 记入 `migration-state.json`，状态 `pending`。
3. 前端构造**一笔批量迁移交易**：
   - inputs：旧 lock 下所有猫 / 蛋 Cell + 若干普通 CKB Cell 付手续费；
   - outputs：同样数量与同样 type/data 的 Cell，lock 换成 JoyID lock；
   - 不修改任何猫的 DNA / 代数 / 繁育次数 / 冷却，合约侧合法。
4. 浏览器用旧 signer（内测私钥）签完，广播，等确认。
5. 回调 `/api/migration/joyid/confirm`（带 txHash）；服务端用 RPC 核验交易确实消费了旧 lock、输出到新 lock，然后：
   - 把社交状态按 lockArgs 映射迁移；
   - 清除 `beta-state.json` 中该玩家的 `privateKey`（置空，而非删除账号）；
   - 标记 `migrated`。
6. 之后登录走 JoyID，不再签发任何私钥。

## 4. 需要新增的代码

| 文件 | 内容 |
|---|---|
| `web/migration.js` | 批量迁移交易构造 + 链上核验（共享给浏览器与 bots） |
| `scripts/lib/migration-store.mjs` | `oldLockArgs → joyIdLock` 映射、状态机、原子落盘 |
| `scripts/serve.mjs` | `/api/migration/joyid/bind` `/confirm` `/status` |
| `web/game.js` | 「绑定 JoyID」入口、迁移进度、截止横幅 |
| `scripts/invite.mjs` | 迁移完成后不再给该邀请码签发新会话 |

## 5. 与本次安全收紧的关系

本版本已完成、且不因 JoyID 作废的改动：

- 服务端不再从 `listAllKnownHouses()` 返回任何玩家私钥；结亲改为**双方浏览器各自签名**，
  这套协议在 JoyID 下同样适用（把 `SignerCkbPrivateKey` 换成 `JoyId.CkbSigner` 即可）。
- 生产环境强制关闭远程 dev 账户后门；调试 key 改走 header。
- 私钥签发 / 调试访问 / 结亲签名与成交均有追加式审计日志（`data/audit.log`）。
- `/api/config` 暴露迁移窗口状态，供前端提前显示提示。

迁移完成后，`playerPayload()` 里的 `privateKey` 字段即可删除；在那之前它仍然是唯一的旧账号签名来源。
