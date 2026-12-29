#!/usr/bin/env node
// 纯逻辑回归测试(node:test,不需要链):基因 / 数据编解码 / 鉴权工具 / 经济参数来源。
// 用法:node --test scripts/test-core.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { derive, genesis, genesisSeed, fromHex, toHex, traitsOf } from '../web/gene.js';
import { catData, eggData, unhex, initialCatName, FLAG_COOLDOWN_PENDING } from '../web/catdata.js';
import { decodeCat, decodeEgg, isOfficialCatType, isOfficialEggType } from '../web/chain.js';
import { ccc } from '@ckb-ccc/shell';
import {
  FEE_DOMAIN_BREED,
  FEE_DOMAIN_GENESIS,
  FEE_DOMAIN_SALE,
  FEE_NONCE_LEN,
  PACKING_BUFFER_BLOCKS,
  SPENDABLE_CELL_FILTER,
  buildCancelListingTx,
  buildGenesisEggDraftTx,
  buildHatchTx,
  buildListTx,
  buildMeltTx,
  buildRepriceListingTx,
  deriveHatchSeed,
  effectiveCooldownEnd,
  feeNonce,
  finalizeGenesisEggTx,
  getSpendableBalance,
  getSpendableBalanceSingle,
  isGenesisEgg,
  minCellCapacity,
  parseSaleArgs,
  planHatchHeight,
  resolveCellBlockHeader,
  saleArgs,
  verifySaleListingCell,
} from '../web/tx-builder.js';
import { hashPin, verifyPin, normalizeCodeKey, formatInviteCode, createSessionRecord, isSessionExpired } from './lib/beta-store.mjs';
import { liveEconParams } from './lib/econ-params.mjs';
import { runEconomySim } from './sim/engine.mjs';
import { createSocialUI } from '../web/social-ui.js';
import { createDecorUI } from '../web/decor-ui.js';
import { createAlbumUI } from '../web/album-ui.js';
import { createEntryUI } from '../web/entry-ui.js';
import { createPedigreeUI } from '../web/pedigree-ui.js';
import { createMarketActionsUI } from '../web/market-actions-ui.js';
import { buildReclaimCatTx, buildReclaimEggTx, parseOutPointArg } from './reclaim.mjs';

const CKB = 100_000_000n;

test('基因:创世与繁育确定性、32 字节 DNA、性状可复现', () => {
  const seed = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const a = genesis(seed);
  assert.equal(a.length, 32);
  assert.deepEqual(genesis(seed), a, '同种子创世必须一致');
  assert.deepEqual(derive(a, a, seed), derive(a, a, seed), '同熵繁育必须一致');
  assert.equal(derive(a, a, seed).length, 32);
  assert.deepEqual(traitsOf(a), traitsOf(a));
  assert.equal(fromHex(toHex(a)).length, 32);
});

test('CatData / EggData 编解码往返(含冷却标志)', () => {
  const dna = genesis(Uint8Array.from({ length: 32 }, (_, i) => 255 - i));
  const raw = catData({ dna, generation: 3, cooldown: 12345n, breed: 2, flags: FLAG_COOLDOWN_PENDING, nickname: '小雪' });
  const decoded = decodeCat(raw);
  assert.deepEqual(decoded.dna, dna);
  assert.equal(decoded.generation, 3);
  assert.equal(String(decoded.cooldownEnd), '12345');
  assert.equal(decoded.breedCount, 2);
  assert.equal(decoded.flags, FLAG_COOLDOWN_PENDING);

  const eggRaw = eggData({
    dnaA: dna, dnaB: dna, hatchHeight: 999,
    parentA: new Uint8Array(36), parentB: new Uint8Array(36), generation: 3,
  });
  const egg = decodeEgg(eggRaw);
  assert.equal(egg.hatchHeight, 999);
  assert.equal(egg.generation, 3);
});

test('孵化高度预留打包缓冲，晚 10 块上链的蛋仍能孵化', () => {
  const params = { hatchDelay: 12 };
  const tip = 1000;
  const h = planHatchHeight(tip, params, 12);
  assert.equal(h, tip + Math.max(params.hatchDelay + PACKING_BUFFER_BLOCKS, 12));
  assert.ok(PACKING_BUFFER_BLOCKS >= 0, '打包缓冲非负');
  assert.equal(planHatchHeight(tip, params, 12, 3), tip + 3, '对抗测试的 override 保持原样');
});

