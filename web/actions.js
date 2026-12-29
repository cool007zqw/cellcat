// CellCat — 链上操作（熔猫 / 挂单 / 撤单 / 购买 / 繁育 / 孵化）
//
// 全部在浏览器里构造 + 签名，和 scripts/devnet.mjs 的逻辑一一对应。

import { ccc } from './vendor/ccc.js';
import { CKB, initialCatName, unhex } from './catdata.js';
import {
  buildBreedTx,
  buildBuyListingTx,
  buildCancelListingTx,
  buildDirectBreedTx,
  buildFeedTx,
  buildGiftTx,
  buildHatchTx,
  buildListTx,
  buildMeltTx,
  buildMintDraftTx,
  buildRenameTx,
  buildRepriceListingTx,
  buildRecycleEggTx,
  finalizeDirectMintTx,
  minCellCapacity,
  saleArgs,
  SPENDABLE_CELL_FILTER,
} from './tx-builder.js';

export { saleArgs };
export let OPTIMISTIC_MODE = true;
export function setOptimisticMode(v) {
  OPTIMISTIC_MODE = Boolean(v);
}

const signerLockCache = new WeakMap();
const tipHeaderCache = new WeakMap();
const spendableCellsCache = new WeakMap();
const TIP_HEADER_TTL_MS = 6_000;
const SPENDABLE_CELLS_TTL_MS = 20_000;

async function getLockCached(signer) {
  let cached = signerLockCache.get(signer);
  if (!cached) {
    cached = signer.getRecommendedAddressObj().then((res) => res.script).catch((err) => {
      signerLockCache.delete(signer);
      throw err;
    });
    signerLockCache.set(signer, cached);
  }
  return cached;
}

async function getTipHeaderCached(client) {
  const now = Date.now();
  const entry = tipHeaderCache.get(client);
  if (entry?.header && now - entry.at < TIP_HEADER_TTL_MS) return entry.header;
  if (entry?.promise) return entry.promise;
  const promise = client.getTipHeader().then((header) => {
    tipHeaderCache.set(client, { header, at: Date.now() });
    return header;
  }).catch((err) => {
    tipHeaderCache.delete(client);
    throw err;
  });
  tipHeaderCache.set(client, { promise, at: now });
  return promise;
}

async function refreshSpendableCells(signer) {
  if (!signer || typeof signer.findCells !== 'function') return [];
  const existing = spendableCellsCache.get(signer);
  if (existing?.promise) return existing.promise;
  const promise = (async () => {
    const cells = [];
    for await (const cell of signer.findCells(SPENDABLE_CELL_FILTER, true, undefined, 24)) {
      cells.push(cell);
      if (cells.length >= 24) break;
    }
    spendableCellsCache.set(signer, { cells, at: Date.now() });
    return cells;
  })().catch(() => {
    spendableCellsCache.delete(signer);
    return [];
  });
  spendableCellsCache.set(signer, { cells: existing?.cells || [], at: existing?.at || 0, promise });
  return promise;
}

/** 后台预热区块头与可用 UTXO，使点击上链按钮时可 0-RTT 构造交易 */
export function prewarmChainState(client, signer) {
  if (client) void getTipHeaderCached(client).catch(() => {});
  if (signer) {
    void getLockCached(signer).catch(() => {});
    const cur = spendableCellsCache.get(signer);
    if (!cur || Date.now() - (cur.at || 0) >= 8_000) {
      void refreshSpendableCells(signer);
    }
  }
}

async function attachCachedInputs(tx, signer, extraCapacity = 2_000_000n) {
  const entry = spendableCellsCache.get(signer);
  if (!entry?.cells?.length || Date.now() - entry.at > SPENDABLE_CELLS_TTL_MS) return false;
  const expected = tx.getOutputsCapacity() + extraCapacity;
  let inputsCap = await tx.getInputsCapacity(signer.client).catch(() => 0n);
  if (inputsCap >= expected) return true;

  const existingKeys = new Set(
    tx.inputs.map((inp) => `${inp.previousOutput?.txHash}:${BigInt(inp.previousOutput?.index ?? 0)}`),
  );
  const picked = [];
  for (const cell of entry.cells) {
    const key = `${cell.outPoint.txHash}:${BigInt(cell.outPoint.index)}`;
    if (existingKeys.has(key)) continue;
    tx.addInput({
      previousOutput: cell.outPoint,
      cellOutput: cell.cellOutput,
      outputData: cell.outputData,
    });
    picked.push(key);
    inputsCap += BigInt(cell.cellOutput.capacity);
    if (inputsCap >= expected) break;
  }
  if (picked.length) {
    const pickedSet = new Set(picked);
    entry.cells = entry.cells.filter(
      (c) => !pickedSet.has(`${c.outPoint.txHash}:${BigInt(c.outPoint.index)}`),
    );
  }
  return inputsCap >= expected;
}

