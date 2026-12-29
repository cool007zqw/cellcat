// 混合军团玩家画像与估值/决策引擎
//
// 5 类人格（默认 10 个 Bot）：
//   - cozy      (×2) 佛系养猫党：领猫、撸猫喂鱼、喂食加容、改名、串门、送礼、极少卖绝不熔
//   - breeder   (×2) 育种繁育家：缘分选种、高频自繁 + 邻里借配、孵化、留精卖/熔普
//   - collector (×2) 收藏买家：扫集市买高稀有/偏爱色系、溢价接盘、喂食炫耀
//   - arbitrage (×2) 套利羊毛党：算地板价扫便宜猫熔猫、定时薅低保资金、试探套利闭环
//   - chaos     (×2) 破坏/对抗探针：并发抢单、免费额度绕过探测、非法冷却/无费繁育、边界压测

import { traitsOf, toHex } from '../../web/gene.js';
import {
  COLOR_GROUPS,
  hiddenSecretsOf,
  matchColorGroup,
  randomCuteName,
  recommendPair,
} from '../../web/persona.js';
import { CAT_CAPACITY, CKB, DIAMOND, fromDiamonds, toDiamonds } from './chain-ops.mjs';

export const DEFAULT_BOT_SPECS = [
  { id: 'cozy-1', role: 'cozy', label: '佛系', houseName: '暖橘阿婆小屋', favColor: 'cream' },
  { id: 'cozy-2', role: 'cozy', label: '佛系', houseName: '奶泡少女猫舍', favColor: 'berry' },
  { id: 'breeder-1', role: 'breeder', label: '育种', houseName: '基因学长工坊', favColor: 'all' },
  { id: 'breeder-2', role: 'breeder', label: '育种', houseName: '星尘繁育基地', favColor: 'all' },
  { id: 'collector-1', role: 'collector', label: '收藏', houseName: '樱粉收藏馆', favColor: 'berry' },
  { id: 'collector-2', role: 'collector', label: '收藏', houseName: '稀缺猎人阁楼', favColor: 'all' },
  { id: 'arb-1', role: 'arbitrage', label: '套利', houseName: '地板套利喵', favColor: 'all' },
  { id: 'arb-2', role: 'arbitrage', label: '套利', houseName: '精算小财迷', favColor: 'all' },
  { id: 'chaos-1', role: 'chaos', label: '对抗', houseName: '抢单闪电侠', favColor: 'all' },
  { id: 'chaos-2', role: 'chaos', label: '对抗', houseName: '边界审计员', favColor: 'all' },
];

export function buildBotSpecs(count = 10) {
  if (count <= DEFAULT_BOT_SPECS.length) return DEFAULT_BOT_SPECS.slice(0, count);
  const out = [...DEFAULT_BOT_SPECS];
  // 扩充人数按真实玩家社区结构配比：休闲佛系 40% + 收藏买家 35% + 育种 15% + 套利 10%
  const weightedExtras = [
    'cozy', 'collector', 'cozy', 'collector', 'breeder',
    'cozy', 'collector', 'cozy', 'arbitrage', 'collector',
    'breeder', 'cozy',
  ];
  const labels = { cozy: '佛系', breeder: '育种', collector: '收藏', arbitrage: '套利' };
  const roleCounters = { cozy: 2, breeder: 2, collector: 2, arbitrage: 2 };
  for (let i = out.length; i < count; i++) {
    const role = weightedExtras[(i - DEFAULT_BOT_SPECS.length) % weightedExtras.length];
    roleCounters[role] = (roleCounters[role] || 0) + 1;
    const seq = roleCounters[role];
    const color = COLOR_GROUPS[1 + (i % (COLOR_GROUPS.length - 1))]?.id || 'all';
    out.push({
      id: `${role}-${seq}`,
      role,
      label: labels[role],
      houseName: `${labels[role]}喵${seq}号舍`,
      favColor: color,
    });
  }
  return out;
}