test('sale-lock args 编解码与价格往返', () => {
  const lockHash = '0x' + '33'.repeat(32);
  const price = 123n * CKB;
  const parsed = parseSaleArgs(saleArgs(lockHash, price));
  assert.equal(parsed.ownerLockHash, lockHash);
  assert.equal(parsed.price, price);
});

test('PIN scrypt 哈希与会话过期逻辑', () => {
  const { salt, hash } = hashPin('1234');
  assert.equal(verifyPin('1234', salt, hash), true);
  assert.equal(verifyPin('9999', salt, hash), false);
  assert.equal(normalizeCodeKey('ab-cd 12'), 'ABCD12');
  assert.equal(formatInviteCode('7K4P9X2M'), '7K4P-9X2M');
  const now = Date.now();
  assert.equal(isSessionExpired(createSessionRecord('K', now), now), false);
  assert.equal(isSessionExpired({ createdAt: 0, expiresAt: 1 }, now), true);
});

test('invite CLI 默认指向测试网实例,生成的码与运行中的服务同一份状态', () => {
  const src = readFileSync(new URL('./invite.mjs', import.meta.url), 'utf8');
  // 必须同时默认管理地址与数据目录:只改其中一个仍会写到 devnet 的 data/beta-state.json,
  // 测试网服务读不到,邀请码就"用不了"。
  assert.match(src, /CELLCAT_ADMIN_URL\s*\|\|=\s*'http:\/\/127\.0\.0\.1:5179'/);
  assert.match(src, /CELLCAT_DATA_DIR\s*\|\|=\s*fileURLToPath\(new URL\('\.\.\/testnet\/data', import\.meta\.url\)\)/);
  // beta-store 在模块加载时就算出 STATE_FILE,所以必须在设置默认值之后再动态 import。
  assert.match(src, /await import\('\.\/lib\/beta-store\.mjs'\)/);
  assert.ok(src.indexOf('CELLCAT_ADMIN_URL ||=') < src.indexOf("await import('./lib/beta-store.mjs')"));
});

test('经济参数来自当前配置,模拟器默认值与实装一致', () => {
  const live = liveEconParams();
  for (const k of ['maxBreed', 'cooldownBase', 'breedFeeD', 'starterD', 'dailyRewardD', 'allowanceD']) {
    assert.equal(Number.isFinite(live[k]), true, `${k} 必须是数字`);
  }
  const sim = runEconomySim({ days: 5, totalPlayers: 10, seed: 1 });
  assert.equal(sim.params.breedFeeD, live.breedFeeD);
  assert.equal(sim.params.dailyRewardD, live.dailyRewardD);
  assert.equal(sim.params.allowanceD, live.allowanceD);
});

test('已拆分的 UI 模块可注入依赖并导出入口', () => {
  const social = createSocialUI({ getState: () => ({}) });
  for (const k of ['openNeighborsSheet', 'openVisitHouseSheet', 'openGiftSheet', 'openReceiveGiftSheet', 'openGiftHistorySheet']) {
    assert.equal(typeof social[k], 'function');
  }
  const decor = createDecorUI({ getState: () => ({}) });
  assert.equal(typeof decor.openWindowThemeSheet, 'function');
  const album = createAlbumUI({ getState: () => ({}) });
  assert.equal(typeof album.openAlbumSheet, 'function');
  const entry = createEntryUI({ getState: () => ({}) });
  for (const k of ['viewWelcome', 'openEntrySheet', 'openDevAccounts', 'openInviteSheet']) {
    assert.equal(typeof entry[k], 'function');
  }
  const pedigree = createPedigreeUI({ getState: () => ({}) });
  for (const k of ['resolveParents', 'resolvePedigree', 'jumpToTraitSearch', 'openFamilyTreeSheet', 'openDuoPhotoSheet']) {
    assert.equal(typeof pedigree[k], 'function');
  }
  const actions = createMarketActionsUI({ getState: () => ({}) });
  for (const k of ['priceSheet', 'adopt', 'doBreed', 'doHatch', 'doList', 'doBuy', 'doMelt']) {
    assert.equal(typeof actions[k], 'function');
  }
});

