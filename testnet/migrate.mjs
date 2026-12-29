#!/usr/bin/env node
// 把旧合约（v1）的猫/蛋迁移到 v2 安全合约。
//
//   node testnet/migrate.mjs --dry     # 只列出待迁移，不广播
//   node testnet/migrate.mjs --apply   # 真正迁移（需要私钥）
//
// 私钥来源：data/ 与 testnet/data/ 下的 wallets / beta-state（去重）。
// 约束：
//  - 每只猫的 lock 要求其持有人签名；本脚本用目录里的私钥逐个签。
//  - v2 合约需要一笔 migration_lock_hash 的 input 授权（部署钱包提供）。
//  - 旧 sale-lock 挂单里的猫先撤单（owner_signed），再迁移。
//  - 一笔交易只迁一个资产：已部署的 v2 合约按首个旧-code input 匹配。

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ccc } from '@ckb-ccc/shell';
import { isOfficialCatType, isOfficialEggType, officialType, rpc } from '../web/chain.js';
import { SPENDABLE_CELL_FILTER } from '../web/tx-builder.js';

const TESTNET_DIR = fileURLToPath(new URL('.', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APPLY = process.argv.includes('--apply');
const RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';

// 旧合约代码 cell（v1 部署记录）
const OLD_CAT_CODE = { txHash: '0x5af4a0fdef189e853b3b55ba4c48da6e84d11dcb3c086bbcd15ac536d36dda7a', index: 0n };
const OLD_EGG_CODE = { txHash: '0x44202e27a0082c8619fe37d83b1927a13ee5074c8ab20a7f8bc4db8f2e78e965', index: 0n };
const OLD_SALE_CODE = { txHash: '0xe89ae2875b4c329181ffe203de6c7517dc59aaf31046e51d86b7d1be12b8ac7f', index: 0n };
const OLD_SALE_CODE_HASH = '0xbe4c150c56c42f6838a8babf29d637b0e7c372b60d6fb278e0e67d705c6ed5d4';

const cfg = JSON.parse(readFileSync(join(TESTNET_DIR, 'config.json'), 'utf8'));
const p = cfg.config.params;

/* ---------------- 收集所有私钥（去重） ---------------- */
const keys = new Map();
function addKey(k) {
  if (typeof k === 'string' && k.startsWith('0x')) keys.set(k.toLowerCase(), true);
}
for (const f of ['data/testnet-wallets.json', 'testnet-wallets.json', 'data/beta-state.json',
                 'testnet/data/beta-state.json',
                 'testnet/data/backups/pre-reset-2026-11-24-223622/beta-state.json']) {
  try {
    const j = JSON.parse(readFileSync(join(ROOT, f), 'utf8'));
    if (Array.isArray(j)) for (const w of j) addKey(w.privateKey);
    else if (j.wallets) for (const w of j.wallets) addKey(w.privateKey);
    else for (const inv of Object.values(j.invites || {})) addKey(inv.player?.privateKey);
  } catch { /* 文件不存在就跳过 */ }
}

const client = ccc.ClientPublicTestnet.open({ urls: [RPC] }).value;
const signers = new Map();
for (const k of keys.keys()) {
  try {
    const s = new ccc.SignerCkbPrivateKey(client, k);
    await s.connect();
    const script = (await s.getRecommendedAddressObj()).script;
    signers.set(script.hash().toLowerCase(), { signer: s, lock: script });
  } catch { /* 无效 key 跳过 */ }
}
const govHash = (await signers.values().next().value?.signer.getRecommendedAddressObj())?.script.hash().toLowerCase();
// 治理钱包 = 部署钱包（data/testnet-wallets.json 第一个）
const govEntry = [...signers.entries()].find(([, v]) => v.lock.hash().toLowerCase() === p.migrationLockHash.toLowerCase());
if (!govEntry) throw new Error('找不到治理/迁移授权私钥');
const govSigner = govEntry[1].signer;
const govLock = govEntry[1].lock;
const govHashKey = govEntry[0];

/* ---------------- RPC / 构造辅助 ---------------- */
function toCppScript(s) {
  return ccc.Script.from({ codeHash: s.code_hash, hashType: s.hash_type, args: s.args });
}
function toCppOutPoint(o) {
  return { txHash: o.tx_hash, index: BigInt(o.index) };
}
function eventOf(op) {
  const b = new Uint8Array(36);
  b.set(ccc.bytesFrom(op.txHash), 0);
  new DataView(b.buffer).setUint32(32, Number(op.index), true);
  return ccc.hexFrom(b);
}
function breedEvent(opA, opB) {
  const parts = [opA, opB].map((op) => {
    const b = new Uint8Array(36);
    b.set(ccc.bytesFrom(op.txHash), 0);
    new DataView(b.buffer).setUint32(32, Number(op.index), true);
    return b;
  });
  parts.sort((a, b) => { for (let i = 0; i < 36; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; });
  const out = new Uint8Array(72);
  out.set(parts[0], 0); out.set(parts[1], 36);
  return ccc.hexFrom(out);
}
function genesisEggEvent(op) {
  const out = new Uint8Array(72);
  out.set(ccc.bytesFrom(op.txHash), 0);
  new DataView(out.buffer).setUint32(32, Number(op.index), true);
  return ccc.hexFrom(out);
}
function isGenesisEggData(d) {
  if (d.length !== 147 || d[0] !== 1) return false;
  for (let i = 1; i < 65; i++) if (d[i] !== 0) return false;
  for (let i = 73; i < 145; i++) if (d[i] !== 0) return false;
  return d[145] === 0 && d[146] === 0;
}
function newCatScript(event) {
  return ccc.Script.from({
    codeHash: cfg.cat.codeHash, hashType: 'data1',
    args: ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(event), ccc.bytesFrom(cfg.egg.codeHash), ccc.bytesFrom(cfg.config.scriptHash))),
  });
}
function newEggScript(event) {
  return ccc.Script.from({
    codeHash: cfg.egg.codeHash, hashType: 'data1',
    args: ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(event), ccc.bytesFrom(cfg.cat.codeHash), ccc.bytesFrom(cfg.config.scriptHash))),
  });
}
async function cellsByLock(lock, range) {
  let cursor = null; const out = [];
  for (let page = 0; page < 30; page++) {
    const r = await rpc(RPC, 'get_cells', [
      { script: { code_hash: lock.codeHash, hash_type: lock.hashType, args: lock.args }, script_type: 'lock', filter: { output_data_len_range: range } },
      'asc', '0x64', ...(cursor ? [cursor] : []),
    ]);
    out.push(...(r.objects || []));
    cursor = r.last_cursor;
    if (!cursor || (r.objects || []).length < 100) break;
  }
  return out;
}
async function cellsByType(codeHash, range) {
  let cursor = null; const out = [];
  for (let page = 0; page < 30; page++) {
    const r = await rpc(RPC, 'get_cells', [
      { script: { code_hash: codeHash, hash_type: 'data1', args: '0x' }, script_type: 'type', filter: { output_data_len_range: range } },
      'asc', '0x64', ...(cursor ? [cursor] : []),
    ]);
    out.push(...(r.objects || []));
    cursor = r.last_cursor;
    if (!cursor || (r.objects || []).length < 100) break;
  }
  return out;
}
async function send(signer, tx, label, feePayer = govSigner, skipCompleteFee = false) {
  if (!skipCompleteFee) await tx.completeFeeBy(feePayer, 1500, SPENDABLE_CELL_FILTER);
  let signed = await signer.signTransaction(tx);
  if (signer !== govSigner) signed = await govSigner.signTransaction(signed);
  const hash = await client.sendTransaction(signed);
  await client.waitTransaction(hash, 1, 180_000);
  console.log(`  ✓ ${label} -> ${hash}`);
}

