#!/usr/bin/env node
// CellCat 真环境群控 Bot 军团主入口
//
// 当前游戏版本：官方 CKB 测试网 Pudge（testnet/start.mjs，默认 5179）。
// 名册邀请码必须写进目标实例自己的 beta-store，否则服务端看不到 Bot 的账号。
//
// 用法：
//   npm run bots                                      默认直连 http://127.0.0.1:5179（测试网），10 个混合人格 Bot 持续运行
//   npm run bots -- --bots 10 --duration 120          10 个 Bot 跑 120 秒后自动收官出报告
//   npm run bots -- --url http://127.0.0.1:5178 --data-dir data --fresh --no-chaos --plain

import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ccc } from '@ckb-ccc/shell';
import { toHex } from '../../web/gene.js';
import { randomCuteName } from '../../web/persona.js';
// ApiClient / ensureBotRoster 在设定 CELLCAT_DATA_DIR 之后动态加载（beta-store 在 import 时即锁定数据目录）
import { Auditor } from './auditor.mjs';
import {
  CAT_CAPACITY,
  CKB,
  breed,
  buyListing,
  cancelListing,
  clearClientCache,
  createBotClient,
  createBotSigner,
  feedCat,
  getBalance,
  getTransaction,
  giftCat,
  hatch,
  listCatBroadcast,
  listCatsAndEggs,
  meltCat,
  mintCat,
  recycleEgg,
  renameCat,
  repriceCatBroadcast,
  tipNumber,
  toDiamonds,
} from './chain-ops.mjs';
import { renderDashboard } from './dashboard.mjs';
import { buildBotSpecs, decideChaosAction, decideNormalAction, evaluateCat } from './personas.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

