#!/usr/bin/env node
// 一次性回收：把 data/testnet-wallets.json 中所有钱包的可花费 Cell 收回主钱包(wallets[0])。
// 用法：node scripts/sweep-testnet.mjs [--dry-run]
//
// 每个钱包使用全新 client 实例，避免 CCC 缓存把上一笔输出误认成当前钱包的输入。
// 不可花费：ConfigCell（config-type 只允许 0->1 / 1->1，禁止销毁）。

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ccc } from '@ckb-ccc/shell';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DRY = process.argv.includes('--dry-run');
const RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';
const CKB = 100_000_000n;

const data = JSON.parse(readFileSync(join(ROOT, 'data/testnet-wallets.json'), 'utf8'));
const wallets = Array.isArray(data) ? data : data.wallets;
const cfg = JSON.parse(readFileSync(join(ROOT, 'testnet/config.json'), 'utf8'));

const CODE = {
  newCat: { hash: cfg.cat.codeHash.toLowerCase(), dep: cfg.cat.outPoint },
  newEgg: { hash: cfg.egg.codeHash.toLowerCase(), dep: cfg.egg.outPoint },
  oldCat: {
    hash: '0xf418393729e6eb6c1d431fcfa335bcef408282cc62fa1a3e459869c6bac2309d',
    dep: { txHash: '0xb7e12130879aa80cc2d7ab7fdaee7b948852f1e406b2e140718d959140f9334a', index: 0 },
  },
  oldEgg: {
    hash: '0xab751b1b47ed1f0bedb8280db1506907d6d973ff60222b3128c513c4c40c9f45',
    dep: { txHash: '0x88f9694714b88cbf30220d3df7d5abfd65016a4f68e390354c6038cf9161a7f7', index: 0 },
  },
};

const openClient = () => ccc.ClientPublicTestnet.open({ urls: [RPC] }).value;
const mainClient = openClient();
const mainSigner = new ccc.SignerCkbPrivateKey(mainClient, wallets[0].privateKey);
await mainSigner.connect();
const mainLock = (await mainSigner.getRecommendedAddressObj()).script;
await mainClient.dispose?.();

let recovered = 0n;
let stuck = 0n;

for (let wi = 1; wi < wallets.length; wi++) {
  const client = openClient();
  const signer = new ccc.SignerCkbPrivateKey(client, wallets[wi].privateKey);
  await signer.connect();
  const { script: lock } = await signer.getRecommendedAddressObj();
  const args = String(lock.args).toLowerCase();
  const codeHash = String(lock.codeHash).toLowerCase();
  const inputs = [];
  const deps = [];
  let total = 0n;
  const skipped = [];

  for await (const c of client.findCells({ script: lock, scriptType: 'lock', withData: true })) {
    // 显式核对 lock，杜绝缓存串钱包
    if (String(c.cellOutput.lock?.args).toLowerCase() !== args ||
        String(c.cellOutput.lock?.codeHash).toLowerCase() !== codeHash) continue;
    const cap = BigInt(c.cellOutput.capacity);
    const t = c.cellOutput.type;
    if (!t) {
      inputs.push({ previousOutput: c.outPoint, since: 0n });
      total += cap;
      continue;
    }
    const h = String(t.codeHash).toLowerCase();
    if (h === CODE.newCat.hash || h === CODE.oldCat.hash || h === CODE.newEgg.hash || h === CODE.oldEgg.hash) {
      const isCat = h === CODE.newCat.hash || h === CODE.oldCat.hash;
      const which = isCat
        ? (h === CODE.newCat.hash ? CODE.newCat : CODE.oldCat)
        : (h === CODE.newEgg.hash ? CODE.newEgg : CODE.oldEgg);
      inputs.push({ previousOutput: c.outPoint, since: 0n });
      deps.push({ outPoint: which.dep, depType: 'code' });
      total += cap;
    } else {
      skipped.push(`${h.slice(0, 12)} (${ccc.fixedPointToString(cap)} CKB)`);
      stuck += cap;
    }
  }
  if (!inputs.length) { await client.dispose?.(); continue; }

  const outputCap = total - CKB / 50n;
  const tx = ccc.Transaction.from({
    inputs,
    outputs: [{ lock: mainLock, capacity: outputCap }],
    outputsData: ['0x'],
    cellDeps: [...new Map(deps.map((d) => [`${d.outPoint.txHash}:${d.outPoint.index}`, d])).values()],
  });
  console.log(`[${wi}] ${inputs.length} cells -> main, ${ccc.fixedPointToString(total)} CKB, deps=${tx.cellDeps.length}`);
  if (skipped.length) console.log(`   skipped: ${skipped.join(', ')}`);
  if (!DRY) {
    const signed = await signer.signTransaction(tx);
    const hash = await client.sendTransaction(signed);
    await client.waitTransaction(hash, 1, 180_000);
    recovered += outputCap;
    console.log(`   ok ${hash}`);
  }
  await client.dispose?.();
}

// 主钱包：合并自己的无 type Cell，ConfigCell 跳过
{
  const client = openClient();
  const signer = new ccc.SignerCkbPrivateKey(client, wallets[0].privateKey);
  await signer.connect();
  const inputs = [];
  let total = 0n;
  const skipped = [];
  for await (const c of client.findCells({ script: mainLock, scriptType: 'lock', withData: true })) {
    const cap = BigInt(c.cellOutput.capacity);
    if (!c.cellOutput.type) {
      inputs.push({ previousOutput: c.outPoint, since: 0n });
      total += cap;
    } else {
      skipped.push(`${String(c.cellOutput.type.codeHash).slice(0, 12)} (${ccc.fixedPointToString(cap)} CKB)`);
      stuck += cap;
    }
  }
  if (inputs.length) {
    const outputCap = total - CKB / 50n;
    const tx = ccc.Transaction.from({
      inputs,
      outputs: [{ lock: mainLock, capacity: outputCap }],
      outputsData: ['0x'],
    });
    console.log(`[0] consolidate ${inputs.length} cells, ${ccc.fixedPointToString(total)} CKB`);
    console.log(`   skipped: ${skipped.join(', ')}`);
    if (!DRY) {
      const signed = await signer.signTransaction(tx);
      const hash = await client.sendTransaction(signed);
      await client.waitTransaction(hash, 1, 180_000);
      recovered += outputCap;
      console.log(`   ok ${hash}`);
    }
  }
  await client.dispose?.();
}

console.log(`\n${DRY ? '[dry-run] ' : ''}recovered=${ccc.fixedPointToString(recovered)} CKB, stuck=${ccc.fixedPointToString(stuck)} CKB`);
