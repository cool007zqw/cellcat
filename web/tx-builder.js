// CellCat — 浏览器与 Node 共享的链上交易构造与校验层
//
// 统一维护：
//   - 脚本拼装与 cellDeps
//   - sale-lock args 编解码与买入前链上核验
//   - 繁育（共识 since + FLAG_COOLDOWN_PENDING + 必要 headerDeps）
//   - 孵化（蛋上链块头 + 目标孵化块头 + 种子派生）
//   - 创世 / 熔猫 / 挂单 / 撤单 / 改名 / 喂食 / 送猫
//
// 浏览器传入 ./vendor/ccc.js 的 ccc，Node 传入 @ckb-ccc/shell 的 ccc，避免两端逻辑漂移。

import {
  CAT_CAPACITY,
  CKB,
  EGG_CAPACITY,
  FLAG_COOLDOWN_PENDING,
  catData,
  eggData,
  encodeNickname16,
  hex,
  initialCatName,
  outPointBytes,
  unhex,
} from './catdata.js';
import { derive, genesis, genesisSeed } from './gene.js';
import { decodeCat, isOfficialCatType } from './chain.js';
import { expectedWaitText } from './wait.js';

export { CAT_CAPACITY, CKB, EGG_CAPACITY, FLAG_COOLDOWN_PENDING };

/** 标准 secp256k1_blake160 lock 的占用容量（CKB 共识口径） */
const SECP_LOCK_CAPACITY = 61n * CKB;
/** 按实际 lock script 动态计算最小空 Cell 容量（兼容 JoyID 等更长 args 锁） */
export function lockOccupiedCapacity(lock) {
  if (!lock) return SECP_LOCK_CAPACITY;
  if (typeof lock.occupiedSize === 'number' && lock.occupiedSize > 0) {
    return BigInt(8 + lock.occupiedSize) * CKB;
  }
  const argsHex = String(lock.args || '0x').replace(/^0x/i, '');
  const argsBytes = Math.ceil(argsHex.length / 2);
  return BigInt(8 + 32 + 1 + argsBytes) * CKB;
}
/** 带 N 字节 output_data 的 Cell 的最小合法容量 */
export const minCellCapacity = (dataBytes, lockOrCapacity = SECP_LOCK_CAPACITY) => {
  const lockCap = typeof lockOrCapacity === 'bigint' ? lockOrCapacity : lockOccupiedCapacity(lockOrCapacity);
  return lockCap + BigInt(dataBytes) * CKB;
};
/** 付款 Cell data 固定 9 字节摘要：61 + 9 = 70 CKB，正好等于名义费用 */
export const FEE_NONCE_LEN = 9;
/** 付款摘要域分离标签（与 crates/cat-common 严格一致，防止跨合约复用同一付款输出） */
export const FEE_DOMAIN_GENESIS = 0x01;
export const FEE_DOMAIN_BREED = 0x02;
export const FEE_DOMAIN_SALE = 0x03;

/**
 * 可花费普通资金 Cell 过滤条件（HIGH-1 防线）：
 * 除空数据 Cell（0 字节）外，同时纳入无 type script 的 9 字节付款回执 Cell（sale-lock 成交货款、创世/繁育费），
 * 避免 CCC 默认 outputDataLenRange=[0,1] 将卖家货款与金库手续费收入隐藏并锁死。
 */
export const SPENDABLE_CELL_FILTER = Object.freeze({
  scriptLenRange: [0, 1],
  outputDataLenRange: [0, FEE_NONCE_LEN + 1],
});

/** 统计单个 lock 名下全部可花费 CKB（空数据普通 Cell + 无 type 的 9 字节付款回执 Cell） */
export async function getSpendableBalanceSingle(client, lock) {
  if (typeof client?.getCellsCapacity !== 'function') {
    if (typeof client?.getBalanceSingle === 'function') return client.getBalanceSingle(lock);
    return 0n;
  }
  const [plain, receipts] = await Promise.all([
    client.getCellsCapacity({
      script: lock,
      scriptType: 'lock',
      scriptSearchMode: 'exact',
      filter: { scriptLenRange: [0, 1], outputDataLenRange: [0, 1] },
    }),
    client.getCellsCapacity({
      script: lock,
      scriptType: 'lock',
      scriptSearchMode: 'exact',
      filter: { scriptLenRange: [0, 1], outputDataLenRange: [FEE_NONCE_LEN, FEE_NONCE_LEN + 1] },
    }),
  ]);
  return BigInt(plain || 0n) + BigInt(receipts || 0n);
}

/** 统计签名器名下全部地址的可花费 CKB（含 9 字节集市收款与手续费回执 Cell） */
export async function getSpendableBalance(signer) {
  if (!signer?.client || typeof signer.client.getCellsCapacity !== 'function') {
    return signer.getBalance();
  }
  const addrObjs = typeof signer.getAddressObjs === 'function'
    ? await signer.getAddressObjs()
    : [await signer.getRecommendedAddressObj()];
  let total = 0n;
  for (const obj of addrObjs) {
    if (obj?.script) total += await getSpendableBalanceSingle(signer.client, obj.script);
  }
  return total;
}

/** 付款 Cell 必须同时满足合约的 fee 下限与共识的容量下限（按收款 lock 动态计算） */
const feeCapacity = (amount, dataBytes = FEE_NONCE_LEN, lock = null) => {
  const need = minCellCapacity(dataBytes, lock || SECP_LOCK_CAPACITY);
  return BigInt(amount) > need ? BigInt(amount) : need;
};

/** 事件绑定 nonce = blake2b(domain || event) 前 9 字节，与 cat_common::fee_nonce 一致 */
export function feeNonce(ccc, event, domain) {
  if (typeof domain !== 'number') {
    throw new Error('feeNonce 必须提供域分离标签 (FEE_DOMAIN_*)');
  }
  // ccc.hashCkb 返回带 0x 的 hex 字符串（CKB personalization 的 blake2b-256）
  const payload = ccc.bytesConcat(new Uint8Array([domain & 0xff]), ccc.bytesFrom(event));
  const h = String(ccc.hashCkb(payload)).replace(/^0x/, '');
  return '0x' + h.slice(0, FEE_NONCE_LEN * 2);
}