/** 评估一只猫的基础数值（显性稀有度、隐性潜力、熔猫地板价） */
export function evaluateCat(cat) {
  const dna = cat.dna instanceof Uint8Array ? cat.dna : Uint8Array.from(cat.dna || []);
  const traits = traitsOf(dna);
  const secrets = hiddenSecretsOf(dna, 4);
  const floorDiamonds = toDiamonds(BigInt(cat.capacity || CAT_CAPACITY));
  const gen = Number(cat.generation || 0);
  const breedCount = Number(cat.breedCount || 0);

  // 综合稀有分（供育种家/收藏家参考）
  const rarityBonus = Math.max(0, traits.rarity - 180) * 0.7;
  const rareTraitBonus = traits.rareCount * 12;
  const hiddenBonus = secrets.length * 10;
  const genFactor = Math.max(0.55, 1.15 - gen * 0.08);
  const breedLeftFactor = Math.max(0.4, (8 - breedCount) / 8);

  const marketValueDiamonds = Math.max(
    floorDiamonds + 5,
    Math.round((floorDiamonds + 12 + rarityBonus + rareTraitBonus + hiddenBonus) * genFactor * (0.7 + 0.3 * breedLeftFactor)),
  );

  return {
    dnaHex: toHex(dna),
    rarity: traits.rarity,
    rareCount: traits.rareCount,
    hiddenCount: secrets.length,
    floorDiamonds,
    marketValueDiamonds,
    gen,
    breedCount,
  };
}

/** 根据人格计算对一只市场挂单猫的最高愿意出价（钻石） */
export function maxBidDiamondsFor(bot, listing) {
  const ev = evaluateCat({
    dna: listing.dna,
    generation: listing.generation,
    capacity: listing.capacity,
    breedCount: 0,
  });

  if (bot.role === 'arbitrage') {
    // 套利党只买「低于熔猫地板价」或「高稀有但被严重低估」的猫
    if (ev.floorDiamonds >= 40) {
      return Math.max(ev.floorDiamonds - 2, ev.rareCount >= 3 ? ev.floorDiamonds + 18 : ev.floorDiamonds - 2);
    }
    return ev.floorDiamonds - 2;
  }

  if (bot.role === 'collector') {
    const colorHit =
      bot.favColor && bot.favColor !== 'all' && matchColorGroup(Uint8Array.from(listing.dna || []), bot.favColor);
    const mult = colorHit ? 1.45 : ev.rarity >= 210 || ev.rareCount >= 2 ? 1.3 : 0.9;
    return Math.round(ev.marketValueDiamonds * mult);
  }

  if (bot.role === 'breeder') {
    // 育种家偏爱低代 + 多隐性基因
    if (ev.gen <= 2 && (ev.hiddenCount >= 1 || ev.rareCount >= 1)) {
      return Math.round(ev.marketValueDiamonds * 1.15);
    }
    return Math.round(ev.floorDiamonds + 10);
  }

  if (bot.role === 'cozy') {
    const colorHit =
      bot.favColor && bot.favColor !== 'all' && matchColorGroup(Uint8Array.from(listing.dna || []), bot.favColor);
    return colorHit ? Math.round(ev.floorDiamonds + 25) : Math.round(ev.floorDiamonds + 5);
  }

  // chaos 偶尔买便宜单制造流动性/抢单
  return Math.round(ev.floorDiamonds + 30);
}

