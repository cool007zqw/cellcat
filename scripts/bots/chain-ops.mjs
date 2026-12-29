// 真环境 Bot 链上操作层（纯 Node，基于 @ckb-ccc/shell，复用 web/tx-builder.js 共享交易构造）

import { ccc } from '@ckb-ccc/shell';
import { randomBytes } from 'node:crypto';
import { CAT_CAPACITY, CKB, EGG_CAPACITY, unhex } from '../../web/catdata.js';
import {
  listCatsAndEggs as rawListCatsAndEggs,
  rpc as rawRpc,
  tipNumber as rawTipNumber,
} from '../../web/chain.js';
import {
  buildBuyListingTx,
  buildCancelListingTx,
  buildDirectBreedTx,
  buildFeedTx,
  buildGiftTx,
  buildHatchTx,
  buildListTx,
  buildMeltTx,
  buildMintDraftTx,
  buildRecycleEggTx,
  buildRepriceListingTx,
  buildRenameTx,
  catScript as buildCatScript,
  catTypeOf as buildCatTypeOf,
  cellDeps,
  eggScript as buildEggScript,
  finalizeDirectMintTx,
  getSpendableBalanceSingle,
  saleArgs,
  SPENDABLE_CELL_FILTER,
} from '../../web/tx-builder.js';

export { CAT_CAPACITY, CKB, EGG_CAPACITY, cellDeps, saleArgs };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isRateLimited = (err) => /429|rate limit|too frequent|操作太频繁/i.test(String(err?.message || err || ''));

/** 429 退避重试：40 个 Bot 共享同一来源 IP，偶发撞上服务端 /rpc 限流时不应直接记失败 */
export async function withRateLimitRetry(fn, attempts = 4) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (!isRateLimited(err) || i === attempts - 1) throw err;
      await sleep(800 * (i + 1));
    }
  }
  throw last;
}

export const rpc = (...args) => withRateLimitRetry(() => rawRpc(...args));
export const tipNumber = (...args) => withRateLimitRetry(() => rawTipNumber(...args));
export const listCatsAndEggs = (...args) => withRateLimitRetry(() => rawListCatsAndEggs(...args));

export const DIAMOND = 10n * CKB; // 1 💎 = 10 CKB
export const toDiamonds = (shannon) => Number(BigInt(shannon || 0n)) / Number(DIAMOND);
export const fromDiamonds = (d) => BigInt(Math.round(Number(d) * 10)) * CKB;

export const rand32 = () => '0x' + randomBytes(32).toString('hex');

export const catScript = (cfg, typeId) => buildCatScript(ccc, cfg, typeId);
export const eggScript = (cfg, typeId) => buildEggScript(ccc, cfg, typeId);
export const catTypeOf = (cfg, args) => buildCatTypeOf(ccc, cfg, args);

/** 创建连接 serve.mjs /rpc 的 CCC 客户端（复用 devnet 系统脚本） */
export async function createBotClient(rpcUrl, cfg) {
  const probe = ccc.ClientPublicTestnet.open({ urls: [rpcUrl] });
  const defaults = { ...probe.value.scripts };
  await probe.dispose();

  const sys = cfg.systemScripts || {};
  const scripts = { ...defaults };
  if (sys.secp256k1) scripts[ccc.KnownScript.Secp256k1Blake160] = sys.secp256k1;
  if (sys.multisig) scripts[ccc.KnownScript.Secp256k1Multisig] = sys.multisig;
  if (sys.dao) scripts[ccc.KnownScript.NervosDao] = sys.dao;

  const owner = ccc.ClientPublicTestnet.open({ urls: [rpcUrl], scripts });
  return { client: owner.value, dispose: () => owner.dispose() };
}

export async function createBotSigner(client, privateKey) {
  const signer = new ccc.SignerCkbPrivateKey(client, privateKey);
  await signer.connect();
  const addrObj = await signer.getRecommendedAddressObj();
  return {
    signer,
    address: addrObj.toString(),
    lock: addrObj.script,
    lockPlain: {
      codeHash: addrObj.script.codeHash,
      hashType: addrObj.script.hashType,
      args: addrObj.script.args,
    },
  };
}