const defaultRandomHex32 = () => {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return hex(bytes);
};

/** 事件 id = 被消费 cell 的完整 outpoint（36 字节 hex） */
export function outPointEvent(op) {
  return hex(outPointBytes(op));
}

/** 繁育事件 id = 双亲 outpoint 字典序拼接（72 字节 hex） */
export function breedEvent(opA, opB) {
  const a = outPointBytes(opA);
  const b = outPointBytes(opB);
  const [x, y] = compareBytes(a, b) <= 0 ? [a, b] : [b, a];
  const out = new Uint8Array(72);
  out.set(x, 0);
  out.set(y, 36);
  return hex(out);
}

/** 创世猫蛋事件 id = [inputs[0] outpoint 36B][0x00 * 36]（72 字节 hex，与 cat_common::genesis_egg_event_id_matches 一致） */
export function genesisEggEvent(firstOp) {
  const out = new Uint8Array(72);
  out.set(outPointBytes(firstOp), 0);
  return hex(out);
}

/** 判断猫蛋对象是否为创世 Commit-Reveal 猫蛋 */
export function isGenesisEgg(egg) {
  if (!egg) return false;
  if (typeof egg.isGenesis === 'boolean') return egg.isGenesis;
  if (Number(egg.generation || 0) !== 0) return false;
  const zeroArr = (a) => !a || Array.from(a).every((x) => x === 0);
  const zeroTx = (h) => !h || /^0x0{64}$/i.test(String(h));
  return zeroArr(egg.dnaA) && zeroArr(egg.dnaB) && zeroTx(egg.parentA?.txHash) && zeroTx(egg.parentB?.txHash);
}