/** 选出某个 Bot 当前应该挂单出售的价格（钻石），带市场供给弹性 + 滞销折价出清 */
export function askPriceDiamondsFor(bot, cat, { listingsCount = 0 } = {}) {
  const ev = evaluateCat(cat);
  const minAsk = Math.max(32, Math.round(ev.floorDiamonds + 2));

  // 市场供需弹性：挂单积压越多，新上架报价自动下调（避免全体卖家死扛高价导致 0 成交）
  const supplyDiscount = Math.max(0.45, 1 - Math.floor(listingsCount / 4) * 0.1);
  // 单猫滞销历史折价（撤单重挂每次打 8 折）
  const staleFactor = bot.staleDiscounts?.get(ev.dnaHex) ?? 1;

  if (bot.role === 'arbitrage') {
    const raw = Math.max(ev.floorDiamonds + 5, ev.marketValueDiamonds * 0.85) * supplyDiscount * staleFactor;
    return Math.max(minAsk, Math.round(raw));
  }
  if (bot.role === 'breeder') {
    const jitter = 0.82 + Math.random() * 0.28;
    const raw = ev.marketValueDiamonds * jitter * supplyDiscount * staleFactor;
    return Math.max(minAsk, Math.round(raw));
  }
  if (bot.role === 'chaos') {
    // 坏人 Bot 有时故意挂低于地板价的“诱饵单”测套利和抢单
    return Math.random() < 0.4 ? 32 : Math.max(minAsk, Math.round(ev.marketValueDiamonds * supplyDiscount * staleFactor));
  }
  return Math.max(minAsk, Math.round(ev.marketValueDiamonds * 1.05 * supplyDiscount * staleFactor));
}

export const pickOne = (arr) => (arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : null);

/**
 * 为正常人格 Bot 选择下一步动作（返回 { kind, ... } 或 null 表示本轮休息）
 */