const depsBase = [
  { outPoint: OLD_CAT_CODE, depType: 'code' },
  { outPoint: OLD_EGG_CODE, depType: 'code' },
  { outPoint: OLD_SALE_CODE, depType: 'code' },
  { outPoint: cfg.cat.outPoint, depType: 'code' },
  { outPoint: cfg.egg.outPoint, depType: 'code' },
  { outPoint: cfg.config.outPoint, depType: 'code' },
  { outPoint: cfg.config.cell, depType: 'code' },
];

// V-03 防线：严格按 oldCatCodeHash / oldEggCodeHash + data1 + oldConfigHash（兼容 v1 96B 与 v2 100B/136B）过滤，防止假 ConfigCell 猫被洗白
const oldCfgHash = p.oldConfigHash || cfg.config.scriptHash;
const isOfficialOldCat = (t) =>
  isOfficialCatType(t, p.oldCatCodeHash, oldCfgHash) ||
  officialType(t, p.oldCatCodeHash, oldCfgHash, 96, 64);
const isOfficialOldEgg = (t) =>
  isOfficialEggType(t, p.oldEggCodeHash, oldCfgHash) ||
  officialType(t, p.oldEggCodeHash, oldCfgHash, 96, 64);

/* ---------------- 1) 撤掉旧 sale-lock 挂单 ---------------- */
const oldCatsAll = (await cellsByType(p.oldCatCodeHash, ['0x86', '0x87'])).filter((o) => isOfficialOldCat(o.output?.type));
const listings = oldCatsAll.filter((o) => o.output.lock.code_hash === OLD_SALE_CODE_HASH);
console.log(`旧挂单 ${listings.length} 笔`);
let cancelled = 0;
for (const l of listings) {
  const ownerHash = '0x' + l.output.lock.args.slice(2, 66);
  const entry = signers.get(ownerHash.toLowerCase());
  if (!entry) { console.log(`  ! 找不到挂单 ${l.out_point.tx_hash} 的持有人私钥`); continue; }
  if (!APPLY) { console.log(`  · 待撤单 ${l.out_point.tx_hash.slice(0, 12)}… (${entry.lock.args.slice(0, 12)}…)`); continue; }
  const op = toCppOutPoint(l.out_point);
  // 持有人钱包可能没有零散 CKB：用其名下另一只旧猫作为 owner-lock 授权 input
  const authCat = (await cellsByLock(entry.lock, ['0x86', '0x87'])).find(
    (c) => isOfficialOldCat(c.output?.type) &&
      !(c.out_point.tx_hash === op.txHash && BigInt(c.out_point.index) === op.index),
  );
  if (!authCat) throw new Error(`${entry.lock.args.slice(0, 12)} 没有可用于撤单授权的旧猫`);
  const govCells = await cellsByLock(govLock, ['0x0', '0x1']);
  const fund = govCells.find((c) => c.output.type === null);
  if (!fund) throw new Error('治理钱包没有可用于付手续费的 UTXO');

  const tx = ccc.Transaction.from({
    inputs: [
      { previousOutput: op, since: 0n },
      { previousOutput: toCppOutPoint(authCat.out_point), since: 0n },
      { previousOutput: toCppOutPoint(fund.out_point), since: 0n },
    ],
    outputs: [
      { lock: entry.lock, capacity: BigInt(l.output.capacity), type: toCppScript(l.output.type) },
      { lock: entry.lock, capacity: BigInt(authCat.output.capacity), type: toCppScript(authCat.output.type) },
      { lock: govLock, capacity: BigInt(fund.output.capacity) },
    ],
    outputsData: [l.output_data, authCat.output_data, '0x'],
    cellDeps: [
      { outPoint: OLD_CAT_CODE, depType: 'code' },
      { outPoint: OLD_SALE_CODE, depType: 'code' },
    ],
  });
  // 手续费由治理钱包补；持有人签自己的猫（owner_signed 路径），治理签资金 input
  await send(entry.signer, tx, '撤单', govSigner);
  cancelled++;
}