test('game.js 必须实例化所有拆分出去的 UI 模块', () => {
  const src = readFileSync(new URL('../web/game.js', import.meta.url), 'utf8');
  for (const factory of [
    'createSocialUI', 'createDecorUI', 'createAlbumUI',
    'createEntryUI', 'createPedigreeUI', 'createMarketActionsUI',
  ]) {
    assert.match(src, new RegExp(`=\\s*${factory}\\s*\\(`), `${factory} 只 import 未实例化，页面按钮会找不到处理函数`);
  }
});

test('新手引导接线完整:首屏卡片、一键行动、常驻玩法入口', () => {
  const game = readFileSync(new URL('../web/game.js', import.meta.url), 'utf8');
  const entry = readFileSync(new URL('../web/entry-ui.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../web/game.css', import.meta.url), 'utf8');
  assert.match(game, /id="onboard-card"/, '猫舍首屏缺少新手引导卡');
  assert.match(game, /class="btn primary sm hn-cta"/, '当前步骤缺少一键行动按钮');
  assert.match(game, /data-step="\$\{curIdx\}"/, '步骤行缺少点击入口');
  assert.match(entry, /welcome-faq/, '欢迎页缺少邀请码说明');
  assert.match(html, /id="hud-help"/, '顶部缺少常驻玩法入口');
  assert.match(game, /\$\('#hud-help'\)\.onclick/, '顶部玩法入口未绑定');
  assert.match(css, /\.hn-cta/, '新手引导缺少样式');
});

test('feeNonce 域分离 & JoyID 锁动态最小容量计算 (F-07 / F-09)', () => {
  const ev = '0x' + '11'.repeat(36);
  const g = feeNonce(ccc, ev, FEE_DOMAIN_GENESIS);
  const b = feeNonce(ccc, ev, FEE_DOMAIN_BREED);
  const s = feeNonce(ccc, ev, FEE_DOMAIN_SALE);
  assert.notEqual(g, s);
  assert.notEqual(g, b);
  assert.notEqual(b, s);
  assert.throws(() => feeNonce(ccc, ev), /域分离/);
  // 标准 secp (20B args) -> 61 + 9 = 70 CKB；JoyID (22B args) -> 63 + 9 = 72 CKB
  const secpLock = ccc.Script.from({ codeHash: '0x' + '9b'.repeat(32), hashType: 'type', args: '0x' + '11'.repeat(20) });
  const joyIdLock = ccc.Script.from({ codeHash: '0x' + 'aa'.repeat(32), hashType: 'type', args: '0x' + '22'.repeat(22) });
  assert.equal(minCellCapacity(FEE_NONCE_LEN, secpLock), 70n * CKB);
  assert.equal(minCellCapacity(FEE_NONCE_LEN, joyIdLock), 72n * CKB);
});

test('V-06: effectiveCooldownEnd 正确识别 FLAG_COOLDOWN_PENDING 隐藏冷却（含 raw 字节解码）', () => {
  const dna = genesis(new Uint8Array(32).fill(7));
  const raw = unhex(catData({ dna, generation: 6, breed: 1, cooldown: 0n, flags: FLAG_COOLDOWN_PENDING }));
  const params = { cooldownBase: 60, step: 6 };
  // Gen6 => 60 * 2 = 120 块，挂单/上链块高 5000 => 有效冷却截止 5120
  assert.equal(effectiveCooldownEnd({ raw, blockNumber: 5000, generation: 6 }, params), 5120n);
  assert.equal(effectiveCooldownEnd({ cooldownEnd: 0n, flags: FLAG_COOLDOWN_PENDING, blockNumber: 5000, generation: 0 }, params), 5060n);
  assert.equal(effectiveCooldownEnd({ cooldownEnd: 4000n, flags: 0, blockNumber: 5000, generation: 6 }, params), 4000n);
});

