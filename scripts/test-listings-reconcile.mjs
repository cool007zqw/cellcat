#!/usr/bin/env node
// 集市挂单对账回归测试(node:test,不需要链)：幽灵单不得滞留、宽限期、链上数据权威。
// 用法:node --test scripts/test-listings-reconcile.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { listingKey, reconcileChainListings } from './lib/listings-reconcile.mjs';

const hashLock = (lock) => lock.hash;
const sellerLock = { hash: '0xseller', args: '0xabc' };
const ownerIndex = new Map([['0xseller', { lock: sellerLock, houseName: '小米小屋' }]]);

const chainItem = ({ txHash = '0xlive', ...over } = {}) => ({
  outPoint: { txHash, index: 0n },
  price: 100n,
  capacity: 400_0000_0000n,
  raw: Uint8Array.from([1, 2, 3]),
  dna: Uint8Array.from([4, 5]),
  generation: 2,
  breedCount: 1,
  nickname: '橘子',
  typeArgs: '0xtype',
  blockNumber: 42,
  ownerLockHash: '0xseller',
  ...over,
});

const localItem = (txHash, index, over = {}) => ({
  outPoint: { txHash, index },
  price: '10',
  capacity: '1',
  sellerLock,
  raw: [1],
  dna: [2],
  _addedAt: 1,
  ...over,
});

const reconcile = (existing, chainListings, over = {}) =>
  reconcileChainListings({
    existing,
    chainListings,
    ownerIndex,
    hashLock,
    now: 1_000_000_000,
    graceMs: 60_000,
    ...over,
  });

test('第 30 条之后的幽灵挂单也会被剔除，不会永久滞留', () => {
  const ghostEarly = localItem('0xghost0', 0);
  const ghostLate = localItem('0xghost35', 35); // 旧代码前端只查前 30 条的边界
  const out = reconcile([ghostEarly, ghostLate], [chainItem()]);

  assert.deepEqual(out.map(listingKey), ['0xlive:0']);
  assert.ok(!out.some((x) => listingKey(x) === '0xghost35:35'));
});

test('链上不存在且超出广播宽限期的条目一律剔除', () => {
  const fresh = localItem('0xpending', 0, { _addedAt: 999_970_000 }); // 30s，仍在途
  const stale = localItem('0xdead', 0, { _addedAt: 999_900_000 }); // 100s，早该确认
  const out = reconcile([fresh, stale], []);

  assert.deepEqual(out, [fresh]);
});

test('宽限期边界：59.9s 保留，60.1s 剔除', () => {
  const justIn = localItem('0xin', 0, { _addedAt: 999_941_000 });
  const justOut = localItem('0xout', 0, { _addedAt: 999_939_000 });
  const out = reconcile([justIn, justOut], []);

  assert.deepEqual(out.map(listingKey), ['0xin:0']);
});

test('价格 / 容量 / raw / dna 以链上为准，卖家昵称与写入时间沿用本地记录', () => {
  const prev = localItem('0xlive', 0, { price: '1', capacity: '1', raw: '0x0102', sellerName: '旧昵称', _addedAt: 123 });
  const out = reconcile([prev], [chainItem({ price: 250n, capacity: 500n, raw: Uint8Array.from([9, 8]) })]);

  assert.equal(out.length, 1);
  assert.equal(out[0].price, '250');
  assert.equal(out[0].capacity, '500');
  assert.deepEqual(out[0].raw, [9, 8]);
  assert.deepEqual(out[0].dna, [4, 5]);
  assert.equal(out[0].sellerName, '旧昵称');
  assert.equal(out[0]._addedAt, 123);
  assert.equal(out[0].blockNumber, 42);
});

test('卖家 lock 与链上 ownerLockHash 对不上时拒绝挂单', () => {
  const forged = localItem('0xforged', 0, { sellerLock: { hash: '0xevil', args: '0x0' } });
  const out = reconcile([forged], [chainItem({ txHash: '0xforged', ownerLockHash: '0xseller' })]);

  assert.equal(out.length, 0, '伪造 sellerLock 的挂单必须被剔除');
});

test('链上挂单但无法还原卖家 lock 时也不暴露给买方', () => {
  const out = reconcile([], [chainItem({ ownerLockHash: '0xunknown' })]);

  assert.equal(out.length, 0);
});