function compareBytes(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

/** cat-type args = [event 36][egg code hash 32][config hash 32] */
export function catArgs(ccc, cfg, event) {
  return ccc.hexFrom(
    ccc.bytesConcat(
      ccc.bytesFrom(event),
      ccc.bytesFrom(cfg.egg.codeHash),
      ccc.bytesFrom(cfg.config.scriptHash),
    ),
  );
}

/** egg-type args = [双亲 event 72][cat code hash 32][config hash 32] */
export function eggArgs(ccc, cfg, event) {
  return ccc.hexFrom(
    ccc.bytesConcat(
      ccc.bytesFrom(event),
      ccc.bytesFrom(cfg.cat.codeHash),
      ccc.bytesFrom(cfg.config.scriptHash),
    ),
  );
}

export function catScript(ccc, cfg, event) {
  return ccc.Script.from({ codeHash: cfg.cat.codeHash, hashType: 'data1', args: catArgs(ccc, cfg, event) });
}

export function eggScript(ccc, cfg, event) {
  return ccc.Script.from({ codeHash: cfg.egg.codeHash, hashType: 'data1', args: eggArgs(ccc, cfg, event) });
}

export function catTypeOf(ccc, cfg, args) {
  return ccc.Script.from({ codeHash: cfg.cat.codeHash, hashType: 'data1', args });
}

export function cellDeps(cfg) {
  const deps = [
    { outPoint: cfg.cat.outPoint, depType: 'code' },
    { outPoint: cfg.egg.outPoint, depType: 'code' },
  ];
  if (cfg.sale) deps.push({ outPoint: cfg.sale.outPoint, depType: 'code' });
  if (cfg.config) {
    deps.push({ outPoint: cfg.config.outPoint, depType: 'code' });
    deps.push({ outPoint: cfg.config.cell, depType: 'code' });
  }
  return deps;
}

/** 用卖家 lock hash 和价格（shannon）构造 40 字节 sale-lock args */
export function saleArgs(lockHash, price) {
  const b = new Uint8Array(40);
  b.set(unhex(lockHash), 0);
  new DataView(b.buffer).setBigUint64(32, BigInt(price), true);
  return hex(b);
}

/** 解析 40 字节 sale-lock args → { ownerLockHash, price }，不合法返回 null */
export function parseSaleArgs(argsHex) {
  const b = unhex(argsHex || '0x');
  if (b.length !== 40) return null;
  const ownerLockHash = hex(b.slice(0, 32)).toLowerCase();
  const price = new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(32, true);
  return { ownerLockHash, price };
}

/** 与 crates/cat-common Config::cooldown_for 一致的冷却块数 */
export function cooldownBlocksFor(params, generation) {
  if (Number(params?.cooldownBase ?? 0) === 0) return 0n;
  const step = Math.max(1, Number(params?.step ?? 6));
  const shift = Math.min(6, Math.floor(Number(generation || 0) / step));
  return BigInt(params?.cooldownBase ?? 0) * (1n << BigInt(shift));
}

/**
 * 计算小猫的真实有效冷却截止高度（V-06 防线）：
 * 若带有 FLAG_COOLDOWN_PENDING（未按上链块高锚定），链上合约会强制按 blockNumber + cooldownBlocksFor 锚定，
 * UI 必须展示两者较大值，防止卖家挂出 flags=1 且 cooldown_end=0 的“伪零冷却”猫诱导买家。
 */
export function effectiveCooldownEnd(cat, params = {}, currentTip = null) {
  if (!cat) return 0n;
  const raw = cat.raw instanceof Uint8Array
    ? cat.raw
    : (Array.isArray(cat.raw) && cat.raw.length >= 118 ? Uint8Array.from(cat.raw) : null);
  let end = 0n;
  if (cat.cooldownEnd != null) {
    end = BigInt(cat.cooldownEnd);
  } else if (raw) {
    end = new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getBigUint64(43, true);
  }
  const flags = Number(cat.flags ?? (raw ? raw[117] : 0));
  if ((flags & FLAG_COOLDOWN_PENDING) !== 0) {
    const gen = Number(cat.generation ?? (raw ? new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getUint16(33, true) : 0));
    const baseBlock = Number(cat.blockNumber || 0) > 0
      ? BigInt(cat.blockNumber)
      : (currentTip != null && BigInt(currentTip) > 0n ? BigInt(currentTip) : 0n);
    const anchored = baseBlock + cooldownBlocksFor(params, gen);
    if (anchored > end) end = anchored;
  }
  return end;
}

/** 繁殖后更新 CatData：breed_count + 1；有冷却时置位 FLAG_COOLDOWN_PENDING，0 冷却时保持 flags=0 */
export function bumpCatBreedData(cat, nextCooldown, { pending = true } = {}) {
  const raw = Uint8Array.from(cat.raw);
  const view = new DataView(raw.buffer);
  view.setUint16(51, Number(cat.breedCount) + 1, true);
  view.setBigUint64(43, BigInt(nextCooldown), true);
  raw[117] = pending ? ((raw[117] | FLAG_COOLDOWN_PENDING) & 0xff) : (raw[117] & ~FLAG_COOLDOWN_PENDING);
  return raw;
}

/**
 * 非繁育更新（改名/加餐/送猫/上架/撤单/买单）前自动锚定并清除 FLAG_COOLDOWN_PENDING，
 * 防止挂着待锚定标志转手后在新区块重置一整轮冷却。
 */
export async function clearPendingCooldownForUpdate({ client, cfg, cat, rawBytes }) {
  const raw = Uint8Array.from(rawBytes ?? cat.raw);
  if (raw.length < 118 || (raw[117] & FLAG_COOLDOWN_PENDING) === 0 || !client || !cat?.outPoint) {
    return { raw, headerDeps: [] };
  }
  const h = await resolveCellBlockHeader(client, cat.outPoint, cat.blockNumber);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const prevEnd = view.getBigUint64(43, true);
  const gen = view.getUint16(33, true);
  const anchored = BigInt(h.number) + cooldownBlocksFor(cfg?.config?.params || {}, gen);
  const finalEnd = anchored > prevEnd ? anchored : prevEnd;
  view.setBigUint64(43, finalEnd, true);
  raw[117] = raw[117] & ~FLAG_COOLDOWN_PENDING;
  return { raw, headerDeps: [h.hash] };
}

/** 与 crates/cat-common header_seed_at 一致的区块头种子：parent_hash[k] ^ nonce[k % 16] */
export function deriveHeaderSeed(header) {
  const ph = unhex(header.parentHash);
  const nonce = new Uint8Array(16);
  let v = BigInt(header.nonce);
  for (let i = 0; i < 16; i++) {
    nonce[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  const seed = new Uint8Array(32);
  for (let k = 0; k < 32; k++) seed[k] = ph[k] ^ nonce[k % 16];
  return seed;
}

const HATCH_DOMAIN_BYTES = new TextEncoder().encode('cellcat-hatch-v2');
const BREED_DIRECT_DOMAIN_BYTES = new TextEncoder().encode('cellcat-breed-v3');

/**
 * 与 crates/cat-common::hatch_seed_hash 一致的孵化熵种子：
 * blake2b_personalized("ckb-default-hash")("cellcat-hatch-v2" || headerSeed[32] || eggOutPoint[36])
 */
export function deriveHatchSeed(ccc, header, eggOutPoint) {
  const headerSeed = deriveHeaderSeed(header);
  const opBytes = outPointBytes(eggOutPoint);
  const payload = ccc.bytesConcat(HATCH_DOMAIN_BYTES, headerSeed, opBytes);
  return unhex(ccc.hashCkb(payload));
}

/**
 * 与 crates/cat-common::breed_direct_seed_hash 一致的 0-conf 直出繁育熵种子：
 * blake2b_personalized("ckb-default-hash")("cellcat-breed-v3" || headerSeed[32] || loOutPoint[36] || hiOutPoint[36])
 */
export function deriveBreedDirectSeed(ccc, header, opA, opB) {
  const headerSeed = deriveHeaderSeed(header);
  const aBytes = outPointBytes(opA);
  const bBytes = outPointBytes(opB);
  const [lo, hi] = compareBytes(aBytes, bBytes) <= 0 ? [aBytes, bBytes] : [bBytes, aBytes];
  const payload = ccc.bytesConcat(BREED_DIRECT_DOMAIN_BYTES, headerSeed, lo, hi);
  return unhex(ccc.hashCkb(payload));
}

/**
 * 查询指定 Cell 被打包上链时的权威区块头（MEDIUM-1 防线）：
 * 始终以链上 getTransaction(outPoint.txHash) -> blockHash -> getHeaderByHash 为准，
 * 绝不盲信外部传入的 blockNumberHint，防止挂单/结亲伪造 blockNumber 欺骗冷却或导致买单失败。
 */
export async function resolveCellBlockHeader(client, outPoint, blockNumberHint = null) {
  if (typeof client?.getTransaction === 'function') {
    const txRes = await client.getTransaction(outPoint.txHash);
    const blockHash = txRes?.blockHash || txRes?.txStatus?.blockHash;
    if (!blockHash) {
      throw new Error(`无法定位 Cell(${outPoint.txHash}) 所在区块头（可能尚未上链确认）`);
    }
    const h = await client.getHeaderByHash(blockHash);
    if (!h) throw new Error(`找不到区块头 ${blockHash}`);
    return h;
  }
  if (blockNumberHint != null && Number(blockNumberHint) > 0 && typeof client?.getHeaderByNumber === 'function') {
    const h = await client.getHeaderByNumber(BigInt(blockNumberHint));
    if (h) return h;
  }
  throw new Error(`无法定位 Cell(${outPoint?.txHash || 'unknown'}) 所在区块头`);
}

/**
 * 为繁育输入猫计算共识强制的绝对区块号 since，以及（若带 FLAG_COOLDOWN_PENDING）所需的 headerDeps。
 */
export async function resolveBreedSinceAndHeaders({ client, cfg, cats }) {
  const headerDeps = [];
  const seen = new Set();
  const sinces = [];
  const params = cfg?.config?.params || {};

  for (const cat of cats) {
    let required = BigInt(cat.cooldownEnd ?? 0n);
    const flags = Number(cat.flags ?? (cat.raw ? cat.raw[117] : 0));
    if ((flags & FLAG_COOLDOWN_PENDING) !== 0) {
      const h = await resolveCellBlockHeader(client, cat.outPoint, cat.blockNumber);
      if (!seen.has(h.hash)) {
        seen.add(h.hash);
        headerDeps.push(h.hash);
      }
      const anchored = BigInt(h.number) + cooldownBlocksFor(params, cat.generation);
      if (anchored > required) required = anchored;
    }
    sinces.push(required);
  }
  return { sinces, headerDeps };
}

/**
 * 买入前链上核验（CRIT-2 防线）：
 * 确认挂单 Cell 仍存活、lock 为规范 data1 sale-lock、type 为本协议官方 cat-type（含 cfgHash 锚点）、
 * 卖家哈希 / 价格 / 容量 / 134 字节猫数据全部与链上一致，杜绝假 ConfigCell 猫钓鱼成交。
 */
export async function verifySaleListingCell({ ccc, client, cfg, listing, priceShannon }) {
  const live = await client.getCellLive(listing.outPoint, true);
  if (!live || !live.cellOutput) {
    if (typeof client?.getTransaction === 'function') {
      const txRes = await client.getTransaction(listing.outPoint.txHash).catch(() => null);
      const st = txRes?.txStatus?.status;
      if (st === 'pending' || st === 'proposed') {
        throw new Error(`卖家刚上架，等待区块确认中，请 ${expectedWaitText()} 后再试`);
      }
    }
    throw new Error('该挂单在链上已成交或已被撤回');
  }
  const lock = live.cellOutput.lock;
  if (
    cfg?.sale?.codeHash &&
    (String(lock?.codeHash || '').toLowerCase() !== cfg.sale.codeHash.toLowerCase() ||
      String(lock?.hashType || '') !== 'data1')
  ) {
    throw new Error('该小猫当前不处于规范 sale-lock 挂单状态');
  }
  const parsed = parseSaleArgs(lock.args);
  if (!parsed) {
    throw new Error('链上 sale-lock 参数格式非法');
  }
  const expectedSellerHash = ccc.Script.from(listing.sellerLock).hash().toLowerCase();
  if (parsed.ownerLockHash !== expectedSellerHash) {
    throw new Error('挂单卖家收款地址与链上 sale-lock 不一致，已拦截买入');
  }
  if (parsed.price !== BigInt(priceShannon)) {
    throw new Error(`挂单价格与链上 sale-lock 不一致（链上为 ${parsed.price} shannon），已拦截买入`);
  }
  const catCodeHash = cfg?.cat?.codeHash;
  const cfgHash = cfg?.config?.scriptHash || null;
  if (catCodeHash && !isOfficialCatType(live.cellOutput.type, catCodeHash, cfgHash)) {
    throw new Error('链上挂单 Cell 不是本协议官方认证的小猫（cfgHash 或脚本不匹配），已拦截买入');
  }
  if (listing.typeArgs) {
    if (String(live.cellOutput.type?.args || '').toLowerCase() !== String(listing.typeArgs).toLowerCase()) {
      throw new Error('挂单小猫的 typeArgs 与链上不一致，已拦截买入');
    }
  }
  if (listing.capacity != null && BigInt(live.cellOutput.capacity || 0) !== BigInt(listing.capacity)) {
    throw new Error('挂单小猫容量与链上不一致，已拦截买入');
  }
  const liveDataHex = String(live.outputData || '0x').toLowerCase();
  if (!decodeCat(liveDataHex)) {
    throw new Error('链上挂单 Cell 不是合法的 134 字节小猫数据，已拦截买入');
  }
  if (listing.raw && listing.raw.length) {
    const expectedRawHex = hex(listing.raw instanceof Uint8Array ? listing.raw : Uint8Array.from(listing.raw)).toLowerCase();
    if (liveDataHex !== expectedRawHex) {
      throw new Error('挂单展示的小猫基因或状态与链上真实数据不一致，已拦截买入');
    }
  }
  return { live, parsed };
}

/**
 * 构造创世猫蛋 Commit 初始交易（AUD-02 Commit-Reveal）：
 * 先在链上埋下创世蛋并缴纳领养费，等达到未来块高 hatchHeight 后再破壳揭晓 Gen0 DNA。
 */
export function buildGenesisEggDraftTx({
  ccc,
  cfg,
  lock,
  hatchHeight,
  feeShannon = 0n,
}) {
  const fee = BigInt(feeShannon || 0n);
  const placeholder = '0x' + '00'.repeat(72);
  const outputs = [{ lock, capacity: EGG_CAPACITY, type: eggScript(ccc, cfg, placeholder) }];
  const outputsData = [
    eggData({
      dnaA: new Uint8Array(32),
      dnaB: new Uint8Array(32),
      hatchHeight: BigInt(hatchHeight),
      parentA: new Uint8Array(36),
      parentB: new Uint8Array(36),
      generation: 0,
    }),
  ];
  if (fee > 0n) {
    const treasuryLock = cfg?.config?.params?.treasuryLock;
    if (!treasuryLock) throw new Error('找不到金库地址配置，无法收取领养费');
    const tScript = ccc.Script.from(treasuryLock);
    outputs.push({ lock: tScript, capacity: feeCapacity(fee, FEE_NONCE_LEN, tScript) });
    outputsData.push('0x' + '00'.repeat(FEE_NONCE_LEN));
  }
  return ccc.Transaction.from({
    outputs,
    outputsData,
    cellDeps: cellDeps(cfg),
  });
}

/** 补输入后：用第一个 input 的 outpoint 绑定创世蛋 event id 与领养费付款摘要 */
export function finalizeGenesisEggTx({ ccc, cfg, tx }) {
  const first = tx.inputs[0].previousOutput;
  const eggEv = genesisEggEvent(first);
  const feeEv = outPointEvent(first);
  // 必须用 ccc.CellOutput.from 重新实例化：直接对象展开会把 outputs[0] 变成普通对象，
  // 后续 completeFeeSafe -> tx.clone() 会对它调用 .clone()，抛 "e.clone is not a function"。
  tx.outputs[0] = ccc.CellOutput.from({ ...tx.outputs[0], type: eggScript(ccc, cfg, eggEv) });
  if (tx.outputsData.length > 1) {
    tx.outputsData[1] = feeNonce(ccc, feeEv, FEE_DOMAIN_GENESIS);
  }
  return { firstInputTxHash: first.txHash, firstInputIndex: first.index, event: feeEv };
}

/** @deprecated 旧版单步直铸草稿（保留导出兼容对抗测试；新版合约已强制 Commit-Reveal 创世蛋） */
export function buildMintDraftTx({
  ccc,
  cfg,
  lock,
  birth = 0n,
  nickname = 'Genesis',
  feeShannon = 0n,
}) {
  const fee = BigInt(feeShannon || 0n);
  const placeholder = '0x' + '00'.repeat(36);
  const outputs = [{ lock, capacity: CAT_CAPACITY, type: catScript(ccc, cfg, placeholder) }];
  const outputsData = [catData({ dna: new Uint8Array(32), birth, nickname })];
  if (fee > 0n) {
    const treasuryLock = cfg?.config?.params?.treasuryLock;
    if (!treasuryLock) throw new Error('找不到金库地址配置，无法收取领养费');
    const tScript = ccc.Script.from(treasuryLock);
    outputs.push({ lock: tScript, capacity: feeCapacity(fee, FEE_NONCE_LEN, tScript) });
    outputsData.push('0x' + '00'.repeat(FEE_NONCE_LEN));
  }
  return ccc.Transaction.from({
    outputs,
    outputsData,
    cellDeps: cellDeps(cfg),
  });
}

/** 0-conf 单步创世直出：用当前 tipHeader 直接作为 header_deps[0]（不要求输入 UTXO 已上链） */
export async function finalizeDirectMintTx({ ccc, client, cfg, tx, tipHeader = null, nickname = 'Genesis' }) {
  const first = tx.inputs[0].previousOutput;
  const event = outPointEvent(first);
  const header = tipHeader || (await client.getTipHeader());
  if (!tx.headerDeps.includes(header.hash)) {
    tx.headerDeps.push(header.hash);
  }
  const blockSeed = deriveHeaderSeed(header);
  const seed = genesisSeed(first.txHash, first.index, blockSeed, (b) => ccc.hashCkb(b));
  const dna = genesis(seed);
  const birth = BigInt(header.number);
  const rawHex = catData({ dna, birth, nickname });
  tx.outputs[0] = ccc.CellOutput.from({ ...tx.outputs[0], type: catScript(ccc, cfg, event) });
  tx.outputsData[0] = rawHex;
  if (tx.outputsData.length > 1) tx.outputsData[1] = feeNonce(ccc, event, FEE_DOMAIN_GENESIS);
  return {
    dna,
    birthHeight: birth,
    firstInputTxHash: first.txHash,
    firstInputIndex: first.index,
    typeArgs: catArgs(ccc, cfg, event),
    raw: unhex(rawHex),
  };
}
export async function finalizeMintTxDna({ ccc, client, cfg, tx, birth = 0n, nickname = 'Genesis' }) {
  const first = tx.inputs[0].previousOutput;
  const event = outPointEvent(first);
  const header = await resolveCellBlockHeader(client, first);
  if (!tx.headerDeps.includes(header.hash)) {
    tx.headerDeps.push(header.hash);
  }
  const blockSeed = deriveHeaderSeed(header);
  const seed = genesisSeed(first.txHash, first.index, blockSeed, (b) => ccc.hashCkb(b));
  const dna = genesis(seed);
  // 同上：保持 outputs[0] 为 CCC CellOutput 实例，否则 completeFeeSafe 的 tx.clone() 会崩。
  tx.outputs[0] = ccc.CellOutput.from({ ...tx.outputs[0], type: catScript(ccc, cfg, event) });
  tx.outputsData[0] = catData({ dna, birth, nickname });
  if (tx.outputsData.length > 1) tx.outputsData[1] = feeNonce(ccc, event, FEE_DOMAIN_GENESIS);
  return { dna, firstInputTxHash: first.txHash };
}

export function buildMeltTx({ ccc, cfg, lock, cat }) {
  return ccc.Transaction.from({
    inputs: [{ previousOutput: cat.outPoint, since: 0n }],
    outputs: [{ lock, capacity: BigInt(cat.capacity ?? 200n * CKB) }],
    outputsData: ['0x'],
    cellDeps: cellDeps(cfg),
  });
}

/** 回收废蛋：蛋合约允许 (1 input, 0 egg output)，容量原样退回 owner lock（扣矿工费）。 */
export function buildRecycleEggTx({ ccc, cfg, lock, egg }) {
  return ccc.Transaction.from({
    inputs: [{ previousOutput: egg.outPoint, since: 0n }],
    outputs: [{ lock, capacity: BigInt(egg.capacity) }],
    outputsData: ['0x'],
    cellDeps: cellDeps(cfg),
  });
}

export async function buildListTx({ ccc, client = null, cfg, lock, cat, priceShannon }) {
  const minPay = minCellCapacity(FEE_NONCE_LEN, lock);
  const price = BigInt(priceShannon);
  if (price < minPay) {
    const minCkb = Number(minPay / CKB);
    throw new Error(`挂单价格不能低于付款 Cell 的链上最小容量 ${minCkb} CKB`);
  }
  if (cat?.capacity != null && price < BigInt(cat.capacity)) {
    const capCkb = Number(BigInt(cat.capacity) / CKB);
    throw new Error(`挂单价格不能低于小猫自身押金容量 ${capCkb} CKB`);
  }
  const { raw, headerDeps } = await clearPendingCooldownForUpdate({ client, cfg, cat });
  const saleLock = ccc.Script.from({
    codeHash: cfg.sale.codeHash,
    hashType: 'data1',
    args: saleArgs(lock.hash(), priceShannon),
  });
  return ccc.Transaction.from({
    inputs: [{ previousOutput: cat.outPoint, since: 0n }],
    outputs: [{ lock: saleLock, capacity: cat.capacity, type: catTypeOf(ccc, cfg, cat.typeArgs) }],
    outputsData: [hex(raw)],
    cellDeps: cellDeps(cfg),
    headerDeps,
  });
}

/**
 * 在售改价：消费旧的 sale-lock cell，用同一份猫数据/容量/type 生成新价格的 sale-lock cell。
 * sale-lock 的卖家签名靠交易里任一卖家自有 input（由 completeFeeSafe 补齐），无需额外见证。
 * 注意：sale-lock 合约禁止在售直接降价（新价格必须 >= 旧价格），降价请走「接回 → 重新上架」。
 */
export async function buildRepriceListingTx({ ccc, client = null, cfg, lock, listing, priceShannon, spareCat = null }) {
  const minPay = minCellCapacity(FEE_NONCE_LEN, lock);
  const price = BigInt(priceShannon);
  if (price < minPay) {
    throw new Error(`改价不能低于付款 Cell 的链上最小容量 ${Number(minPay / CKB)} CKB`);
  }
  if (price < BigInt(listing.capacity || 0)) {
    throw new Error(`改价不能低于小猫自身押金容量 ${Number(BigInt(listing.capacity || 0) / CKB)} CKB`);
  }
  const oldPrice = BigInt(listing.price || 0);
  if (oldPrice > 0n && price < oldPrice) {
    throw new Error('在售小猫不能直接降价，请先把小猫接回猫舍，再用新价格重新上架');
  }

  const { raw, headerDeps } = await clearPendingCooldownForUpdate({ client, cfg, cat: listing });
  const saleLock = ccc.Script.from({
    codeHash: cfg.sale.codeHash,
    hashType: 'data1',
    args: saleArgs(lock.hash(), price),
  });
  const inputs = [{ previousOutput: listing.outPoint, since: 0n }];
  const outputs = [{ lock: saleLock, capacity: BigInt(listing.capacity), type: catTypeOf(ccc, cfg, listing.typeArgs) }];
  const outputsData = [hex(raw)];
  const allHeaderDeps = [...headerDeps];

  // 零空闲 CKB 时同样可借一只同小屋空闲猫签名并支付极小矿工费
  if (spareCat?.outPoint && spareCat.typeArgs && spareCat.raw) {
    const spareRes = await clearPendingCooldownForUpdate({ client, cfg, cat: spareCat });
    inputs.push({ previousOutput: spareCat.outPoint, since: 0n });
    outputs.push({ lock, capacity: BigInt(spareCat.capacity), type: catTypeOf(ccc, cfg, spareCat.typeArgs) });
    outputsData.push(hex(spareRes.raw));
    for (const h of spareRes.headerDeps) {
      if (!allHeaderDeps.includes(h)) allHeaderDeps.push(h);
    }
  }

  return ccc.Transaction.from({
    inputs,
    outputs,
    outputsData,
    cellDeps: cellDeps(cfg),
    headerDeps: allHeaderDeps,
  });
}

export async function buildCancelListingTx({ ccc, client = null, cfg, lock, listing, spareCat = null }) {
  const { raw, headerDeps } = await clearPendingCooldownForUpdate({ client, cfg, cat: listing });
  const inputs = [{ previousOutput: listing.outPoint, since: 0n }];
  const outputs = [{ lock, capacity: BigInt(listing.capacity), type: catTypeOf(ccc, cfg, listing.typeArgs) }];
  const outputsData = [hex(raw)];
  const allHeaderDeps = [...headerDeps];

  // 零空闲 CKB 撤单兜底：附带一只同小屋空闲猫作为 1 进 1 出输入，既满足 sale-lock 的 owner_signed，
  // 又允许在不缩减挂单猫容量的前提下，从空闲猫扣除极微小矿工费解除死锁。
  if (spareCat?.outPoint && spareCat.typeArgs && spareCat.raw) {
    const spareRes = await clearPendingCooldownForUpdate({ client, cfg, cat: spareCat });
    inputs.push({ previousOutput: spareCat.outPoint, since: 0n });
    outputs.push({ lock, capacity: BigInt(spareCat.capacity), type: catTypeOf(ccc, cfg, spareCat.typeArgs) });
    outputsData.push(hex(spareRes.raw));
    for (const h of spareRes.headerDeps) {
      if (!allHeaderDeps.includes(h)) allHeaderDeps.push(h);
    }
  }

  return ccc.Transaction.from({
    inputs,
    outputs,
    outputsData,
    cellDeps: cellDeps(cfg),
    headerDeps: allHeaderDeps,
  });
}

export async function buildBuyListingTx({
  ccc,
  client,
  cfg,
  lock,
  listing,
  priceShannon,
  verifyOnChain = true,
}) {
  if (verifyOnChain) {
    await verifySaleListingCell({ ccc, client, cfg, listing, priceShannon });
  }
  const { raw, headerDeps } = await clearPendingCooldownForUpdate({ client, cfg, cat: listing });
  const sellerScript = ccc.Script.from(listing.sellerLock);
  return ccc.Transaction.from({
    inputs: [{ previousOutput: listing.outPoint, since: 0n }],
    outputs: [
      { lock, capacity: BigInt(listing.capacity), type: catTypeOf(ccc, cfg, listing.typeArgs) },
      // 付款 Cell 带 9 字节带域分离的 outpoint 摘要；按卖家 lock 动态保证最小容量
      { lock: sellerScript, capacity: feeCapacity(priceShannon, FEE_NONCE_LEN, sellerScript) },
    ],
    // v2.1 sale-lock：付款 Cell 的 data 必须绑定这笔挂单的域分离 outpoint 摘要，且不能带 type script
    outputsData: [hex(raw), feeNonce(ccc, outPointEvent(listing.outPoint), FEE_DOMAIN_SALE)],
    cellDeps: cellDeps(cfg),
    headerDeps,
  });
}

/**
 * 生蛋交易从构造到上链会晚若干个块（本机 bot 实测 3~5 块；应用固定用 20x 费率
 * 避免低费率时 4~15 块的滞留，见 web/actions.js），而合约要求
 * egg.hatch_height >= 蛋 Cell 的真实上链块高 + hatch_delay（见 cat-type::check_hatch）。
 * 蛋上链块高在构造交易时无法预知，所以必须留出足够的打包缓冲，
 * 否则会产出一枚永远无法孵化的"坏蛋"。
 */
/** 0-conf 直出繁育：1 笔交易更新双亲 breed_count 并直接产出一只新生小猫 */
export async function buildDirectBreedTx({ ccc, client, cfg, lock, a, b, skipFee = false }) {
  const tipHeader = await client.getTipHeader();
  const tip = BigInt(tipHeader.number);
  const p = cfg.config.params;
  const useCooldown = Number(p.cooldownBase || 0) > 0;

  let sinces = [0n, 0n];
  const headerDeps = [tipHeader.hash];
  if (useCooldown) {
    const res = await resolveBreedSinceAndHeaders({ client, cfg, cats: [a, b] });
    sinces = res.sinces;
    for (const h of res.headerDeps) {
      if (!headerDeps.includes(h)) headerDeps.push(h);
    }
  }

  const aBytes = outPointBytes(a.outPoint);
  const bBytes = outPointBytes(b.outPoint);
  const aIsLo = compareBytes(aBytes, bBytes) <= 0;
  const loCat = aIsLo ? a : b;
  const hiCat = aIsLo ? b : a;

  const seed = deriveBreedDirectSeed(ccc, tipHeader, a.outPoint, b.outPoint);
  const childDna = derive(loCat.dna, hiCat.dna, seed);
  const childGen = Math.max(Number(a.generation), Number(b.generation)) + 1;
  const childEvent = outPointEvent(loCat.outPoint);
  const childTypeArgs = catArgs(ccc, cfg, childEvent);
  const childRawHex = catData({
    dna: childDna,
    generation: childGen,
    birth: tip,
    parentA: unhex(loCat.outPoint.txHash),
    parentB: unhex(hiCat.outPoint.txHash),
    nickname: initialCatName(childDna),
  });

  const cooldownA = useCooldown ? tip + cooldownBlocksFor(p, a.generation) : 0n;
  const cooldownB = useCooldown ? tip + cooldownBlocksFor(p, b.generation) : 0n;
  const rawA = bumpCatBreedData(a, cooldownA, { pending: useCooldown });
  const rawB = bumpCatBreedData(b, cooldownB, { pending: useCooldown });

  const eggEvent = breedEvent(a.outPoint, b.outPoint);
  // skipFee 仅供对抗探针验证「链上是否硬拦截无费用繁育」，正常路径永远付费
  const payFee = !skipFee && Number(p.fee) > 0;
  const tx = ccc.Transaction.from({
    inputs: [
      { previousOutput: a.outPoint, since: sinces[0] },
      { previousOutput: b.outPoint, since: sinces[1] },
    ],
    outputs: [
      { lock, capacity: BigInt(a.capacity), type: catTypeOf(ccc, cfg, a.typeArgs) },
      { lock, capacity: BigInt(b.capacity), type: catTypeOf(ccc, cfg, b.typeArgs) },
      { lock, capacity: CAT_CAPACITY, type: catTypeOf(ccc, cfg, childTypeArgs) },
      ...(payFee
        ? (() => {
            const tScript = ccc.Script.from(p.treasuryLock);
            return [{ lock: tScript, capacity: feeCapacity(p.fee, FEE_NONCE_LEN, tScript) }];
          })()
        : []),
    ],
    outputsData: [
      hex(rawA),
      hex(rawB),
      childRawHex,
      ...(payFee ? [feeNonce(ccc, eggEvent, FEE_DOMAIN_BREED)] : []),
    ],
    cellDeps: cellDeps(cfg),
    headerDeps,
  });

  return {
    tx,
    childDna,
    childGen,
    birthHeight: tip,
    childTypeArgs,
    childRaw: unhex(childRawHex),
    rawA,
    rawB,
    cooldownA,
    cooldownB,
    pendingCooldown: useCooldown,
    // 供审计探针核对：这笔交易是否真的带了金库付款输出
    feePaid: payFee,
  };
}

export const PACKING_BUFFER_BLOCKS = 0;

/** 规划孵化高度：tip + hatch_delay + 打包缓冲（override 仅用于对抗测试） */
export function planHatchHeight(tip, params, delayBlocks = 12, override = null) {
  const base = Number(tip);
  if (override !== null && override !== undefined) return base + Number(override);
  const hatchDelay = Number(params?.hatchDelay ?? 0);
  const minDelay = Math.max(hatchDelay + PACKING_BUFFER_BLOCKS, Number(delayBlocks));
  return base + minDelay;
}

export async function buildBreedTx({
  ccc,
  client,
  cfg,
  lock,
  lockA = lock,
  lockB = lock,
  eggLock = lockA,
  a,
  b,
  delayBlocks = 12,
  skipFee = false,
  overrideHatchDelay = null,
  extraInputs = [],
  extraOutputs = [],
  extraOutputsData = [],
  catBCapacity = null,
  randomHex32 = defaultRandomHex32,
}) {
  const tipHeader = await client.getTipHeader();
  const tip = Number(tipHeader.number);
  const p = cfg.config.params;

  const { sinces, headerDeps } = await resolveBreedSinceAndHeaders({ client, cfg, cats: [a, b] });
  const gen = Math.max(a.generation, b.generation);
  // 与链上合约一致：每只父猫按自身代数计算冷却，避免高代猫拖累低代伴侣（AUD-06）
  const cooldownA = BigInt(tip) + cooldownBlocksFor(p, a.generation);
  const cooldownB = BigInt(tip) + cooldownBlocksFor(p, b.generation);
  const hatchHeight = planHatchHeight(tip, p, delayBlocks, overrideHatchDelay);

  const eggEvent = breedEvent(a.outPoint, b.outPoint);
  const payFee = !skipFee && Number(p.fee) > 0;

  const tx = ccc.Transaction.from({
    inputs: [
      { previousOutput: a.outPoint, since: sinces[0] },
      { previousOutput: b.outPoint, since: sinces[1] },
      ...extraInputs,
    ],
    outputs: [
      { lock: lockA, capacity: a.capacity, type: catTypeOf(ccc, cfg, a.typeArgs) },
      { lock: lockB, capacity: catBCapacity ?? b.capacity, type: catTypeOf(ccc, cfg, b.typeArgs) },
      { lock: eggLock, capacity: EGG_CAPACITY, type: eggScript(ccc, cfg, eggEvent) },
      // 繁育付款 Cell 的 data 是 9 字节域分离 event 摘要；按金库 lock 动态保证最小容量
      ...(payFee
        ? (() => {
            const tScript = ccc.Script.from(p.treasuryLock);
            return [{ lock: tScript, capacity: feeCapacity(p.fee, FEE_NONCE_LEN, tScript) }];
          })()
        : []),
      ...extraOutputs,
    ],
    outputsData: [
      hex(bumpCatBreedData(a, cooldownA)),
      hex(bumpCatBreedData(b, cooldownB)),
      eggData({
        dnaA: a.dna,
        dnaB: b.dna,
        hatchHeight,
        parentA: outPointBytes(a.outPoint),
        parentB: outPointBytes(b.outPoint),
        generation: gen,
      }),
      ...(payFee ? [feeNonce(ccc, eggEvent, FEE_DOMAIN_BREED)] : []),
      ...extraOutputsData,
    ],
    cellDeps: cellDeps(cfg),
  });

  for (const h of headerDeps) tx.headerDeps.push(h);
  return { tx, hatchHeight, generation: gen, sinces };
}

export async function buildHatchTx({
  ccc,
  client,
  cfg,
  lock,
  egg,
  nickname = 'Hatched',
  randomHex32 = defaultRandomHex32,
}) {
  const eggHeader = await resolveCellBlockHeader(client, egg.outPoint, egg.blockNumber);
  const minHeight = BigInt(eggHeader.number) + BigInt(cfg?.config?.params?.hatchDelay ?? 0);
  // HIGH-1 防线：与 cat-type::check_hatch 对齐，延迟上链/结亲的猫蛋自动按安全窗口抬升至 minHeight
  const effectiveHatchHeight = BigInt(egg.hatchHeight) > minHeight ? BigInt(egg.hatchHeight) : minHeight;
  const hatchHeader = await client.getHeaderByNumber(effectiveHatchHeight);
  if (!hatchHeader) throw new Error(`拿不到有效孵化高度 ${effectiveHatchHeight} 的区块头（请等待区块推进）`);

  const genesisMode = isGenesisEgg(egg);
  let dna;
  if (genesisMode) {
    const seed = genesisSeed(egg.outPoint.txHash, egg.outPoint.index, deriveHeaderSeed(hatchHeader), (b) => ccc.hashCkb(b));
    dna = genesis(seed);
  } else {
    const seed = deriveHatchSeed(ccc, hatchHeader, egg.outPoint);
    dna = derive(egg.dnaA, egg.dnaB, seed);
  }
  const event = outPointEvent(egg.outPoint);

  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: egg.outPoint, since: 0n }],
    outputs: [{ lock, capacity: CAT_CAPACITY, type: catScript(ccc, cfg, event) }],
    outputsData: [
      catData({
        dna,
        generation: genesisMode ? 0 : egg.generation + 1,
        birth: effectiveHatchHeight,
        parentA: genesisMode ? new Uint8Array(32) : unhex(egg.parentA.txHash),
        parentB: genesisMode ? new Uint8Array(32) : unhex(egg.parentB.txHash),
        nickname: genesisMode && nickname === 'Hatched' ? 'Genesis' : nickname,
      }),
    ],
    cellDeps: cellDeps(cfg),
  });

  tx.headerDeps.push(eggHeader.hash);
  if (hatchHeader.hash !== eggHeader.hash) {
    tx.headerDeps.push(hatchHeader.hash);
  }
  return { tx, dna, isGenesis: genesisMode, effectiveHatchHeight };
}