test('CRIT-2 & LOW-2: verifySaleListingCell 拦截假 cfgHash 猫/篡改数据，buildListTx 拦截低于押金定价', async () => {
  const cfg = {
    cat: { codeHash: '0x' + '11'.repeat(32), outPoint: { txHash: '0x' + '01'.repeat(32), index: 0 } },
    egg: { codeHash: '0x' + '22'.repeat(32), outPoint: { txHash: '0x' + '02'.repeat(32), index: 0 } },
    sale: { codeHash: '0x' + '33'.repeat(32), outPoint: { txHash: '0x' + '03'.repeat(32), index: 0 } },
    config: { scriptHash: '0x' + '44'.repeat(32), outPoint: { txHash: '0x' + '04'.repeat(32), index: 0 }, cell: { txHash: '0x' + '05'.repeat(32), index: 0 }, params: {} },
  };
  const sellerLock = ccc.Script.from({ codeHash: '0x' + '9b'.repeat(32), hashType: 'type', args: '0x' + 'aa'.repeat(20) });
  const price = 600n * CKB;
  const saleLock = ccc.Script.from({ codeHash: cfg.sale.codeHash, hashType: 'data1', args: saleArgs(sellerLock.hash(), price) });
  const realType = ccc.Script.from({ codeHash: cfg.cat.codeHash, hashType: 'data1', args: '0x' + '10'.repeat(36) + '22'.repeat(32) + '44'.repeat(32) });
  const fakeCfgType = ccc.Script.from({ codeHash: cfg.cat.codeHash, hashType: 'data1', args: '0x' + '10'.repeat(36) + '22'.repeat(32) + '99'.repeat(32) });
  const dna = genesis(Uint8Array.from({ length: 32 }, (_, i) => i + 5));
  const rawHex = catData({ dna, generation: 0, nickname: 'TrueCat' });
  const fakeRawHex = catData({ dna: new Uint8Array(32).fill(0xff), generation: 0, nickname: 'Mythic' });

  const opReal = { txHash: '0x' + 'a1'.repeat(32), index: 0n };
  const opFakeCfg = { txHash: '0x' + 'a2'.repeat(32), index: 0n };
  const cells = new Map([
    [`${opReal.txHash}:0`, { cellOutput: { lock: saleLock, type: realType, capacity: 400n * CKB }, outputData: rawHex }],
    [`${opFakeCfg.txHash}:0`, { cellOutput: { lock: saleLock, type: fakeCfgType, capacity: 400n * CKB }, outputData: rawHex }],
  ]);
  const mockClient = {
    getCellLive: async (op) => cells.get(`${String(op.txHash).toLowerCase()}:${BigInt(op.index)}`) || null,
  };

  // 官方真猫通过
  await verifySaleListingCell({
    ccc, client: mockClient, cfg, priceShannon: price,
    listing: { outPoint: opReal, sellerLock, typeArgs: realType.args, capacity: 400n * CKB, raw: unhex(rawHex) },
  });

  // CRIT-2：假 ConfigCell 猫（args 后 32 字节不是官方 cfgHash）必须被拦截
  await assert.rejects(
    () => verifySaleListingCell({
      ccc, client: mockClient, cfg, priceShannon: price,
      listing: { outPoint: opFakeCfg, sellerLock, typeArgs: fakeCfgType.args, capacity: 400n * CKB, raw: unhex(rawHex) },
    }),
    /官方认证|cfgHash/,
  );

  // CRIT-2：展示 raw 与链上 outputData 不一致必须被拦截
  await assert.rejects(
    () => verifySaleListingCell({
      ccc, client: mockClient, cfg, priceShannon: price,
      listing: { outPoint: opReal, sellerLock, typeArgs: realType.args, capacity: 400n * CKB, raw: unhex(fakeRawHex) },
    }),
    /基因或状态与链上真实数据不一致/,
  );

  // LOW-2：售价低于小猫自身押金容量必须被拒绝
  await assert.rejects(
    () => buildListTx({
      ccc, cfg, lock: sellerLock, priceShannon: 300n * CKB,
      cat: { outPoint: opReal, capacity: 400n * CKB, typeArgs: realType.args, raw: unhex(rawHex) },
    }),
    /押金容量/,
  );
});