function parseArgs(argv) {
  const get = (flag, def) => {
    const i = argv.indexOf(flag);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
  };
  return {
    baseUrl: String(get('--url', 'http://127.0.0.1:5179')).replace(/\/+$/, ''),
    botCount: Math.max(2, Math.min(200, Number(get('--bots', 10)) || 10)),
    intervalMs: Math.max(1500, Number(get('--interval', 4500)) || 4500),
    auditSec: Math.max(10, Number(get('--audit-sec', 20)) || 20),
    durationSec: Math.max(0, Number(get('--duration', 0)) || 0),
    // 目标实例的数据目录；默认按当前游戏版本（测试网）推导，devnet 可显式传 --data-dir data
    dataDir: String(get('--data-dir', '')),
    fresh: argv.includes('--fresh'),
    noChaos: argv.includes('--no-chaos'),
    plain: argv.includes('--plain') || !process.stdout.isTTY,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (base) => Math.round(base * (0.65 + Math.random() * 0.7));

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  // 邀请码名册 / 会话必须与目标游戏服务共用同一份 beta-store。
  // 默认指向当前版本（测试网 testnet/data）；本地 devnet 用 --data-dir data 覆盖。
  if (!process.env.CELLCAT_DATA_DIR) {
    const dir = opts.dataDir || (opts.baseUrl.includes(':5178') ? 'data' : 'testnet/data');
    process.env.CELLCAT_DATA_DIR = isAbsolute(dir) ? dir : resolve(ROOT, dir);
  }
  const { ApiClient, ensureBotRoster } = await import('./api-client.mjs');

  const rpcUrl = `${opts.baseUrl}/rpc`;
  const runId = `run-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
  const botsRoot = join(ROOT, 'data', 'bots');
  const rosterFile = join(botsRoot, 'roster.json');
  const runDir = join(botsRoot, runId);

  console.log(`[bots] 连接目标服务: ${opts.baseUrl} (bots=${opts.botCount}, chaos=${!opts.noChaos}, duration=${opts.durationSec || '∞'}s)`);
  console.log(`[bots] 名册数据目录: ${process.env.CELLCAT_DATA_DIR}`);

  // 1) 探测 /api/config
  const apiAnon = new ApiClient(opts.baseUrl);
  const cfgRes = await apiAnon.getConfig();
  if (!cfgRes.ok || !cfgRes.data?.cat?.codeHash) {
    console.error(`[bots] 无法从 ${opts.baseUrl}/api/config 获取有效配置:`, cfgRes.status, cfgRes.data);
    process.exit(1);
  }
  const cfg = cfgRes.data;
  console.log(
    `[bots] 目标网络: ${cfg.network || 'unknown'}（免费领养 ${cfg.beta?.freeAdoptLimit ?? 2} 只 / 超额 ${cfg.beta?.paidAdoptTotalDiamonds ?? 100}💎）`,
  );

  // 2) 创建共享 CCC 客户端 & 审计器
  const { client, dispose } = await createBotClient(rpcUrl, cfg);
  const auditor = new Auditor({ runDir, baseUrl: opts.baseUrl, rpcUrl, cfg });

  // 3) 准备 Bot 名册与邀请码
  let specs = buildBotSpecs(opts.botCount);
  if (opts.noChaos) {
    specs = specs.map((s) => (s.role === 'chaos' ? { ...s, role: 'breeder', label: '育种' } : s));
  }
  // 协议升级检测：cfg scriptHash 变了说明合约已换代，旧账号的 adoptCount / 旧资产会卡住
  // 新协议的领养与低保资金逻辑，必须换成全新账号（旧邀请码仍可用，只是不再复用）。
  const protocol = String(cfg.config?.scriptHash || '');
  let oldProtocol = '';
  if (!opts.fresh && existsSync(rosterFile)) {
    try {
      oldProtocol = String(JSON.parse(readFileSync(rosterFile, 'utf8'))?.__protocol__ || '');
    } catch {
      oldProtocol = '';
    }
  }
  const protocolChanged = Boolean(protocol && existsSync(rosterFile) && oldProtocol !== protocol);
  if (protocolChanged) {
    console.log(`[bots] 检测到协议升级 ${oldProtocol.slice(0, 10)}… -> ${protocol.slice(0, 10)}…，自动重建 Bot 名册`);
  }
  const roster = await ensureBotRoster(rosterFile, specs, {
    fresh: opts.fresh || protocolChanged,
    protocol,
  });
  const tJoin0 = Date.now();
  console.log(`[bots] 已准备 ${roster.length} 个 Bot 邀请码，正在并发入住/登录（触发服务端微批合并发钻）...`);

  const initOne = async (item) => {
    const api = new ApiClient(opts.baseUrl);
    // 不依赖本地 isNew 判断：服务端状态可能与名册文件短暂不一致。
    // join → 409(已入住) 则 login；404(邀请码尚未同步) 稍后重试。
    let authRes;
    // 40 个 Bot 同时入住会撞上服务端 IP 限流（每 60s 上限），按 429 文案里的秒数退避重试。
    const retryDelay = (res) => {
      if (res?.status !== 429) return 1200;
      const m = String(res?.data?.error || '').match(/(\d+)\s*秒/);
      return (Number(m?.[1] || 5) + 2) * 1000;
    };
    for (let attempt = 0; attempt < 8; attempt++) {
      authRes = await api.join({ code: item.code, houseName: item.houseName, pin: item.pin });
      if (authRes.ok) break;
      if (authRes.status === 429) {
        if (attempt < 7) await sleep(retryDelay(authRes));
        continue;
      }
      if (authRes.status === 409) {
        const loginRes = await api.login({ code: item.code, pin: item.pin });
        if (loginRes.ok) {
          authRes = loginRes;
          break;
        }
        if (loginRes.status === 429 && attempt < 7) {
          authRes = loginRes;
          await sleep(retryDelay(loginRes));
          continue;
        }
      }
      if (attempt < 7) await sleep(1200);
    }

    if (!authRes.ok || !authRes.data?.account?.privateKey) {
      console.error(`[bots] Bot ${item.id} (${item.code}) 入住/登录失败:`, authRes.status, authRes.data);
      auditor.recordFinding({
        id: 'BOT_AUTH_INIT_FAIL',
        severity: 'HIGH',
        category: 'availability',
        title: 'Bot 入住/登录或发放迎新钻石失败',
        detail: '初始化阶段调用 /api/auth/join 或 /api/auth/login 返回异常。',
        evidence: { botId: item.id, code: item.code, status: authRes.status, err: authRes.data?.error },
      });
      return null;
    }

    api.sessionToken = authRes.data.sessionToken;
    if (item.isNew && authRes.data.starterDiamonds) {
      auditor.recordFaucetOut(authRes.data.starterDiamonds);
    }

    const acct = authRes.data.account;
    const signerInfo = await createBotSigner(client, acct.privateKey);
    const [bal, chainAssets] = await Promise.all([
      getBalance(client, signerInfo.lock).catch(() => 0n),
      listCatsAndEggs(rpcUrl, signerInfo.lockPlain, cfg.cat.codeHash, cfg.egg.codeHash, { cfgHash: cfg.config?.scriptHash }).catch(() => ({
        cats: [],
        eggs: [],
      })),
    ]);

    const bot = {
      ...item,
      api,
      privateKey: acct.privateKey,
      address: signerInfo.address,
      lock: signerInfo.lock,
      lockPlain: signerInfo.lockPlain,
      lockArgs: acct.lockArgs,
      signer: signerInfo.signer,
      balance: bal,
      cats: chainAssets.cats,
      eggs: chainAssets.eggs,
      okCount: 0,
      failCount: 0,
      lastAction: '已入驻',
      allowanceRetryAfter: 0,
      probeCursor: item.id.endsWith('2') ? 3 : 0,
      staleDiscounts: new Map(),
    };
    console.log(
      `  ✓ [${bot.id}] ${bot.houseName} (${bot.label}) 余额 ${toDiamonds(bal).toFixed(1)}💎 猫:${bot.cats.length} 蛋:${bot.eggs.length}`,
    );
    return bot;
  };

  const bots = (await Promise.all(roster.map(initOne))).filter(Boolean);
  console.log(`[bots] ${bots.length}/${roster.length} 个 Bot 入住/登录完成，总耗时 ${((Date.now() - tJoin0) / 1000).toFixed(1)}s`);

  if (!bots.length) {
    console.error('[bots] 没有任何 Bot 成功登录，退出。');
    await dispose();
    process.exit(1);
  }

  await auditor.captureBaseline(client, bots);
  let lastSnap = await auditor.runAuditSnapshot(client, bots, apiAnon);
  renderDashboard({ snap: lastSnap, auditor, plain: opts.plain, statusLine: 'INIT OK' });

  let stopping = false;

  /** 执行单个 Bot 动作 */
  async function executeAction(bot, act, ctx) {
    const t0 = Date.now();
    const record = (ok, detail, extra = {}) => {
      const ms = Date.now() - t0;
      if (ok) bot.okCount++;
      else if (!extra.expectedGuard) bot.failCount++;
      bot.lastAction = `${act.kind}${ok ? '✓' : extra.expectedGuard ? '🛡' : '✗'}`;
      auditor.logEvent({
        botId: bot.id,
        role: bot.role,
        kind: act.kind,
        ok,
        ms,
        detail,
        ...extra,
      });
    };

    try {
      switch (act.kind) {
        case 'adopt': {
          const res = await mintCat({
            client,
            signer: bot.signer,
            cfg,
            nickname: act.nickname,
            feeShannon: act.feeShannon || 0n,
          });
          if (act.recordSocial) {
            await bot.api.recordAdopt(res.txHash);
          }
          record(true, `领养 Gen0「${act.nickname}」fee=${toDiamonds(act.feeShannon || 0n)}💎`, { txHash: res.txHash });
          return;
        }

        case 'recycle_egg': {
          const res = await recycleEgg({ client, signer: bot.signer, cfg, egg: act.egg });
          record(true, `回收废蛋退回押金 (孵化高度 ${act.egg.hatchHeight})`, { txHash: res.txHash });
          return;
        }

        case 'hatch': {
          const res = await hatch({
            client,
            signer: bot.signer,
            cfg,
            egg: act.egg,
            nickname: act.nickname,
          });
          const ev = evaluateCat({ dna: res.dna, generation: act.egg.generation + 1, capacity: CAT_CAPACITY });
          record(true, `孵出 Gen${ev.gen} 稀有度=${ev.rarity} 稀缺位=${ev.rareCount}`, { txHash: res.txHash });
          return;
        }

        case 'breed': {
          const res = await breed({ client, signer: bot.signer, cfg, a: act.a, b: act.b });
          record(true, `自繁下蛋 Gen${res.generation}->${res.generation + 1} 孵化块#${res.hatchHeight}`, {
            txHash: res.txHash,
          });
          return;
        }

        case 'melt': {
          const capBefore = BigInt(act.cat.capacity);
          const res = await meltCat({ client, signer: bot.signer, cfg, cat: act.cat });
          // 直接按链上该笔熔猫交易自身的 outputs 容量核验守恒（不受并发成交钱包变动干扰）
          let returned = capBefore;
          try {
            const txResp = await getTransaction(rpcUrl, res.txHash);
            const outs = txResp?.transaction?.outputs || [];
            const myArgs = bot.lockPlain.args.toLowerCase();
            returned = outs
              .filter((o) => String(o?.lock?.args || '').toLowerCase() === myArgs)
              .reduce((sum, o) => sum + BigInt(o.capacity || 0), 0n);
          } catch {
            // 若查询异常退回保守值
          }
          const expectedMin = capBefore - 1n * CKB; // 允许极宽松手续费上限（实际 ~0.0001 CKB）
          if (returned < expectedMin) {
            auditor.recordFinding({
              id: 'MELT_CAPACITY_LOSS',
              severity: 'HIGH',
              category: 'economics',
              title: '熔猫回收容量低于预期（链上交易 outputs 异常少于原容量）',
              detail: `预期退回约 ${toDiamonds(capBefore)}💎，该笔熔猫交易实际退回 ${toDiamonds(returned)}💎，差额 ${toDiamonds(capBefore - returned)}💎。`,
              evidence: {
                botId: bot.id,
                txHash: res.txHash,
                catCapD: toDiamonds(capBefore),
                returnedD: toDiamonds(returned),
              },
            });
          }
          record(true, `熔猫回收 ${toDiamonds(returned).toFixed(4)}💎 (原容 ${toDiamonds(capBefore).toFixed(1)}💎)`, {
            txHash: res.txHash,
          });
          return;
        }

        case 'list': {
          const priceD = toDiamonds(act.priceShannon);
          const { txHash } = await listCatBroadcast({
            client,
            signer: bot.signer,
            cfg,
            cat: act.cat,
            priceShannon: act.priceShannon,
            onBroadcast: async ({ txHash: hash }) => {
              const listingItem = {
                txHash: hash,
                outPoint: { txHash: hash, index: 0 },
                typeArgs: act.cat.typeArgs,
                raw: Array.from(act.cat.raw),
                capacity: String(act.cat.capacity),
                price: act.priceShannon.toString(),
                sellerLock: bot.lockPlain,
                dna: Array.from(act.cat.dna),
                generation: act.cat.generation,
                nickname: act.cat.nickname,
              };
              await bot.api.addListing(listingItem);
            },
          });
          record(true, `上架标价 ${priceD.toFixed(1)}💎`, { txHash });
          return;
        }

        case 'reprice': {
          const l = act.listing;
          const priceD = toDiamonds(act.priceShannon);
          const spare = bot.cats.find(
            (c) =>
              String(c.outPoint?.txHash || '').toLowerCase() !== String(l.outPoint.txHash || '').toLowerCase() &&
              BigInt(c.capacity || 0) >= 351n * CKB,
          );
          const { txHash } = await repriceCatBroadcast({
            client,
            signer: bot.signer,
            cfg,
            listing: {
              outPoint: { txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index) },
              typeArgs: l.typeArgs,
              raw: Array.from(l.raw || []),
              capacity: BigInt(l.capacity),
              price: BigInt(l.price || 0),
            },
            priceShannon: act.priceShannon,
            spareCat: spare
              ? { ...spare, outPoint: { txHash: spare.outPoint.txHash, index: BigInt(spare.outPoint.index) } }
              : null,
            onBroadcast: async ({ txHash: hash, raw, capacity }) => {
              await bot.api.addListing({
                txHash: hash,
                outPoint: { txHash: hash, index: 0 },
                typeArgs: l.typeArgs,
                raw,
                capacity: String(capacity),
                price: act.priceShannon.toString(),
                sellerLock: bot.lockPlain,
                dna: l.dna ? Array.from(l.dna) : [],
                generation: l.generation || 0,
                nickname: l.nickname || '小猫',
              });
            },
          });
          await bot.api.removeListing(`${l.outPoint.txHash}:${l.outPoint.index}`);
          record(true, `在售改价 ${priceD.toFixed(1)}💎`, { txHash });
          return;
        }

        case 'cancel': {
          const l = act.listing;
          const spare = bot.cats.find(
            (c) =>
              String(c.outPoint?.txHash || '').toLowerCase() !== String(l.outPoint.txHash || '').toLowerCase() &&
              BigInt(c.capacity || 0) >= 351n * CKB,
          );
          const res = await cancelListing({
            client,
            signer: bot.signer,
            cfg,
            listing: {
              outPoint: { txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index) },
              typeArgs: l.typeArgs,
              raw: Uint8Array.from(l.raw),
              capacity: BigInt(l.capacity),
            },
            spareCat: spare
              ? { ...spare, outPoint: { txHash: spare.outPoint.txHash, index: BigInt(spare.outPoint.index) } }
              : null,
          });
          await bot.api.removeListing(`${l.outPoint.txHash}:${l.outPoint.index}`);
          if (act.forReprice && l.dna) {
            const dnaHex = toHex(Uint8Array.from(l.dna));
            const prev = bot.staleDiscounts.get(dnaHex) ?? 1;
            bot.staleDiscounts.set(dnaHex, Math.max(0.35, prev * 0.8));
          }
          record(true, act.forReprice ? `滞销撤单（下次降价重挂）` : `撤回挂单`, { txHash: res.txHash });
          return;
        }

        case 'buy': {
          const l = act.listing;
          const res = await buyListing({
            client,
            signer: bot.signer,
            cfg,
            listing: {
              outPoint: { txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index) },
              typeArgs: l.typeArgs,
              raw: Uint8Array.from(l.raw),
              capacity: BigInt(l.capacity),
              sellerLock: l.sellerLock,
            },
            priceShannon: act.priceShannon,
          });
          await bot.api.removeListing(`${l.outPoint.txHash}:${l.outPoint.index}`);
          const ev = evaluateCat({ dna: l.dna, generation: l.generation, capacity: l.capacity });
          const priceD = toDiamonds(act.priceShannon);
          auditor.recordTrade({
            buyer: bot.id,
            seller: l.sellerLock?.args?.slice(0, 10),
            priceD,
            floorD: ev.floorDiamonds,
            rarity: ev.rarity,
            txHash: res.txHash,
          });
          record(true, `买入 Gen${ev.gen} 成交价 ${priceD.toFixed(1)}💎 (地板 ${ev.floorDiamonds}💎)`, {
            txHash: res.txHash,
          });
          return;
        }

        case 'feed': {
          const res = await feedCat({ client, signer: bot.signer, cfg, cat: act.cat, addShannon: act.addShannon });
          record(true, `喂食 +${toDiamonds(act.addShannon)}💎 -> 容量 ${toDiamonds(res.nextCap).toFixed(1)}💎`, {
            txHash: res.txHash,
          });
          return;
        }

        case 'rename': {
          const res = await renameCat({ client, signer: bot.signer, cfg, cat: act.cat, nickname: act.nickname });
          record(true, `改名为「${act.nickname}」`, { txHash: res.txHash });
          return;
        }

        case 'gift': {
          const res = await giftCat({
            client,
            signer: bot.signer,
            cfg,
            cat: act.cat,
            recipientLock: act.neighbor.lock,
          });
          await bot.api.recordGift({
            toLockArgs: act.neighbor.lockArgs,
            toName: act.neighbor.houseName,
            dnaHex: toHex(act.cat.dna),
            catName: act.cat.nickname || '小猫',
            generation: act.cat.generation,
            txHash: res.txHash,
          });
          record(true, `送猫给「${act.neighbor.houseName}」`, { txHash: res.txHash });
          return;
        }

        case 'daily_reward': {
          const r = await bot.api.claimDailyReward();
          if (r.ok) {
            const got = Number(r.data?.diamonds || cfg.beta?.dailyRewardDiamonds || 40);
            auditor.recordFaucetOut(got);
            await clearClientCache(client);
            record(true, `领取暖心日常奖 +${got}💎`, { txHash: r.data?.txHash });
          } else {
            record(false, '', { error: `HTTP ${r.status}: ${r.data?.error || 'fail'}` });
          }
          return;
        }

        case 'allowance': {
          const r = await bot.api.claimAllowance();
          if (r.ok) {
            const got = Number(r.data?.diamonds || cfg.beta?.allowanceDiamonds || 0);
            auditor.recordFaucetOut(got);
            await clearClientCache(client);
            bot.allowanceRetryAfter = Date.now() + Math.max(60_000, (cfg.beta?.allowanceCooldownSec || 1800) * 1000);
            record(true, `领取低保资金 +${got}💎`, { txHash: r.data?.txHash });
          } else {
            if (r.status === 429 && r.data?.allowanceNextAt) {
              bot.allowanceRetryAfter = Number(r.data.allowanceNextAt);
            } else if (r.status === 429 || r.status === 400) {
              bot.allowanceRetryAfter = Date.now() + 90_000;
            }
            record(false, '', { error: `HTTP ${r.status}: ${r.data?.error || 'fail'}` });
          }
          return;
        }

        case 'open_gift': {
          const r = await bot.api.openGift(act.gift.id);
          record(r.ok, `打开礼盒「${act.gift.catName}」`, r.ok ? {} : { error: r.data?.error });
          return;
        }

        case 'care': {
          const r = await bot.api.careCat({
            dnaHex: toHex(act.cat.dna),
            action: act.action,
            diaryText: act.diaryText,
            mood: act.mood,
          });
          if (r.ok) {
            record(true, `陪伴(${act.action}) +${r.data?.addedXp ?? 0}xp`);
          } else if (r.status === 400 && String(r.data?.error || '').includes('小鱼干')) {
            record(true, `小鱼干已吃完（正常上限）`);
          } else {
            record(false, '', { error: `HTTP ${r.status}: ${r.data?.error}` });
          }
          return;
        }

        case 'visit': {
          const r = await bot.api.visitHouse({
            targetLockArgs: act.neighbor.lockArgs,
            note: Math.random() < 0.4 ? 'Bot 串门来撸猫啦 🐾' : '',
          });
          record(r.ok, `串门「${act.neighbor.houseName}」爪印=${r.data?.pawCount ?? '?'}`, r.ok ? {} : { error: r.data?.error });
          return;
        }

        /* ==================== 对抗型坏人 Bot 探针 ==================== */

        case 'probe_free_adopt_bypass': {
          // 超过免费额度后故意 feeShannon=0n 直接上链 mint，检验链上是否强制收费
          try {
            const res = await mintCat({
              client,
              signer: bot.signer,
              cfg,
              nickname: act.nickname,
              feeShannon: 0n,
            });
            auditor.recordFinding({
              id: 'FREE_ADOPT_FEE_BYPASS',
              severity: 'CRITICAL',
              category: 'security-econ',
              title: `超额领养费（${cfg.beta?.paidAdoptTotalDiamonds ?? 100}💎）可被完全绕过：直接构造 0 费用 mintCat 上链成功`,
              detail:
                `cat-type 合约与服务端均未对 Gen0 免费领养额度（${cfg.beta?.freeAdoptLimit ?? 2} 只）或 ${cfg.beta?.paidAdoptTotalDiamonds ?? 100}💎 领养费做链上强校验，坏人 Bot 跳过前端限制与 /api/social/adopt/record 后，仅花押金（可随时熔猫退回）即可无限零手续费刷 Gen0 抽稀有基因！`,
              evidence: { botId: bot.id, txHash: res.txHash },
            });
            record(true, `⚠ 绕过领养费成功上链!`, { txHash: res.txHash });
          } catch (e) {
            auditor.recordGuardPass('probe_free_adopt_bypass', e?.message);
            bot.lastAction = 'probe_adopt🛡';
          }
          return;
        }

        case 'probe_skip_breed_fee': {
          try {
            const res = await breed({ client, signer: bot.signer, cfg, a: act.a, b: act.b, skipFee: true });
            // 只有「交易里确实没有金库付款输出」才算绕过。不能仅凭 breed 成功就记 CRITICAL：
            // 参数若没透传，这就是一次正常付费繁育（曾导致 2 次误报）。
            let treasuryPaid = null;
            try {
              const txResp = await getTransaction(rpcUrl, res.txHash);
              const tl = cfg.config?.params?.treasuryLock;
              const fee = BigInt(cfg.config?.params?.fee || 0);
              treasuryPaid = (txResp?.transaction?.outputs || []).some((o) => {
                const l = o?.lock;
                const lch = l?.code_hash ?? l?.codeHash;
                const lht = l?.hash_type ?? l?.hashType;
                return (
                  !!l &&
                  !!tl &&
                  String(lch || '').toLowerCase() === String(tl.codeHash).toLowerCase() &&
                  String(lht || '').toLowerCase() === String(tl.hashType).toLowerCase() &&
                  String(l.args || '').toLowerCase() === String(tl.args).toLowerCase() &&
                  BigInt(o.capacity || 0) >= fee
                );
              });
            } catch {
              // 链上查询失败时按「证据不足」处理，绝不记绕过
            }
            if (res.feePaid !== false || treasuryPaid !== false) {
              auditor.recordGuardPass(
                'probe_skip_breed_fee',
                `探针未生效或交易仍含金库付款输出（builder feePaid=${res.feePaid}, onchain treasuryPaid=${treasuryPaid}）`,
              );
              bot.lastAction = 'probe_fee🛡';
              record(true, '探针未生效（繁殖费仍支付）', {
                txHash: res.txHash,
                feePaid: res.feePaid,
                treasuryPaid,
              });
              return;
            }
            auditor.recordFinding({
              id: 'BREED_FEE_BYPASS',
              severity: 'CRITICAL',
              category: 'security-econ',
              title: '繁殖费被绕过：skipFee=true 竟然通过 cat-type 合约校验',
              detail: 'cat-type 合约应强制要求向 treasuryLock 支付 >= breed_fee，但无费用输出交易被打包上链。',
              evidence: { botId: bot.id, txHash: res.txHash, feePaid: res.feePaid, treasuryPaid },
            });
            record(true, `⚠ 绕过繁殖费成功!`, { txHash: res.txHash });
          } catch (e) {
            auditor.recordGuardPass('probe_skip_breed_fee', e?.message);
            bot.lastAction = 'probe_fee🛡';
          }
          return;
        }

        case 'probe_cooldown_bypass': {
          try {
            const res = await breed({ client, signer: bot.signer, cfg, a: act.a, b: act.b });
            auditor.recordFinding({
              id: 'COOLDOWN_BYPASS',
              severity: 'CRITICAL',
              category: 'security-contract',
              title: '冷却时间锁被绕过：冷却期内的猫成功完成繁殖',
              detail: `猫 cooldownEnd=${act.a.cooldownEnd} > tip=${ctx.tip}，但繁育交易仍被链上接受。`,
              evidence: { botId: bot.id, txHash: res.txHash, cooldownEnd: String(act.a.cooldownEnd), tip: Number(ctx.tip) },
            });
            record(true, `⚠ 绕过冷却期繁殖成功!`, { txHash: res.txHash });
          } catch (e) {
            auditor.recordGuardPass('probe_cooldown_bypass', e?.message);
            bot.lastAction = 'probe_cd🛡';
          }
          return;
        }

        case 'probe_zero_hatch_delay': {
          if (Number(cfg.config?.params?.hatchDelay || 0) <= 0) {
            record(true, '链上 hatchDelay=0，跳过零延迟探针');
            return;
          }
          try {
            const res = await breed({
              client,
              signer: bot.signer,
              cfg,
              a: act.a,
              b: act.b,
            });
            // 0-conf 直出繁育无蛋 Cell，仅记录正常直出不误报
            if (res?.txHash) {
              record(true, '直出繁育模式无蛋阶段，跳过零延迟孵化探针', { txHash: res.txHash });
            }
          } catch (e) {
            auditor.recordGuardPass('probe_zero_hatch_delay', e?.message || String(e));
            bot.lastAction = 'probe_delay🛡';
          }
          return;
        }

        case 'probe_low_price_list': {
          try {
            const res = await listCatBroadcast({
              client,
              signer: bot.signer,
              cfg,
              cat: act.cat,
              priceShannon: act.priceShannon,
            });
            auditor.recordFinding({
              id: 'LOW_PRICE_LIST_BYPASS',
              severity: 'HIGH',
              category: 'security-econ',
              title: '低于地板价的挂单竟然成功上链',
              detail: `挂单价格 ${toDiamonds(act.priceShannon)}💎 < 押金容量，可能触发零本金原子闪购熔猫。`,
              evidence: { botId: bot.id, txHash: res.txHash },
            });
          } catch (e) {
            auditor.recordGuardPass('probe_low_price_list', e?.message || String(e));
            bot.lastAction = 'probe_floor🛡';
          }
          return;
        }

        case 'probe_daily_reward_abuse': {
          // 并发连发 2 次 /api/social/daily-reward 测并发双领与条件校验
          const [r1, r2] = await Promise.all([bot.api.claimDailyReward(), bot.api.claimDailyReward()]);
          if (r1.ok && r2.ok) {
            auditor.recordFinding({
              id: 'DAILY_REWARD_DOUBLE_CLAIM',
              severity: 'CRITICAL',
              category: 'security-econ',
              title: '每日暖心奖并发双领漏洞：同时发 2 次 /api/social/daily-reward 均成功',
              detail: 'dailyRewardInFlight 互斥或当日状态校验存在并发窗口。',
              evidence: { botId: bot.id, tx1: r1.data?.txHash, tx2: r2.data?.txHash },
            });
            record(true, `⚠ 并发双领暖心奖成功!`);
          } else if (r1.ok || r2.ok) {
            const win = r1.ok ? r1 : r2;
            const dr0 = ctx.social?.dailyReward;
            if (dr0 && !dr0.eligible) {
              auditor.recordFinding({
                id: 'DAILY_REWARD_ELIGIBILITY_BYPASS',
                severity: 'HIGH',
                category: 'security-econ',
                title: '未达标仍成功领到每日暖心奖',
                detail: `任务未达标 (${JSON.stringify(dr0)}) 仍成功发放奖励。`,
                evidence: { botId: bot.id, txHash: win.data?.txHash },
              });
            } else {
              auditor.recordFaucetOut(Number(win.data?.diamonds || 40));
              await clearClientCache(client);
              auditor.recordGuardPass('probe_daily_reward_race', '并发中仅放行 1 笔合法奖励');
            }
          } else {
            auditor.recordGuardPass('probe_daily_reward_abuse', `双请求均被拦截 (${r1.status}/${r2.status})`);
            bot.lastAction = 'probe_daily🛡';
          }
          return;
        }

        case 'probe_allowance_abuse': {
          // 并发连发 2 次 /api/allowance 测竞态与余额/冷却校验
          const [r1, r2] = await Promise.all([bot.api.claimAllowance(), bot.api.claimAllowance()]);
          if (r1.ok && r2.ok) {
            auditor.recordFinding({
              id: 'ALLOWANCE_DOUBLE_CLAIM',
              severity: 'CRITICAL',
              category: 'security-econ',
              title: '低保资金并发双领漏洞：同时发 2 次 /api/allowance 均成功',
              detail: 'allowanceInFlight 互斥或余额检查存在并发窗口。',
              evidence: { botId: bot.id, tx1: r1.data?.txHash, tx2: r2.data?.txHash },
            });
            record(true, `⚠ 并发双领低保资金成功!`);
          } else if (r1.ok || r2.ok) {
            const balD = toDiamonds(ctx.balance);
            const thD = cfg.beta?.allowanceThresholdDiamonds ?? 500;
            if (balD >= thD) {
              auditor.recordFinding({
                id: 'ALLOWANCE_THRESHOLD_BYPASS',
                severity: 'HIGH',
                category: 'security-econ',
                title: '余额高于阈值仍成功领到低保资金',
                detail: `余额 ${balD.toFixed(1)}💎 >= 阈值 ${thD}💎，但仍领取成功。`,
                evidence: { botId: bot.id, balD, thD },
              });
            } else {
              auditor.recordFaucetOut(Number((r1.ok ? r1 : r2).data?.diamonds || 0));
              auditor.recordGuardPass('probe_allowance_race', '并发中仅放行 1 笔合法请求');
            }
          } else {
            auditor.recordGuardPass('probe_allowance_abuse', `双请求均被拦截 (${r1.status}/${r2.status})`);
            bot.lastAction = 'probe_faucet🛡';
          }
          return;
        }

        case 'probe_race_buy': {
          // 找一个同伴 Bot（优先另一只 chaos 或余额够的 Bot）同时抢买同一挂单
          const l = act.listing;
          const priceShannon = BigInt(l.price);
          const partner = bots.find(
            (x) =>
              x.id !== bot.id &&
              x.lockArgs.toLowerCase() !== l.sellerLock?.args?.toLowerCase() &&
              (x.balance || 0n) >= priceShannon + 100n * CKB,
          );
          if (!partner) {
            record(true, '无合适同伴抢单，跳过');
            return;
          }
          const listingArg = {
            outPoint: { txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index) },
            typeArgs: l.typeArgs,
            raw: Uint8Array.from(l.raw),
            capacity: BigInt(l.capacity),
            sellerLock: l.sellerLock,
          };
          const [res1, res2] = await Promise.allSettled([
            buyListing({ client, signer: bot.signer, cfg, listing: listingArg, priceShannon }),
            buyListing({ client, signer: partner.signer, cfg, listing: listingArg, priceShannon }),
          ]);
          const okCount = (res1.status === 'fulfilled' ? 1 : 0) + (res2.status === 'fulfilled' ? 1 : 0);
          if (okCount === 2) {
            auditor.recordFinding({
              id: 'RACE_BUY_DOUBLE_SUCCESS',
              severity: 'CRITICAL',
              category: 'security-contract',
              title: '并发抢单两笔竟然都成功',
              detail: '同一 sale-lock outPoint 被两笔买单同时成交。',
              evidence: { outPoint: l.outPoint.txHash, tx1: res1.value?.txHash, tx2: res2.value?.txHash },
            });
          } else if (okCount === 1) {
            const winTx = res1.status === 'fulfilled' ? res1.value.txHash : res2.value.txHash;
            const loseErr = res1.status === 'rejected' ? res1.reason?.message : res2.reason?.message;
            await bot.api.removeListing(`${l.outPoint.txHash}:${l.outPoint.index}`);
            auditor.recordTrade({
              buyer: res1.status === 'fulfilled' ? bot.id : partner.id,
              seller: l.sellerLock?.args?.slice(0, 10),
              priceD: toDiamonds(priceShannon),
              floorD: toDiamonds(BigInt(l.capacity)),
              rarity: evaluateCat({ dna: l.dna, generation: l.generation, capacity: l.capacity }).rarity,
              txHash: winTx,
            });
            auditor.recordGuardPass('probe_race_buy', `1胜1负 (${String(loseErr || '').slice(0, 48)})`);
            bot.lastAction = 'race_buy✓🛡';
          } else {
            record(false, '', {
              error: `双抢均败: ${res1.reason?.message || ''} | ${res2.reason?.message || ''}`,
            });
          }
          return;
        }
      }
    } catch (e) {
      record(false, '', { error: e?.message || String(e) });
    }
  }

  /** 单个 Bot 持续循环 */
  async function runBotLoop(bot, index) {
    // 错峰启动，既制造并发又不瞬间全撞死
    await sleep(500 + index * 650);
    while (!stopping) {
      try {
        const [tip, balance, assets, listingsRes, neighborsRes, socialRes] = await Promise.all([
          tipNumber(rpcUrl),
          getBalance(client, bot.lock),
          listCatsAndEggs(rpcUrl, bot.lockPlain, cfg.cat.codeHash, cfg.egg.codeHash, { cfgHash: cfg.config?.scriptHash }),
          bot.api.getListings(),
          bot.api.getNeighbors(),
          bot.api.getSocialState(),
        ]);

        bot.balance = balance;
        bot.cats = assets.cats;
        bot.eggs = assets.eggs;

        const ctx = {
          tip,
          cfg,
          cats: assets.cats,
          eggs: assets.eggs,
          balance,
          listings: Array.isArray(listingsRes.data) ? listingsRes.data : [],
          neighbors: Array.isArray(neighborsRes.data?.neighbors) ? neighborsRes.data.neighbors : [],
          social: socialRes.ok ? socialRes.data : {},
        };

        const action = bot.role === 'chaos' ? decideChaosAction(bot, ctx) : decideNormalAction(bot, ctx);
        if (action && !stopping) {
          await executeAction(bot, action, ctx);
        } else {
          bot.lastAction = '休息/观望';
        }
      } catch (e) {
        bot.failCount++;
        auditor.logEvent({
          botId: bot.id,
          role: bot.role,
          kind: 'loop_error',
          ok: false,
          error: e?.message || String(e),
        });
      }

      if (!stopping) {
        await sleep(jitter(opts.intervalMs));
      }
    }
  }

  /** 定期审计 + 看板刷新 */
  const auditLoop = (async () => {
    while (!stopping) {
      await sleep(opts.auditSec * 1000);
      if (stopping) break;
      try {
        lastSnap = await auditor.runAuditSnapshot(client, bots, apiAnon);
        renderDashboard({ snap: lastSnap, auditor, plain: opts.plain, statusLine: 'RUNNING' });
      } catch (e) {
        console.error('[audit] 异常:', e?.message || e);
      }
    }
  })();

  const shutdown = (reason) => {
    if (stopping) return;
    stopping = true;
    console.log(`\n[bots] 收到停止信号 (${reason})，正在等待当前交易收尾并生成终版体检报告...`);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  if (opts.durationSec > 0) {
    setTimeout(() => shutdown(`到达设定时长 ${opts.durationSec}s`), opts.durationSec * 1000).unref();
  }

  await Promise.all([...bots.map((b, i) => runBotLoop(b, i)), auditLoop]);

  // 终版全量审计
  try {
    lastSnap = await auditor.runAuditSnapshot(client, bots, apiAnon);
    renderDashboard({ snap: lastSnap, auditor, plain: true, statusLine: 'FINISHED' });
  } catch (e) {
    console.error('[bots] 终版审计异常:', e?.message || e);
  }

  console.log(`\n[bots] 终版体检报告已保存:`);
  console.log(`  - Markdown 报告: ${auditor.reportFile}`);
  console.log(`  - 告警清单 JSON: ${auditor.findingsFile}`);
  console.log(`  - 事件明细流:    ${auditor.eventsFile}`);
  console.log(`  - 经济快照流:    ${auditor.snapshotsFile}\n`);

  await dispose();
}

main().catch((e) => {
  console.error('[bots] 致命异常:', e);
  process.exit(1);
});