/* ---------------- 2) 逐资产迁移 ---------------- */
let migrated = 0;
const oldEggsAll = (await cellsByType(p.oldEggCodeHash, ['0x93', '0x94'])).filter((o) => isOfficialOldEgg(o.output?.type));
const assetsByOwner = new Map();
for (const o of [...oldCatsAll, ...oldEggsAll]) {
  const lh = toCppScript(o.output.lock).hash().toLowerCase();
  if (!assetsByOwner.has(lh)) assetsByOwner.set(lh, { cats: [], eggs: [] });
  if (isOfficialOldCat(o.output?.type)) assetsByOwner.get(lh).cats.push(o);
  else assetsByOwner.get(lh).eggs.push(o);
}
for (const [hashKey, entry] of signers) {
  const bucket = assetsByOwner.get(hashKey);
  if (!bucket) continue;
  const { cats, eggs } = bucket;
  if (!cats.length && !eggs.length) continue;
  console.log(`\n${entry.lock.args.slice(0, 14)}…：${cats.length} 只猫、${eggs.length} 枚蛋`);
  if (!APPLY) continue;

  for (const asset of [...cats, ...eggs]) {
    const isCat = isOfficialOldCat(asset.output?.type);
    const op = toCppOutPoint(asset.out_point);
    let type;
    if (isCat) {
      type = newCatScript(eventOf(op));
    } else {
      const d = ccc.bytesFrom(asset.output_data);
      if (isGenesisEggData(d)) {
        // F-07：创世蛋迁移的 event_id 为 [old_egg_outpoint 36B][0x00 * 36]，与 egg-type::check_migration 一致
        type = newEggScript(genesisEggEvent(op));
      } else {
        const a = { txHash: ccc.hexFrom(d.slice(73, 105)), index: BigInt(new DataView(d.buffer, 105, 4).getUint32(0, true)) };
        const b = { txHash: ccc.hexFrom(d.slice(109, 141)), index: BigInt(new DataView(d.buffer, 141, 4).getUint32(0, true)) };
        type = newEggScript(breedEvent(a, b));
      }
    }

    // 资产本身属于治理 lock 时，它自己的 input 就满足授权，不再需要额外授权 cell
    const needAuth = hashKey !== govHashKey;
    let auth = null;
    if (needAuth) {
      const govCells = await cellsByLock(govLock, ['0x0', '0x1']);
      const govPlain = govCells.filter((c) => c.output.type === null && !(c.out_point.tx_hash === op.txHash && BigInt(c.out_point.index) === op.index)).sort((a, b) => Number(BigInt(b.output.capacity) - BigInt(a.output.capacity)));
      auth = govPlain[0] || null;
      if (!auth) throw new Error('治理钱包没有可用的授权 UTXO');
    }
    const inputs = [{ previousOutput: op, since: 0n }];
    const outputs = [{ lock: entry.lock, capacity: BigInt(asset.output.capacity), type }];
    const outputsData = [asset.output_data];
    let selfFee = false;
    if (auth) {
      const authCap = BigInt(auth.output.capacity);
      inputs.push({ previousOutput: toCppOutPoint(auth.out_point), since: 0n });
      if (authCap >= 62n * 100_000_000n) {
        outputs.push({ lock: govLock, capacity: authCap - 200_000n });
        selfFee = true;
      } else {
        outputs.push({ lock: govLock, capacity: authCap });
      }
      outputsData.push('0x');
    }
    const tx = ccc.Transaction.from({ inputs, outputs, outputsData, cellDeps: depsBase });
    await send(entry.signer, tx, `迁移 1 ${isCat ? '只猫' : '枚蛋'}`, govSigner, selfFee);
    migrated++;
  }
}

console.log(APPLY ? `\n完成：撤单 ${cancelled} 笔，迁移 ${migrated} 个资产` : '\n（dry run，未广播；加 --apply 执行）');
await client.dispose?.();