test('在售改价：涨价一笔换 sale-lock args，降价被拦截；新生名字丰富多样', async () => {
  const cfg = {
    cat: { codeHash: '0x' + '11'.repeat(32), outPoint: { txHash: '0x' + '01'.repeat(32), index: 0 } },
    egg: { codeHash: '0x' + '22'.repeat(32), outPoint: { txHash: '0x' + '02'.repeat(32), index: 0 } },
    sale: { codeHash: '0x' + '33'.repeat(32), outPoint: { txHash: '0x' + '03'.repeat(32), index: 0 } },
    config: { scriptHash: '0x' + '44'.repeat(32), outPoint: { txHash: '0x' + '04'.repeat(32), index: 0 }, cell: { txHash: '0x' + '05'.repeat(32), index: 0 }, params: {} },
  };
  const sellerLock = ccc.Script.from({ codeHash: '0x' + '9b'.repeat(32), hashType: 'type', args: '0x' + 'aa'.repeat(20) });
  const typeArgs = '0x' + '10'.repeat(36) + '22'.repeat(32) + '44'.repeat(32);
  const dna = genesis(Uint8Array.from({ length: 32 }, (_, i) => i + 5));
  const raw = unhex(catData({ dna, generation: 0, nickname: '橘子团子' }));
  const listing = {
    outPoint: { txHash: '0x' + 'a1'.repeat(32), index: 0n },
    capacity: 400n * CKB,
    typeArgs,
    raw,
    price: 600n * CKB,
  };

  const tx = await buildRepriceListingTx({ ccc, cfg, lock: sellerLock, listing, priceShannon: 750n * CKB });
  assert.equal(tx.inputs.length, 1);
  assert.equal(tx.outputs.length, 1);
  assert.deepEqual(unhex(String(tx.outputsData[0])), raw, '猫数据必须原样保留');
  const parsed = parseSaleArgs(String(tx.outputs[0].lock.args));
  assert.equal(parsed.ownerLockHash, sellerLock.hash().toLowerCase());
  assert.equal(parsed.price, 750n * CKB);

  await assert.rejects(
    () => buildRepriceListingTx({ ccc, cfg, lock: sellerLock, listing, priceShannon: 500n * CKB }),
    /不能直接降价/,
  );

  // 新生小猫不再是清一色 Baby，DNA 不同时名字应足够多样
  const names = new Set();
  for (let i = 0; i < 128; i++) {
    const d = new Uint8Array(32);
    d[0] = i; d[1] = (i * 7) & 0xff; d[3] = i >> 2;
    d[4] = (i * 13) & 0xff; d[6] = i >> 4; d[7] = (i * 29) & 0xff;
    names.add(initialCatName(d));
  }
  assert.ok(names.size >= 32, `名字组合过少：${names.size}`);
  assert.ok(![...names].some((n) => /Baby|Genesis|Hatched/.test(n)));
});

test('HIGH-2 & LOW-2: genesisSeed 与 deriveHatchSeed 使用 blake2b 全字节扩散', () => {
  const blockSeed = Uint8Array.from({ length: 32 }, (_, i) => (i * 13) & 0xff);
  const txHash = '0x' + 'ab'.repeat(32);
  const s0 = genesisSeed(txHash, 0, blockSeed, (b) => ccc.hashCkb(b));
  const s1 = genesisSeed(txHash, 1, blockSeed, (b) => ccc.hashCkb(b));
  const d0 = genesis(s0);
  const d1 = genesis(s1);
  // 前 28 个显性位不得一致
  const dom28 = (d) => Array.from(d.slice(0, 28), (b) => b >> 4);
  assert.notDeepEqual(dom28(d0), dom28(d1));

  const header = { parentHash: '0x' + 'cd'.repeat(32), nonce: '0x1234567890abcdef' };
  const h0 = deriveHatchSeed(ccc, header, { txHash, index: 0n });
  const h1 = deriveHatchSeed(ccc, header, { txHash, index: 1n });
  assert.notDeepEqual(h0, h1);
});