/**
 * 安全补齐交易输入与矿工费：
 * 1. 优先走标准 completeFeeBy，把多余容量正常找零回钱包；
 * 2. 若仅因找零不足 CKB 普通 Cell 最小容量（61 CKB / 6.1 钻）而失败，
 *    且传入了玩家自有的猫/蛋输出位 changeOutputIndex，则把这笔 < 6.1 钻的零头并入该输出小金库（毕业环游可全额退还）；
 * 3. 若钱包余额连极小链上矿工费（<= 1 CKB，实际约 0.0001 CKB）都凑不齐（如 0 余额破壳或余额恰好等于 60 钻整），
 *    且允许自付矿工费，则从自有猫/蛋输出扣除该微小矿工费（扣后仍保证 >= minOutputCapacity，远高于 sale-lock 344 CKB 下限）。
 */
export async function completeFeeSafe(
  tx,
  signer,
  // 1000 shannon/KB 是协议下限，实测会让交易在内存池里滞留 4~15 个块，
  // 直接导致生蛋交易晚于 hatchHeight 上链（蛋永久无法孵化）。用 20x 下限保证尽快打包。
  { changeOutputIndex = -1, allowSelfFeeOutputIndex = -1, allowSelfFee = true, minOutputCapacity = 350n * CKB, feeRate = 20000n } = {},
) {
  const isChangeShortfall = (err) =>
    Boolean(err?.isForChange) || /for the change cell/i.test(String(err?.message || err || ''));
  const isCapErr = (err) =>
    isChangeShortfall(err) || /Insufficient CKB|Insufficient capacity/i.test(String(err?.message || err || ''));

  const normal = tx.clone();
  try {
    await normal.completeFeeBy(signer, feeRate, SPENDABLE_CELL_FILTER);
    tx.copy(normal);
    return;
  } catch (err) {
    if (!isCapErr(err)) throw err;

    // 情况 A：余额够付交易本身，但剩下来的零头 < 61 CKB 建不了找零 Cell → 零头并入玩家自有输出小金库
    if (changeOutputIndex >= 0 && tx.outputs[changeOutputIndex] && isChangeShortfall(err)) {
      const baseCap = tx.outputs[changeOutputIndex].capacity;
      const merged = tx.clone();
      try {
        await merged.completeFeeChangeToOutput(signer, changeOutputIndex, feeRate, SPENDABLE_CELL_FILTER);
        const nextCap = merged.outputs[changeOutputIndex].capacity;
        if (nextCap >= minOutputCapacity && baseCap - nextCap <= 1n * CKB) {
          tx.copy(merged);
          return;
        }
      } catch (err2) {
        if (!isCapErr(err2)) throw err2;
        err = err2;
      }
    }

    // 情况 B：钱包余量连极微小链上矿工费（<= 1 CKB）也不够（如 0 余额破壳，或余额恰好落在 ~61 CKB 找零死区无法拆出找零）
    const selfIdx = allowSelfFee ? (allowSelfFeeOutputIndex >= 0 ? allowSelfFeeOutputIndex : changeOutputIndex) : -1;
    if (selfIdx >= 0 && tx.outputs[selfIdx]) {
      const tryDirectSelfFee = async (baseTx) => {
        const prepared = await signer.prepareTransaction(baseTx);
        if (prepared.inputs.length > 64) return null;
        const inCap = await prepared.getInputsCapacity(signer.client);
        const outCap = prepared.getOutputsCapacity();
        const fee = prepared.estimateFee(feeRate);
        const deficit = outCap + fee - inCap;
        if (deficit > 0n && deficit <= 1n * CKB) {
          const nextCap = prepared.outputs[selfIdx].capacity - deficit;
          if (nextCap >= minOutputCapacity) {
            prepared.setOutput(selfIdx, { ...prepared.outputs[selfIdx], capacity: nextCap }, prepared.outputsData[selfIdx]);
            const rePrepared = await signer.prepareTransaction(prepared);
            const fee2 = rePrepared.estimateFee(feeRate);
            if (fee2 > fee) {
              const extra = fee2 - fee;
              const nextCap2 = rePrepared.outputs[selfIdx].capacity - extra;
              if (nextCap2 < minOutputCapacity) return null;
              rePrepared.setOutput(selfIdx, { ...rePrepared.outputs[selfIdx], capacity: nextCap2 }, rePrepared.outputsData[selfIdx]);
            }
            return rePrepared;
          }
        }
        return null;
      };

      // 无 changeOutputIndex（如上架/送猫）时先不拉外部 UTXO，直接尝试从 outputs[selfIdx] 自扣 <= 1 CKB 矿工费，
      // 避免钱包恰好剩 1 枚 61 CKB UTXO 时因 completeInputsAll 拉入后既不能找零又无 changeOutputIndex 而失败。
      if (changeOutputIndex < 0) {
        const directRes = await tryDirectSelfFee(tx.clone());
        if (directRes) {
          tx.copy(directRes);
          return;
        }
      }

      const selfTx = tx.clone();
      await selfTx.completeInputsAll(signer, SPENDABLE_CELL_FILTER);
      if (selfTx.inputs.length <= 64) {
        const directAll = await tryDirectSelfFee(selfTx.clone());
        if (directAll) {
          tx.copy(directAll);
          return;
        }

        const prepared = await signer.prepareTransaction(selfTx);
        const inCap = await prepared.getInputsCapacity(signer.client);
        const outCap = prepared.getOutputsCapacity();
        const fee = prepared.estimateFee(feeRate);
        const surplus = inCap - outCap - fee;
        // 仅允许将不足最小普通 Cell 容量（< 61 CKB / lock 最小容量）的零头并入猫/蛋小金库，严禁把整份钱包大额余额扫进单只猫
        const maxMergeable = changeOutputIndex >= 0 && prepared.outputs[changeOutputIndex]
          ? minCellCapacity(0, prepared.outputs[changeOutputIndex].lock)
          : 0n;
        if (surplus >= 0n && surplus < maxMergeable && changeOutputIndex >= 0 && prepared.outputs[changeOutputIndex]) {
          const mergedCap = prepared.outputs[changeOutputIndex].capacity + surplus;
          prepared.setOutput(
            changeOutputIndex,
            { ...prepared.outputs[changeOutputIndex], capacity: mergedCap },
            prepared.outputsData[changeOutputIndex],
          );
          const rePrepared = await signer.prepareTransaction(prepared);
          const fee2 = rePrepared.estimateFee(feeRate);
          if (fee2 > fee) {
            const extra = fee2 - fee;
            const nextCap2 = rePrepared.outputs[changeOutputIndex].capacity - extra;
            if (nextCap2 < minOutputCapacity) throw err;
            rePrepared.setOutput(
              changeOutputIndex,
              { ...rePrepared.outputs[changeOutputIndex], capacity: nextCap2 },
              rePrepared.outputsData[changeOutputIndex],
            );
          }
          tx.copy(rePrepared);
          return;
        }
      }
    }

    throw err;
  }
}

