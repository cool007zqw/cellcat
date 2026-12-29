#!/usr/bin/env node
// 往市场里放几只别人的猫，让第一次打开的人有东西可买
//
//   node scripts/seed-market.mjs
//
// 用 devnet-account-1 领 2 只猫，然后挂到 sale-lock 上，并广播到 /listings。

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ccc } from '@ckb-ccc/shell';
import { connect, CKB, catData, unhex, hex } from './lib/cellcat.mjs';
import { genesis, genesisSeed } from '../web/gene.js';
import { deriveHeaderSeed, outPointEvent, resolveCellBlockHeader } from '../web/tx-builder.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dep = JSON.parse(readFileSync(join(ROOT, 'deployments.devnet.json'), 'utf8'));
const BOARD = 'http://127.0.0.1:5178/listings';

const rand32 = () => ccc.hexFrom(crypto.getRandomValues(new Uint8Array(32)));

const catArgs = (typeId) =>
  ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(typeId), ccc.bytesFrom(dep.egg.codeHash), ccc.bytesFrom(dep.config.scriptHash)));

const catScript = (typeId) =>
  ccc.Script.from({ codeHash: dep.cat.codeHash, hashType: 'data1', args: catArgs(typeId) });

const saleScript = (ownerHash, price) => {
  const b = new Uint8Array(40);
  b.set(unhex(ownerHash), 0);
  new DataView(b.buffer).setBigUint64(32, BigInt(price), true);
  return ccc.Script.from({ codeHash: dep.sale.codeHash, hashType: 'data1', args: hex(b) });
};

const deps = [
  { outPoint: dep.cat.outPoint, depType: 'code' },
  { outPoint: dep.egg.outPoint, depType: 'code' },
  { outPoint: dep.sale.outPoint, depType: 'code' },
  { outPoint: dep.config.outPoint, depType: 'code' },
  { outPoint: dep.config.cell, depType: 'code' },
];

const { client, signer, addr, dispose } = await connect(1);
const send = async (tx) => {
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1000);
  const h = await signer.sendTransaction(tx);
  await client.waitTransaction(h, 1, 120_000);
  return h;
};

const names = ['橘子', '布丁'];

for (let i = 0; i < 2; i++) {
  const placeholder = '0x' + '00'.repeat(36);
  const mint = ccc.Transaction.from({
    outputs: [{ lock: addr.script, capacity: 400n * CKB, type: catScript(placeholder) }],
    outputsData: [catData({ dna: new Uint8Array(32), nickname: names[i] })],
    cellDeps: deps,
  });
  await mint.completeInputsByCapacity(signer);
  const op = mint.inputs[0].previousOutput;
  const event = outPointEvent(op);
  const header = await resolveCellBlockHeader(client, op);
  mint.headerDeps.push(header.hash);
  const dna = genesis(genesisSeed(op.txHash, op.index, deriveHeaderSeed(header), (b) => ccc.hashCkb(b)));
  mint.outputs[0] = { ...mint.outputs[0], type: catScript(event) };
  mint.outputsData[0] = catData({ dna, nickname: names[i] });
  const mintHash = await send(mint);
  console.log(`领养 ${names[i]}  ${mintHash}  DNA ${hex(dna).slice(0, 10)}…`);

  // 保底押金 400 CKB (40 💎)，种子挂单定价为 60 💎 / 45 💎，避免低于押金造成套利
  const price = BigInt((600 - i * 150) * 1e8);
  const saleLock = saleScript(addr.script.hash(), price);
  const list = ccc.Transaction.from({
    inputs: [{ previousOutput: { txHash: mintHash, index: 0 }, since: 0n }],
    outputs: [{ lock: saleLock, capacity: 400n * CKB, type: catScript(event) }],
    outputsData: [catData({ dna, nickname: names[i] })],
    cellDeps: deps,
  });
  const listHash = await send(list);
  console.log(`挂单 ${Number(price) / 1e8} CKB  ${listHash}`);

  await fetch(BOARD, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      op: 'add',
      item: {
        txHash: listHash,
        outPoint: { txHash: listHash, index: 0 },
        typeArgs: catArgs(event),
        raw: Array.from(unhex(catData({ dna, nickname: names[i] }))),
        capacity: String(400n * CKB),
        price: String(price),
        sellerLock: {
          codeHash: addr.script.codeHash,
          hashType: addr.script.hashType,
          args: addr.script.args,
        },
        dna: Array.from(dna),
        nickname: names[i],
      },
    }),
  }).catch((e) => console.log('广播失败（页面没开？）', e.message));
}

console.log('\n✅ 市场种子完成');
await dispose();