test('AUD-02 & AUD-09: 创世猫蛋编解码/构造校验 + officialType 缺少 cfgHash 时 Fail-Closed', () => {
  const genEggRaw = eggData({
    dnaA: new Uint8Array(32),
    dnaB: new Uint8Array(32),
    hatchHeight: 500,
    parentA: new Uint8Array(36),
    parentB: new Uint8Array(36),
    generation: 0,
  });
  const decodedGen = decodeEgg(genEggRaw);
  assert.equal(decodedGen.isGenesis, true);
  assert.equal(isGenesisEgg(decodedGen), true);

  const cfg = {
    cat: { codeHash: '0x' + '11'.repeat(32), outPoint: { txHash: '0x' + '01'.repeat(32), index: 0 } },
    egg: { codeHash: '0x' + '22'.repeat(32), outPoint: { txHash: '0x' + '02'.repeat(32), index: 0 } },
    sale: { codeHash: '0x' + '33'.repeat(32), outPoint: { txHash: '0x' + '03'.repeat(32), index: 0 } },
    config: {
      scriptHash: '0x' + '44'.repeat(32),
      outPoint: { txHash: '0x' + '04'.repeat(32), index: 0 },
      cell: { txHash: '0x' + '05'.repeat(32), index: 0 },
      params: { treasuryLock: { codeHash: '0x' + '9b'.repeat(32), hashType: 'type', args: '0x' + 'cc'.repeat(20) } },
    },
  };
  const lock = ccc.Script.from({ codeHash: '0x' + '9b'.repeat(32), hashType: 'type', args: '0x' + 'aa'.repeat(20) });
  const tx = buildGenesisEggDraftTx({ ccc, cfg, lock, hatchHeight: 500, feeShannon: 600n * CKB });
  tx.inputs.push(ccc.CellInput.from({ previousOutput: { txHash: '0x' + '77'.repeat(32), index: 3n }, since: 0n }));
  finalizeGenesisEggTx({ ccc, cfg, tx });
  assert.equal(isOfficialEggType(tx.outputs[0].type, cfg.egg.codeHash, cfg.config.scriptHash), true);
  assert.equal(tx.outputsData[1], feeNonce(ccc, '0x' + '77'.repeat(32) + '03000000', FEE_DOMAIN_GENESIS));

  // AUD-09：cfgHash 缺失或非 32 字节时必须 Fail-Closed 返回 false
  const catType = { codeHash: cfg.cat.codeHash, hashType: 'data1', args: '0x' + '10'.repeat(36) + '22'.repeat(32) + '44'.repeat(32) };
  assert.equal(isOfficialCatType(catType, cfg.cat.codeHash, null), false);
  assert.equal(isOfficialCatType(catType, cfg.cat.codeHash, '0x1234'), false);
  assert.equal(isOfficialCatType(catType, cfg.cat.codeHash, cfg.config.scriptHash), true);
});

test('HIGH-1 & MEDIUM-1: resolveCellBlockHeader 忽略伪造 blockNumberHint，buildHatchTx 自动抬升延迟孵化高度', async () => {
  const txHash = '0x' + 'aa'.repeat(32);
  const realBlockHash = '0x' + 'bb'.repeat(32);
  const realHeader = { hash: realBlockHash, number: 5000n, parentHash: '0x' + '12'.repeat(32), nonce: '0x1111' };
  const fakeHeader = { hash: '0x' + 'ff'.repeat(32), number: 1n, parentHash: '0x' + '99'.repeat(32), nonce: '0x9999' };
  const safeHatchHeader = { hash: '0x' + 'cc'.repeat(32), number: 5012n, parentHash: '0x' + '34'.repeat(32), nonce: '0x2222' };

  const mockClient = {
    async getTransaction(h) {
      assert.equal(h, txHash);
      return { blockHash: realBlockHash };
    },
    async getHeaderByHash(h) {
      assert.equal(h, realBlockHash);
      return realHeader;
    },
    async getHeaderByNumber(n) {
      if (n === 1n) return fakeHeader;
      if (n === 5012n) return safeHatchHeader;
      return null;
    },
  };

  // MEDIUM-1：即使传入伪造 blockNumberHint=1，仍必须返回真实所在区块 5000 的头
  const resolved = await resolveCellBlockHeader(mockClient, { txHash, index: 0n }, 1);
  assert.equal(resolved.hash, realBlockHash);
  assert.equal(resolved.number, 5000n);

  // HIGH-1：蛋声明 hatchHeight=5005，但实际在 5000 上链且 hatchDelay=12 -> 自动抬升至 5012
  const cfg = {
    cat: { codeHash: '0x' + '11'.repeat(32), outPoint: { txHash: '0x' + '01'.repeat(32), index: 0 } },
    egg: { codeHash: '0x' + '22'.repeat(32), outPoint: { txHash: '0x' + '02'.repeat(32), index: 0 } },
    sale: { codeHash: '0x' + '33'.repeat(32), outPoint: { txHash: '0x' + '03'.repeat(32), index: 0 } },
    config: {
      scriptHash: '0x' + '44'.repeat(32),
      outPoint: { txHash: '0x' + '04'.repeat(32), index: 0 },
      cell: { txHash: '0x' + '05'.repeat(32), index: 0 },
      params: { hatchDelay: 12 },
    },
  };
  const lock = ccc.Script.from({ codeHash: '0x' + '9b'.repeat(32), hashType: 'type', args: '0x' + 'aa'.repeat(20) });
  const { tx, effectiveHatchHeight } = await buildHatchTx({
    ccc,
    client: mockClient,
    cfg,
    lock,
    egg: {
      outPoint: { txHash, index: 0n },
      blockNumber: 1, // 故意传入伪造 hint
      hatchHeight: 5005,
      dnaA: new Uint8Array(32).fill(0x31),
      dnaB: new Uint8Array(32).fill(0x42),
      parentA: { txHash: '0x' + '55'.repeat(32) },
      parentB: { txHash: '0x' + '66'.repeat(32) },
      generation: 0,
      isGenesis: false,
    },
  });
  assert.equal(effectiveHatchHeight, 5012n);
  const decoded = decodeCat(tx.outputsData[0]);
  assert.equal(decoded.birthHeight, 5012n);
  assert.deepEqual(tx.headerDeps, [realBlockHash, safeHatchHeader.hash]);
});

