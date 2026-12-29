#!/usr/bin/env node
// 一次性清理：回收金库钱包里 4 个旧代码 Cell 的容量，为新合约部署腾出资金。
// 用法：node scripts/recycle-stale-code.mjs [--dry-run]
//
// 只回收 data hash 精确匹配的 Cell；当前在用的 config/cat/egg/sale 代码 Cell 不会被碰到。
// 回收前会把旧二进制备份到 data/recycled-code/。

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ccc } from '@ckb-ccc/shell';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DRY = process.argv.includes('--dry-run');
const RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';

// 两个早期废部署 + 旧猫/旧蛋迁移白名单指向的两个代码 Cell
const STALE = [
  '0xaedcee94e03a245e5dbbe168c5aa19a40fee25bf7357a7724f1983073b540788',
  '0xd33d656081fe653ec15cd36f3cf145c656a89b5f572623399bf5d6ee86a7b51a',
  '0xf722e708706374d40e5442334f919f70e81da9a7595bebb2027fc6e8b57976d0',
  '0xbe4c150c56c42f6838a8babf29d637b0e7c372b60d6fb278e0e67d705c6ed5d4',
];
// 第二批：旧 sale-lock 代码 Cell（旧挂单已随协议 v2 失效）
if (process.argv.includes('--sale')) {
  STALE.length = 0;
  STALE.push('0xdd250e45d3bef0f2b6a00413dec90bf4d47436a84f8088b2f45140f073e95f30');
}

const walletFile = join(ROOT, 'data/testnet-wallets.json');
const data = JSON.parse(readFileSync(walletFile, 'utf8'));
const first = Array.isArray(data) ? data[0] : data.wallets?.[0];
if (!first?.privateKey) throw new Error('找不到金库私钥');

const client = ccc.ClientPublicTestnet.open({ urls: [RPC] }).value;
const signer = new ccc.SignerCkbPrivateKey(client, first.privateKey);
await signer.connect();
const { script: lock } = await signer.getRecommendedAddressObj();

const found = [];
for await (const cell of client.findCells({ script: lock, scriptType: 'lock', withData: true })) {
  if (!cell.outputData) continue;
  const h = ccc.hashCkb(cell.outputData);
  if (STALE.includes(h)) found.push({ cell, hash: h });
}
if (found.length !== STALE.length) {
  throw new Error(`只找到 ${found.length}/${STALE.length} 个待回收 Cell，已中止（不猜、不重试）`);
}
found.sort((a, b) => STALE.indexOf(a.hash) - STALE.indexOf(b.hash));

const total = found.reduce((s, x) => s + BigInt(x.cell.cellOutput.capacity), 0n);
console.log(`待回收 ${found.length} 个 Cell，合计 ${ccc.fixedPointToString(total)} CKB`);
for (const x of found) {
  console.log(`  ${x.hash.slice(0, 12)}…  ${ccc.fixedPointToString(BigInt(x.cell.cellOutput.capacity))} CKB`);
}

const tx = ccc.Transaction.from({
  inputs: found.map((x) => ({ previousOutput: x.cell.outPoint, since: 0n })),
  outputs: [{ lock, capacity: total }],
  outputsData: ['0x'],
});
await tx.completeFeeBy(signer, 1500);
console.log(`交易：inputs=${tx.inputs.length} outputs=${tx.outputs.map((o) => ccc.fixedPointToString(BigInt(o.capacity))).join(',')} CKB`);

if (DRY) {
  console.log('[dry-run] 未广播');
  await client.dispose?.();
  process.exit(0);
}

const backupDir = join(ROOT, 'data/recycled-code');
mkdirSync(backupDir, { recursive: true });
for (const x of found) {
  writeFileSync(join(backupDir, `${x.hash.slice(2, 14)}.bin`), Buffer.from(x.cell.outputData));
}
console.log(`旧二进制已备份到 ${backupDir}`);

const signed = await signer.signTransaction(tx);
const hash = await client.sendTransaction(signed);
console.log(`已广播 ${hash}，等待确认…`);
await client.waitTransaction(hash, 1, 180_000);
console.log('✅ 旧代码 Cell 已回收');
await client.dispose?.();