export function decideNormalAction(bot, ctx) {
  const { tip, cfg, cats, eggs, balance, listings, neighbors, social } = ctx;
  const balD = toDiamonds(balance);
  const p = cfg.config.params;
  const beta = cfg.beta || {};

  const freeLimit = beta.freeAdoptLimit ?? 2;
  const paidAdoptTotalD = beta.paidAdoptTotalDiamonds ?? 100;
  const adoptCount = Math.max(Number(social?.player?.adoptCount || 0), cats.filter((c) => c.generation === 0).length);
  const freeLeft = Math.max(0, freeLimit - adoptCount);
  // 与前端 adoptFeeOf() 一致：v2 创世领养即使免领养费，链上 genesisFee 也必须支付
  const genesisFee = BigInt(p.genesisFee || 0);
  const offChainFee = fromDiamonds(paidAdoptTotalD) > CAT_CAPACITY ? fromDiamonds(paidAdoptTotalD) - CAT_CAPACITY : 0n;
  const adoptFee = freeLeft > 0 ? genesisFee : genesisFee > offChainFee ? genesisFee : offChainFee;
  const adoptCostD = toDiamonds(CAT_CAPACITY + adoptFee);
  const breedCostD = toDiamonds(BigInt(p.fee || 0) + CAT_CAPACITY); // 蛋容量 + 繁殖费
  const thresholdD = beta.allowanceThresholdDiamonds ?? 500;
  // cat-type.check_hatch 按蛋上链真实块高 + hatch_delay 校验；低于该窗口的蛋永远孵不出来
  // （对抗探针制造的零延迟蛋就是这种），别再反复重试。
  const hatchDelay = Number(p.hatchDelay || 0);
  const isHatchable = (e) =>
    Number(e.hatchHeight) <= Number(tip) && Number(e.hatchHeight) >= Number(e.blockNumber || 0) + hatchDelay;

  // 1) 优先处理到期的猫蛋（任何人有熟蛋都会立刻孵）
  const readyEgg = eggs.find(isHatchable);
  if (readyEgg && balD >= 2) {
    return { kind: 'hatch', egg: readyEgg, nickname: randomCuteName() };
  }
  // 孵化高度低于安全窗口的废蛋永远孵不出来：新版前端可一键回收押金，Bot 也照做
  const badEgg = eggs.find((e) => Number(e.hatchHeight) < Number(e.blockNumber || 0) + hatchDelay);
  if (badEgg && balD >= 3) {
    return { kind: 'recycle_egg', egg: badEgg };
  }

  // 2) 优先领取已达标的「每日暖心陪伴奖 (+40💎)」
  if (social?.dailyReward?.eligible && !social.dailyReward.claimedToday) {
    return { kind: 'daily_reward' };
  }

  // 2b) 其次领低保资金（余额低于阈值，且今天/冷却期未领）
  if (balD < thresholdD && Date.now() >= (bot.allowanceRetryAfter || 0)) {
    return { kind: 'allowance' };
  }

  // 3) 打开未读礼盒
  const unreadGift = (social?.incomingGifts || []).find((g) => !g.openedAt);
  if (unreadGift) {
    return { kind: 'open_gift', gift: unreadGift };
  }

  // 4) 刚入住没有猫 / 不够 2 只免费猫 → 领养创世猫
  const targetMinCats = bot.role === 'breeder' ? 2 : bot.role === 'cozy' ? 2 : 1;
  if (cats.length < targetMinCats && freeLeft > 0 && balD >= adoptCostD + 10) {
    return {
      kind: 'adopt',
      feeShannon: adoptFee,
      nickname: randomCuteName(),
      recordSocial: true,
    };
  }

  // 6) 套利党优先扫地板 & 清理滞销猫
  if (bot.role === 'arbitrage') {
    const bargains = listings
      .filter((l) => l.sellerLock?.args?.toLowerCase() !== bot.lockArgs.toLowerCase())
      .map((l) => ({ listing: l, priceD: toDiamonds(BigInt(l.price)), maxBid: maxBidDiamondsFor(bot, l) }))
      .filter((x) => x.priceD <= x.maxBid && balD >= x.priceD + 8)
      .sort((a, b) => a.priceD - b.priceD);

    if (bargains.length) {
      return { kind: 'buy', listing: bargains[0].listing, priceShannon: BigInt(bargains[0].listing.price) };
    }

    // 手里有超过 2 只且不稀有的普通猫 → 50% 熔猫套现验证地板价，50% 挂单微利卖
    const evals = cats.map((c) => ({ cat: c, ev: evaluateCat(c) })).sort((a, b) => a.ev.rarity - b.ev.rarity);
    if (evals.length >= 2 && evals[0].ev.rareCount === 0) {
      if (Math.random() < 0.55) {
        return { kind: 'melt', cat: evals[0].cat };
      }
      if (balD >= 5) {
        const askD = askPriceDiamondsFor(bot, evals[0].cat, { listingsCount: listings.length });
        return { kind: 'list', cat: evals[0].cat, priceShannon: fromDiamonds(askD) };
      }
    }
  }

  // 7) 收藏家优先扫集市
  if (bot.role === 'collector' && cats.length < 7) {
    const candidates = listings
      .filter((l) => l.sellerLock?.args?.toLowerCase() !== bot.lockArgs.toLowerCase())
      .map((l) => ({ listing: l, priceD: toDiamonds(BigInt(l.price)), maxBid: maxBidDiamondsFor(bot, l) }))
      .filter((x) => x.priceD <= x.maxBid && balD >= x.priceD + 12)
      .sort((a, b) => b.maxBid - b.priceD - (a.maxBid - a.priceD));

    if (candidates.length && Math.random() < 0.65) {
      return { kind: 'buy', listing: candidates[0].listing, priceShannon: BigInt(candidates[0].listing.price) };
    }
  }

  // 8) 自家繁育
  const readyCats = cats.filter((c) => Number(c.cooldownEnd) <= Number(tip) && c.breedCount < p.maxBreed);
  const wantBreed =
    bot.role === 'breeder' ? 0.65 : bot.role === 'cozy' ? 0.25 : bot.role === 'collector' ? 0.2 : 0.3;

  if (balD >= breedCostD + 15 && Math.random() < wantBreed) {
    if (readyCats.length >= 2) {
      const pair = recommendPair(readyCats) || [readyCats[0], readyCats[1]];
      return { kind: 'breed', a: pair[0], b: pair[1] };
    }
  }

  // 9) 付费领养（猫太少且买不到时）
  if (cats.length < 2 && freeLeft === 0 && balD >= adoptCostD + 20 && Math.random() < 0.35) {
    return {
      kind: 'adopt',
      feeShannon: adoptFee,
      nickname: randomCuteName(),
      recordSocial: true,
    };
  }

  // 10) 挂单出售 / 熔猫去库存（避免猫舍无限膨胀）
  const maxKeep = bot.role === 'cozy' ? 6 : bot.role === 'collector' ? 6 : bot.role === 'breeder' ? 4 : 3;
  if (cats.length > maxKeep) {
    const sorted = cats.map((c) => ({ cat: c, ev: evaluateCat(c) })).sort((a, b) => a.ev.rarity - b.ev.rarity);
    const weakest = sorted[0];
    // 佛系党绝不熔猫，优先送邻居或挂单
    if (bot.role === 'cozy' && neighbors.length && Math.random() < 0.4) {
      return { kind: 'gift', cat: weakest.cat, neighbor: pickOne(neighbors) };
    }
    if (bot.role !== 'cozy' && weakest.ev.breedCount >= p.maxBreed) {
      return { kind: 'melt', cat: weakest.cat };
    }
    if (bot.role !== 'cozy' && Math.random() < 0.35) {
      return { kind: 'melt', cat: weakest.cat };
    }
    if (balD >= 5) {
      const askD = askPriceDiamondsFor(bot, weakest.cat, { listingsCount: listings.length });
      return { kind: 'list', cat: weakest.cat, priceShannon: fromDiamonds(askD) };
    }
  }

  // 11) 育种家/普通玩家偶尔挂一只多余猫制造集市供给
  if (cats.length >= 2 && listings.length < 10 && balD >= 5 && bot.role !== 'cozy' && Math.random() < 0.35) {
    const sorted = cats.map((c) => ({ cat: c, ev: evaluateCat(c) })).sort((a, b) => a.ev.rarity - b.ev.rarity);
    const askD = askPriceDiamondsFor(bot, sorted[0].cat, { listingsCount: listings.length });
    return { kind: 'list', cat: sorted[0].cat, priceShannon: fromDiamonds(askD) };
  }

  // 12) 自己挂了超过 45s 还没卖掉的滞销猫 → 撤单重挂；但低于地板价的挂单（诱饵/误挂）
  // 直接用新版链上「在售改价」抬到地板价以上，覆盖新合约的 reprice 路径。
  const myListings = listings.filter((l) => l.sellerLock?.args?.toLowerCase() === bot.lockArgs.toLowerCase());
  const underpriced = myListings.find((l) => {
    const priceD = toDiamonds(BigInt(l.price || 0));
    const floorD = toDiamonds(BigInt(l.capacity || 0));
    return priceD < floorD - 1;
  });
  if (underpriced && balD >= 3 && Math.random() < 0.5) {
    const newD = Math.ceil(toDiamonds(BigInt(underpriced.capacity || 0)) + 2);
    if (fromDiamonds(newD) > BigInt(underpriced.price || 0)) {
      return { kind: 'reprice', listing: underpriced, priceShannon: fromDiamonds(newD) };
    }
  }
  const staleListing = myListings.find((l) => l._addedAt && Date.now() - Number(l._addedAt) > 45_000);
  if (staleListing && Math.random() < 0.55 && balD >= 3) {
    return { kind: 'cancel', listing: staleListing, forReprice: true };
  }
  if (myListings.length && Math.random() < 0.15 && balD >= 3) {
    return { kind: 'cancel', listing: pickOne(myListings), forReprice: true };
  }

  // 13) 买单（其余角色偶尔逛集市捡漏）
  if (cats.length < maxKeep && listings.length && Math.random() < 0.3) {
    const others = listings.filter((l) => l.sellerLock?.args?.toLowerCase() !== bot.lockArgs.toLowerCase());
    const hit = others.find((l) => {
      const priceD = toDiamonds(BigInt(l.price));
      return priceD <= maxBidDiamondsFor(bot, l) && balD >= priceD + 10;
    });
    if (hit) {
      return { kind: 'buy', listing: hit, priceShannon: BigInt(hit.price) };
    }
  }

  // 14) 养成 & 社交（喂食加容、改名、撸猫、串门、偶尔送礼）
  const roll = Math.random();
  if (cats.length && roll < 0.25 && balD >= 60 && (bot.role === 'cozy' || bot.role === 'collector')) {
    const addD = bot.role === 'collector' ? 10 : 5;
    return { kind: 'feed', cat: pickOne(cats), addShannon: fromDiamonds(addD) };
  }
  if (cats.length && roll < 0.42 && balD >= 3 && bot.role === 'cozy') {
    return { kind: 'rename', cat: pickOne(cats), nickname: randomCuteName() };
  }
  if (cats.length && roll < 0.72) {
    const action = pickOne(['pet', 'brush', 'fish', 'toy']);
    // 新版陪伴会写心情日记，Bot 也留下记录以覆盖 diary / moodLogs 数据面
    return {
      kind: 'care',
      cat: pickOne(cats),
      action,
      diaryText: pickOne(['今天晒了太阳，尾巴摇得像小风车。', '被梳毛的时候呼噜个不停。', '抱着小鱼干睡了个好觉。']),
      mood: pickOne(['开心', '平静', '满足']),
    };
  }
  if (neighbors.length && roll < 0.92) {
    return { kind: 'visit', neighbor: pickOne(neighbors) };
  }
  if (cats.length >= 3 && neighbors.length && balD >= 3 && bot.role === 'cozy') {
    return { kind: 'gift', cat: pickOne(cats), neighbor: pickOne(neighbors) };
  }

  return null;
}