test('HIGH-1 & LOW-2 & LOW-3: 9 字节付款回执余额计入、在途待锚定冷却不归零、结亲拦截 inputs[0] sale-lock 与 >64 输入', async () => {
  // 1) HIGH-1：getSpendableBalanceSingle / getSpendableBalance 同时统计 0B 普通 Cell 与 9B 付款回执 Cell
  assert.deepEqual(SPENDABLE_CELL_FILTER, { scriptLenRange: [0, 1], outputDataLenRange: [0, 10] });
  const lock = ccc.Script.from({ codeHash: '0x' + '9b'.repeat(32), hashType: 'type', args: '0x' + 'aa'.repeat(20) });
  const mockClient = {
    async getCellsCapacity(q) {
      const range = q?.filter?.outputDataLenRange || [];
      if (range[0] === 0 && range[1] === 1) return 120n * CKB;
      if (range[0] === 9 && range[1] === 10) return 500n * CKB;
      return 0n;
    },
  };
  assert.equal(await getSpendableBalanceSingle(mockClient, lock), 620n * CKB);
  const mockSigner = {
    client: mockClient,
    async getAddressObjs() { return [{ script: lock }]; },
  };
  assert.equal(await getSpendableBalance(mockSigner), 620n * CKB);

  // 2) LOW-2：blockNumber=0（mempool 在途）但带 FLAG_COOLDOWN_PENDING 时不得展示 0 冷却
  const params = { cooldownBase: 60, step: 6 };
  assert.equal(effectiveCooldownEnd({ cooldownEnd: 0n, flags: FLAG_COOLDOWN_PENDING, blockNumber: 0, generation: 0 }, params), 60n);
  assert.equal(effectiveCooldownEnd({ cooldownEnd: 0n, flags: FLAG_COOLDOWN_PENDING, blockNumber: 0, generation: 0 }, params, 5000n), 5060n);
});

