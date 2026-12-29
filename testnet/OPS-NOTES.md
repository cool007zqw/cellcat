# 测试网运维记录

## 2026-11-26：FINDING 1 修复版部署

合约因修复「自造 ConfigCell / 自报 cfgHash 铸造任意 DNA 猫」（`cat-common::is_canonical_config_cell`，
错误码 30）而重新编译，codeHash 全部变化。已通过 `node testnet/deploy.mjs` 部署到 CKB Pudge 测试网。

### 部署结果

| 合约 | codeHash | 部署交易 |
|---|---|---|
| cat-type | `0x13fe5265364e217cffeb441bf12c62c974eadb63831b6f99cbcdf407a1c4b48d` | `0x5af4a0fdef189e853b3b55ba4c48da6e84d11dcb3c086bbcd15ac536d36dda7a` |
| egg-type | `0x335e34222b738d104e50310d0cdbe396d2713eef54e3b7ff4e04f763b7920d8d` | `0x44202e27a0082c8619fe37d83b1927a13ee5074c8ab20a7f8bc4db8f2e78e965` |
| sale-lock | `0xc962bad647bd50207e888dda81e04370d0829a58657d0d78cd84f1f01bdfa731` | `0xe89ae2875b4c329181ffe203de6c7517dc59aaf31046e51d86b7d1be12b8ac7f` |
| config-type | `0xec2cbc18289b32e67620fff47f7505679465d68f895210053afbc07bd586e804`（未变） | `0x7af5174b1b6246075ff9d36618ec2fc27ea506df3e932776ad28b2e6ff476946` |

- ConfigCell（数据更新，type script 不变）：`0x56e06db8b47407f734974773a6844f4db1522c248196fc72ac7d863822652302` / index 0
- Config type ID：`0x465465a3e31e0f559339ab07f0108f9217ff8a1ad053580c139a955b362c238c`（与 `cat-common::CONFIG_TYPE_ID` 一致）
- 经济参数：genesisFee = 600 CKB，breedFee = 70 CKB，hatchDelay = 12，maxBreed = 8
- 部署后金库余额约 752,916 CKB

> 升级 config-type 二进制或重建 ConfigCell（新 Type ID）时，必须同步更新 `cat-common` 的
> `CONFIG_TYPE_CODE_HASH` / `CONFIG_TYPE_ID` 两个常量并重新编译 cat-type / egg-type，
> 否则合约会以 BadConfig (30) 拒绝所有交易。

### 服务端

- 启动：`node testnet/start.mjs`，监听 `0.0.0.0:5179`
- 数据目录：`testnet/data`，邀请码状态：`testnet/data/beta-state.json`
- 启动前确认 5179 未被旧进程占用（旧 serve.mjs 会持有旧配置，需停掉再启动）
- 验证：`/api/health` 中 `configParity=true`、`/api/config` 返回上述新 codeHash

#### 生成邀请码

`npm run invite` 已默认指向测试网实例（`http://127.0.0.1:5179` + `testnet/data`），
与 `testnet/start.mjs` 完全一致，直接生成即可入住：

```powershell
npm run invite -- gen 5
```

历史上这里必须手动设 `CELLCAT_ADMIN_URL` / `CELLCAT_DATA_DIR`，否则码会写进根目录
`data/beta-state.json`（devnet 实例的数据），测试网服务读不到，表现为「邀请码用不了」。

若要操作本地 devnet，显式覆盖：

```powershell
$env:CELLCAT_ADMIN_URL='http://127.0.0.1:5178'
$env:CELLCAT_DATA_DIR='./data'
npm run invite -- list
```

验证：`/api/health` 的 `beta.unused` 数量增加，或用生成的码请求 `/api/auth/check` 返回 `status: new`。

### Cloudflare Tunnel（quick tunnel 示例，重启后 URL 会变）

启动命令：
```
cloudflared tunnel --url http://localhost:5179
```

### 已修复：领养失败 `e.clone is not a function`（2026-11-26）

现象：点「确认领养」后交易根本没发到链上，前端只提示「刚刚没有办理成功」。
控制台报错：`TypeError: e.clone is not a function at completeFeeSafe (actions.js:43) -> tx.clone()`。

根因：`web/tx-builder.js` 的 `finalizeGenesisEggTx()`（及 `finalizeMintTxDna()`）用
`tx.outputs[0] = { ...tx.outputs[0], type: ... }` 替换输出，把 CCC 的 `CellOutput`
实例变成了普通对象；随后 `completeFeeSafe()` 调 `tx.clone()`，CCC 内部对
`outputs[i].clone()` 报错。已改为 `tx.outputs[0] = ccc.CellOutput.from({ ... })`。

验证：Node 端完整走一遍 commit + completeFeeSafe + send 成功；浏览器实际领养成功
（猫蛋进保温窝，余额 300→200 钻）。浏览器直接加载 `web/tx-builder.js` 源文件，
**无需重新打包 `web/vendor/ccc.js`**。

### 遗留事项

- 迁移通道仍开放：ConfigCell 的 `oldCatCodeHash` / `oldEggCodeHash` 指向修复前的旧合约，
  旧猫/蛋可迁移到新版本。如需关闭，用 `CLOSE_MIGRATION=1 node testnet/deploy.mjs` 更新配置。
- 单一热私钥仍控制金库 / 治理锁 / 迁移授权锁 / 合约代码 Cell（内测阶段接受，生产环境需拆分）。