export async function getBalance(client, lock) {
  return withRateLimitRetry(() => getSpendableBalanceSingle(client, ccc.Script.from(lock)));
}

export async function getLiveCell(rpcUrl, outPoint) {
  const idxHex = '0x' + BigInt(outPoint.index ?? 0).toString(16);
  const res = await rpc(rpcUrl, 'get_live_cell', [
    { tx_hash: outPoint.txHash, index: idxHex },
    true,
  ]);
  return res;
}

export async function getTransaction(rpcUrl, txHash) {
  return rpc(rpcUrl, 'get_transaction', [txHash]);
}

export const isStaleUtxoError = (err) =>
  /TransactionFailedToResolve|Unknown\(OutPoint|Dead\(|CellNotFound/i.test(String(err?.message || err || ''));

export async function clearClientCache(client) {
  try {
    await client?.cache?.clear?.();
  } catch {
    // ignore
  }
}

async function withCacheRetry(client, fn) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (isRateLimited(err)) {
        if (attempt >= 4) throw err;
        await sleep(800 * (attempt + 1));
        continue;
      }
      // 挂单/改价消费的 Cell 刚广播还未确认时，节点会拒绝「含未确认输入的替换交易」
      if (/unconfirmed inputs/i.test(String(err?.message || err || ''))) {
        if (attempt >= 5) throw err;
        await sleep(2500 * (attempt + 1));
        continue;
      }
      if (!isStaleUtxoError(err)) throw err;
      await clearClientCache(client);
      return await fn();
    }
  }
}

const sendAndWait = async (client, signer, tx, { completeInputs = false, timeoutMs = 90_000 } = {}) => {
  let feeRate = 20000n;
  for (let rbfAttempt = 0; ; rbfAttempt++) {
    try {
      return await withCacheRetry(client, async () => {
        const draft = tx.clone();
        if (completeInputs) await draft.completeInputsByCapacity(signer, 0n, SPENDABLE_CELL_FILTER);
        await draft.completeFeeBy(signer, feeRate, SPENDABLE_CELL_FILTER);
        const hash = await signer.sendTransaction(draft);
        await client.waitTransaction(hash, 0, timeoutMs, 1000);
        return hash;
      });
    } catch (err) {
      // 同钱包有在途交易时节点会要求更高费率；按节点给出的最低费用重签广播
      const m = String(err?.message || err || '').match(/RBF rejected:.*?current fee is (\d+), expect it to >= (\d+)/);
      if (!m || rbfAttempt >= 4) throw err;
      const [current, least] = [BigInt(m[1]), BigInt(m[2])];
      feeRate = (feeRate * least) / current + 2000n;
    }
  }
};

/** 领养 Gen0（单步直出） */
export async function mintCat({ client, signer, cfg, nickname = 'BotCat', feeShannon = 0n }) {
  return withCacheRetry(client, async () => {
    const { script: lock } = await signer.getRecommendedAddressObj();
    const tipHeader = await client.getTipHeader();
    const tx = buildMintDraftTx({ ccc, cfg, lock, birth: BigInt(tipHeader.number), nickname, feeShannon });

    await tx.completeInputsByCapacity(signer, 0n, SPENDABLE_CELL_FILTER);
    const minted = await finalizeDirectMintTx({ ccc, client, cfg, tx, tipHeader, nickname });
    await tx.completeFeeBy(signer, 20000n, SPENDABLE_CELL_FILTER);
    if (tx.inputs[0].previousOutput.txHash !== minted.firstInputTxHash) {
      throw new Error('第一个 input 被换了，创世事件 ID 会失效');
    }

    const txHash = await signer.sendTransaction(tx);
    await client.waitTransaction(txHash, 0, 90_000, 1000);
    return { txHash, dna: minted.dna, commitTxHash: txHash, hatchHeight: Number(minted.birthHeight) };
  });
}

/** 熔猫：1 进 0 出 */
export async function meltCat({ client, signer, cfg, cat }) {
  const { script: lock } = await signer.getRecommendedAddressObj();
  const tx = buildMeltTx({ ccc, cfg, lock, cat });
  const txHash = await sendAndWait(client, signer, tx);
  return { txHash };
}

