// CellCat 纯内存离散经济仿真引擎（30 天 / 百人级，1 秒级出结果）
//
// 100% 复用真实基因算法（web/gene.js）与隐性基因/色系/缘分推荐（web/persona.js），
// 严格复刻 ConfigCell（maxBreed / cooldown 翻倍 / breedFee）与服务端（迎新 / 每日暖心奖 / 低保资金 / 免费领养额度）规则。

import { derive, genesis, toHex, traitsOf } from '../../web/gene.js';
import { COLOR_GROUPS, hiddenSecretsOf, matchColorGroup, recommendPair } from '../../web/persona.js';
import { liveEconParams } from '../lib/econ-params.mjs';

/** 可复现伪随机数（Mulberry32），确保 --sweep 横评在完全相同的随机种子下公平对比 */
export function makeRng(seed = 20261124) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randBytes32(rng) {
  const b = new Uint8Array(32);
  for (let i = 0; i < 32; i++) b[i] = Math.floor(rng() * 256);
  return b;
}

export const DEFAULT_ECON_PARAMS = {
  name: '当前实装基准 (7💎繁育 + 40💎日常奖)',
  days: 30,
  totalPlayers: 100,
  initialPlayers: 40, // Day 1 创世入场人数，其余在 Day 2..25 陆续入场（模拟真实新老玩家代差）
  blocksPerDay: 10_800, // ~8 秒/块
  // 链上 ConfigCell 参数（单位：钻石，1💎 = 10 CKB）
  catDepositD: 40,
  maxBreed: 8,
  cooldownBase: 60,
  cooldownStep: 6,
  breedFeeD: 7,
  breedFeeToChildRatio: 0, // 可选实验：把一定比例繁殖费直接注入幼猫容量（design.md §5.1 理念）
  // 服务端经济参数
  starterD: 500,
  freeAdoptLimit: 2,
  paidAdoptTotalD: 100, // 含 40💎 押金 + 60💎 领养费
  dailyRewardD: 40,
  allowanceD: 120,
  allowanceThresholdD: 100,
  studFeeD: 10,
  seed: 20261124,
};

const ROLE_WEIGHTS = [
  { role: 'cozy', label: '佛系', weight: 0.38, activeProb: 0.72 },
  { role: 'collector', label: '收藏', weight: 0.27, activeProb: 0.85 },
  { role: 'breeder', label: '育种', weight: 0.18, activeProb: 0.94 },
  { role: 'arbitrage', label: '套利', weight: 0.12, activeProb: 0.96 },
  { role: 'farmer', label: '羊毛', weight: 0.05, activeProb: 0.98 },
];

function pickRole(rng) {
  let r = rng();
  for (const item of ROLE_WEIGHTS) {
    r -= item.weight;
    if (r <= 0) return item;
  }
  return ROLE_WEIGHTS[0];
}

function cooldownBlocksFor(gen, params) {
  const shift = Math.min(6, Math.floor(gen / Math.max(1, params.cooldownStep)));
  return params.cooldownBase * (1 << shift);
}

/** 评估猫的显性稀有度、隐性潜力与基准估值（钻石） */
function evalCat(cat) {
  if (cat._eval) return cat._eval;
  const t = traitsOf(cat.dna);
  const secrets = hiddenSecretsOf(cat.dna, 4);
  // 极稀缺基因位（weight <= 4，真正有区分度的亮点位）
  const ultraRareCount = t.list.filter((x) => x.weight <= 4 && x.dom !== '无').length;
  cat._eval = {
    rarity: t.rarity,
    rareCount: t.rareCount,
    ultraRareCount,
    hiddenCount: secrets.length,
    dnaHex: toHex(cat.dna),
  };
  return cat._eval;
}