/**
 * 对抗型坏人 Bot 的策略池：既有正常动作维持筹码，也周期性执行安全/并发/经济越界探针
 */
export function decideChaosAction(bot, ctx) {
  const { tip, cfg, cats, eggs, balance, listings, social } = ctx;
  const balD = toDiamonds(balance);
  const p = cfg.config.params;
  const beta = cfg.beta || {};
  const hatchDelay = Number(p.hatchDelay || 0);
  const isHatchable = (e) =>
    Number(e.hatchHeight) <= Number(tip) && Number(e.hatchHeight) >= Number(e.blockNumber || 0) + hatchDelay;

  // 先孵熟蛋，保证有素材（跳过安全窗口不足的探针蛋）
  const readyEgg = eggs.find(isHatchable);
  if (readyEgg && balD >= 2) {
    return { kind: 'hatch', egg: readyEgg, nickname: 'ChaosKid' };
  }
  const badEgg = eggs.find((e) => Number(e.hatchHeight) < Number(e.blockNumber || 0) + hatchDelay);
  if (badEgg && balD >= 3) {
    return { kind: 'recycle_egg', egg: badEgg };
  }

  // 没猫先正常领 2 只凑满免费额度，方便后续测试「免费额度绕过」
  const freeLimit = beta.freeAdoptLimit ?? 2;
  const adoptCount = Math.max(Number(social?.player?.adoptCount || 0), cats.filter((c) => c.generation === 0).length);
  const genesisFee = BigInt(p.genesisFee || 0);
  if (cats.length < 2 && adoptCount < freeLimit && balD >= toDiamonds(CAT_CAPACITY + genesisFee) + 10) {
    return { kind: 'adopt', feeShannon: genesisFee, nickname: randomCuteName(), recordSocial: true };
  }

  // 每隔几轮执行一次定向对抗探针（用 bot.probeCursor 轮询，保证所有攻击面都能覆盖到）
  const probeIdx = (bot.probeCursor || 0) % 8;
  bot.probeCursor = (bot.probeCursor || 0) + 1;

  // 探针 0：免费领养额度绕过 —— 超过 freeAdoptLimit 后故意传 feeShannon=0n 且不调 /adopt/record 直接上链 mint
  if (probeIdx === 0 && adoptCount >= freeLimit && balD >= toDiamonds(CAT_CAPACITY) + 15) {
    return {
      kind: 'probe_free_adopt_bypass',
      nickname: 'BypassGen0',
    };
  }

  // 探针 1：并发抢单 —— 对集市里某个 Bot 的挂单同时发 2 笔 buyListing（由引擎协同另一只 chaos Bot 一起抢）
  if (probeIdx === 1) {
    const target = listings.find(
      (l) => l.sellerLock?.args?.toLowerCase() !== bot.lockArgs.toLowerCase() && balD >= toDiamonds(BigInt(l.price)) + 10,
    );
    if (target) {
      return { kind: 'probe_race_buy', listing: target };
    }
  }

  // 探针 2：无繁殖费绕过 —— 故意 skipFee=true 发起 breed，测试 egg-type 合约是否硬拦截
  if (probeIdx === 2) {
    const readyCats = cats.filter((c) => Number(c.cooldownEnd) <= Number(tip) && c.breedCount < p.maxBreed);
    if (readyCats.length >= 2 && balD >= toDiamonds(CAT_CAPACITY) + 10 && Number(p.fee) > 0) {
      return { kind: 'probe_skip_breed_fee', a: readyCats[0], b: readyCats[1] };
    }
  }

  // 探针 3：冷却期强行繁殖 —— 故意拿还在 cooldown 中的猫发起 breed，测试链上冷却时间锁是否硬拦截
  if (probeIdx === 3) {
    const cooling = cats.find((c) => Number(c.cooldownEnd) > Number(tip));
    const other = cats.find((c) => c !== cooling);
    if (cooling && other && balD >= toDiamonds(BigInt(p.fee || 0) + CAT_CAPACITY) + 10) {
      return { kind: 'probe_cooldown_bypass', a: cooling, b: other };
    }
  }

  // 探针 4：水龙头超频/超余额强薅 —— 故意在不符合条件时连打 2 次 /api/allowance
  if (probeIdx === 4) {
    return { kind: 'probe_allowance_abuse' };
  }

  // 探针 5：非法孵化延迟（hatchDelay = 0）—— 仅当链上 hatchDelay > 0 时探测 egg-type/cat-type 是否拦截提前孵化
  if (probeIdx === 5 && Number(p.hatchDelay || 0) > 0) {
    const readyCats = cats.filter((c) => Number(c.cooldownEnd) <= Number(tip) && c.breedCount < p.maxBreed);
    if (readyCats.length >= 2 && balD >= toDiamonds(BigInt(p.fee || 0) + CAT_CAPACITY) + 10) {
      return { kind: 'probe_zero_hatch_delay', a: readyCats[0], b: readyCats[1] };
    }
  }

  // 探针 6：挂低价诱饵单（32 钻 < 40 钻地板价）+ 测试熔猫退容是否精准
  if (probeIdx === 6 && cats.length >= 3) {
    const c = cats[cats.length - 1];
    if (Math.random() < 0.5) {
      return { kind: 'probe_low_price_list', cat: c, priceShannon: fromDiamonds(32) };
    }
    return { kind: 'melt', cat: c };
  }

  // 探针 7：每日暖心奖并发双领 / 未达标强领探测
  if (probeIdx === 7) {
    return { kind: 'probe_daily_reward_abuse' };
  }

  // 回落到正常行为
  return decideNormalAction(bot, ctx);
}