export async function buildRenameTx({ ccc, client = null, cfg, lock, cat, nickname }) {
  const base = Uint8Array.from(cat.raw);
  base.fill(0, 118, 134);
  base.set(encodeNickname16(nickname), 118);
  const { raw, headerDeps } = await clearPendingCooldownForUpdate({ client, cfg, cat, rawBytes: base });
  return ccc.Transaction.from({
    inputs: [{ previousOutput: cat.outPoint, since: 0n }],
    outputs: [{ lock, capacity: cat.capacity, type: catTypeOf(ccc, cfg, cat.typeArgs) }],
    outputsData: [hex(raw)],
    cellDeps: cellDeps(cfg),
    headerDeps,
  });
}

export async function buildFeedTx({ ccc, client = null, cfg, lock, cat, addShannon }) {
  const nextCap = BigInt(cat.capacity) + BigInt(addShannon);
  const { raw, headerDeps } = await clearPendingCooldownForUpdate({ client, cfg, cat });
  return ccc.Transaction.from({
    inputs: [{ previousOutput: cat.outPoint, since: 0n }],
    outputs: [{ lock, capacity: nextCap, type: catTypeOf(ccc, cfg, cat.typeArgs) }],
    outputsData: [hex(raw)],
    cellDeps: cellDeps(cfg),
    headerDeps,
  });
}

export async function buildGiftTx({ ccc, client = null, cfg, cat, recipientLock }) {
  const toLock = ccc.Script.from(recipientLock);
  const { raw, headerDeps } = await clearPendingCooldownForUpdate({ client, cfg, cat });
  return ccc.Transaction.from({
    inputs: [{ previousOutput: cat.outPoint, since: 0n }],
    outputs: [{ lock: toLock, capacity: cat.capacity, type: catTypeOf(ccc, cfg, cat.typeArgs) }],
    outputsData: [hex(raw)],
    cellDeps: cellDeps(cfg),
    headerDeps,
  });
}