function baseMarketValueD(cat, params, marketRarityP50) {
  const ev = evalCat(cat);
  const floorD = cat.capacityD;
  // 相对溢价：随着全服稀有度均值抬升，市场对普通猫的估值会自动回归，只有超越中位数的真精品才享高溢价！
  const relRarity = ev.rarity - marketRarityP50;
  const rarityPremium = relRarity > 0 ? relRarity * 1.15 : Math.max(-12, relRarity * 0.35);
  const ultraBonus = ev.ultraRareCount * 16;
  const hiddenBonus = ev.hiddenCount * 5;
  const genFactor = Math.max(0.55, 1.1 - cat.generation * 0.045);
  const breedLeftFactor = Math.max(0.35, (params.maxBreed - cat.breedCount) / params.maxBreed);

  return Math.max(
    floorD + 2,
    Math.round((floorD + 14 + rarityPremium + ultraBonus + hiddenBonus) * genFactor * (0.65 + 0.35 * breedLeftFactor)),
  );
}

function maxBidDFor(player, listing, params, marketRarityP50) {
  const cat = listing.cat;
  const ev = evalCat(cat);
  const baseVal = baseMarketValueD(cat, params, marketRarityP50);

  if (player.role === 'arbitrage' || player.role === 'farmer') {
    // 套利/羊毛只买低于熔猫地板价或明显被低估的精品
    if (ev.ultraRareCount >= 3 && listing.priceD <= baseVal * 0.72) return Math.round(baseVal * 0.78);
    return cat.capacityD - 1;
  }
  if (player.role === 'collector') {
    const colorHit = player.favColor !== 'all' && matchColorGroup(cat.dna, player.favColor);
    const mult = colorHit ? 1.4 : ev.rarity >= marketRarityP50 + 25 ? 1.28 : 0.88;
    return Math.round(baseVal * mult);
  }
  if (player.role === 'breeder') {
    // 育种家只买还能生很多次、隐性/极稀缺位强的种猫
    if (cat.breedCount <= 3 && (ev.ultraRareCount >= 2 || ev.rarity >= marketRarityP50 + 18)) {
      return Math.round(baseVal * 1.12);
    }
    return cat.capacityD + 4;
  }
  // cozy 佛系党：遇到偏爱色系或高颜值愿意掏适度溢价
  const colorHit = player.favColor !== 'all' && matchColorGroup(cat.dna, player.favColor);
  return colorHit ? Math.round(baseVal * 1.12) : Math.round(cat.capacityD + 8);
}

function computeGini(values) {
  const arr = values.filter((v) => Number.isFinite(v) && v >= 0);
  if (arr.length < 2) return 0;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  if (mean <= 0) return 0;
  let diffSum = 0;
  for (let i = 0; i < arr.length; i++) {
    for (let j = 0; j < arr.length; j++) {
      diffSum += Math.abs(arr[i] - arr[j]);
    }
  }
  return diffSum / (2 * arr.length * arr.length * mean);
}

