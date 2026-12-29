// 集市挂单对账纯逻辑：以链上 sale-lock 扫描结果为权威来源重建挂单板。
// 从 scripts/serve.mjs 抽出，便于 node:test 直接覆盖「幽灵挂单不会滞留」这条回归路径。
//
// 本地 listings.json 只当缓存：扫链看得到的条目以链上的价格/容量/数据覆盖；
// 扫链看不到的条目只有在广播宽限期内（尚未被 Indexer 收录）才保留，其余一律剔除。

/** 本机 devnet 实测一笔挂单从广播到确认约 37~45s，宽限期需覆盖这段在途时间。 */
export const DEFAULT_GRACE_MS = 60_000;

export function listingKey(x) {
  return `${String(x?.outPoint?.txHash || '').toLowerCase()}:${Number(x?.outPoint?.index ?? 0)}`;
}

/**
 * 用链上扫描结果重建挂单列表。
 * @param {object} p
 * @param {Array} p.existing 本地 listings.json 中的条目
 * @param {Array} p.chainListings listMarketListings() 的返回值
 * @param {Map} p.ownerIndex ownerLockHash -> { lock, houseName }，来自已注册玩家表
 * @param {(lock: object) => string} p.hashLock 计算 script hash（小写 hex）的回调
 * @param {number} [p.now] 当前毫秒时间戳，默认 Date.now()
 * @param {number} [p.graceMs] 广播后等待上链确认的宽限期
 * @returns {Array} 重建后的挂单数组
 */
export function reconcileChainListings({
  existing = [],
  chainListings = [],
  ownerIndex = new Map(),
  hashLock,
  now = Date.now(),
  graceMs = DEFAULT_GRACE_MS,
}) {
  if (typeof hashLock !== 'function') throw new TypeError('hashLock 必须是函数');

  const byKey = new Map(existing.map((it) => [listingKey(it), it]));
  const merged = [];
  const seen = new Set();

  for (const onChain of chainListings) {
    const k = listingKey(onChain);
    seen.add(k);
    const prev = byKey.get(k);
    const ownerInfo = ownerIndex.get(onChain.ownerLockHash);
    const sellerLock = prev?.sellerLock || ownerInfo?.lock || null;
    // 无法还原卖家完整 lock 时暂不暴露给买方，避免构造买入交易失败
    if (!sellerLock) continue;
    // 本地 sellerLock 与链上 ownerLockHash 不符时以链上为准，拒绝对不上的条目
    if (hashLock(sellerLock) !== String(onChain.ownerLockHash || '').toLowerCase()) continue;

    merged.push({
      ...(prev || {}),
      outPoint: { txHash: onChain.outPoint.txHash, index: Number(onChain.outPoint.index) },
      price: onChain.price.toString(),
      capacity: onChain.capacity.toString(),
      typeArgs: onChain.typeArgs,
      // 前端 loadBoard / doBuy 都要求 raw 是字节数组；listMarketListings 返回的
      // rawHex 只是 hex 字符串，直接写进去会让挂单被当成无效条目过滤掉。
      raw: Array.from(onChain.raw),
      dna: Array.from(onChain.dna),
      generation: onChain.generation,
      breedCount: onChain.breedCount,
      cooldownEnd: String(onChain.cooldownEnd ?? 0n),
      flags: Number(onChain.flags ?? 0),
      nickname: onChain.nickname,
      sellerLock,
      ownerLockHash: onChain.ownerLockHash,
      sellerName: prev?.sellerName || ownerInfo?.houseName || '',
      blockNumber: onChain.blockNumber,
      _addedAt: prev?._addedAt || now,
    });
  }

  // 保留仍在宽限期内、刚广播但 Indexer 尚未收录的挂单。
  // P4：放在最前面（它们是最新的），否则链上挂单达到落盘上限时会被 slice 截掉，刚上架的猫在确认前从集市消失。
  const pending = [];
  for (const prev of existing) {
    const k = listingKey(prev);
    if (seen.has(k)) continue;
    const age = now - Number(prev._addedAt || 0);
    if (prev._addedAt && age < graceMs) pending.push(prev);
  }

  return [...pending, ...merged];
}
