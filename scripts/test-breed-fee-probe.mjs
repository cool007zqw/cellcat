#!/usr/bin/env node
// 回归测试：繁育对抗探针的 skipFee 必须真正移除付款输出（曾因参数被吞掉而误报 CRITICAL）。
// 用法：node --test scripts/test-breed-fee-probe.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { ccc } from '@ckb-ccc/shell';
import { buildDirectBreedTx } from '../web/tx-builder.js';

const CKB = 100_000_000n;
const H = (b) => '0x' + b.repeat(32);
const cfg = {
  cat: { codeHash: H('11'), outPoint: { txHash: H('01'), index: 0 } },
  egg: { codeHash: H('22'), outPoint: { txHash: H('02'), index: 0 } },
  config: {
    scriptHash: H('33'),
    outPoint: { txHash: H('03'), index: 0 },
    cell: { txHash: H('04'), index: 0 },
    params: {
      maxBreed: 8,
      cooldownBase: 0,
      step: 6,
      hatchDelay: 0,
      fee: 70n * CKB,
      treasuryLock: { codeHash: H('9b'), hashType: 'type', args: '0x' + 'cc'.repeat(20) },
    },
  },
};
const client = {
  getTipHeader: async () => ({ number: 100n, hash: H('55'), parentHash: H('66'), nonce: '0x1' }),
};
const lock = ccc.Script.from({ codeHash: H('9b'), hashType: 'type', args: '0x' + 'aa'.repeat(20) });
const mkCat = (seed) => ({
  outPoint: { txHash: H(seed), index: 0n },
  dna: Uint8Array.from({ length: 32 }, (_, i) => i),
  generation: 0,
  capacity: 400n * CKB,
  typeArgs: '0x' + '77'.repeat(100),
  raw: Uint8Array.from({ length: 150 }, (_, i) => i % 256),
});
const parents = () => ({ a: mkCat('a1'), b: mkCat('b2') });
const hasTreasuryOutput = (tx) =>
  tx.outputs.some((o) => String(o.lock.args).toLowerCase() === cfg.config.params.treasuryLock.args);

test('正常繁育必须带金库付款输出并回报 feePaid=true', async () => {
  const { tx, feePaid } = await buildDirectBreedTx({ ccc, client, cfg, lock, ...parents() });
  assert.equal(feePaid, true);
  assert.equal(hasTreasuryOutput(tx), true);
  assert.equal(tx.outputsData.length, tx.outputs.length);
});

test('skipFee=true 必须真正移除付款输出并回报 feePaid=false', async () => {
  const { tx, feePaid } = await buildDirectBreedTx({ ccc, client, cfg, lock, ...parents(), skipFee: true });
  assert.equal(feePaid, false);
  assert.equal(hasTreasuryOutput(tx), false);
  assert.equal(tx.outputs.length, 3); // 双亲 + 新生猫，没有第 4 个金库输出
});

test('链上-ops breed 必须把 skipFee 透传到交易构造器', async () => {
  const src = await import('node:fs').then((fs) =>
    fs.readFileSync(new URL('./bots/chain-ops.mjs', import.meta.url), 'utf8'),
  );
  const breedFn = src.slice(src.indexOf('export async function breed('));
  assert.match(breedFn.slice(0, breedFn.indexOf('const txHash')), /skipFee/, '签名/调用必须出现 skipFee');
  assert.match(breedFn.slice(0, breedFn.indexOf('const txHash')), /skipFee\s*[,}]/, '必须转发给 buildDirectBreedTx');
});