/** 签名挂单（不广播，先拿 txHash 发 /listings，与前端一致） */
export async function signListCat({ signer, cfg, cat, priceShannon }) {
  const { script: lock } = await signer.getRecommendedAddressObj();
  const tx = await buildListTx({ ccc, client: signer.client, cfg, lock, cat, priceShannon });

  await tx.completeFeeBy(signer, 20000n, SPENDABLE_CELL_FILTER);
  const signed = await signer.signTransaction(tx);
  return { tx: signed, txHash: signed.hash(), outPoint: { txHash: signed.hash(), index: 0n } };
}

export async function sendSignedTx({ client, tx, wait = true }) {
  const hash = await client.sendTransaction(tx);
  if (wait) await client.waitTransaction(hash, 1, 90_000);
  return hash;
}

/** 安全上架：节点接收入池后再回调 onBroadcast，遇陈旧 UTXO 缓存自动清缓存重签重试 */
export async function listCatBroadcast({ client, signer, cfg, cat, priceShannon, onBroadcast }) {
  const signedInfo = await withCacheRetry(client, async () => {
    const info = await signListCat({ signer, cfg, cat, priceShannon });
    await client.sendTransaction(info.tx);
    return info;
  });
  await onBroadcast?.(signedInfo);
  await client.waitTransaction(signedInfo.txHash, 1, 90_000);
  return signedInfo;
}

/** 在售改价（只允许涨价）：消费旧 sale-lock Cell，猫数据/容量不变，广播后回调更新 /listings */
export async function repriceCatBroadcast({ client, signer, cfg, listing, priceShannon, spareCat = null, onBroadcast }) {
  const arg = {
    ...listing,
    outPoint: { txHash: listing.outPoint.txHash, index: BigInt(listing.outPoint.index) },
  };
  const submitWith = async (useSpare = null) => {
    const { script: lock } = await signer.getRecommendedAddressObj();
    const tx = await buildRepriceListingTx({
      ccc,
      client,
      cfg,
      lock,
      listing: arg,
      priceShannon,
      spareCat: useSpare,
    });
    await tx.completeFeeBy(signer, 20000n, SPENDABLE_CELL_FILTER);
    const signed = await signer.signTransaction(tx);
    const info = {
      tx: signed,
      txHash: signed.hash(),
      outPoint: { txHash: signed.hash(), index: 0n },
      capacity: String(signed.outputs?.[0]?.capacity ?? arg.capacity),
      raw: Array.from(unhex(String(signed.outputsData?.[0] || '0x'))),
      priceShannon,
    };
    await client.sendTransaction(info.tx);
    return info;
  };
  const signedInfo = await withCacheRetry(client, async () => {
    try {
      return await submitWith(null);
    } catch (err) {
      if (
        spareCat &&
        BigInt(spareCat.capacity || 0) >= 351n * CKB &&
        /Insufficient CKB|Insufficient capacity/i.test(String(err?.message || err || ''))
      ) {
        return await submitWith(spareCat);
      }
      throw err;
    }
  });
  await onBroadcast?.(signedInfo);
  // 0-conf 模式：节点接收即算成功（与前端 OPTIMISTIC_MODE 一致）
  await client.waitTransaction(signedInfo.txHash, 0, 120_000, 1000);
  return signedInfo;
}

/** 撤单；钱包没有空闲 CKB 时可借同小屋一只猫作为 spareCat 签名兜底 */
export async function cancelListing({ client, signer, cfg, listing, spareCat = null }) {
  const { script: lock } = await signer.getRecommendedAddressObj();
  const arg = {
    ...listing,
    outPoint: { txHash: listing.outPoint.txHash, index: BigInt(listing.outPoint.index) },
  };
  try {
    const tx = await buildCancelListingTx({ ccc, client, cfg, lock, listing: arg });
    return { txHash: await sendAndWait(client, signer, tx) };
  } catch (err) {
    if (!spareCat || !/Insufficient CKB|Insufficient capacity/i.test(String(err?.message || err || ''))) throw err;
    const tx = await buildCancelListingTx({ ccc, client, cfg, lock, listing: arg, spareCat });
    return { txHash: await sendAndWait(client, signer, tx) };
  }
}