/** 判断是否为陈旧 UTXO 缓存导致的节点解析失败（外部/服务端已花掉某个 Cell） */
export const isStaleUtxoError = (err) =>
  /TransactionFailedToResolve|Unknown\(OutPoint|Dead\(|CellNotFound/i.test(String(err?.message || err || ''));

/** 清空 CCC Client 内存 UTXO 缓存，强制下次从链上拉取最新 Cell */
export async function clearClientCache(client, signer = null) {
  if (signer) spendableCellsCache.delete(signer);
  try {
    await client?.cache?.clear?.();
  } catch {
    // 忽略清缓存异常
  }
}

const send = async (client, signer, tx, onStage, feeOpts = {}) => {
  const attempt = async () => {
    const draft = tx.clone();
    onStage?.('prepare');
    if (feeOpts.completeInputs) {
      await attachCachedInputs(draft, signer, 2_000_000n);
      await draft.completeInputsByCapacity(signer, 0n, SPENDABLE_CELL_FILTER);
    }
    await attachCachedInputs(draft, signer, 2_000_000n);
    await completeFeeSafe(draft, signer, feeOpts);
    const hash = await signer.sendTransaction(draft);
    feeOpts.onSent?.(draft, hash);
    if (feeOpts.waitConfirm ?? !OPTIMISTIC_MODE) {
      onStage?.('confirm');
      await client.waitTransaction(hash, 0, 120_000, 1000);
    }
    return hash;
  };

  for (let retry = 0; ; retry++) {
    try {
      return await attempt();
    } catch (err) {
      if (!isStaleUtxoError(err) || retry >= 2) throw err;
      await clearClientCache(client, signer);
      if (retry > 0) await new Promise((r) => setTimeout(r, 350));
    }
  }
};

/** 熔猫：1 进 0 出，容量回到自己手上 */
export async function meltCat({ client, signer, cfg, cat, onStage }) {
  onStage?.('prepare');
  const lock = await getLockCached(signer);
  const tx = buildMeltTx({ ccc, cfg, lock, cat });
  return send(client, signer, tx, onStage, { changeOutputIndex: 0, minOutputCapacity: 61n * CKB });
}

/** 挂单：把猫的 lock 换成 sale-lock(owner_hash, price)
 *
 * 分成两步：先签名（此时交易哈希就定了），由调用方落盘，再广播。
 * 这样即使后面出错，挂单记录也不会丢。
 */
export async function signListCat({ client, signer, cfg, cat, priceShannon }) {
  const lock = await getLockCached(signer);
  const tx = await buildListTx({ ccc, client: client || signer.client, cfg, lock, cat, priceShannon });

  await completeFeeSafe(tx, signer, { allowSelfFeeOutputIndex: 0 });
  const signed = await signer.signTransaction(tx);
  const outCap = String(signed.outputs?.[0]?.capacity ?? cat.capacity);
  const outRawHex = String(signed.outputsData?.[0] || '0x');
  return {
    tx: signed,
    txHash: signed.hash(),
    outPoint: { txHash: signed.hash(), index: 0n },
    capacity: outCap,
    raw: Array.from(unhex(outRawHex)),
  };
}

/** 广播已经签好的挂单交易 */
export async function sendListCat({ client, tx, onStage }) {
  await client.sendTransaction(tx);
  onStage?.('confirm');
  await client.waitTransaction(tx.hash(), 1, 120_000);
  return tx.hash();
}

/**
 * 安全上架（签名 → 广播入池 → 节点接受后才触发 onBroadcast 写广播板 → 等待出块确认）：
 * - 若遇陈旧 UTXO 缓存自动清缓存重签重试一次；
 * - 彻底杜绝“节点拒收废交易却已在 /listings 留下幽灵挂单”的问题。
 */
export async function listCatBroadcast({ client, signer, cfg, cat, priceShannon, onBroadcast, onStage }) {
  const trySubmit = async () => {
    onStage?.('prepare');
    const signedInfo = await signListCat({ client, signer, cfg, cat, priceShannon });
    await client.sendTransaction(signedInfo.tx);
    return signedInfo;
  };

  let signedInfo;
  try {
    signedInfo = await trySubmit();
  } catch (err) {
    if (!isStaleUtxoError(err)) throw err;
    await clearClientCache(client);
    signedInfo = await trySubmit();
  }

  await onBroadcast?.(signedInfo);
  if (!OPTIMISTIC_MODE) {
    onStage?.('confirm');
    await client.waitTransaction(signedInfo.txHash, 0, 120_000, 1000);
  }
  return signedInfo;
}

/**
 * 在售改价（只允许涨价）：消费旧挂单 cell，原猫数据/容量不变，只换 sale-lock 里的价格。
 * 与上架一样先签名落盘再广播，陈旧 UTXO 自动清缓存重试一次。
 */
export async function repriceCatBroadcast({ client, signer, cfg, listing, priceShannon, spareCat = null, onBroadcast, onStage }) {
  const c = client || signer.client;
  const submit = async (useSpare = null) => {
    onStage?.('prepare');
    const lock = await getLockCached(signer);
    const tx = await buildRepriceListingTx({
      ccc,
      client: c,
      cfg,
      lock,
      listing: {
        ...listing,
        outPoint: {
          txHash: listing.outPoint.txHash,
          index: BigInt(listing.outPoint.index ?? 0),
        },
      },
      priceShannon,
      spareCat: useSpare,
    });
    // 无 spareCat 时绝不传 allowSelfFeeOutputIndex: 0（sale-lock 禁止缩减挂单容量，且不得合并找零以免 capacity > price）
    await completeFeeSafe(
      tx,
      signer,
      useSpare ? { allowSelfFeeOutputIndex: 1, allowSelfFee: true } : { allowSelfFee: false },
    );
    const signed = await signer.signTransaction(tx);
    const signedInfo = {
      tx: signed,
      txHash: signed.hash(),
      outPoint: { txHash: signed.hash(), index: 0n },
      capacity: String(signed.outputs?.[0]?.capacity ?? listing.capacity),
      raw: Array.from(unhex(String(signed.outputsData?.[0] || '0x'))),
      priceShannon,
      usedSpareCat: Boolean(useSpare),
      ...(useSpare
        ? {
            spareCapacity: String(signed.outputs?.[1]?.capacity ?? useSpare.capacity),
            spareRawHex: String(signed.outputsData?.[1] || '0x'),
          }
        : {}),
    };
    await c.sendTransaction(signedInfo.tx);
    return signedInfo;
  };

  const submitWithFallback = async () => {
    try {
      return await submit(null);
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (
        /Insufficient CKB|Insufficient capacity|for the change cell/i.test(msg) &&
        spareCat &&
        BigInt(spareCat.capacity || 0) >= 351n * CKB
      ) {
        return await submit(spareCat);
      }
      if (/not found|Unknown|OutPoint|Dead|unconfirmed/i.test(msg) && typeof c?.getTransaction === 'function') {
        const txRes = await c.getTransaction(listing.outPoint.txHash).catch(() => null);
        const st = txRes?.txStatus?.status;
        if (st === 'pending' || st === 'proposed') {
          throw new Error('刚上架或刚改价正在等待区块确认，请稍等几秒后再试');
        }
      }
      throw err;
    }
  };

  let signedInfo;
  try {
    signedInfo = await submitWithFallback();
  } catch (err) {
    if (!isStaleUtxoError(err)) throw err;
    await clearClientCache(c);
    signedInfo = await submitWithFallback();
  }

  await onBroadcast?.(signedInfo);
  if (!OPTIMISTIC_MODE) {
    onStage?.('confirm');
    await c.waitTransaction(signedInfo.txHash, 0, 120_000, 1000);
  }
  return signedInfo;
}

/** 撤单：卖家自己把猫拿回来（sale-lock 认卖家 lock 的 input，且严禁缩减猫容量；零空闲 CKB 时可自动借同小屋空闲猫签名并付极小矿工费） */
export async function cancelListing({ client, signer, cfg, listing, spareCat = null, onStage, onSent = null }) {
  const c = client || signer.client;
  onStage?.('prepare');
  const { script: lock } = await signer.getRecommendedAddressObj();
  const tx = await buildCancelListingTx({ ccc, client: c, cfg, lock, listing });
  try {
    return await send(c, signer, tx, onStage, { changeOutputIndex: 0, allowSelfFee: false, onSent });
  } catch (err) {
    const msg = String(err?.message || err || '');
    if (/Insufficient CKB|Insufficient capacity/i.test(msg)) {
      if (spareCat && BigInt(spareCat.capacity || 0) >= 351n * CKB) {
        const fallbackTx = await buildCancelListingTx({ ccc, client: c, cfg, lock, listing, spareCat });
        return await send(c, signer, fallbackTx, onStage, { allowSelfFeeOutputIndex: 1, allowSelfFee: true, onSent });
      }
      throw new Error('撤单需要钱包里有至少 1 笔空闲 CKB 用于签名授权与矿工费（可先领低保资金或保留少量余额）');
    }
    if (/not found|Unknown|OutPoint|Dead|unconfirmed/i.test(msg) && typeof c?.getCellLive === 'function') {
      const live = await c.getCellLive(listing.outPoint, false).catch(() => null);
      if (!live) {
        const txRes = await c.getTransaction?.(listing.outPoint.txHash).catch(() => null);
        const st = txRes?.txStatus?.status;
        if (st === 'pending' || st === 'proposed') {
          throw new Error('刚上架或刚改价正在等待区块确认，请稍等几秒后再试');
        }
        if (st === 'committed') {
          const staleErr = new Error('该挂单在链上已成交、已撤回或已改价');
          staleErr.listingGone = true;
          throw staleErr;
        }
      }
    }
    throw err;
  }
}

/** 买：买入前先核验链上 sale-lock args，再付钱给卖家、猫换到买家 lock 下 */
export async function buyListing({ client, signer, cfg, listing, priceShannon, onStage, onSent = null }) {
  onStage?.('prepare');
  const lock = await getLockCached(signer);
  const tx = await buildBuyListingTx({
    ccc,
    client,
    cfg,
    lock,
    listing,
    priceShannon,
    verifyOnChain: true,
  });
  return send(client, signer, tx, onStage, { changeOutputIndex: 0, onSent });
}

/**
 * 繁育：两只猫各 +1 次、置位 FLAG_COOLDOWN_PENDING，按共识 since 满足冷却，产出一枚蛋。
 */
export async function breed({ client, signer, cfg, a, b, delayBlocks = 12, onStage }) {
  onStage?.('prepare');
  const lock = await getLockCached(signer);
  const { tx, hatchHeight, generation } = await buildBreedTx({
    ccc,
    client,
    cfg,
    lock,
    a,
    b,
    delayBlocks,
  });

  // 若余额落在 60~66.1 钻找零死区，将 <6.1 钻零头暂存进蛋的小金库（破壳时若钱包有余量会自动退回，否则保留在新生小猫小金库里）
  const hash = await send(client, signer, tx, onStage, { changeOutputIndex: 2 });

  return {
    txHash: hash,
    outPoint: { txHash: hash, index: 2n },
    hatchHeight,
    dnaA: a.dna,
    dnaB: b.dna,
    parentA: a.outPoint,
    parentB: b.outPoint,
    generation,
  };
}

/** 孵化：携带蛋上链区块头 + 目标孵化高度区块头，种子 = parent_hash ^ nonce */
export async function hatch({ client, signer, cfg, egg, onStage }) {
  onStage?.('prepare');
  const lock = await getLockCached(signer);
  const { tx, dna } = await buildHatchTx({ ccc, client, cfg, lock, egg, nickname: 'Hatched' });
  const hash = await send(client, signer, tx, onStage, { changeOutputIndex: 0, allowSelfFeeOutputIndex: 0 });
  return { txHash: hash, dna };
}

/** 回收孵化高度无效的废蛋：销毁蛋 Cell，押金退回自己的钱包 */
export async function recycleEgg({ client, signer, cfg, egg, onStage }) {
  onStage?.('prepare');
  const lock = await getLockCached(signer);
  const tx = buildRecycleEggTx({
    ccc,
    cfg,
    lock,
    egg: {
      ...egg,
      outPoint: { txHash: egg.outPoint.txHash, index: BigInt(egg.outPoint.index) },
    },
  });
  return send(client, signer, tx, onStage, { changeOutputIndex: 0 });
}

/** 给小猫改名：1 进 1 出，仅更新 bytes 118..134（cat-type 原生支持） */
export async function renameCat({ client, signer, cfg, cat, nickname, onStage }) {
  onStage?.('prepare');
  const lock = await getLockCached(signer);
  const tx = await buildRenameTx({ ccc, client, cfg, lock, cat, nickname });
  return send(client, signer, tx, onStage, { changeOutputIndex: 0 });
}

/** 豪华加餐 / 添置小金库：往 CatCell 追加 capacity（cat-type 原生支持，毕业环游时全额返还） */
export async function feedCat({ client, signer, cfg, cat, addShannon, onStage }) {
  onStage?.('prepare');
  const lock = await getLockCached(signer);
  const tx = await buildFeedTx({ ccc, client, cfg, lock, cat, addShannon });
  return send(client, signer, tx, onStage, { completeInputs: true, changeOutputIndex: 0 });
}

/** 0-conf 1 笔直出创世领养（Gen0）：广播入池即返回完整猫对象 */
export async function mintDirect({ client, signer, cfg, nickname = 'Genesis', feeShannon = 0n, onStage }) {
  const c = client || signer.client;
  const attempt = async () => {
    onStage?.('prepare');
    const [lock, tipHeader] = await Promise.all([getLockCached(signer), getTipHeaderCached(c)]);
    const tx = buildMintDraftTx({ ccc, cfg, lock, birth: BigInt(tipHeader.number), nickname, feeShannon });
    await attachCachedInputs(tx, signer, 2_000_000n);
    await tx.completeInputsByCapacity(signer, 2_000_000n, SPENDABLE_CELL_FILTER);
    const minted = await finalizeDirectMintTx({ ccc, client: c, cfg, tx, tipHeader, nickname });
    await completeFeeSafe(tx, signer, { changeOutputIndex: 0 });
    if (
      tx.inputs[0].previousOutput.txHash !== minted.firstInputTxHash ||
      BigInt(tx.inputs[0].previousOutput.index) !== BigInt(minted.firstInputIndex)
    ) {
      throw new Error('第一个 input 被换了，创世事件 ID 会失效');
    }
    const txHash = await signer.sendTransaction(tx);
    if (!OPTIMISTIC_MODE) {
      onStage?.('confirm');
      await c.waitTransaction(txHash, 0, 120_000, 1000);
    }
    return {
      txHash,
      cat: {
        dna: minted.dna,
        generation: 0,
        birthHeight: minted.birthHeight,
        cooldownEnd: 0n,
        breedCount: 0,
        parentA: new Uint8Array(32),
        parentB: new Uint8Array(32),
        flags: 0,
        nickname,
        raw: minted.raw,
        outPoint: { txHash, index: 0n },
        lock,
        capacity: BigInt(tx.outputs[0].capacity),
        typeArgs: minted.typeArgs,
        blockNumber: Number(minted.birthHeight),
        unconfirmed: true,
      },
    };
  };

  for (let retry = 0; ; retry++) {
    try {
      return await attempt();
    } catch (err) {
      if (!isStaleUtxoError(err) || retry >= 2) throw err;
      await clearClientCache(c, signer);
      if (retry > 0) await new Promise((r) => setTimeout(r, 350));
    }
  }
}

/** 0-conf 1 笔直出繁育：更新双亲并直接产出一只新生小猫 */
export async function breedDirect({ client, signer, cfg, a, b, onStage }) {
  const c = client || signer.client;
  const attempt = async () => {
    onStage?.('prepare');
    const lock = await getLockCached(signer);
    const res = await buildDirectBreedTx({ ccc, client: c, cfg, lock, a, b });
    const tx = res.tx;
    await completeFeeSafe(tx, signer, { changeOutputIndex: 2 });
    const txHash = await signer.sendTransaction(tx);
    if (!OPTIMISTIC_MODE) {
      onStage?.('confirm');
      await c.waitTransaction(txHash, 0, 120_000, 1000);
    }
    const childCat = {
      dna: res.childDna,
      generation: res.childGen,
      birthHeight: res.birthHeight,
      cooldownEnd: 0n,
      breedCount: 0,
      parentA: unhex(a.outPoint.txHash),
      parentB: unhex(b.outPoint.txHash),
      flags: 0,
      nickname: initialCatName(res.childDna),
      raw: res.childRaw,
      outPoint: { txHash, index: 2n },
      lock,
      capacity: BigInt(tx.outputs[2].capacity),
      typeArgs: res.childTypeArgs,
      blockNumber: Number(res.birthHeight),
      unconfirmed: true,
    };
    const updatedParentA = {
      ...a,
      breedCount: Number(a.breedCount) + 1,
      cooldownEnd: res.cooldownA,
      flags: res.pendingCooldown ? ((Number(a.flags || 0) | 1) & 0xff) : 0,
      raw: res.rawA,
      outPoint: { txHash, index: 0n },
      capacity: BigInt(tx.outputs[0].capacity),
      blockNumber: Number(res.birthHeight),
      unconfirmed: true,
    };
    const updatedParentB = {
      ...b,
      breedCount: Number(b.breedCount) + 1,
      cooldownEnd: res.cooldownB,
      flags: res.pendingCooldown ? ((Number(b.flags || 0) | 1) & 0xff) : 0,
      raw: res.rawB,
      outPoint: { txHash, index: 1n },
      capacity: BigInt(tx.outputs[1].capacity),
      blockNumber: Number(res.birthHeight),
      unconfirmed: true,
    };
    return { txHash, childCat, updatedParentA, updatedParentB };
  };

  for (let retry = 0; ; retry++) {
    try {
      return await attempt();
    } catch (err) {
      if (!isStaleUtxoError(err) || retry >= 2) throw err;
      await clearClientCache(c, signer);
      if (retry > 0) await new Promise((r) => setTimeout(r, 350));
    }
  }
}

/** 蝴蝶结礼盒送猫给闺蜜：换 lock 为好友地址，对方零门槛直接收猫 */
export async function giftCat({ client, signer, cfg, cat, recipientLock, onStage }) {
  onStage?.('prepare');
  const tx = await buildGiftTx({ ccc, client, cfg, cat, recipientLock });
  return send(client, signer, tx, onStage, { allowSelfFeeOutputIndex: 0 });
}