/** 运行一次完整的 N 天 × M 人离散经济仿真 */
export function runEconomySim(overrides = {}) {
  // 默认值来自当前部署配置(链上 ConfigCell + treasury),不再硬编码在模拟器里。
  const params = { ...DEFAULT_ECON_PARAMS, ...liveEconParams(), ...overrides };
  const rng = makeRng(params.seed);

  let nextCatId = 1;
  let nextPlayerId = 1;

  const players = [];
  const listings = []; // { id, sellerId, cat, priceD, listedDay, staleDrops }
  let listingSeq = 1;

  // 全局统计账本
  const ledger = {
    treasuryInBreedD: 0,
    treasuryInAdoptD: 0,
    faucetStarterD: 0,
    faucetDailyRewardD: 0,
    faucetAllowanceD: 0,
    childBonusInjectedD: 0,
    totalAdoptsFree: 0,
    totalAdoptsPaid: 0,
    totalBreedsSelf: 0,
    totalBreedsCo: 0,
    totalMelts: 0,
    totalTrades: 0,
    totalTradeVolumeD: 0,
    totalFeedsD: 0,
  };

  function createPlayer(joinDay) {
    const rSpec = pickRole(rng);
    const color = COLOR_GROUPS[1 + Math.floor(rng() * (COLOR_GROUPS.length - 1))]?.id || 'all';
    const p = {
      id: `p${nextPlayerId++}`,
      role: rSpec.role,
      label: rSpec.label,
      activeProb: rSpec.activeProb,
      favColor: color,
      joinDay,
      cohort: joinDay === 1 ? 'early' : joinDay <= 12 ? 'mid' : 'late',
      walletD: params.starterD,
      cats: [],
      adoptCount: 0,
      starterReceivedD: params.starterD,
      dailyRewardsClaimed: 0,
      allowancesClaimed: 0,
      tradesBought: 0,
      tradesSold: 0,
      breedsDone: 0,
      meltsDone: 0,
    };
    ledger.faucetStarterD += params.starterD;
    players.push(p);
    return p;
  }

  function makeCat({ dna, generation, birthBlock, capacityD = params.catDepositD }) {
    const cat = {
      id: nextCatId++,
      dna,
      generation,
      birthBlock,
      cooldownEnd: birthBlock,
      breedCount: 0,
      capacityD,
    };
    evalCat(cat);
    return cat;
  }

  // 计算每天入场计划
  const joinSchedule = new Array(params.days + 1).fill(0);
  joinSchedule[1] = Math.min(params.totalPlayers, params.initialPlayers);
  let remaining = params.totalPlayers - joinSchedule[1];
  const spreadEnd = Math.max(2, Math.min(params.days - 4, 25));
  for (let d = 2; d <= spreadEnd && remaining > 0; d++) {
    const slotsLeft = spreadEnd - d + 1;
    const add = Math.ceil(remaining / slotsLeft);
    joinSchedule[d] = add;
    remaining -= add;
  }

  const dailySnapshots = [];
  let marketRarityP50 = 205;

  for (let day = 1; day <= params.days; day++) {
    const dayStartBlock = (day - 1) * params.blocksPerDay;
    // 1) 今日新玩家入场
    for (let k = 0; k < joinSchedule[day]; k++) {
      createPlayer(day);
    }

    // 记录今日增量
    let dayTrades = 0;
    let dayTradeVolD = 0;
    let dayBreeds = 0;
    let dayMelts = 0;
    let dayTreasuryInD = 0;
    let dayFaucetOutD = joinSchedule[day] * params.starterD;

    // 2) 滞销挂单每日自动降价出清（或撤回熔掉）
    for (let i = listings.length - 1; i >= 0; i--) {
      const l = listings[i];
      const age = day - l.listedDay;
      const seller = players.find((x) => x.id === l.sellerId);
      if (!seller) {
        listings.splice(i, 1);
        continue;
      }
      if (age >= 2) {
        const floorMin = l.cat.capacityD + 2;
        if (l.priceD <= floorMin + 2 && age >= 4 && seller.role !== 'cozy') {
          // 连续滞销且已贴近地板价 → 撤单直接熔猫回血（真实地板价托底阀门！）
          listings.splice(i, 1);
          seller.walletD += l.cat.capacityD;
          seller.meltsDone++;
          ledger.totalMelts++;
          dayMelts++;
        } else {
          l.priceD = Math.max(floorMin, Math.round(l.priceD * 0.84));
          l.staleDrops++;
        }
      }
    }

    // 3) 每天模拟 3 个活跃波段（早/午/晚），更真实模拟冷却与市场撮合
    const sessions = 3;
    const activeToday = players.filter((p) => p.joinDay === day || rng() < p.activeProb);
    const claimedDailyToday = new Set();
    const claimedAllowanceToday = new Set();

    for (let ses = 0; ses < sessions; ses++) {
      const curBlock = dayStartBlock + Math.floor(((ses + 0.5) / sessions) * params.blocksPerDay);
      // 打乱顺序，避免总是编号靠前的玩家先抢单
      const order = [...activeToday].sort(() => rng() - 0.5);

      for (const p of order) {
        // 3.1 新号领免费 Gen0
        const targetStartCats = p.role === 'farmer' ? params.freeAdoptLimit : p.role === 'breeder' ? 2 : 2;
        while (p.adoptCount < Math.min(params.freeAdoptLimit, targetStartCats) && p.walletD >= params.catDepositD) {
          p.walletD -= params.catDepositD;
          p.adoptCount++;
          p.cats.push(makeCat({ dna: genesis(randBytes32(rng)), generation: 0, birthBlock: curBlock }));
          ledger.totalAdoptsFree++;
        }

        // 3.2 每日暖心陪伴奖（模拟日常撸猫 >= 3 + 串门 >= 1，每天每号限 1 次）
        if (ses >= 1 && !claimedDailyToday.has(p.id) && params.dailyRewardD > 0 && p.cats.length > 0) {
          claimedDailyToday.add(p.id);
          p.walletD += params.dailyRewardD;
          p.dailyRewardsClaimed++;
          ledger.faucetDailyRewardD += params.dailyRewardD;
          dayFaucetOutD += params.dailyRewardD;
        }

        // 3.3 破产兜底低保资金（余额 < 阈值，每天限 1 次）
        if (!claimedAllowanceToday.has(p.id) && params.allowanceD > 0 && p.walletD < params.allowanceThresholdD) {
          claimedAllowanceToday.add(p.id);
          p.walletD += params.allowanceD;
          p.allowancesClaimed++;
          ledger.faucetAllowanceD += params.allowanceD;
          dayFaucetOutD += params.allowanceD;
        }

        // 3.4 羊毛党行为：领完免费猫如果抽到普通猫就熔掉或卖掉，尝试寻找套利机会
        if (p.role === 'farmer') {
          for (let i = p.cats.length - 1; i >= 0; i--) {
            const c = p.cats[i];
            const ev = evalCat(c);
            if (ev.ultraRareCount >= 2) {
              // 留着挂市场卖溢价
              p.cats.splice(i, 1);
              listings.push({
                id: listingSeq++,
                sellerId: p.id,
                cat: c,
                priceD: Math.max(c.capacityD + 5, Math.round(baseMarketValueD(c, params, marketRarityP50) * 0.9)),
                listedDay: day,
                staleDrops: 0,
              });
            } else if (p.cats.length > 1) {
              p.cats.splice(i, 1);
              p.walletD += c.capacityD;
              p.meltsDone++;
              ledger.totalMelts++;
              dayMelts++;
            }
          }
        }

        // 3.5 逛集市买猫
        const maxCatsWanted =
          p.role === 'collector' ? 12 : p.role === 'cozy' ? 7 : p.role === 'breeder' ? 7 : p.role === 'arbitrage' ? 5 : 2;
        if (listings.length > 0 && p.cats.length < maxCatsWanted) {
          const buyChance =
            p.role === 'collector' ? 0.65 : p.role === 'arbitrage' ? 0.85 : p.role === 'breeder' ? 0.35 : p.role === 'cozy' ? 0.25 : 0.4;
          if (rng() < buyChance) {
            let bestIdx = -1;
            let bestSurplus = -1;
            for (let i = 0; i < listings.length; i++) {
              const l = listings[i];
              if (l.sellerId === p.id) continue;
              if (p.walletD < l.priceD) continue;
              const bid = maxBidDFor(p, l, params, marketRarityP50);
              const surplus = bid - l.priceD;
              if (surplus >= 0 && surplus > bestSurplus) {
                bestSurplus = surplus;
                bestIdx = i;
              }
            }
            if (bestIdx >= 0) {
              const l = listings.splice(bestIdx, 1)[0];
              const seller = players.find((x) => x.id === l.sellerId);
              p.walletD -= l.priceD;
              if (seller) {
                seller.walletD += l.priceD;
                seller.tradesSold++;
              }
              p.cats.push(l.cat);
              p.tradesBought++;
              ledger.totalTrades++;
              ledger.totalTradeVolumeD += l.priceD;
              dayTrades++;
              dayTradeVolD += l.priceD;
            }
          }
        }

        // 3.6 繁育（自繁 + 邻里结亲）
        const breedOutlayD = params.catDepositD + params.breedFeeD;
        const breedChance =
          p.role === 'breeder' ? 0.82 : p.role === 'collector' ? 0.32 : p.role === 'cozy' ? 0.28 : p.role === 'arbitrage' ? 0.42 : 0.15;
        const readyCats = p.cats.filter((c) => c.cooldownEnd <= curBlock && c.breedCount < params.maxBreed);

        if (readyCats.length >= 1 && p.walletD >= breedOutlayD + 5 && rng() < breedChance) {
          let parentA = null;
          let parentB = null;
          let studOwner = null;

          // 30% 概率找邻居高稀有种猫结亲（付 studFeeD）
          if (p.walletD >= breedOutlayD + params.studFeeD + 5 && rng() < 0.3 && players.length > 3) {
            const neighbor = players[Math.floor(rng() * players.length)];
            if (neighbor && neighbor.id !== p.id) {
              const stud = neighbor.cats
                .filter((c) => c.cooldownEnd <= curBlock && c.breedCount < params.maxBreed)
                .sort((a, b) => evalCat(b).rarity - evalCat(a).rarity)[0];
              if (stud) {
                parentA = readyCats.sort((a, b) => evalCat(b).rarity - evalCat(a).rarity)[0];
                parentB = stud;
                studOwner = neighbor;
              }
            }
          }

          if (!parentB && readyCats.length >= 2) {
            const pair = recommendPair(readyCats) || [readyCats[0], readyCats[1]];
            parentA = pair[0];
            parentB = pair[1];
          }

          if (parentA && parentB) {
            const gen = Math.max(parentA.generation, parentB.generation);
            const cd = cooldownBlocksFor(gen, params);
            parentA.breedCount++;
            parentB.breedCount++;
            parentA.cooldownEnd = curBlock + cd;
            parentB.cooldownEnd = curBlock + cd;

            const toChildD = Math.round(params.breedFeeD * params.breedFeeToChildRatio * 100) / 100;
            const toTreasuryD = Math.max(0, params.breedFeeD - toChildD);

            p.walletD -= params.catDepositD + params.breedFeeD;
            ledger.treasuryInBreedD += toTreasuryD;
            ledger.childBonusInjectedD += toChildD;
            dayTreasuryInD += toTreasuryD;

            if (studOwner) {
              p.walletD -= params.studFeeD;
              studOwner.walletD += params.studFeeD;
              ledger.totalBreedsCo++;
            } else {
              ledger.totalBreedsSelf++;
            }

            const childDna = derive(parentA.dna, parentB.dna, randBytes32(rng));
            const child = makeCat({
              dna: childDna,
              generation: gen + 1,
              birthBlock: curBlock + 12,
              capacityD: params.catDepositD + toChildD,
            });
            p.cats.push(child);
            p.breedsDone++;
            dayBreeds++;
          }
        }

        // 3.7 付费领养初代猫（猫太少且买不到时）
        if (
          p.cats.length < 2 &&
          p.adoptCount >= params.freeAdoptLimit &&
          p.walletD >= params.paidAdoptTotalD + 20 &&
          rng() < 0.2
        ) {
          const adoptFeeD = Math.max(0, params.paidAdoptTotalD - params.catDepositD);
          p.walletD -= params.paidAdoptTotalD;
          p.adoptCount++;
          p.cats.push(makeCat({ dna: genesis(randBytes32(rng)), generation: 0, birthBlock: curBlock }));
          ledger.treasuryInAdoptD += adoptFeeD;
          ledger.totalAdoptsPaid++;
          dayTreasuryInD += adoptFeeD;
        }

        // 3.8 佛系/收藏党偶尔给爱猫喂食加容（储值玩法）
        if ((p.role === 'cozy' || p.role === 'collector') && p.cats.length > 0 && p.walletD >= 90 && rng() < 0.14) {
          const fav = p.cats.sort((a, b) => evalCat(b).rarity - evalCat(a).rarity)[0];
          const feedD = p.role === 'collector' ? 10 : 5;
          p.walletD -= feedD;
          fav.capacityD += feedD;
          ledger.totalFeedsD += feedD;
        }

        // 3.9 去库存（退休老猫熔掉 / 多余普通猫上架或熔掉）
        const keepCap =
          p.role === 'collector' ? 8 : p.role === 'cozy' ? 6 : p.role === 'breeder' ? 5 : p.role === 'arbitrage' ? 3 : 1;
        if (p.cats.length > keepCap) {
          // 优先按综合价值排序，留高稀有、处置低价值或退休猫
          p.cats.sort((a, b) => {
            const retA = a.breedCount >= params.maxBreed ? -1000 : 0;
            const retB = b.breedCount >= params.maxBreed ? -1000 : 0;
            return retA + evalCat(a).rarity - (retB + evalCat(b).rarity);
          });
          while (p.cats.length > keepCap) {
            const victim = p.cats.shift();
            const isRetired = victim.breedCount >= params.maxBreed;
            // 佛系党不熔猫（只挂市场）；其他角色退休猫或普通猫高概率直接熔猫回血
            const shouldMelt =
              p.role !== 'cozy' && (isRetired || (evalCat(victim).ultraRareCount === 0 && rng() < 0.55));
            if (shouldMelt) {
              p.walletD += victim.capacityD;
              p.meltsDone++;
              ledger.totalMelts++;
              dayMelts++;
            } else {
              const supplyDiscount = Math.max(0.55, 1 - Math.floor(listings.length / 15) * 0.08);
              const askD = Math.max(
                victim.capacityD + 3,
                Math.round(baseMarketValueD(victim, params, marketRarityP50) * supplyDiscount * (0.9 + rng() * 0.2)),
              );
              listings.push({
                id: listingSeq++,
                sellerId: p.id,
                cat: victim,
                priceD: askD,
                listedDay: day,
                staleDrops: 0,
              });
            }
          }
        }
      }
    }

    // 4) 日终全服统计
    const allCats = [];
    for (const p of players) for (const c of p.cats) allCats.push(c);
    for (const l of listings) allCats.push(l.cat);

    const rarities = allCats.map((c) => evalCat(c).rarity).sort((a, b) => a - b);
    if (rarities.length) {
      marketRarityP50 = rarities[Math.floor(rarities.length * 0.5)];
    }
    const avgRarity = rarities.length ? rarities.reduce((a, b) => a + b, 0) / rarities.length : 0;
    const p90Rarity = rarities.length ? rarities[Math.floor(rarities.length * 0.9)] : 0;
    const maxRarity = rarities.length ? rarities[rarities.length - 1] : 0;
    const maxGen = allCats.length ? Math.max(...allCats.map((c) => c.generation)) : 0;
    const ultraRareShare = allCats.length
      ? allCats.filter((c) => evalCat(c).ultraRareCount >= 2).length / allCats.length
      : 0;

    let totalWalletD = 0;
    let totalLockedD = 0;
    let bankruptCount = 0;
    const totals = [];
    for (const p of players) {
      const myListedCap = listings.filter((l) => l.sellerId === p.id).reduce((s, l) => s + l.cat.capacityD, 0);
      const catsCap = p.cats.reduce((s, c) => s + c.capacityD, 0) + myListedCap;
      totalWalletD += p.walletD;
      totalLockedD += catsCap;
      totals.push(p.walletD + catsCap);
      if (p.walletD < params.catDepositD + params.breedFeeD) bankruptCount++;
    }

    const avgListingPriceD = listings.length
      ? listings.reduce((s, l) => s + l.priceD, 0) / listings.length
      : 0;

    dailySnapshots.push({
      day,
      players: players.length,
      catsTotal: allCats.length,
      catsListed: listings.length,
      maxGen,
      avgRarity: r2(avgRarity),
      p50Rarity: marketRarityP50,
      p90Rarity,
      maxRarity,
      ultraRarePct: r2(ultraRareShare * 100),
      totalWalletD: r2(totalWalletD),
      totalLockedD: r2(totalLockedD),
      totalAssetsD: r2(totalWalletD + totalLockedD),
      treasuryTotalD: r2(ledger.treasuryInBreedD + ledger.treasuryInAdoptD),
      faucetTotalD: r2(ledger.faucetStarterD + ledger.faucetDailyRewardD + ledger.faucetAllowanceD),
      dayTreasuryInD: r2(dayTreasuryInD),
      dayFaucetOutD: r2(dayFaucetOutD),
      dayBreeds,
      dayMelts,
      dayTrades,
      dayAvgTradePriceD: dayTrades ? r2(dayTradeVolD / dayTrades) : 0,
      avgListingPriceD: r2(avgListingPriceD),
      bankruptCount,
      bankruptPct: r2((bankruptCount / Math.max(1, players.length)) * 100),
      gini: r3(computeGini(totals)),
    });
  }

  // 汇总各角色与各入场梯队（Cohort）终盘表现
  const roleStats = {};
  const cohortStats = {};
  for (const p of players) {
    const myListedCap = listings.filter((l) => l.sellerId === p.id).reduce((s, l) => s + l.cat.capacityD, 0);
    const catsCap = p.cats.reduce((s, c) => s + c.capacityD, 0) + myListedCap;
    const totalD = p.walletD + catsCap;
    const netReceived =
      p.starterReceivedD + p.dailyRewardsClaimed * params.dailyRewardD + p.allowancesClaimed * params.allowanceD;
    const tradingPnl = totalD - netReceived;

    const rs = roleStats[p.role] || {
      role: p.role,
      label: p.label,
      count: 0,
      walletSum: 0,
      totalSum: 0,
      catsSum: 0,
      pnlSum: 0,
      bankrupt: 0,
    };
    rs.count++;
    rs.walletSum += p.walletD;
    rs.totalSum += totalD;
    rs.catsSum += p.cats.length;
    rs.pnlSum += tradingPnl;
    if (p.walletD < params.catDepositD + params.breedFeeD) rs.bankrupt++;
    roleStats[p.role] = rs;

    const cs = cohortStats[p.cohort] || { cohort: p.cohort, count: 0, walletSum: 0, totalSum: 0, catsSum: 0 };
    cs.count++;
    cs.walletSum += p.walletD;
    cs.totalSum += totalD;
    cs.catsSum += p.cats.length;
    cohortStats[p.cohort] = cs;
  }

  const last = dailySnapshots[dailySnapshots.length - 1];
  const treasuryTotalD = ledger.treasuryInBreedD + ledger.treasuryInAdoptD;
  const ongoingFaucetD = ledger.faucetDailyRewardD + ledger.faucetAllowanceD; // 不含一次性迎新启动金
  const sinkToFaucetRatio = ongoingFaucetD > 0 ? treasuryTotalD / ongoingFaucetD : Infinity;

  return {
    params,
    ledger,
    dailySnapshots,
    final: last,
    sinkToFaucetRatio: r2(sinkToFaucetRatio),
    roleSummary: Object.values(roleStats).map((r) => ({
      role: r.role,
      label: r.label,
      count: r.count,
      avgWalletD: r2(r.walletSum / r.count),
      avgTotalD: r2(r.totalSum / r.count),
      avgCats: r2(r.catsSum / r.count),
      avgGamePnlD: r2(r.pnlSum / r.count),
      bankruptPct: r2((r.bankrupt / r.count) * 100),
    })),
    cohortSummary: Object.values(cohortStats).map((c) => ({
      cohort: c.cohort,
      count: c.count,
      avgWalletD: r2(c.walletSum / c.count),
      avgTotalD: r2(c.totalSum / c.count),
      avgCats: r2(c.catsSum / c.count),
    })),
  };
}

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;