/** 原子购买集市挂单（默认买入前校验链上 sale-lock args；对抗探针可显式传 verifyOnChain: false） */
export async function buyListing({
  client,
  signer,
  cfg,
  listing,
  priceShannon,
  wait = true,
  verifyOnChain = true,
}) {
  const txHash = await withCacheRetry(client, async () => {
    const { script: lock } = await signer.getRecommendedAddressObj();
    const tx = await buildBuyListingTx({
      ccc,
      client,
      cfg,
      lock,
      listing,
      priceShannon,
      verifyOnChain,
    });
    await tx.completeInputsByCapacity(signer, 0n, SPENDABLE_CELL_FILTER);
    await tx.completeFeeBy(signer, 20000n, SPENDABLE_CELL_FILTER);
    const h = await signer.sendTransaction(tx);
    if (wait) await client.waitTransaction(h, 1, 90_000);
    return h;
  });
  return { txHash };
}

/** 自家繁育（单步直出）。skipFee 仅供对抗探针验证链上是否强制收繁殖费 */
export async function breed({ client, signer, cfg, a, b, skipFee = false }) {
  const { script: lock } = await signer.getRecommendedAddressObj();
  const { tx, childGen, birthHeight, feePaid } = await buildDirectBreedTx({
    ccc,
    client,
    cfg,
    lock,
    a,
    b,
    skipFee,
  });
  const txHash = await sendAndWait(client, signer, tx, { completeInputs: true });
  return { txHash, hatchHeight: Number(birthHeight), generation: childGen, feePaid };
}

/** 孵化 */
export async function hatch({ client, signer, cfg, egg, nickname = 'Hatched' }) {
  const { script: lock } = await signer.getRecommendedAddressObj();
  // 服务端 RPC 代理对创世 Reveal 做 V-04 校验：资金 Cell 必须已确认。
  // 刚跨过孵化块高时节点索引可能还差一拍，重建交易重试即可。
  for (let attempt = 0; ; attempt++) {
    const { tx, dna } = await buildHatchTx({
      ccc,
      client,
      cfg,
      lock,
      egg,
      nickname,
      randomHex32: rand32,
    });
    try {
      const txHash = await sendAndWait(client, signer, tx);
      return { txHash, dna };
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (attempt >= 3 || !/尚未上链确认|尚未确认|pending|not committed/i.test(msg)) throw err;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

/** 回收坏蛋（孵化高度早于安全窗口的废蛋），押金退回钱包；与 web/actions.js::recycleEgg 一致 */
export async function recycleEgg({ client, signer, cfg, egg }) {
  const { script: lock } = await signer.getRecommendedAddressObj();
  const tx = buildRecycleEggTx({
    ccc,
    cfg,
    lock,
    egg: { ...egg, outPoint: { txHash: egg.outPoint.txHash, index: BigInt(egg.outPoint.index) } },
  });
  const txHash = await sendAndWait(client, signer, tx);
  return { txHash };
}

/** 改名 */
export async function renameCat({ client, signer, cfg, cat, nickname }) {
  const { script: lock } = await signer.getRecommendedAddressObj();
  const tx = await buildRenameTx({ ccc, client, cfg, lock, cat, nickname });
  const txHash = await sendAndWait(client, signer, tx);
  return { txHash };
}

/** 喂食加容 */
export async function feedCat({ client, signer, cfg, cat, addShannon }) {
  const { script: lock } = await signer.getRecommendedAddressObj();
  const nextCap = BigInt(cat.capacity) + BigInt(addShannon);
  const tx = await buildFeedTx({ ccc, client, cfg, lock, cat, addShannon });
  const txHash = await sendAndWait(client, signer, tx, { completeInputs: true });
  return { txHash, nextCap };
}

/** 礼盒送猫 */
export async function giftCat({ client, signer, cfg, cat, recipientLock }) {
  const tx = await buildGiftTx({ ccc, client, cfg, cat, recipientLock });
  const txHash = await sendAndWait(client, signer, tx);
  return { txHash };
}