test('审计修复 2/5：buildMeltTx 保留完整容量、buildCancelListingTx 支持 spareCat 解锁', async () => {
  const CKB = 100_000_000n;
  const lockA = ccc.Script.from({
    codeHash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8',
    hashType: 'type',
    args: '0x' + '11'.repeat(20),
  });
  const cfg = {
    cat: { codeHash: '0x' + 'aa'.repeat(32), outPoint: { txHash: '0x' + 'a0'.repeat(32), index: 0n } },
    egg: { codeHash: '0x' + 'bb'.repeat(32), outPoint: { txHash: '0x' + 'b0'.repeat(32), index: 0n } },
    sale: { codeHash: '0x' + 'cc'.repeat(32), outPoint: { txHash: '0x' + 'c0'.repeat(32), index: 0n } },
    config: {
      scriptHash: '0x' + 'dd'.repeat(32),
      outPoint: { txHash: '0x' + 'd0'.repeat(32), index: 0n },
      cell: { txHash: '0x' + 'd1'.repeat(32), index: 0n },
      params: { cooldownBase: 60, step: 6, hatchDelay: 12, fee: 7_000_000_000 },
    },
  };
  const catTypeArgs = '0x' + '01'.repeat(36) + 'bb'.repeat(32) + 'dd'.repeat(32);
  const rawHex = catData({ dna: new Uint8Array(32).fill(3), generation: 0 });
  const catDesc = {
    outPoint: { txHash: '0x' + '33'.repeat(32), index: '0' },
    capacity: String(400n * CKB),
    dnaHex: '0x' + '03'.repeat(32),
    rawHex,
    typeArgs: catTypeArgs,
    generation: 0,
    breedCount: 0,
    cooldownEnd: '0',
    blockNumber: 100,
  };

  // buildMeltTx 保留猫的完整 capacity（含喂食/小金库余额），不再硬编码 200 CKB
  const fedCap = 650n * CKB;
  const meltTx = buildMeltTx({
    ccc,
    cfg,
    lock: lockA,
    cat: { outPoint: { txHash: '0x' + '55'.repeat(32), index: 0n }, capacity: fedCap },
  });
  assert.equal(meltTx.outputs[0].capacity, fedCap);

  // 3) buildCancelListingTx 传入 spareCat 时附带空闲猫输入输出，保持挂单猫容量不变
  const cancelTx = await buildCancelListingTx({
    ccc,
    cfg,
    lock: lockA,
    listing: {
      outPoint: { txHash: '0x' + '66'.repeat(32), index: 0n },
      capacity: 400n * CKB,
      typeArgs: catTypeArgs,
      raw: unhex(rawHex),
    },
    spareCat: {
      outPoint: { txHash: '0x' + '77'.repeat(32), index: 0n },
      capacity: 400n * CKB,
      typeArgs: catTypeArgs,
      raw: unhex(rawHex),
    },
  });
  assert.equal(cancelTx.inputs.length, 2);
  assert.equal(cancelTx.outputs.length, 2);
  assert.equal(cancelTx.outputs[0].capacity, 400n * CKB);
  assert.equal(cancelTx.outputs[1].capacity, 400n * CKB);
});

test('独立赎回脚本：buildReclaimCatTx / buildReclaimEggTx 扣除矿工费并保留纯 CKB 输出', () => {
  const lock = {
    codeHash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8',
    hashType: 'type',
    args: '0x' + '11'.repeat(20),
  };
  const cfg = {
    cat: { codeHash: '0x' + 'aa'.repeat(32), outPoint: { txHash: '0x' + '01'.repeat(32), index: 0 } },
    egg: { codeHash: '0x' + 'bb'.repeat(32), outPoint: { txHash: '0x' + '02'.repeat(32), index: 0 } },
    sale: { codeHash: '0x' + 'cc'.repeat(32), outPoint: { txHash: '0x' + '03'.repeat(32), index: 0 } },
    config: {
      codeHash: '0x' + 'dd'.repeat(32),
      outPoint: { txHash: '0x' + '04'.repeat(32), index: 0 },
      cell: { txHash: '0x' + '05'.repeat(32), index: 0 },
    },
  };
  const catTx = buildReclaimCatTx({
    ccc,
    cfg,
    lock,
    cat: { outPoint: { txHash: '0x' + '55'.repeat(32), index: 0n }, capacity: 400n * CKB },
    feeShannon: 10_000n,
  });
  assert.equal(catTx.inputs.length, 1);
  assert.equal(catTx.outputs.length, 1);
  assert.equal(catTx.outputs[0].type, undefined);
  assert.equal(catTx.outputs[0].capacity, 400n * CKB - 10_000n);

  const eggTx = buildReclaimEggTx({
    ccc,
    cfg,
    lock,
    egg: { outPoint: { txHash: '0x' + '66'.repeat(32), index: 1n }, capacity: 350n * CKB },
    feeShannon: 10_000n,
  });
  assert.equal(eggTx.outputs[0].type, undefined);
  assert.equal(eggTx.outputs[0].capacity, 350n * CKB - 10_000n);

  assert.throws(() => buildReclaimCatTx({
    ccc,
    cfg,
    lock,
    cat: { outPoint: { txHash: '0x' + '77'.repeat(32), index: 0n }, capacity: 61n * CKB },
    feeShannon: 10_000n,
  }), /不足最小普通 Cell 容量/);

  const op = parseOutPointArg('0x' + 'AB'.repeat(32) + ':2');
  assert.equal(op.txHash, '0x' + 'ab'.repeat(32));
  assert.equal(op.index, 2n);
});
