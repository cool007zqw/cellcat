// 暖暖猫舍（CellCat）— 游戏主界面
//
// 四个页签：猫舍 / 繁育 / 集市 / 我的
// 隐藏底层技术概念，专注温暖、清晰、安心的养猫体验。

import { renderCat } from './art5/cat.js';
import { traitsOf, expressedAllele, toHex, fromHex, derive } from './gene.js';
import { LOCI } from './loci.js';
import { listCatsAndEggs, listMarketListings, tipNumber, rpc, decodeCat, decodeEgg, isOfficialCatType, parseSaleLockArgs } from './chain.js';
import { CAT_CAPACITY, EGG_CAPACITY, initialCatName, unhex } from './catdata.js';
import {
  blocksToMs, expectedWaitSec, expectedWaitText, fmtWait,
  setBlockInterval, setWaitParams,
} from './wait.js';
import { cooldownBlocksFor, effectiveCooldownEnd, getSpendableBalance } from './tx-builder.js';
import {
  createClient,
  signerFromPrivateKey,
  walletInfo,
  mintCat,
  commitGenesisEgg,
  createSignersController,
  refreshCccWallets,
  isRealCccSigner,
  connectCccSigner,
  signCccMessage,
} from './wallet.js';
import { createSocialUI } from './social-ui.js';
import { createDecorUI } from './decor-ui.js';
import { createAlbumUI } from './album-ui.js';
import { createEntryUI } from './entry-ui.js';
import { createPedigreeUI } from './pedigree-ui.js';
import { createMarketActionsUI } from './market-actions-ui.js';
import {
  meltCat, signListCat, sendListCat, listCatBroadcast, cancelListing, buyListing, breed, breedDirect, hatch, recycleEgg,
  mintDirect, renameCat, feedCat, giftCat, clearClientCache, repriceCatBroadcast, prewarmChainState,
} from './actions.js';
import { ccc } from './vendor/ccc.js';
import {
  isMuted, toggleMute, playTap, playPageTurn, playChime, playMeow, playPurr, playCare,
  playReveal, playGiftOpen, playSuccess, playSoftErr,
} from './sfx.js';
import {
  personaOf, randomCuteName, hiddenSecretsOf, breedForecast, recommendPair,
  detectBirthMiracles, COLOR_GROUPS, matchColorGroup, ALBUM_AXES,
  WINDOW_THEMES, CARD_FRAMES, evaluateBonds, careProgress, chubbyTagOf,
  generateDiaryEntry, pickTravelDestination, TRAVEL_LUGGAGE,
  AFTERNOON_TEA_TREATS, LISTING_NOTE_PRESETS, LISTING_NOTE_PRESETS_EN, MOOD_OPTIONS, moodReplyOf,
  WINDOW_DECOR_ITEMS, evaluateUnlockedDecor, renderDecorSvg, buildWanderStory,
  defaultTraitFilter, hasTraitFilter, traitFilterLabel, evalTraitFilter,
  summarizeTraitCounts, findSharedRareGenes, traceGeneOrigins,
} from './persona.js';
import {
  renderPostcardDataUrl, DUO_SCENES, renderDuoPostcardDataUrl,
  renderFamilyTreePostcardDataUrl, triggerPngDownload,
} from './postcard.js';
import { isEn, pick, getLang, toggleLang, onLangChange, applyStaticI18n } from './i18n.js';

/* ------------------------------- 小工具 ------------------------------- */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const el = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};

/** 1 钻石 = 10 单位余额 */
const DIAMOND = 10 * 1e8;
const toDiamonds = (shannon) => Number(shannon) / DIAMOND;
const fromDiamonds = (d) => BigInt(Math.round(d * DIAMOND));
const fmtD = (shannon) => {
  const v = toDiamonds(shannon);
  if (!Number.isFinite(v)) return '0';
  if (v >= 1000) return Math.round(v).toLocaleString('zh-CN');
  if (v >= 10) return v.toFixed(1).replace(/\.0$/, '');
  return v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '') || '0';
};

const gemIcon = '<svg class="ic gem-ic"><use href="#i-gem"/></svg>';
const fmtGem = (shannon) => `${gemIcon} ${fmtD(shannon)}`;

const freeAdoptLimitOf = () => S.cfg?.beta?.freeAdoptLimit ?? 2;
const paidAdoptTotalOf = () => fromDiamonds(S.cfg?.beta?.paidAdoptTotalDiamonds ?? 100);
const adoptCountOf = () => {
  const rec = Number(S.social?.adoptCount || 0);
  const gen0Now = (S.cats || []).filter((c) => (c.generation || 0) === 0).length;
  return Math.max(rec, gen0Now);
};
const onChainGenesisFeeOf = () => BigInt(S.cfg?.config?.params?.genesisFee || 0);
const freeAdoptLeftOf = () => (onChainGenesisFeeOf() > 0n ? 0 : Math.max(0, freeAdoptLimitOf() - adoptCountOf()));
const adoptFeeOf = () => {
  const chainFee = onChainGenesisFeeOf();
  if (freeAdoptLeftOf() > 0) return chainFee;
  const total = paidAdoptTotalOf();
  const offChainFee = total > CAT_CAPACITY ? total - CAT_CAPACITY : 0n;
  return chainFee > offChainFee ? chainFee : offChainFee;
};
const adoptTotalOf = () => CAT_CAPACITY + adoptFeeOf();
/**
 * P5：领养价格说明统一从这里生成。链上 genesisFee > 0 时合约对每一只都强制收费，
 * 不存在「前 N 只免费」，文案必须如实说明。
 */
const adoptPriceText = () => {
  if (onChainGenesisFeeOf() > 0n) {
    return pick(
      `每只 ${fmtD(adoptTotalOf())} 钻（含 ${fmtD(CAT_CAPACITY)} 钻可退押金 + ${fmtD(adoptFeeOf())} 钻不可退领养费）`,
      `${fmtD(adoptTotalOf())} 💎 each (${fmtD(CAT_CAPACITY)} 💎 refundable deposit + ${fmtD(adoptFeeOf())} 💎 fee)`,
    );
  }
  return pick(
    `前 ${freeAdoptLimitOf()} 只免领养费，之后每只 ${fmtD(paidAdoptTotalOf())} 钻`,
    `First ${freeAdoptLimitOf()} fee-free, then ${fmtD(paidAdoptTotalOf())} 💎 each`,
  );
};
const breedFeeOf = () => BigInt(S.cfg?.config?.params?.fee || 0);
const breedTotalOf = () => EGG_CAPACITY + breedFeeOf();

// 三种展示风格统一走 wait.js 的 fmtWait，倒计时、长文案、打盹不再各算一套
const fmtDur = (ms) => fmtWait(ms, 'long');
const fmtClock = (ms) => fmtWait(ms, 'clock');
const fmtNapTime = (ms) => fmtWait(ms, 'nap');

const todayDateKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const genShort = (g) => (g === 0 ? pick('初代', 'Gen 0') : pick(`${g}代`, `G${g}`));
const genLong = (g) => (g === 0 ? pick('初代小猫', 'Gen 0 Kitty') : pick(`第 ${g} 代小猫`, `Gen ${g} Kitty`));

const opKey = (op) => `${op.txHash}:${op.index}`;
const sameCat = (a, b) => a && b && opKey(a.outPoint) === opKey(b.outPoint);

const greetingOf = () => {
  const h = new Date().getHours();
  if (h < 6) return pick('夜深了，小猫们睡得正香', 'Late night — the kitties are fast asleep');
  if (h < 11) return pick('早安，铲屎官', 'Good morning, kitty keeper');
  if (h < 14) return pick('午间阳光暖洋洋的', 'Warm midday sunshine');
  if (h < 18) return pick('午后时光，来摸摸小猫吧', 'Afternoon chill — time for kitty pats');
  return pick('晚安，来看看小猫们吧', 'Good evening — check on your kitties');
};

/* 小猫名字与邻居屋名：由 DNA 自然生成，链上仍是占位名时也显示丰富的出生名 */
const PLACEHOLDER = ['Adopted', 'Genesis', 'Kitten', 'Hatched', 'Baby', '喵', '无名', ''];
const nameOf = (cat) => {
  if (cat.nickname && !PLACEHOLDER.includes(cat.nickname)) return cat.nickname;
  return initialCatName(cat.dna);
};

const escHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const HOUSE_NAMES = ['橘子屋', '云朵铺', '奶糖居', '抹茶阁', '樱花亭', '松果院', '薄荷舍', '蜂蜜屋', '星光窗', '奶油巷', '栗子窝', '棉花屋'];
const HOUSE_NAMES_EN = ['Tangerine Den', 'Cloud Loft', 'Toffee House', 'Matcha Nook', 'Sakura Villa', 'Pinecone Yard', 'Mint Cottage', 'Honey Den', 'Starlight Sill', 'Creamery', 'Chestnut Nest', 'Cotton House'];
const neighborName = (args) => {
  const s = String(args || '').toLowerCase();
  if (s && S.profiles?.[s]) return escHtml(S.profiles[s]);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
  const pool = isEn() ? HOUSE_NAMES_EN : HOUSE_NAMES;
  return `${pick('邻居·', 'Neighbor · ')}${pool[h % pool.length]}`;
};

const shortHouseCode = (addr) => {
  const s = String(addr || '');
  if (!s) return '#0000';
  return `#${s.slice(-6).toUpperCase()}`;
};

const traitCache = new Map();
const traitsFor = (dna) => {
  const k = `${getLang()}:${toHex(dna)}`;
  if (!traitCache.has(k)) traitCache.set(k, traitsOf(dna));
  return traitCache.get(k);
};

const GRADES = [
  { min: 274, zh: '传说', en: 'Legend', cls: 'legend', stars: 5 },
  { min: 237, zh: '史诗', en: 'Epic', cls: 'epic', stars: 4 },
  { min: 204, zh: '稀有', en: 'Rare', cls: 'rare', stars: 3 },
  { min: 174, zh: '少见', en: 'Uncommon', cls: 'uncommon', stars: 2 },
  { min: 0, zh: '普通', en: 'Common', cls: 'common', stars: 1 },
];
const gradeOf = (rarity) => GRADES.find((g) => rarity >= g.min) || GRADES[GRADES.length - 1];
const gradeLabel = (g) => (isEn() ? g.en : g.zh);
const starScale = (n, total = 5) =>
  Array.from({ length: total }, (_, i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('');

function ribbonHtml(g, { showRare = false } = {}) {
  if (!g) return '';
  if (g.cls === 'legend') {
    return `<span class="ribbon legend"><svg class="ic crown-ic"><use href="#i-crown"/></svg><span class="ribbon-txt">${gradeLabel(g)}</span><i class="ribbon-gem" aria-hidden="true">✦</i></span>`;
  }
  if (g.cls === 'epic') {
    return `<span class="ribbon epic"><svg class="ic"><use href="#i-star"/></svg>${gradeLabel(g)}</span>`;
  }
  if (showRare && g.cls === 'rare') {
    return `<span class="ribbon rare"><svg class="ic"><use href="#i-sparkle"/></svg>${gradeLabel(g)}</span>`;
  }
  return '';
}

/** 把底层技术错误翻译成温和易懂的人话 */
function friendlyError(err) {
  const raw = String(err?.message || err || '');
  console.warn('[CellCat]', err);
  // 业务侧已经写好的中文原因（买入前链上核验、上架价格下限、撤单余额提示等）原样告诉玩家
  if (/已成交或已被撤回|已成交、已撤回|已拦截买入|不处于规范 sale-lock|挂单价格不能低于|撤单需要钱包|上架前请先|小猫名字/.test(raw)) {
    return raw;
  }
  // 服务端创世领养核验失败的具体原因原样告诉玩家，别再统一兜底成「没有办理成功」
  if (/超出免费领养限额|需向金库支付|创世领养使用的资金 Cell 尚未上链确认|链节点查询异常|无法核验创世领养交易|链配置暂不可用/.test(raw)) {
    return raw;
  }
  // 等待区块推进（孵化高度尚未到达）必须先于"孵化高度"类匹配，绝不能引导玩家回收猫蛋
  if (/区块头|请等待区块推进|header/i.test(raw)) {
    return pick(`猫蛋还差最后一点暖度，再等约 ${expectedWaitSec} 秒就能破壳啦`, `Egg is almost warm enough — hatches in ~${expectedWaitSec}s`);
  }
  if (/Immature/i.test(raw)) {
    return pick(`小猫还在休息冷却中，约 ${expectedWaitSec} 秒后再试哦`, `Kitty is still resting — try again in ~${expectedWaitSec}s`);
  }
  if (/RPC 429|429|操作太频繁/.test(raw)) {
    return pick(`刚刚请求有点多，猫舍正在喘口气，请约 ${expectedWaitSec} 秒后再试`, `Too many requests — please wait ~${expectedWaitSec}s`);
  }
  if (/等待区块确认|仍在办理中|not found|PoolRejected|unconfirmed/i.test(raw)) {
    return /等待区块确认/.test(raw) && !isEn() ? raw : pick(`上一步还在办理确认中，请约 ${expectedWaitSec} 秒后再试`, `Previous step is still confirming — retry in ~${expectedWaitSec}s`);
  }
  if (/OutPoint|Dead|Unknown|Spent|Duplicated|RBF|already|conflict/i.test(raw)) {
    return pick(`上一步还在办理中，请约 ${expectedWaitSec} 秒后再试`, `Previous step still in progress — retry in ~${expectedWaitSec}s`);
  }
  if (/改价不能低于|在售小猫不能直接降价/.test(raw)) {
    return raw;
  }
  if (/Insufficient|capacity|not enough|balance/i.test(raw)) {
    return pick(`钻石余额不太够啦，余额低于 ${S.cfg?.beta?.allowanceThresholdDiamonds || 200} 钻时可在「我」页面领低保资金哦`, `Insufficient diamonds — claim a beta allowance on the Me tab when below ${S.cfg?.beta?.allowanceThresholdDiamonds || 200} 💎`);
  }
  if (/fetch|network|502|503|不可达|ECONNREFUSED|Failed to fetch/i.test(raw)) {
    return pick('信号有点不稳定，暂时连不上猫舍，请稍后重试', 'Network unstable — unable to reach cattery, please retry');
  }
  if (/timeout|timed out/i.test(raw)) {
    return pick('等待时间稍长了些，请稍后刷新看看结果是否已生效', 'Timed out — please refresh to check if it completed');
  }
  if (/孵化高度|安全窗口|BadHatch|hatchHeight/i.test(raw)) {
    return pick('猫蛋还没到破壳时间，请刷新后稍等几个区块再试（猫蛋不会坏，不需要回收）', 'Egg isn’t ready to hatch yet — refresh and wait a few blocks');
  }
  if (/ScriptError|ValidationFailure|TransactionScriptError/i.test(raw)) {
    return pick('链上规则校验没有通过（可能小猫刚被移动或状态已变），请刷新后再试', 'On-chain validation failed (kitty state may have changed) — please refresh');
  }
  if (/input|DNA/i.test(raw)) {
    return pick('刚刚猫舍有点忙，请刷新后再试', 'Cattery was busy — please refresh and try again');
  }
  return pick('刚刚没有办理成功，请稍后再试一下', 'Action did not complete — please try again');
}

/* ------------------------------- 立绘渲染（插画风） ------------------------------- */

const svgCache = new Map();
const catArt = (dna, size) => {
  const k = `${toHex(dna)}@${size}`;
  if (!svgCache.has(k)) svgCache.set(k, renderCat(dna, { size }));
  return svgCache.get(k);
};

const catArtCutout = (dna, size) => {
  const k = `${toHex(dna)}@${size}:nobg`;
  if (!svgCache.has(k)) svgCache.set(k, renderCat(dna, { size, bg: false, shadow: true, clean: true }));
  return svgCache.get(k);
};

const eggArtFor = (dna) =>
  `./art2/cut/egg/${String(((dna?.[0] ?? 0) + (dna?.[1] ?? 0)) & 15).padStart(2, '0')}.webp`;

/* ------------------------------- 触感 / 提示 / 撒花 / 撸猫 ------------------------------- */

let toastTimer = 0;
function toast(msg, bad = false, duration = 2800) {
  vibrate(bad ? [24, 36, 24] : 10);
  if (bad) playSoftErr();
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast on' + (bad ? ' bad' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), duration);
}

/** 系统级「减少动态效果」优先：只压住点击反馈；我们的默认设置关的是常驻动画，点击动效照常 */
const systemReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const vibrate = (p) => {
  if (systemReducedMotion()) return;
  try { navigator.vibrate?.(p); } catch { /* 忽略 */ }
};

function confetti(n = 28, { gold = false } = {}) {
  if (systemReducedMotion()) return;
  const box = $('#confetti');
  const colors = gold
    ? ['#ffe484', '#f7be38', '#fff4c4', '#e59619', '#ffd15c', '#ffea9e']
    : ['#f08d6e', '#f5c062', '#82c59c', '#ee97b1', '#95a5e8', '#f9d98b'];
  for (let i = 0; i < n; i++) {
    const isStar = gold && i % 4 === 0;
    const p = el(isStar ? '<i class="gold-star">✦</i>' : '<i></i>');
    p.style.left = `${gold ? 6 + Math.random() * 88 : 10 + Math.random() * 80}%`;
    p.style.top = `${gold ? 12 + Math.random() * 30 : 20 + Math.random() * 24}%`;
    if (isStar) {
      p.style.color = colors[i % colors.length];
      p.style.fontSize = `${10 + Math.random() * 9}px`;
    } else {
      p.style.background = colors[i % colors.length];
      if (gold) {
        p.classList.add('gold-foil');
        const sz = 7 + Math.random() * 6;
        p.style.width = `${sz}px`;
        p.style.height = `${sz * (i % 2 === 0 ? 1 : 0.62)}px`;
      }
      if (i % 3 === 0) p.style.borderRadius = '50%';
    }
    p.style.animationDelay = `${Math.random() * (gold ? 0.55 : 0.34)}s`;
    p.style.setProperty('--sway', `${(Math.random() - 0.5) * (gold ? 68 : 44)}px`);
    box.appendChild(p);
    setTimeout(() => p.remove(), gold ? 2500 : 2100);
  }
}

const PET_SYMBOLS = ['♡', '✦', '♪'];
const PET_COLORS = ['#e47354', '#cb5c7e', '#d69224', '#4a966d'];
const PET_ANIMS = ['pet-squish', 'pet-nuzzle', 'pet-proud', 'pet-shy'];

/** 给猫图加上千猫千面的「摸一摸」互动（按性情/叫声定制台词、声音与微动效，并累计亲密度） */
function bindPettable(stageEl, artEl, dna = null, { onPet = null } = {}) {
  if (!stageEl || !artEl) return;
  const p = dna ? personaOf(dna) : null;
  const lines = p?.temper?.lines || (isEn()
    ? ['Purr purr~', 'Meow, so comfy', 'Nuzzles your palm', 'Have a happy day', 'Cuddle~']
    : ['呼噜呼噜～', '喵呜，好舒服', '蹭蹭你的手心', '今天也要开心呀', '贴贴～']);
  const animCls = p?.temper?.anim || 'pet-squish';
  let lastIdx = -1;
  artEl.addEventListener('click', (e) => {
    e.stopPropagation();
    vibrate(10);
    if (p) playMeow(p.voiceIdx);
    else playPurr();

    PET_ANIMS.forEach((cls) => artEl.classList.remove(cls));
    void artEl.offsetWidth;
    artEl.classList.add(animCls, 'pet-happy');
    clearTimeout(artEl._happyTimer);
    artEl._happyTimer = setTimeout(() => artEl.classList.remove('pet-happy'), 1300);

    stageEl.querySelectorAll('.purr-bubble').forEach((n) => n.remove());
    let i = Math.floor(Math.random() * lines.length);
    if (i === lastIdx) i = (i + 1) % lines.length;
    lastIdx = i;
    const bubble = el(`<span class="purr-bubble">${lines[i]}</span>`);
    stageEl.appendChild(bubble);
    setTimeout(() => bubble.remove(), 1450);

    const rect = stageEl.getBoundingClientRect();
    const cx = e.clientX ? e.clientX - rect.left : rect.width / 2;
    const cy = e.clientY ? e.clientY - rect.top : rect.height * 0.4;
    for (let k = 0; k < (systemReducedMotion() ? 0 : 3); k++) {
      const sym = PET_SYMBOLS[(i + k) % PET_SYMBOLS.length];
      const h = el(`<span class="float-heart">${sym}</span>`);
      h.style.left = `${Math.max(16, Math.min(rect.width - 16, cx + (k - 1) * 18))}px`;
      h.style.top = `${Math.max(12, cy - 8)}px`;
      h.style.color = PET_COLORS[(i + k) % PET_COLORS.length];
      h.style.animationDelay = `${k * 0.08}s`;
      h.style.setProperty('--dx', `${(k - 1) * 18 + (Math.random() - 0.5) * 12}px`);
      stageEl.appendChild(h);
      setTimeout(() => h.remove(), 1200);
    }

    onPet?.();
  });
}

/* ------------------------------- 温和等待仪式（防连点 + 零闪烁 + 可收起至顶部） ------------------------------- */

let pendingTimer = 0;
let pendingIdSeq = 0;

const PENDING_ICONS = {
  adopt: 'i-paw',
  breed: 'i-heart',
  hatch: 'i-egg',
  shop: 'i-bell',
  cloud: 'i-compass',
  gift: 'i-gift',
};
const PENDING_SCENE_CLS = {
  adopt: '',
  breed: 'nest',
  hatch: 'egg',
  shop: 'shop',
  cloud: 'cloud',
  gift: 'nest',
};

const fmtTimeHM = (ts) => {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function pendingProgress(p) {
  const sec = Math.max(0, Math.floor((Date.now() - p.startedAt) / 1000));
  const totalSteps = Math.max(1, p.steps?.length || 3);
  const curNo = Math.min(totalSteps, (p.stepIndex || 0) + 1);
  const pct = p.stepIndex === 0 ? 28 : p.stepIndex === 1 ? Math.min(86, 48 + sec * 0.76) : 96;
  // 预计等待来自 wait.js：区块间隔 × 当前等待参数算出的同一个数字
  const etaText = sec < expectedWaitSec
    ? pick(`预计等待 ${expectedWaitSec} 秒`, `Est. ${expectedWaitSec}s`)
    : pick(`预计即将完成 · 已等 ${sec} 秒`, `Almost done · ${sec}s elapsed`);
  const calmTip =
    sec < expectedWaitSec
      ? pick(`步骤 ${curNo}/${totalSteps} · 可随时切到后台继续逛`, `Step ${curNo}/${totalSteps} · Safe to minimize & browse`)
      : pick(`步骤 ${curNo}/${totalSteps} · 链上确认稍慢，切到后台不会中断`, `Step ${curNo}/${totalSteps} · Confirming on-chain, safe to minimize`);
  return { sec, pct, etaText, calmTip };
}

/** 统一等待态三件套：预计耗时 + 进度条 + 可后台继续（保留轻点撒花瓣彩蛋） */
function mountPendingModal(p) {
  const host = $('#pending');
  if (!p) {
    unmountPendingModal();
    return;
  }
  const { pct, etaText, calmTip } = pendingProgress(p);
  const icon = PENDING_ICONS[p.scene || 'adopt'] || 'i-paw';
  const sceneCls = PENDING_SCENE_CLS[p.scene || 'adopt'] || '';
  const curStep = p.steps[Math.min(p.stepIndex, p.steps.length - 1)] || pick('准备中…', 'Preparing…');

  host.classList.remove('minimizing');
  host.innerHTML = `
    <div class="pending-card pending-interactive" id="pending-card-tap">
      <button class="pending-min" type="button" id="pending-min-x" aria-label="${pick('收起到顶部', 'Minimize')}" title="${pick('收起到顶部', 'Minimize')}">
        <svg class="ic"><use href="#i-minus"/></svg>
      </button>
      <div class="pending-scene ${sceneCls}">
        <span class="orbit"></span>
        <span class="pending-courier"><svg class="ic"><use href="#${icon}"/></svg></span>
      </div>
      <h3 class="pending-title">${escHtml(p.title)}</h3>
      <span class="pending-eta"><svg class="ic"><use href="#i-clock"/></svg><span id="pending-eta">${escHtml(etaText)}</span></span>
      <div class="pending-bar"><i id="pending-bar-fill" style="width:${pct.toFixed(0)}%"></i></div>
      <p class="pending-calm-note"><b id="pending-step-now">${escHtml(curStep)}</b><br><span id="pending-tip">${escHtml(calmTip)}</span></p>
      <button class="pending-min-btn" type="button" id="pending-min-btn">${pick('先去逛逛（后台继续）', 'Browse in Background')}</button>
    </div>`;
  host.hidden = false;
  host.querySelector('#pending-min-x').onclick = (e) => { e.stopPropagation(); minimizePending(); };
  host.querySelector('#pending-min-btn').onclick = (e) => { e.stopPropagation(); minimizePending(); };
  const card = host.querySelector('#pending-card-tap');
  card.onclick = (e) => {
    if (e.target.closest('button')) return;
    playTap();
    vibrate(6);
    const rect = card.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    for (let k = 0; k < 3; k++) {
      const sym = ['♡', '✦', '♪'][k % 3];
      const h = el(`<span class="float-heart">${sym}</span>`);
      h.style.left = `${cx + (k - 1) * 14}px`;
      h.style.top = `${cy - 6}px`;
      h.style.color = PET_COLORS[(Math.floor(Math.random() * 6) + k) % PET_COLORS.length];
      h.style.setProperty('--dx', `${(k - 1) * 16}px`);
      card.appendChild(h);
      setTimeout(() => h.remove(), 1100);
    }
  };
}

/** 原地更新进度条、预计耗时与阶段，不重建 DOM */
function updatePendingModal(p) {
  const host = $('#pending');
  if (!p || host.hidden) return;
  const { pct, etaText, calmTip } = pendingProgress(p);

  const fill = $('#pending-bar-fill', host);
  if (fill) fill.style.width = `${pct.toFixed(0)}%`;

  const etaEl = $('#pending-eta', host);
  if (etaEl && etaEl.textContent !== etaText) etaEl.textContent = etaText;

  const tipEl = $('#pending-tip', host);
  if (tipEl && tipEl.textContent !== calmTip) tipEl.textContent = calmTip;

  const stepEl = $('#pending-step-now', host);
  const curStep = p.steps[Math.min(p.stepIndex, p.steps.length - 1)] || pick('准备中…', 'Preparing…');
  if (stepEl && stepEl.textContent !== curStep) stepEl.textContent = curStep;
}

function unmountPendingModal() {
  const host = $('#pending');
  host.classList.remove('minimizing');
  host.hidden = true;
  host.innerHTML = '';
}

function minimizePending() {
  if (!S.pending || S.pendingMinimized) return;
  S.pendingMinimized = true;
  closeSheet(true);
  syncChrome();

  const host = $('#pending');
  const card = host.querySelector('.pending-card');
  const chip = $('#hud-tasks');
  if (card && chip && !chip.hidden) {
    const cr = card.getBoundingClientRect();
    const tr = chip.getBoundingClientRect();
    if (cr.width > 0 && tr.width > 0) {
      const dx = (tr.left + tr.width / 2) - (cr.left + cr.width / 2);
      const dy = (tr.top + tr.height / 2) - (cr.top + cr.height / 2);
      card.style.setProperty('--fly-x', `${dx.toFixed(1)}px`);
      card.style.setProperty('--fly-y', `${dy.toFixed(1)}px`);
    }
  }

  void host.offsetWidth;
  host.classList.add('minimizing');
  vibrate(8);

  setTimeout(() => {
    if (chip && !chip.hidden) {
      chip.classList.remove('absorb');
      void chip.offsetWidth;
      chip.classList.add('absorb');
      setTimeout(() => chip.classList.remove('absorb'), 460);
    }
  }, 300);

  setTimeout(() => {
    if (S.pendingMinimized || !S.pending) unmountPendingModal();
  }, 400);
}

function expandPending() {
  if (!S.pending) return;
  S.pendingMinimized = false;
  closeSheet(true);
  mountPendingModal(S.pending);
  syncChrome();
}

function updateActivitySheetLive() {
  if (!S.activitySheetOpen || $('#sheet').hidden || !S.pending) return;
  const p = S.pending;
  const { sec, pct } = pendingProgress(p);
  const body = $('#sheet-body');
  const stepEl = $('#act-live-step', body);
  if (stepEl) stepEl.textContent = `${pick('步骤', 'Step')} ${p.stepIndex + 1}/${p.steps.length} · ${p.steps[p.stepIndex] || ''}`;
  const barEl = $('#act-live-bar', body);
  if (barEl) barEl.style.width = `${pct.toFixed(0)}%`;
  const secEl = $('#act-live-sec', body);
  if (secEl) secEl.textContent = pick(`已等待 ${sec} 秒`, `${sec}s elapsed`);
}

function openActivitySheet() {
  S.unreadDone = 0;
  S.glowUntil = 0;
  S.activitySheetOpen = true;
  syncChrome();

  const p = S.pending;
  const runningHtml = p
    ? (() => {
        const { sec, pct } = pendingProgress(p);
        const icon = PENDING_ICONS[p.scene || 'adopt'] || 'i-paw';
        return `
          <div class="act-section">
            <div class="act-head"><span>${pick('正在进行中（1）', 'In Progress (1)')}</span></div>
            <div class="act-list">
              <div class="act-card running">
                <span class="act-ico"><svg class="ic"><use href="#${icon}"/></svg></span>
                <div class="act-body">
                  <div class="act-top">
                    <b>${escHtml(p.title)}</b>
                    <span class="act-time">${fmtTimeHM(p.startedAt)}</span>
                  </div>
                  <p class="act-sub" id="act-live-step">${pick('步骤', 'Step')} ${p.stepIndex + 1}/${p.steps.length} · ${escHtml(p.steps[p.stepIndex] || '')}</p>
                  <div class="act-bar"><i id="act-live-bar" style="width:${pct.toFixed(0)}%"></i></div>
                  <div class="act-foot">
                    <small id="act-live-sec">${pick(`已等待 ${sec} 秒`, `${sec}s elapsed`)}</small>
                    <button class="act-go" type="button" data-expand-pending>${pick('展开进度卡', 'Expand')}</button>
                  </div>
                </div>
              </div>
            </div>
          </div>`;
      })()
    : '';

  const queuedHtml = S.queue.length
    ? `
      <div class="act-section">
        <div class="act-head"><span>${pick(`排队等待中（${S.queue.length}）`, `Queued (${S.queue.length})`)}</span></div>
        <div class="act-list">
          ${S.queue.map(({ entry: q }, idx) => {
            const icon = PENDING_ICONS[q.scene || 'adopt'] || 'i-paw';
            return `
              <div class="act-card queued">
                <span class="act-ico"><svg class="ic"><use href="#${icon}"/></svg></span>
                <div class="act-body">
                  <div class="act-top">
                    <b>${escHtml(q.doneTitle || q.title)}</b>
                    <span class="act-time">${pick(`第 ${idx + 1} 位`, `#${idx + 1}`)}</span>
                  </div>
                  <p class="act-sub">${escHtml(q.desc)}</p>
                  <div class="act-foot">
                    <small>${pick('上一项完成后自动开始', 'Starts after previous finishes')}</small>
                    <button class="act-go" type="button" data-cancel-q="${q.id}">${pick('取消排队', 'Cancel')}</button>
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>`
    : '';

  const doneHtml = S.activities.length
    ? `
      <div class="act-section">
        <div class="act-head">
          <span>${pick(`已完成（${S.activities.length}）`, `Completed (${S.activities.length})`)}</span>
          <button type="button" data-clear-acts>${pick('清空记录', 'Clear')}</button>
        </div>
        <div class="act-list">
          ${S.activities.map((a) => `
            <div class="act-card ${a.status}" data-act-item="${a.id}" role="button" tabindex="0">
              <span class="act-ico"><svg class="ic"><use href="#${a.kind === 'sold' ? 'i-gem' : a.status === 'done' ? 'i-check' : 'i-help'}"/></svg></span>
              <div class="act-body">
                <div class="act-top">
                  <b>${escHtml(a.doneTitle || a.title)}</b>
                  <span class="act-time">${fmtTimeHM(a.finishedAt)}</span>
                </div>
                <p class="act-sub">${escHtml(a.summary)}</p>
                ${a.actionLabel ? `<div class="act-foot"><small></small><span class="act-go sage">${escHtml(a.actionLabel)}</span></div>` : ''}
              </div>
            </div>`).join('')}
        </div>
      </div>`
    : `<div class="act-section"><p class="tiny" style="text-align:center;padding:12px 0">${pick('还没有已完成的记录', 'No completed activity yet')}</p></div>`;

  openSheet(`
    ${sheetHead(pick('猫舍记事本', 'Cattery Activity'))}
    ${runningHtml}
    ${queuedHtml}
    ${doneHtml}
  `, { isActivity: true });

  const body = $('#sheet-body');
  const exp = body.querySelector('[data-expand-pending]');
  if (exp) exp.onclick = expandPending;

  body.querySelectorAll('[data-cancel-q]').forEach((btn) => {
    btn.onclick = () => {
      const id = Number(btn.dataset.cancelQ);
      const idx = S.queue.findIndex((x) => x.entry.id === id);
      if (idx >= 0) {
        const [removed] = S.queue.splice(idx, 1);
        removed.resolve({ ok: false, canceled: true });
        render();
        toast(pick(`已取消「${removed.entry.doneTitle}」的排队`, `Canceled "${removed.entry.doneTitle}"`));
        if (S.pending || S.queue.length || S.activities.length) openActivitySheet();
        else closeSheet(true);
      }
    };
  });

  const clr = body.querySelector('[data-clear-acts]');
  if (clr) {
    clr.onclick = () => {
      S.activities = [];
      syncChrome();
      if (!S.pending && !S.queue.length) closeSheet(true);
      else openActivitySheet();
    };
  }

  body.querySelectorAll('[data-act-item]').forEach((card) => {
    const trigger = () => {
      const id = Number(card.dataset.actItem);
      const item = S.activities.find((x) => x.id === id);
      S.activities = S.activities.filter((x) => x.id !== id);
      syncChrome();
      if (item?.onAction) {
        closeSheet(true);
        item.onAction();
      } else if (S.pending || S.queue.length || S.activities.length) {
        openActivitySheet();
      } else {
        closeSheet(true);
      }
    };
    card.onclick = trigger;
    card.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        trigger();
      }
    };
  });
}

function hasTargetConflict({ kind = '', targets = {} }) {
  const active = allActivePending();
  if (kind === 'adopt' && active.some((p) => p.kind === 'adopt')) return true;
  if (targets.eggKey && active.some((p) => p.targets?.eggKey === targets.eggKey)) return true;
  if (targets.listingKey && active.some((p) => p.targets?.listingKey === targets.listingKey)) return true;
  if (targets.catKeys?.length) {
    for (const k of targets.catKeys) {
      if (active.some((p) => p.targets?.catKeys?.includes(k))) return true;
    }
  }
  return false;
}

function drainQueue() {
  if (S.pending || !S.queue.length) return;
  const next = S.queue.shift();
  startPendingJob(next);
}

async function startPendingJob(job) {
  const { entry, task, resolve } = job;
  entry.startedAt = Date.now();
  S.pending = entry;
  S.pendingMinimized = !!entry.startMinimized;
  render();
  if (!S.pendingMinimized) {
    mountPendingModal(entry);
  } else if (S.activitySheetOpen && !$('#sheet').hidden) {
    openActivitySheet();
  }

  clearInterval(pendingTimer);
  pendingTimer = setInterval(() => {
    if (!S.pending) return;
    if (!S.pendingMinimized) updatePendingModal(S.pending);
    updateActivitySheetLive();
  }, 1000);

  const setStage = (stageOrIdx) => {
    if (!S.pending || S.pending.id !== entry.id) return;
    const idx =
      typeof stageOrIdx === 'number'
        ? stageOrIdx
        : stageOrIdx === 'prepare'
          ? 0
          : stageOrIdx === 'confirm'
            ? 1
            : 2;
    if (idx !== S.pending.stepIndex) {
      S.pending.stepIndex = idx;
      if (!S.pendingMinimized) updatePendingModal(S.pending);
      updateActivitySheetLive();
    }
  };

  try {
    const result = await task(setStage);
    const wasMinimized = S.pendingMinimized;
    clearInterval(pendingTimer);
    pendingTimer = 0;
    S.pending = null;
    S.pendingMinimized = false;
    unmountPendingModal();
    resolve({ ok: true, result, wasMinimized, entry });
  } catch (e) {
    const msg = friendlyError(e);
    const wasMinimized = S.pendingMinimized;
    clearInterval(pendingTimer);
    pendingTimer = 0;
    S.pending = null;
    S.pendingMinimized = false;
    unmountPendingModal();
    recordActivity({
      id: entry.id,
      scene: entry.scene,
      title: entry.title,
      doneTitle: `${entry.doneTitle}${pick('（未完成）', ' (Incomplete)')}`,
      status: 'fail',
      summary: msg,
      finishedAt: Date.now(),
    }, { gentleGlow: wasMinimized });
    render();
    toast(msg, true, 3600);
    resolve({ ok: false, error: e, wasMinimized });
  } finally {
    if (S.queue.length) setTimeout(drainQueue, 120);
  }
}

/** 统一管理所有需要等待的猫舍操作：支持多事件顺序排队 + 防重复提交同一目标 + 零闪烁进度 */
function runPending({ scene, kind = '', targets = {}, title, doneTitle, desc, steps }, task) {
  if (hasTargetConflict({ kind, targets })) {
    toast(pick('这项操作已经在办理队列里啦，马上就好', 'This action is already queued — almost ready'), false, 2400);
    return Promise.resolve({ ok: false, busy: true });
  }

  const entry = {
    id: ++pendingIdSeq,
    scene,
    kind,
    targets,
    title,
    doneTitle: doneTitle || title,
    desc,
    steps,
    stepIndex: 0,
    startedAt: Date.now(),
    startMinimized: false,
  };

  return new Promise((resolve) => {
    const job = { entry, task, resolve };
    if (!S.pending) {
      startPendingJob(job);
      return;
    }
    entry.startMinimized = true;
    S.queue.push(job);
    if (!S.activitySheetOpen) closeSheet(true);
    render();
    if (S.activitySheetOpen && !$('#sheet').hidden) openActivitySheet();
    const chip = $('#hud-tasks');
    if (chip && !chip.hidden) {
      chip.classList.remove('pop');
      void chip.offsetWidth;
      chip.classList.add('pop');
    }
    toast(pick(`已加入队列：「${entry.doneTitle}」将在上一项完成后自动开始`, `Queued: "${entry.doneTitle}" will start automatically next`), false, 3000);
  });
}

function recordActivity(item, { gentleGlow = false, briefGlow = false } = {}) {  S.activities.unshift(item);
  if (S.activities.length > 20) S.activities.length = 20;
  if (S.activitySheetOpen && !$('#sheet').hidden) {
    syncChrome();
    openActivitySheet();
    return;
  }
  if (gentleGlow) {
    S.unreadDone += 1;
  } else if (briefGlow) {
    S.glowUntil = Date.now() + 4500;
    setTimeout(() => syncChrome(), 4600);
  }
  syncChrome();
}

/** 迎新类操作成功后直接移除完成记录，不再要求用户去通知列表里点一次 */
function clearActivity(id) {
  const before = S.activities.length;
  S.activities = S.activities.filter((x) => x.id !== id);
  if (S.activities.length === before) return;
  if (!S.pending) S.glowUntil = 0;
  if (S.activitySheetOpen && !$('#sheet').hidden && !S.pending && !S.queue.length) {
    closeSheet(true);
    syncChrome();
    return;
  }
  syncChrome();
  if (S.activitySheetOpen && !$('#sheet').hidden) openActivitySheet();
}

/** 温暖迎新（小猫直接弹出 + 隐藏款觉醒标注 + 快捷起名与晒娃卡） */
function reveal({
  dna,
  kicker = pick('新伙伴来啦', 'New Kitty Arrived!'),
  sub = '',
  quote = '',
  parentADna = null,
  parentBDna = null,
  eggHatch = false,
  onView,
  onRename,
  onShare,
  onClose,
}) {
  const g = gradeOf(traitsFor(dna).rarity);
  const isLegend = g.cls === 'legend';
  const p = personaOf(dna);
  const name = nameOf({ dna });
  const warmQuote = quote || pick(`「${name}」（${p.temper.name} · ${p.voice}）探出毛茸茸的小脑袋，好奇地看着你～`, `"${name}" (${p.temper.name} · ${p.voice}) peeked its fluffy head out and looked at you curiously~`);
  const miracles = detectBirthMiracles(dna, parentADna, parentBDna);
  const miracleBadges = [];
  if (miracles.mutations.length) {
    miracleBadges.push(pick(`🌟 基因奇迹：变异出「${miracles.mutations[0].zh}·${miracles.mutations[0].val}」`, `🌟 Miracle: Mutated "${miracles.mutations[0].zh} · ${miracles.mutations[0].val}"`));
  }
  if (miracles.awakenings.length) {
    miracleBadges.push(pick(`✨ 隐藏款觉醒：返祖出「${miracles.awakenings[0].zh}·${miracles.awakenings[0].val}」`, `✨ Awakened: "${miracles.awakenings[0].zh} · ${miracles.awakenings[0].val}"`));
  }
  const miracleHtml = miracleBadges.map((txt) => `<div class="miracle-pill">${txt}</div>`).join('');
  const legendSparksHtml = isLegend
    ? `<span class="reveal-sparks" aria-hidden="true">${[
        ['12%', '16%', '0s', '14px', '✦'],
        ['84%', '14%', '.35s', '13px', '✦'],
        ['6%', '54%', '.7s', '11px', '✧'],
        ['92%', '52%', '.2s', '15px', '✦'],
        ['18%', '84%', '.55s', '12px', '✧'],
        ['82%', '82%', '.9s', '13px', '✦'],
        ['50%', '4%', '.45s', '14px', '✦'],
        ['30%', '22%', '1.1s', '9px', '•'],
        ['72%', '24%', '.8s', '10px', '•'],
        ['24%', '68%', '1.25s', '9px', '•'],
        ['76%', '70%', '.15s', '10px', '•'],
        ['50%', '92%', '.65s', '11px', '✧'],
      ]
        .map(([l, t, d, sz, ch]) => `<i style="left:${l};top:${t};animation-delay:${d};font-size:${sz}">${ch}</i>`)
        .join('')}</span>`
    : '';
  const hatchTipText = isLegend
    ? pick('✨ 蛋壳泛起璀璨金光，里面似乎藏着传说级小家伙…', '✨ Golden light shimmers from the shell — a Legendary kitty awaits…')
    : pick('蛋壳轻轻摇晃，小宝宝马上要探头啦…', 'The shell is wobbling — a kitten is about to peek out…');

  const box = el(`
    <div class="reveal ${isLegend ? 'is-legend' : ''} ${eggHatch ? 'is-hatching' : 'is-revealed'}">
      ${isLegend ? '<span class="reveal-gold-flash" aria-hidden="true"></span>' : ''}
      <div class="reveal-inner">
        <div class="reveal-stage">
          <span class="reveal-rays"></span>
          ${isLegend ? '<span class="reveal-rays-sub" aria-hidden="true"></span><span class="reveal-halo" aria-hidden="true"></span><span class="reveal-ring" aria-hidden="true"></span><span class="reveal-ring ring-2" aria-hidden="true"></span>' : ''}
          ${isLegend && eggHatch ? '<span class="reveal-egg-glow" aria-hidden="true"></span>' : ''}
          ${legendSparksHtml}
          ${eggHatch ? `<img class="reveal-egg" src="${eggArtFor(dna)}" alt="${pick('摇晃的猫蛋', 'Wobbling egg')}" />` : ''}
          <div class="reveal-cat" ${eggHatch ? 'hidden' : ''}>
            ${catArt(dna, 212)}
          </div>
        </div>
        ${eggHatch ? `<div class="reveal-hatching-tip">${hatchTipText}</div>` : ''}
        <div class="reveal-info" ${eggHatch ? 'hidden' : ''}>
          ${isLegend ? `<div class="reveal-legend-banner"><svg class="ic"><use href="#i-crown"/></svg><span>${pick('传说降临 · 稀世奇遇', 'LEGENDARY ARRIVAL')}</span><i aria-hidden="true">✦</i></div>` : ''}
          ${miracleHtml}
          <div class="reveal-kicker">${kicker}</div>
          <div class="reveal-title">${name}</div>
          <div class="reveal-quote">${warmQuote}</div>
          <div class="reveal-sub">${sub}</div>
          <span class="reveal-badge g-${g.cls}"><span class="rar">${starScale(g.stars)}</span>${gradeLabel(g)} · ${p.temper.name}</span>
        </div>
        <div class="reveal-actions" ${eggHatch ? 'hidden' : ''}>
          <button class="btn primary wide" data-act="view">${pick('去摸摸它', 'Pet Kitty')}</button>
          <div style="display:flex;gap:8px;width:100%">
            ${onRename ? `<button class="btn" style="flex:1" data-act="rename"><svg class="ic"><use href="#i-edit"/></svg>${pick('给它起个名', 'Name Kitty')}</button>` : ''}
            ${onShare ? `<button class="btn" style="flex:1" data-act="share"><svg class="ic"><use href="#i-camera"/></svg>${pick('生成晒猫卡', 'Share Card')}</button>` : ''}
          </div>
          <button class="btn ghost wide" data-act="ok">${pick('先逛逛猫舍', 'Browse Cattery')}</button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(box);
  vibrate(isLegend ? [16, 40, 20, 40, 30] : [10, 40, 12]);

  let closed = false;
  const timers = [];
  const close = () => {
    if (closed) return;
    closed = true;
    timers.forEach(clearTimeout);
    box.classList.add('out');
    setTimeout(() => box.remove(), 300);
    onClose?.();
  };

  const showCatNow = () => {
    if (closed) return;
    const eggImg = box.querySelector('.reveal-egg');
    const eggGlow = box.querySelector('.reveal-egg-glow');
    const tipEl = box.querySelector('.reveal-hatching-tip');
    const catEl = box.querySelector('.reveal-cat');
    const infoEl = box.querySelector('.reveal-info');
    const actEl = box.querySelector('.reveal-actions');
    if (eggImg) eggImg.remove();
    if (eggGlow) eggGlow.remove();
    if (tipEl) tipEl.remove();
    box.classList.remove('is-hatching');
    box.classList.add('is-revealed');
    if (catEl) catEl.hidden = false;
    if (infoEl) infoEl.hidden = false;
    if (actEl) actEl.hidden = false;
    confetti(isLegend ? 64 : g.stars >= 4 ? 46 : 26, { gold: isLegend });
    playReveal(g.stars);
    timers.push(setTimeout(() => playMeow(p.voiceIdx), isLegend ? 540 : 420));
    vibrate(isLegend ? [24, 50, 36] : 36);
  };

  if (eggHatch) {
    timers.push(setTimeout(() => {
      const eggImg = box.querySelector('.reveal-egg');
      if (eggImg) eggImg.classList.add('crack');
      if (isLegend) box.classList.add('is-cracking');
    }, 1180));
    timers.push(setTimeout(showCatNow, 1500));
  } else {
    showCatNow();
  }

  box.querySelector('[data-act=ok]').onclick = close;
  box.querySelector('[data-act=view]').onclick = async () => {
    close();
    try { await onView?.(); } catch { /* 忽略 */ }
  };
  const renBtn = box.querySelector('[data-act=rename]');
  if (renBtn) {
    renBtn.onclick = async () => {
      close();
      try { await onRename?.(); } catch { /* 忽略 */ }
    };
  }
  const shrBtn = box.querySelector('[data-act=share]');
  if (shrBtn) {
    shrBtn.onclick = async () => {
      close();
      try { await onShare?.(miracleBadges[0] || ''); } catch { /* 忽略 */ }
    };
  }
  box.addEventListener('click', (e) => {
    if (e.target === box) close();
  });
}

/* ------------------------------- 状态 ------------------------------- */

const S = {
  cfg: null,
  client: null,
  signer: null,
  info: null,
  account: null,
  sessionToken: '',
  profiles: {},
  claimingAllowance: false,
  devMode: false,
  devAccounts: [],
  lastBalance: null,
  cats: [],
  dataReady: false,
  tip: 0n,
  tab: 'den',
  denSort: 'birth-desc',
  pickSort: 'birth-desc',
  pick: [null, null],
  eggs: [],
  listings: [],
  knownListingKeys: null,
  board: [],
  fails: 0,
  pending: null,
  pendingMinimized: false,
  queue: [],
  activities: [],
  unreadDone: 0,
  glowUntil: 0,
  activitySheetOpen: false,
  connecting: false,
  marketFilter: 'all',
  marketColor: 'all',
  marketAcc: 'all',
  marketTrait: defaultTraitFilter(),
  marketSort: 'price-asc',
  denFilter: 'all',
  denColor: 'all',
  denTrait: defaultTraitFilter(),
  breedTrait: defaultTraitFilter(),
  breedMatchPartner: false,
  denHandnoteOpen: false,
  denMoodOpen: false,
  breedCostOpen: false,
  catSheetTab: 'journal',
  albumAxis: 'coat',
  social: null,
  incomingGifts: [],
  giftHistory: [],
  heroDna: crypto.getRandomValues(new Uint8Array(32)),
  animTab: '',
  taskClosed: false,
  labOpen: false,
};

const SESSION_KEY = 'cellcat.session';
const DEV_ACCOUNT_KEY = 'cellcat.account';
const TASK_KEY = 'cellcat.tasks.hidden';
const storeKey = (n) => `cellcat.${n}.${S.info?.address ?? 'anon'}`;
const loadStore = (n) => {
  try {
    let v = JSON.parse(localStorage.getItem(storeKey(n)) || '[]');
    if (typeof v === 'string') v = JSON.parse(v);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const saveStore = (n, v) => localStorage.setItem(storeKey(n), JSON.stringify(v));

async function apiJson(path, { method = 'GET', body, token, extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const tk = token ?? S.sessionToken;
  if (tk) headers.authorization = `Bearer ${tk}`;
  if (S.devMode && S.account?.lockArgs) {
    headers['x-dev-lock'] = S.account.lockArgs;
  }
  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.error || `请求失败 (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function defaultSocial() {
  return {
    joinedAt: S.account?.joinedAt || Date.now(),
    pinnedCats: [],
    favorites: [],
    wishlist: [],
    fish: 12,
    care: {},
    album: {},
    activeWindowTheme: 'default',
    activeCardFrame: 'polaroid',
    houseMotto: '慢下来，今天也好好生活',
    windowDecor: { left: 'plant', center: '', right: 'books' },
    moodLogs: [],
    feastBadges: {},
    wanderLog: null,
    guestbook: [],
    pawCount: 0,
    adoptCount: 0,
  };
}

function ensureSocialLocal() {
  if (!S.social) {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey('social')) || 'null');
      S.social = saved ? { ...defaultSocial(), ...saved } : defaultSocial();
    } catch {
      S.social = defaultSocial();
    }
  }
  if (!S.social.windowDecor) S.social.windowDecor = { left: 'plant', center: '', right: 'books' };
  if (!Array.isArray(S.social.moodLogs)) S.social.moodLogs = [];
  if (!S.social.feastBadges) S.social.feastBadges = {};
  if (!S.social.houseMotto) S.social.houseMotto = '慢下来，今天也好好生活';
  return S.social;
}

function persistSocialLocal() {
  try {
    if (S.social) localStorage.setItem(storeKey('social'), JSON.stringify(S.social));
  } catch { /* 忽略 */ }
}

async function loadSocialState() {
  if (!S.account?.lockArgs) return;
  try {
    const res = await apiJson(`/api/social/state?lockArgs=${encodeURIComponent(S.account.lockArgs)}`);
    if (res?.player) {
      S.social = { ...defaultSocial(), ...res.player };
      S.dailyReward = res.dailyReward || null;
      S.incomingGifts = res.incomingGifts || [];
      S.giftHistory = res.giftHistory || [];
      persistSocialLocal();
      if (res.checkedIn) {
        toast('早安打卡成功，今日份 6 条小鱼干已放进猫舍', false, 3400);
      }
    }
  } catch {
    ensureSocialLocal();
  }
  await maybeGenerateWanderAdventure();
}

/** 每日一次：小猫偷偷去邻居家串门异步奇遇（带回小鱼干与回访入口） */
async function maybeGenerateWanderAdventure() {
  if (!S.cats.length || !S.account?.lockArgs) return;
  const soc = ensureSocialLocal();
  const today = todayDateKey();
  if (soc.wanderLog && soc.wanderLog.date === today) return;
  const myLock = S.account.lockArgs.toLowerCase();
  let targetLockArgs = '';
  let targetHouseName = '';
  try {
    const nbRes = await apiJson('/api/social/neighbors');
    const others = (nbRes?.neighbors || []).filter((n) => (n.lockArgs || '').toLowerCase() !== myLock);
    if (others.length) {
      const pickNb = others[(new Date().getDate() + S.cats.length) % others.length];
      targetLockArgs = pickNb.lockArgs;
      targetHouseName = pickNb.houseName;
    }
  } catch { /* 忽略 */ }
  if (!targetHouseName) {
    const keys = Object.keys(S.profiles || {}).filter((k) => k.toLowerCase() !== myLock);
    if (keys.length) {
      targetLockArgs = keys[0];
      targetHouseName = S.profiles[keys[0]] || '邻家猫舍';
    }
  }
  if (!targetHouseName) targetHouseName = '阳光花房邻居小屋';
  const cat = getWindowCats()[0] || S.cats[0];
  const story = buildWanderStory(nameOf(cat), cat.dna, targetHouseName);
  const wanderLog = {
    date: today,
    catName: nameOf(cat),
    catDnaHex: toHex(cat.dna),
    targetHouseName,
    targetLockArgs,
    story,
    fishBonus: 2,
    claimed: false,
  };
  await syncSocialPatch({ wanderLog });
}

let socialSyncSeq = 0;

async function syncSocialPatch(patch) {
  const soc = ensureSocialLocal();
  if (patch.pinnedCats) soc.pinnedCats = patch.pinnedCats;
  if (patch.favorites) soc.favorites = patch.favorites;
  if (patch.wishlist) soc.wishlist = patch.wishlist;
  if (patch.activeWindowTheme) soc.activeWindowTheme = patch.activeWindowTheme;
  if (patch.activeCardFrame) soc.activeCardFrame = patch.activeCardFrame;
  if (typeof patch.houseMotto === 'string' && patch.houseMotto.trim()) soc.houseMotto = patch.houseMotto.trim();
  if (patch.windowDecor) soc.windowDecor = { ...soc.windowDecor, ...patch.windowDecor };
  if (patch.addMoodLog) {
    const m = patch.addMoodLog;
    soc.moodLogs = [m, ...(soc.moodLogs || []).filter((x) => x.date !== m.date)].slice(0, 60);
  }
  if (patch.addFeastBadge) {
    const { dnaHex, treatId } = patch.addFeastBadge;
    const prev = soc.feastBadges[dnaHex] || [];
    if (!prev.includes(treatId)) soc.feastBadges[dnaHex] = [...prev, treatId];
  }
  if (patch.wanderLog) {
    const wasClaimed = soc.wanderLog?.date === patch.wanderLog.date && soc.wanderLog?.claimed;
    soc.wanderLog = { ...patch.wanderLog };
    if (patch.wanderLog.claimed && !wasClaimed) {
      soc.fish = Math.min(30, (soc.fish || 0) + (patch.wanderLog.fishBonus || 2));
    }
  }
  if (patch.albumPatch) {
    for (const [k, arr] of Object.entries(patch.albumPatch)) {
      const prev = new Set(soc.album[k] || []);
      arr.forEach((n) => prev.add(n));
      soc.album[k] = [...prev].sort((a, b) => a - b);
    }
  }
  persistSocialLocal();
  const seq = ++socialSyncSeq;
  try {
    const res = await apiJson('/api/social/sync', { method: 'POST', body: patch });
    if (res?.player && seq === socialSyncSeq) {
      S.social = { ...defaultSocial(), ...res.player };
      persistSocialLocal();
    }
  } catch { /* 离线已落本地缓存 */ }
}

function syncAlbumFromCats() {
  if (!S.cats.length) return;
  const soc = ensureSocialLocal();
  const patch = {};
  let changed = false;
  for (const ax of ALBUM_AXES) {
    const cur = new Set(soc.album[ax.key] || []);
    const add = [];
    for (const c of S.cats) {
      const v = expressedAllele(ax.locusIdx, c.dna[ax.locusIdx]);
      if (!cur.has(v)) {
        cur.add(v);
        add.push(v);
      }
    }
    if (add.length) {
      patch[ax.key] = add;
      changed = true;
    }
  }
  if (changed) syncSocialPatch({ albumPatch: patch });
}

const isFavCat = (dnaHex) => (ensureSocialLocal().favorites || []).includes(dnaHex);
const isPinnedCat = (dnaHex) => (ensureSocialLocal().pinnedCats || []).includes(dnaHex);
const isWishListing = (txHash) => (ensureSocialLocal().wishlist || []).includes(txHash);

function toggleFavCat(cat) {
  const hex = toHex(cat.dna);
  const soc = ensureSocialLocal();
  const has = soc.favorites.includes(hex);
  const next = has ? soc.favorites.filter((x) => x !== hex) : [hex, ...soc.favorites];
  playTap();
  vibrate(8);
  syncSocialPatch({ favorites: next });
  toast(has ? `已取消「${nameOf(cat)}」的心动标星` : `已把「${nameOf(cat)}」设为我的最爱 ♡`);
}

function togglePinCat(cat) {
  const hex = toHex(cat.dna);
  const soc = ensureSocialLocal();
  const has = soc.pinnedCats.includes(hex);
  let next;
  if (has) {
    next = soc.pinnedCats.filter((x) => x !== hex);
  } else {
    next = [hex, ...soc.pinnedCats.filter((x) => x !== hex)].slice(0, 3);
  }
  playTap();
  vibrate(8);
  syncSocialPatch({ pinnedCats: next });
  toast(has ? pick(`已将「${nameOf(cat)}」请下窗台`, `Removed "${nameOf(cat)}" from windowsill`) : pick(`「${nameOf(cat)}」已坐上首页暖暖窗台啦 📌`, `"${nameOf(cat)}" is now perched on the windowsill 📌`));
}

function toggleWishListing(txHash) {
  const soc = ensureSocialLocal();
  const has = soc.wishlist.includes(txHash);
  const next = has ? soc.wishlist.filter((x) => x !== txHash) : [txHash, ...soc.wishlist];
  playTap();
  vibrate(8);
  syncSocialPatch({ wishlist: next });
  toast(has ? pick('已移出心动收藏', 'Removed from favorites') : pick('已加入集市心动收藏 ♡', 'Added to favorites ♡'));
}

async function performCare(cat, action, { silent = false } = {}) {
  const dnaHex = toHex(cat.dna);
  const socLocal = ensureSocialLocal();
  const prevCare = socLocal.care?.[dnaHex];
  const prevDiaries = Array.isArray(prevCare?.diaries) ? prevCare.diaries : [];
  const feastIds = socLocal.feastBadges?.[dnaHex] || [];
  const feastNames = feastIds
    .map((id) => {
      const tr = AFTERNOON_TEA_TREATS.find((x) => x.id === id);
      return tr ? (isEn() ? tr.nameEn : tr.name) : '';
    })
    .filter(Boolean);
  const roommates = (S.cats || [])
    .filter((c) => toHex(c.dna) !== dnaHex)
    .map((c) => nameOf(c));
  const diary = generateDiaryEntry(nameOf(cat), cat.dna, {
    action,
    careLevel: prevCare?.level || 1,
    feastNames,
    roommates,
    houseName: S.account?.houseName || pick('暖暖猫舍', 'Warm Cattery'),
    recentTexts: prevDiaries.slice(0, 12).map((d) => d.text),
    recentMoods: prevDiaries.slice(0, 4).map((d) => d.mood),
  });
  try {
    const res = await apiJson('/api/social/care', {
      method: 'POST',
      body: {
        dnaHex,
        action,
        diaryText: diary.text,
        mood: diary.mood,
        txHash: cat?.outPoint?.txHash || '',
      },
    });
    const soc = ensureSocialLocal();
    soc.fish = res.fish;
    soc.care[dnaHex] = res.care;
    persistSocialLocal();
    if (!silent) {
      playCare(action);
      if (res.leveledUp) {
        confetti(22);
        playSuccess();
        toast(pick(`💕 亲密度升级！与「${nameOf(cat)}」成为「${careProgress(res.care).title}」！`, `💕 Bond Up! You & "${nameOf(cat)}" are now "${careProgress(res.care).title}"!`), false, 3400);
      } else if (res.newDiary) {
        toast(pick(`📖 解锁了「${nameOf(cat)}」的今日手账日记！`, `📖 Unlocked today’s diary for "${nameOf(cat)}"!`), false, 3000);
      } else if (res.reachedLimit) {
        const msgMap = isEn()
          ? { brush: 'Coat is already silky and gleaming~', toy: 'Had a blast playing today~', fish: 'Tummy is nice and full~' }
          : { brush: '毛已经梳得亮晶晶啦～', toy: '今天玩得很尽兴啦～', fish: '小肚皮吃得圆滚滚啦～' };
        toast(msgMap[action] || pick('小猫开心地呼噜噜～', 'Kitty is purring happily~'));
      } else {
        const label = isEn()
          ? ({ brush: 'Brushed', fish: 'Fed dried fish', toy: 'Played with wand' }[action] || 'Petted')
          : ({ brush: '梳毛', fish: '喂了小鱼干', toy: '玩了逗猫棒' }[action] || '摸摸');
        toast(pick(`${label}成功！亲密度 +${res.addedXp} ♡`, `${label}! Bond XP +${res.addedXp} ♡`));
      }
    }
    return res;
  } catch (e) {
    if (!silent) toast(e.message || pick('刚刚小猫走神啦，再试一次', 'Kitty got distracted — try again'), true);
    return null;
  }
}

async function loadProfiles() {
  try {
    const res = await apiJson('/api/profiles', { token: '' });
    if (res?.profiles && typeof res.profiles === 'object') S.profiles = res.profiles;
  } catch { /* 忽略 */ }
}

/* ------------------------------- 启动 ------------------------------- */

async function boot() {
  S.taskClosed = localStorage.getItem(TASK_KEY) === '1';
  renderSkeleton();

  const devParam = new URLSearchParams(location.search).get('dev');
  const wantDev = Boolean(devParam && devParam !== '0' && devParam !== 'false');

  try {
    S.cfg = await apiJson('/api/config', { token: '' });
    // 等待时间只有一个来源：current 参数 + 区块间隔 → expectedWaitSec
    setWaitParams(S.cfg?.config?.params);
  } catch {
    $('#view').innerHTML = `
      <div class="empty">
        <span class="mark"><svg class="ic"><use href="#i-home"/></svg></span>
        <h3>${pick('猫舍正在打扫准备中', 'Cattery Is Tidying Up')}</h3>
        <p>${pick('猫舍的配置文件还没生成，请先启动猫舍服务后再刷新页面。', 'Server config is not ready yet. Please start the cattery server and refresh.')}</p>
      </div>`;
    return;
  }

  // 带 ?dev=1（或 ?dev=<DEV_KEY>）时尝试进入 20 个预置 devnet 钱包快速切换模式
  if (wantDev) {
    try {
      const devUrl = `./devnet.json?key=${encodeURIComponent(devParam)}`;
      const devCfg = await (await fetch(devUrl, { cache: 'no-store' })).json();
      if (Array.isArray(devCfg?.accounts) && devCfg.accounts.length) {
        S.devMode = true;
        S.devAccounts = devCfg.accounts;
      }
    } catch { /* 忽略 */ }
  }

  try {
    const built = await createClient(S.cfg);
    S.client = built.client;
    await Promise.all([estimateBlockTime(), loadProfiles()]);
  } catch {
    $('#offline').hidden = false;
  }

  bindNav();

  if (S.devMode) {
    const saved = Number(localStorage.getItem(DEV_ACCOUNT_KEY));
    if (!Number.isNaN(saved) && localStorage.getItem(DEV_ACCOUNT_KEY) !== null && S.devAccounts[saved]) {
      await connectDevAccount(saved, { silent: true });
    }
  } else {
    const savedToken = localStorage.getItem(SESSION_KEY) || '';
    if (savedToken) {
      try {
        const me = await apiJson('/api/auth/me', { token: savedToken });
        if (me?.account) {
          if (me.account.authType === 'ccc' && !me.account.privateKey && S.client) {
            try {
              const savedCcc = JSON.parse(localStorage.getItem('cellcat_ccc_wallet_v1') || 'null');
              if (savedCcc?.walletName && savedCcc?.signerName) {
                const ctrl = createSignersController();
                let matchedSigner = null;
                await refreshCccWallets(ctrl, S.client, (wallets) => {
                  const w = wallets.find((x) => x.name === savedCcc.walletName);
                  const s = w?.signers?.find((x) => x.name === savedCcc.signerName && isRealCccSigner(x.signer));
                  if (s) matchedSigner = s.signer;
                });
                if (matchedSigner && (await matchedSigner.isConnected?.())) {
                  await connectAccount(me.account, savedToken, { silent: true, signer: matchedSigner });
                }
                ctrl.disconnect();
              }
            } catch { /* 静默重连失败则回欢迎页手动点连接 */ }
          } else {
            await connectAccount(me.account, savedToken, { silent: true });
          }
        }
      } catch (e) {
        if (e.status === 401) localStorage.removeItem(SESSION_KEY);
      }
    }
  }

  render();

  // 如果是从带 ?code= 的邀请链接进来且还没登录，直接帮他弹开邀请码入住窗
  if (!S.signer && !S.devMode) {
    const urlCode = new URLSearchParams(location.search).get('code');
    if (urlCode) {
      openInviteSheet(urlCode);
    }
  }
}

async function connectDevAccount(index, { silent = false } = {}) {
  const acct = S.devAccounts[index];
  if (!acct) return false;
  const ok = await connectAccount(
    {
      code: shortHouseCode(acct.address),
      houseName: pick(`${index + 1} 号暖暖小屋`, `Cozy House #${index + 1}`),
      address: acct.address,
      lockArgs: acct.lock?.args || '',
      privateKey: acct.privateKey,
      allowanceNextAt: 0,
      devIndex: index,
    },
    '',
    { silent, welcomeToast: pick(`欢迎回到 ${index + 1} 号暖暖小屋`, `Welcome back to Cozy House #${index + 1}`) },
  );
  if (ok) localStorage.setItem(DEV_ACCOUNT_KEY, String(index));
  return ok;
}

function renderSkeleton(
  title = pick('正在推开猫舍大门…', 'Opening the Cattery Door…'),
  sub = pick('小猫们正伸懒腰欢迎你', 'The kitties are stretching to greet you'),
) {
  $('#view').innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>${title}</h1>
          <p class="page-sub">${sub}</p>
        </div>
      </div>
      <div class="sk" style="height:44px"></div>
      <div class="sk-grid">
        <div class="sk sk-card"></div><div class="sk sk-card"></div>
        <div class="sk sk-card"></div><div class="sk sk-card"></div>
      </div>
    </div>`;
}

function renderLoadError() {
  $('#view').innerHTML = `<div class="page">${emptyBox(
    'i-home',
    pick('猫舍暂时联系不上', 'Unable to Reach Cattery'),
    pick('信号有点不稳定，小猫们躲起来啦。稍等片刻再试一次吧。', 'Signal is unstable and the kitties are hiding. Please try again in a moment.'),
    `<button class="btn primary" id="load-retry">${pick('重新连接', 'Reconnect')}</button>`,
  )}</div>`;
  const btn = $('#load-retry');
  if (btn) btn.onclick = async () => {
    S.fails = 0;
    render();
    toast(pick('正在重新连接猫舍…', 'Reconnecting to cattery…'));
    await refresh();
    render();
  };
}

async function connectAccount(account, sessionToken, { silent = false, welcomeToast = '', signer = null } = {}) {
  if (S.connecting) return false;
  if (S.pending || S.queue.length) {
    toast(pick('还有办理中的事务，完成后再操作哦', 'Please wait for the current task to finish'));
    return false;
  }
  if (!signer && !account?.privateKey) return false;
  S.connecting = true;
  syncChrome();
  if (!silent) {
    renderSkeleton(
      pick(`正在推开「${escHtml(account.houseName)}」的大门…`, `Opening "${escHtml(account.houseName)}"…`),
      pick('小猫们正赶来迎接你', 'The kitties are running over to greet you'),
    );
  }
  try {
    const activeSigner = signer || (await signerFromPrivateKey(S.client, account.privateKey));
    const info = await walletInfo(activeSigner);
    S.signer = activeSigner;
    S.dataReady = false;
    S.info = info;
    S.sessionToken = sessionToken;
    S.account = {
      code: account.code,
      authType: account.authType || (signer ? 'ccc' : 'legacy'),
      houseCode: account.houseCode || shortHouseCode(account.address),
      houseName: account.houseName,
      address: account.address,
      lockArgs: account.lockArgs,
      joinedAt: account.joinedAt || Date.now(),
      allowanceNextAt: account.allowanceNextAt || 0,
      devIndex: account.devIndex,
    };
    S.social = null;
    S.incomingGifts = [];
    S.giftHistory = [];
    S.dailyReward = null;
    S.lastBalance = info.balance;
    if (account.lockArgs && account.houseName && !S.devMode) {
      S.profiles[account.lockArgs.toLowerCase()] = account.houseName;
    }
    if (sessionToken) localStorage.setItem(SESSION_KEY, sessionToken);
    S.eggs = [];
    S.listings = loadStore('listings');
    S.knownListingKeys = null;
    S.pick = [null, null];
    S.activities = [];
    S.unreadDone = 0;
    S.glowUntil = 0;
    await refresh();
    if (!silent) toast(welcomeToast || pick(`欢迎回到「${account.houseName}」`, `Welcome back to "${account.houseName}"`));
    return true;
  } catch (e) {
    toast(friendlyError(e), true);
    return false;
  } finally {
    S.connecting = false;
    render();
  }
}

/* ------------------------------- 数据同步 ------------------------------- */

/**
 * 同步链上与服务端状态。light=true 时只刷新猫/蛋/区块高度/余额（等待交易确认的轮询用），
 * 不拉社交与集市，避免一次操作后连刷十轮把 /rpc 每 IP 限流打满（P3）。
 */
const OVERLAY_KEY = 'cellcat_pending_overlay_v1';
const OVERLAY_TTL_MS = 120_000;

function readPendingOverlay() {
  try {
    const raw = sessionStorage.getItem(OVERLAY_KEY);
    if (!raw) return { spent: [], cats: [] };
    const parsed = JSON.parse(raw);
    const now = Date.now();
    return {
      spent: Array.isArray(parsed?.spent) ? parsed.spent.filter((x) => x?.key && now - x.ts < OVERLAY_TTL_MS) : [],
      cats: Array.isArray(parsed?.cats) ? parsed.cats.filter((x) => x?.key && now - x.ts < OVERLAY_TTL_MS) : [],
    };
  } catch {
    return { spent: [], cats: [] };
  }
}

function writePendingOverlay(ov) {
  try {
    sessionStorage.setItem(OVERLAY_KEY, JSON.stringify(ov));
  } catch { /* 忽略配额限制 */ }
}

function serializeOverlayCat(c) {
  return {
    dnaHex: toHex(c.dna),
    generation: Number(c.generation || 0),
    birthHeight: String(c.birthHeight ?? 0),
    cooldownEnd: String(c.cooldownEnd ?? 0),
    breedCount: Number(c.breedCount || 0),
    parentAHex: toHex(c.parentA || new Uint8Array(32)),
    parentBHex: toHex(c.parentB || new Uint8Array(32)),
    flags: Number(c.flags || 0),
    nickname: c.nickname || '',
    rawHex: toHex(c.raw || new Uint8Array(0)),
    outPoint: { txHash: c.outPoint.txHash, index: String(c.outPoint.index) },
    lock: c.lock,
    capacity: String(c.capacity ?? 0),
    typeArgs: c.typeArgs,
    blockNumber: Number(c.blockNumber || 0),
  };
}

function hydrateOverlayCat(s) {
  const fromHex = (h) => {
    const clean = String(h || '').replace(/^0x/i, '');
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    return out;
  };
  return {
    dna: fromHex(s.dnaHex),
    generation: s.generation,
    birthHeight: BigInt(s.birthHeight || 0),
    cooldownEnd: BigInt(s.cooldownEnd || 0),
    breedCount: s.breedCount,
    parentA: fromHex(s.parentAHex),
    parentB: fromHex(s.parentBHex),
    flags: s.flags,
    nickname: s.nickname || '',
    raw: fromHex(s.rawHex),
    outPoint: { txHash: s.outPoint.txHash, index: BigInt(s.outPoint.index || 0) },
    lock: s.lock,
    capacity: BigInt(s.capacity || 0),
    typeArgs: s.typeArgs,
    blockNumber: s.blockNumber || 0,
    unconfirmed: true,
  };
}

function mergePendingOverlay(chainCats) {
  const ov = readPendingOverlay();
  if (!ov.spent.length && !ov.cats.length) return chainCats;
  const chainKeys = new Set(chainCats.map((c) => opKey(c.outPoint)));
  let spentChanged = false;
  // 仅当某笔 spent 已在链上出现过（seenOnChain=true）且随后从链上消失时，才确认消费并清理；
  // 若父交易尚未上链（seenOnChain=false），必须继续保留以防父交易先于子交易进块时复活幽灵猫。
  const nextSpent = [];
  for (const s of ov.spent) {
    if (chainKeys.has(s.key)) {
      if (!s.seenOnChain) spentChanged = true;
      nextSpent.push({ ...s, seenOnChain: true });
    } else if (!s.seenOnChain) {
      nextSpent.push(s);
    } else {
      spentChanged = true;
    }
  }
  const spentSet = new Set(nextSpent.map((s) => s.key));
  const visibleChain = chainCats.filter((c) => !spentSet.has(opKey(c.outPoint)));
  // 链上已出现的新猫，说明已确认进块，可以从 overlay 清理；未出现的继续乐观展示
  const nextCats = ov.cats.filter((c) => !chainKeys.has(c.key) && !spentSet.has(c.key));
  if (spentChanged || nextSpent.length !== ov.spent.length || nextCats.length !== ov.cats.length) {
    writePendingOverlay({ spent: nextSpent, cats: nextCats });
  }
  const hydrated = nextCats.map((item) => hydrateOverlayCat(item.cat));
  return [...hydrated, ...visibleChain];
}

function applyOptimisticTx({ spentCats = [], addCats = [], deltaShannon = 0n, txHash = '' } = {}) {
  const ov = readPendingOverlay();
  const now = Date.now();
  const spentKeys = new Set(spentCats.filter((c) => c?.outPoint).map((c) => opKey(c.outPoint)));
  for (const key of spentKeys) {
    if (!ov.spent.some((s) => s.key === key)) ov.spent.push({ key, ts: now, seenOnChain: false });
  }
  ov.cats = ov.cats.filter((item) => !spentKeys.has(item.key));
  for (const c of addCats) {
    if (!c?.outPoint) continue;
    const key = opKey(c.outPoint);
    if (!ov.cats.some((item) => item.key === key)) {
      ov.cats.unshift({ key, ts: now, cat: serializeOverlayCat(c) });
    }
  }
  writePendingOverlay(ov);

  S.cats = [
    ...addCats,
    ...(S.cats || []).filter((c) => !spentKeys.has(opKey(c.outPoint))),
  ];
  syncPicks();
  if (S.info && deltaShannon !== 0n) {
    const nextBal = BigInt(S.info.balance ?? 0n) + BigInt(deltaShannon);
    S.info = { ...S.info, balance: nextBal > 0n ? nextBal : 0n };
    syncChrome();
  }
  if (txHash && S.client?.waitTransaction) {
    S.client.waitTransaction(txHash, 0, 120_000, 1200)
      .then(() => refresh({ light: true }).then(() => render()))
      .catch(() => {});
  }
}

let refreshInFlight = null;
async function refresh({ light = false } = {}) {
  if (!S.signer) return;
  // 合并并发刷新：倒计时触发与操作轮询同时到达时只跑一次
  if (refreshInFlight && (light || !refreshInFlight.light)) return refreshInFlight.p;
  const p = refreshOnce({ light });
  refreshInFlight = { light, p };
  try {
    return await p;
  } finally {
    if (refreshInFlight?.p === p) refreshInFlight = null;
  }
}

async function refreshOnce({ light = false } = {}) {
  try {
    const [{ cats, eggs }, tip, bal] = await Promise.all([
      listCatsAndEggs(S.cfg.rpc, S.info.lock, S.cfg.cat.codeHash, S.cfg.egg.codeHash, { cfgHash: S.cfg.config?.scriptHash }),
      tipNumber(S.cfg.rpc),
      getSpendableBalance(S.signer).catch(() => null),
      loadProfiles(),
    ]);
    S.cats = mergePendingOverlay(cats);
    S.eggs = eggs;
    S.dataReady = true;
    S.tip = tip;
    if (bal !== null && S.info && !readPendingOverlay().cats.length && !readPendingOverlay().spent.length) {
      S.info = { ...S.info, balance: bal };
      syncChrome();
    }
    S.fails = 0;
    $('#offline').hidden = true;
    syncPicks();
    prewarmChainState(S.client, S.signer);
    if (light) return;
    await loadSocialState();
    syncAlbumFromCats();
    await loadBoard();
  } catch (e) {
    S.fails = (S.fails || 0) + 1;
    if (S.fails >= 2) $('#offline').hidden = false;
    else toast(friendlyError(e), true);
  }
}

/** 等待确认后的真实状态同步完成，确保界面立刻反映最新结果 */
async function waitUntil(check, tries = 10, delayMs = 1100) {
  let ok = false;
  for (let i = 0; i < tries; i++) {
    await refresh({ light: true });
    if (check()) {
      ok = true;
      break;
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  // 结束后补一次完整刷新（社交 + 集市），只跑一次
  await refresh();
  return ok;
}

function syncPicks() {
  S.pick = S.pick.map((p) => (p ? S.cats.find((c) => sameCat(c, p)) || null : null));
}

/* ---------------------------- 进行中/排队中事件状态判定 ---------------------------- */

const allActivePending = () =>
  S.pending ? [S.pending, ...S.queue.map((q) => q.entry)] : S.queue.map((q) => q.entry);

const isAdopting = () => allActivePending().some((p) => p.kind === 'adopt');
const isEggHatching = (egg) =>
  allActivePending().some((p) => p.kind === 'hatch' && p.targets?.eggKey === opKey(egg.outPoint));
const catPendingState = (cat) => {
  if (!cat?.outPoint) return null;
  const k = opKey(cat.outPoint);
  const hit = allActivePending().find((p) => p.targets?.catKeys?.includes(k));
  return hit ? hit.kind : null;
};
const listingPendingState = (l) => {
  if (!l?.outPoint) return null;
  const k = opKey(l.outPoint);
  const hit = allActivePending().find((p) => p.targets?.listingKey === k);
  return hit ? hit.kind : null;
};

const catCooldownEnd = (c) => effectiveCooldownEnd(c, S.cfg?.config?.params || {});

const usableCats = () =>
  S.cats.filter((c) => S.tip >= catCooldownEnd(c) && c.breedCount < S.cfg.config.params.maxBreed && !catPendingState(c));

const breedPoolCats = () =>
  S.cats.filter((c) => c.breedCount < S.cfg.config.params.maxBreed && !catPendingState(c));

const isCatCooling = (c) => S.tip < catCooldownEnd(c);

const notifyCatCooling = (cat) => {
  const left = msLeft(catCooldownEnd(cat));
  const remain = left > 0 ? pick(`还需 ${fmtDur(left)}`, `${fmtDur(left)} left`) : pick('马上就好', 'almost ready');
  vibrate(12);
  toast(pick(`「${nameOf(cat)}」还在冷却中（${remain}），等冷却结束后再配对哦`, `"${nameOf(cat)}" is resting (${remain}) — try again when awake!`), true, 3200);
};

/* ---------------------------- 时间与冷却 ---------------------------- */

// 与 crates/cat-common 的 Config::cooldown_for 共用同一份实现，避免前端再算一套
const cooldownBlocks = (gen) => cooldownBlocksFor(S.cfg?.config?.params || {}, gen);

// 剩余时间 = 剩余区块数 × 区块间隔（wait.js 里唯一一份换算）
const msLeft = (targetBlock) =>
  blocksToMs(Number(BigInt(targetBlock) - S.tip));

/**
 * 有效孵化高度（与 cat-type::check_hatch 一致）：蛋上链晚于预期时（结亲对方晚接受、打包拥堵），
 * 合约会自动把孵化高度抬到「蛋上链块高 + hatch_delay」，这枚蛋依然能正常破壳，只是要多等几个块。
 * 因此不存在"孵化高度算错的坏蛋"，绝不能引导玩家回收销毁。
 */
const eggHatchHeightOf = (egg) => {
  const planned = BigInt(egg?.hatchHeight ?? 0);
  const delay = BigInt(S.cfg?.config?.params?.hatchDelay ?? 0);
  const bn = Number(egg?.blockNumber || 0);
  const minHeight = bn > 0 ? BigInt(bn) + delay : 0n;
  return planned > minHeight ? planned : minHeight;
};
const isEggReady = (egg) => S.tip >= eggHatchHeightOf(egg);
const isEggActionable = (egg) => isEggReady(egg) && !isEggHatching(egg);

const cdHtml = (targetBlock, totalBlocks, { bar = false, doneText = pick('马上就好', 'Almost ready') } = {}) => {
  const left = msLeft(targetBlock);
  const total = Math.max(1, blocksToMs(totalBlocks));
  // 带上目标块高：每秒刷新时按「当前 tip × 区块间隔」重算，而不是冻结一个墙钟截止时间
  return `<span class="cd" data-target-block="${targetBlock}" data-deadline="${Date.now() + left}" data-total="${total}" data-done-text="${doneText}">
    <span class="cd-text">${left > 0 ? fmtClock(left) : doneText}</span>
    ${bar ? `<span class="cd-bar"><i style="width:${Math.min(100, (1 - left / total) * 100).toFixed(1)}%"></i></span>` : ''}
  </span>`;
};

function tickCountdowns() {
  const now = Date.now();
  let expired = false;
  for (const node of $$('[data-deadline]')) {
    const left = node.dataset.targetBlock
      ? msLeft(node.dataset.targetBlock)
      : Math.max(0, Number(node.dataset.deadline) - now);
    const total = Number(node.dataset.total) || 1;
    const doneText = node.dataset.doneText || pick('准备好了', 'Ready');
    const t = node.querySelector('.cd-text');
    if (t) t.textContent = left > 0 ? fmtClock(left) : doneText;
    const bar = node.querySelector('.cd-bar i, i');
    if (bar) bar.style.width = `${Math.min(100, (1 - left / total) * 100)}%`;
    if (left === 0 && !node.dataset.done) {
      node.dataset.done = '1';
      expired = true;
    }
  }
  if (expired && S.signer && S.dataReady && !S.pending) refresh().then(render).catch(() => {});
}

async function estimateBlockTime() {
  try {
    const tip = Number(await S.client.getTip());
    if (tip < 25) return;
    const [a, b] = await Promise.all([
      S.client.getHeaderByNumber(BigInt(tip)),
      S.client.getHeaderByNumber(BigInt(tip - 20)),
    ]);
    const dt = Number(a.timestamp - b.timestamp) / 20;
    if (dt > 500 && dt < 90_000) setBlockInterval(dt);
  } catch { /* 用默认 5 秒 */ }
}

const bytesOfRaw = (raw) =>
  Array.isArray(raw)
    ? raw
    : raw instanceof Uint8Array
      ? Array.from(raw)
      : typeof raw === 'string'
        ? Array.from(raw.replace(/^0x/, '').match(/.{2}/g) || [], (b) => parseInt(b, 16))
        : null;

/**
 * 集市挂单板（P3/P4）：
 * - 服务端 GET /listings 已按 sale-lock 扫链对账（价格/容量/数据均以链上为准），前端不再逐条 getCellLive 验活，
 *   否则挂单一多，每次刷新就是 N 次 RPC，很快撞上 /rpc 每 IP 限流；买入前 verifySaleListingCell 仍会对该单做链上核验。
 * - 「我的托付」额外按 sale-lock args 前缀（= 自己的 lock hash）直接扫链，服务端挂单板被 200 条上限截掉的老挂单也能看到并下架。
 * - 任意一步失败都保留上一轮数据，绝不把 RPC 抖动当成"挂单已死"去清空集市或发 remove。
 */
async function loadBoard() {
  let items = null;
  try {
    const r = await fetch('/listings', { cache: 'no-store' });
    if (r.ok) items = await r.json();
  } catch {
    items = null;
  }
  const next = Array.isArray(items)
    ? items
        .map((l) => ({ ...l, raw: bytesOfRaw(l?.raw) }))
        .filter((l) => l?.outPoint?.txHash && l.outPoint.index != null && l.price && l.capacity && l.sellerLock && l.raw?.length)
    : [...(S.board || [])];

  const own = await loadOwnChainListings();
  if (own) {
    const myArgs = String(S.info?.lock?.args || '').toLowerCase();
    const ownKeys = new Set(own.map((l) => opKey(l.outPoint)));
    // 以链上为准：板上标记为我的、但链上已不存在的条目剔除；仍在内存池确认中的 0-conf 自有挂单（blockNumber === 0）予以保留
    const merged = next.filter((l) => {
      if (String(l.sellerLock?.args || '').toLowerCase() !== myArgs) return true;
      const k = opKey(l.outPoint);
      if (ownKeys.has(k)) return true;
      return Number(l.blockNumber || 0) === 0 && !internalConsumedListingKeys.has(k);
    });
    const boardKeys = new Set(merged.map((l) => opKey(l.outPoint)));
    for (const l of own) if (!boardKeys.has(opKey(l.outPoint))) merged.push(l);
    S.board = merged;
    const mine = merged.filter((l) => String(l.sellerLock?.args || '').toLowerCase() === myArgs);
    const mineKeys = new Set(mine.map((l) => opKey(l.outPoint)));

    // 小猫被别人买走：链上自己的挂单消失且小猫没回猫舍，就记一条卖出喜讯并高亮「记事」
    if (S.knownListingKeys) {
      const prev = new Map((S.listings || []).map((l) => [opKey(l.outPoint), l]));
      for (const key of S.knownListingKeys) {
        if (mineKeys.has(key)) continue;
        // 本次改价/接回主动消费的旧挂单，不是卖出，记过一次就清掉标记
        if (internalConsumedListingKeys.delete(key)) continue;
        const l = prev.get(key);
        if (!l?.dna?.length) continue;
        // 主动接回猫舍：小猫已经回来了，不算卖出
        if (S.cats.some((c) => toHex(c.dna) === toHex(l.dna))) continue;
        const catName = nameOf({ dna: Uint8Array.from(l.dna), nickname: l.nickname });
        recordActivity({
          id: Date.now() + Math.floor(Math.random() * 1000),
          scene: 'shop',
          kind: 'sold',
          title: `「${catName}」被邻居领养啦`,
          doneTitle: '小猫卖出',
          status: 'done',
          summary: `「${catName}」已被邻居领走 · 收到 ${fmtD(BigInt(l.price || 0))} 钻`,
          finishedAt: Date.now(),
        }, { gentleGlow: true });
      }
    }
    S.knownListingKeys = mineKeys;
    S.listings = mine;
  } else {
    S.board = next;
  }
}

/** 直接扫链拿到自己名下全部 sale-lock 挂单（args 前 32 字节 = 卖家 lock hash，前缀查询只返回自己的） */
async function loadOwnChainListings() {
  if (!S.info?.lock || !S.cfg?.sale?.codeHash) return null;
  try {
    const myHash = ccc.Script.from(S.info.lock).hash().toLowerCase();
    const rows = await listMarketListings(S.cfg.rpc, S.cfg.sale.codeHash, S.cfg.cat.codeHash, {
      cfgHash: S.cfg.config?.scriptHash,
      ownerLockHash: myHash,
    });
    const lock = {
      codeHash: S.info.lock.codeHash,
      hashType: S.info.lock.hashType,
      args: S.info.lock.args,
    };
    return rows
      .filter((l) => String(l.ownerLockHash).toLowerCase() === myHash)
      .map((l) => {
        const prev = (S.board || []).find((b) => opKey(b.outPoint) === opKey(l.outPoint));
        return {
          ...(prev || {}),
          txHash: l.outPoint.txHash,
          outPoint: { txHash: l.outPoint.txHash, index: Number(l.outPoint.index) },
          price: l.price.toString(),
          capacity: l.capacity.toString(),
          typeArgs: l.typeArgs,
          raw: Array.from(l.raw),
          dna: Array.from(l.dna),
          generation: l.generation,
          breedCount: l.breedCount,
          nickname: l.nickname,
          sellerLock: lock,
          ownerLockHash: myHash,
          blockNumber: l.blockNumber,
        };
      });
  } catch {
    return null;
  }
}

const boardRemove = (txHash, index = 0) =>
  apiJson('/listings', {
    method: 'POST',
    body: { op: 'remove', key: `${txHash}:${Number(index)}` },
  }).catch(() => {});

// 改价 / 撤单会主动消费自己的旧挂单 cell，loadBoard 不能把它误判成「被邻居领养」
const internalConsumedListingKeys = new Set();
const markListingConsumedInternally = (key) => {
  if (key != null) internalConsumedListingKeys.add(String(key));
};

/* ------------------------------- 渲染 ------------------------------- */

/** 整页重绘时保留焦点：键盘/读屏用户不会因为一次筛选而丢失当前位置 */
function focusKeyOf(view) {
  const a = document.activeElement;
  if (!a || !view.contains(a)) return '';
  if (a.id) return `#${window.CSS?.escape ? CSS.escape(a.id) : a.id}`;
  for (const k of ['data-step', 'data-ds', 'data-ms', 'data-dc', 'data-df', 'data-sort',
    'data-ctab', 'data-notice', 'data-mood', 'data-care', 'data-tab', 'data-f']) {
    if (a.hasAttribute(k)) {
      const v = a.getAttribute(k);
      return `[${k}="${window.CSS?.escape ? CSS.escape(v) : v}"]`;
    }
  }
  return '';
}

function render() {
  syncChrome();

  // 数据到手前不要把「还没加载」误判成「空猫舍」：统一显示骨架屏/重试卡
  if (S.signer && !S.dataReady) {
    if (S.fails >= 2) renderLoadError();
    else renderSkeleton(
      `正在推开「${escHtml(S.account?.houseName || '猫舍')}」的大门…`,
      '小猫们正赶来迎接你',
    );
    return;
  }

  const view = $('#view');
  const y = view.scrollTop;
  const focusKey = focusKeyOf(view);
  const animate = S.tab !== S.animTab;
  S.animTab = S.tab;
  view.innerHTML = '';

  const node =
    S.tab === 'den' ? viewDen(animate) :
    S.tab === 'breed' ? viewBreed() :
    S.tab === 'market' ? viewMarket(animate) :
    viewMe();
  if (node) {
    if (!animate) node.style.animation = 'none';
    view.appendChild(node);
  }
  view.scrollTop = animate ? 0 : y;
  if (focusKey && !animate) {
    const back = view.querySelector(focusKey);
    if (back && typeof back.focus === 'function') back.focus({ preventScroll: true });
  }
}

const MOTION_KEY = 'cellcat.motion';
const getMotionMode = () => {
  try { return localStorage.getItem(MOTION_KEY) === 'full' ? 'full' : 'reduced'; } catch { return 'reduced'; }
};
// 默认减少常驻动效（点击反馈照常），入口按钮已按需求移除；这里只保留样式同步
function syncMotion() {
  document.documentElement.classList.toggle('reduced-motion', getMotionMode() === 'reduced');
}

const THEME_KEY = 'cellcat.theme';
const THEME_MODES = [
  { id: 'auto', label: '跟随时间', labelEn: 'Auto (Time)' },
  { id: 'day', label: '始终浅色', labelEn: 'Always Light' },
  { id: 'night', label: '始终深色', labelEn: 'Always Dark' },
];
const getThemeMode = () => {
  try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch { return 'auto'; }
};
const setThemeMode = (mode) => {
  try { localStorage.setItem(THEME_KEY, mode); } catch { /* 忽略 */ }
  syncTheme();
};
const themeModeLabel = () => {
  const m = THEME_MODES.find((x) => x.id === getThemeMode()) || THEME_MODES[0];
  return isEn() ? m.labelEn : m.label;
};
function syncTheme() {
  const mode = getThemeMode();
  const night = mode === 'night' || (mode === 'auto' && timeOfDayMeta().cls === 'tod-night');
  const want = night ? 'night' : 'day';
  if (document.documentElement.dataset.theme !== want) document.documentElement.dataset.theme = want;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', night ? '#181622' : '#F7F0E4');
}

function syncChrome() {
  syncTheme();
  const hudTitle = $('#hud-title');
  if (hudTitle) hudTitle.textContent = S.account?.houseName || pick('暖暖猫舍', 'Warm Cattery');

  const soundBtn = $('#hud-sound');
  if (soundBtn) {
    const muted = isMuted();
    soundBtn.classList.toggle('muted', muted);
    soundBtn.title = muted
      ? pick('静音中（点击开启轻音效）', 'Muted (click to enable SFX)')
      : pick('轻柔音效（点击切换静音）', 'Soft SFX (click to mute)');
    const su = soundBtn.querySelector('use');
    if (su) su.setAttribute('href', muted ? '#i-mute' : '#i-volume');
  }

  const bal = $('#hud-balance');
  const nextBalText = S.info ? fmtD(S.info.balance) : pick('去入驻', 'Join');
  bal.lastElementChild.textContent = nextBalText;
  bal.classList.toggle('disconnected', !S.info);

  if (S.info && S.lastBalance !== null && S.info.balance !== S.lastBalance) {
    S.lastBalance = S.info.balance;
    bal.classList.remove('pop');
    void bal.offsetWidth;
    bal.classList.add('pop');
  }

  const dot = $('#live-dot');
  const sub = $('#hud-sub');
  const offline = !$('#offline').hidden;
  if (S.pending) {
    dot.className = 'live-dot busy';
    sub.textContent = pick('布置中…', 'Working…');
  } else if (S.connecting) {
    dot.className = 'live-dot busy';
    sub.textContent = pick('正在推门…', 'Entering…');
  } else if (offline) {
    dot.className = 'live-dot off';
    sub.textContent = pick('信号走丢了', 'Offline');
  } else {
    dot.className = 'live-dot';
    sub.textContent = S.cats.length
      ? pick(`${S.cats.length} 只小猫在屋里`, `${S.cats.length} kitties inside`)
      : (/dev/i.test(S.cfg?.network || '') ? pick('内测版', 'Beta') : pick('营业中', 'Open'));
  }

  // 顶部猫舍动态/进度提醒按钮
  const taskChip = $('#hud-tasks');
  if (taskChip) {
    const activeCount = (S.pending ? 1 : 0) + S.queue.length;
    const hasAnything = activeCount > 0 || S.activities.length > 0;
    taskChip.hidden = !hasAnything;
    if (hasAnything) {
      const running = activeCount > 0;
      const glowing = !running && (S.unreadDone > 0 || Date.now() < S.glowUntil);
      taskChip.classList.toggle('running', running);
      taskChip.classList.toggle('glow', glowing);
      const ico = taskChip.querySelector('use');
      if (ico) ico.setAttribute('href', running ? '#i-clock' : glowing ? '#i-check' : '#i-bell');
      const lbl = taskChip.querySelector('.task-lbl');
      if (lbl) {
        lbl.textContent = running
          ? (activeCount > 1 ? pick(`派送中 ${activeCount}`, `Active ${activeCount}`) : pick('派送中', 'Active'))
          : glowing
            ? pick('有喜讯', 'New!')
            : pick('记事', 'Log');
      }
      const tdot = taskChip.querySelector('.task-dot');
      if (tdot) tdot.hidden = !(running || S.unreadDone > 0);
    }
  }

  const readyEggs = S.eggs.filter(isEggActionable).length;
  const badges = {
    den: (S.incomingGifts || []).length,
    breed: readyEggs,
    market: 0,
    me: 0,
  };
  $$('#tabs button').forEach((b) => {
    const active = b.dataset.tab === S.tab;
    b.classList.toggle('on', active);
    b.setAttribute('aria-selected', String(active));
    const n = badges[b.dataset.tab] || 0;
    const badge = b.querySelector('.badge');
    badge.hidden = n <= 0;
    if (n > 0) badge.textContent = n > 99 ? '99+' : n;
    if (b.dataset.tab === 'breed') badge.classList.add('good');
  });
}

const go = (tab) => {
  if (S.pending && !S.pendingMinimized) return;
  S.tab = tab;
  closeSheet(true);
  render();
  if (S.signer && ['den', 'breed', 'market'].includes(tab)) {
    refresh().then(render).catch(() => {});
  }
  if (S.signer && tab === 'me') refreshBalance();
};

async function refreshBalance() {
  if (!S.signer) return;
  try {
    S.info = await walletInfo(S.signer);
    syncChrome();
  } catch { /* 忽略 */ }
}

/* ------------------------------ 通用组件 ------------------------------ */

const pageHead = (title, sub, actionHtml = '') => `
  <div class="page-head">
    <div>
      <h1>${title}</h1>
      ${sub ? `<p class="page-sub">${sub}</p>` : ''}
    </div>
    ${actionHtml}
  </div>`;

const secHead = (title, hint = '', actionText = '', actionAttr = '') => `
  <div class="sec">
    <h2>${title}</h2>
    ${actionText
      ? `<button class="act" ${actionAttr}>${actionText}<svg class="ic"><use href="#i-chevron"/></svg></button>`
      : `<span class="hint">${hint}</span>`}
  </div>`;

const emptyBox = (icon, title, text, actionHtml = '') => `
  <div class="empty">
    <span class="mark"><svg class="ic"><use href="#${icon}"/></svg></span>
    <h3>${title}</h3>
    <p>${text}</p>
    ${actionHtml}
  </div>`;

function catCard(cat, delayIdx = -1, { showFav = true, hitTag = null } = {}) {
  const t = traitsFor(cat.dna);
  const g = gradeOf(t.rarity);
  const p = personaOf(cat.dna);
  const dnaHex = toHex(cat.dna);
  const max = S.cfg.config.params.maxBreed;
  const left = msLeft(catCooldownEnd(cat));
  const maxed = cat.breedCount >= max;
  const pState = catPendingState(cat);
  const pLabel = (isEn()
    ? { breed: 'Breeding', list: 'Listing', melt: 'Traveling', rename: 'Renaming', feed: 'Tea Time', gift: 'Wrapping' }
    : { breed: '繁育中', list: '托付中', melt: '准备环游', rename: '改名中', feed: '下午茶中', gift: '装礼盒中' }
  )[pState] || '';
  const fav = isFavCat(dnaHex);
  const pinned = isPinnedCat(dnaHex);
  const care = careProgress(ensureSocialLocal().care?.[dnaHex]);

  const ribbon = ribbonHtml(g);

  const quietDotCls = maxed ? 'max' : left > 0 ? 'nap' : '';
  const softSub = pLabel
    ? `<span class="status busy">${pLabel}</span>`
    : left > 0 && !maxed
      ? `<span class="nap-badge"><span class="nap-zzz">Zzz</span>${fmtNapTime(left)}</span>`
      : `<span class="temper-pill ${p.temper.cls}">${p.temper.name}</span><span>${care.xp > 0 ? `Lv.${care.lv}` : p.voice}</span>`;

  const card = el(`
    <div class="card minimal ${g.cls} ${pState ? 'is-pending' : ''}" role="button" tabindex="0" aria-label="${escHtml(nameOf(cat))}, ${genLong(cat.generation)}, ${gradeLabel(g)}">
      <span class="card-art">
        ${ribbon}
        ${showFav ? `<button class="card-fav ${fav ? 'on' : ''}" type="button" data-fav aria-label="${pick('收藏为最爱', 'Favorite')}">${fav ? '♥' : '♡'}</button>` : ''}
        ${pinned ? `<span class="card-pin-dot">${pick('窗台', 'Sill')}</span>` : ''}
        ${hitTag ? `<span class="card-gene-hit">${escHtml(hitTag)}</span>` : ''}
        ${catArt(cat.dna, 168)}
      </span>
      <span class="card-body">
        <span class="card-line">
          <b class="card-name">${escHtml(nameOf(cat))}</b>
          <i class="card-quiet-dot ${quietDotCls}" title="${maxed ? pick('荣誉猫主子', 'Retired') : left > 0 ? pick('打盹休息中', 'Napping') : pick('精力充沛', 'Energetic')}"></i>
        </span>
        <span class="card-soft-meta">${softSub}</span>
      </span>
    </div>`);
  if (delayIdx >= 0) {
    card.style.animationDelay = `${Math.min(delayIdx * 32, 180)}ms`;
  } else {
    card.style.animation = 'none';
  }
  const favBtn = card.querySelector('[data-fav]');
  if (favBtn) {
    favBtn.onclick = (e) => {
      e.stopPropagation();
      toggleFavCat(cat);
      render();
    };
  }
  card.onclick = () => {
    playTap();
    openCat(cat);
  };
  return card;
}

const EGG_WHISPERS = [
  '咕噜咕噜，好像在里面踢小脚丫呢～',
  '蛋壳暖烘烘的，听见轻轻的心跳声 ♡',
  '贴贴猫蛋，小宝宝害羞地翻了个身！',
  '感觉里面藏着超级可爱的小耳朵♪',
];
const EGG_WHISPERS_EN = [
  'Purr purr, sounds like tiny paws kicking inside~',
  'The shell is warm — hear a soft little heartbeat ♡',
  'Cuddled the egg and the kitten shyly turned over!',
  'I sense super-cute little ears hiding inside ♪',
];

function eggCard(egg) {
  const hatching = isEggHatching(egg);
  const ready = !hatching && isEggReady(egg);
  // 合约会自动抬升延迟上链猫蛋的孵化高度，不存在"坏蛋"，不再给出回收入口
  const hatchAt = eggHatchHeightOf(egg);
  const total = Math.max(1, S.cfg.config.params.hatchDelay);
  const left = msLeft(hatchAt);
  const almost = !hatching && !ready && left <= 0;
  const parent = (op) => {
    const c = S.cats.find((x) => x.outPoint.txHash === op?.txHash);
    return c ? nameOf(c) : null;
  };
  const pa = egg.isGenesis ? null : parent(egg.parentA);
  const pb = egg.isGenesis ? null : parent(egg.parentB);
  const parents = egg.isGenesis
    ? pick('初代创世猫蛋（Gen0 · 未来区块随机揭晓）', 'Genesis Egg (Gen 0 · Random traits on hatch)')
    : pa && pb ? `${pick('爸妈：', 'Parents: ')}${pa} × ${pb}` : pick(`第 ${egg.generation + 1} 代暖暖猫蛋`, `Gen ${egg.generation + 1} Cozy Egg`);

  const card = el(`
    <div class="egg-card ${hatching ? 'hatching' : ready ? 'ready' : almost ? 'almost' : ''}">
      <div class="egg-art" title="${pick('点一点贴贴猫蛋', 'Tap to cuddle egg')}"><img src="${eggArtFor(egg.dnaA)}" alt="${pick('猫蛋', 'Egg')}"></div>
      <div class="egg-main">
        <b>${hatching ? pick('蛋壳咔嚓作响，正在破壳中…', 'Crackling open — hatching…') : ready ? pick('蛋壳轻轻晃动，要破壳啦！', 'Wobbling — ready to hatch!') : almost ? pick('还差最后一点暖度…', 'Almost warm enough…') : pick('小猫正在蛋壳里长大（点蛋壳贴贴）', 'Growing inside the shell (tap to cuddle)')}</b>
        <small>${parents}</small>
        ${hatching || ready ? '' : `<div class="egg-cd">${cdHtml(hatchAt, total, { bar: true, doneText: pick('正在准备破壳…', 'Getting ready…') })}</div>`}
      </div>
      <button class="btn ${ready ? 'sage' : ''} sm" ${ready ? '' : 'disabled'}>
        ${hatching ? pick('破壳中', 'Hatching') : ready ? pick('迎接小猫', 'Hatch!') : almost ? pick('准备中…', 'Soon…') : pick('保温中', 'Warming')}
      </button>
    </div>`);
  const eggArtEl = card.querySelector('.egg-art');
  eggArtEl.onclick = () => {
    playTap();
    vibrate(8);
    card.querySelectorAll('.egg-whisper').forEach((n) => n.remove());
    const pool = isEn() ? EGG_WHISPERS_EN : EGG_WHISPERS;
    const msg = pool[Math.floor(Math.random() * pool.length)];
    const w = el(`<span class="egg-whisper">${msg}</span>`);
    card.appendChild(w);
    setTimeout(() => w.remove(), 1850);
  };
  const btn = card.querySelector('button');
  btn.onclick = () => doHatch(egg, btn);
  return card;
}

const birthOrderOf = (c) => (c.birthHeight && c.birthHeight > 0n ? Number(c.birthHeight) : (c.blockNumber || 0));

function sortCats(list, mode) {
  const arr = [...list];
  if (mode === 'birth-desc') arr.sort((a, b) => birthOrderOf(b) - birthOrderOf(a));
  else if (mode === 'birth-asc') arr.sort((a, b) => birthOrderOf(a) - birthOrderOf(b));
  else if (mode === 'rare-desc') arr.sort((a, b) => traitsFor(b.dna).rarity - traitsFor(a.dna).rarity);
  else if (mode === 'rare-asc') arr.sort((a, b) => traitsFor(a.dna).rarity - traitsFor(b.dna).rarity);
  else if (mode === 'name-asc') arr.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'zh-CN'));
  else if (mode === 'name-desc') arr.sort((a, b) => nameOf(b).localeCompare(nameOf(a), 'zh-CN'));
  return arr;
}

function buildSortBar(currentMode, onSelect) {
  const [curKey, curDir] = currentMode.split('-');
  const arrow = (k) => (curKey === k ? (curDir === 'asc' ? ' ↑' : ' ↓') : '');
  const sortIc = `<svg class="ic" style="width:12px;height:12px;margin-right:3px"><use href="#i-sort"/></svg>`;
  const bar = el(`
    <div class="filter-bar">
      <button class="pill-btn ${curKey === 'birth' ? 'on' : ''}" type="button" data-sk="birth">${curKey === 'birth' ? sortIc : ''}${pick('按出生时间', 'By Birth')}${arrow('birth')}</button>
      <button class="pill-btn ${curKey === 'rare' ? 'on' : ''}" type="button" data-sk="rare">${curKey === 'rare' ? sortIc : ''}${pick('按稀有度', 'By Rarity')}${arrow('rare')}</button>
      <button class="pill-btn ${curKey === 'name' ? 'on' : ''}" type="button" data-sk="name">${curKey === 'name' ? sortIc : ''}${pick('按名字', 'By Name')}${arrow('name')}</button>
    </div>`);
  bar.querySelectorAll('[data-sk]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.sk;
      let next;
      if (curKey === k) {
        next = `${k}-${curDir === 'desc' ? 'asc' : 'desc'}`;
      } else {
        next = k === 'name' ? 'name-asc' : `${k}-desc`;
      }
      vibrate(6);
      onSelect(next);
    };
  });
  return bar;
}

/* ------------------------------ 页签：猫舍 ------------------------------ */

function timeOfDayMeta() {
  const h = new Date().getHours();
  if (h >= 6 && h < 11) return { cls: 'tod-morning', label: pick('晨曦暖阳', 'Morning Sun') };
  if (h >= 11 && h < 17) return { cls: 'tod-afternoon', label: pick('午后晴窗', 'Sunny Afternoon') };
  if (h >= 17 && h < 20) return { cls: 'tod-evening', label: pick('橘色黄昏', 'Golden Dusk') };
  return { cls: 'tod-night', label: pick('星夜暖灯', 'Starry Night') };
}

function getWindowCats() {
  if (!S.cats.length) return [];
  const soc = ensureSocialLocal();
  const byHex = new Map(S.cats.map((c) => [toHex(c.dna), c]));
  const picked = [];
  for (const h of soc.pinnedCats || []) {
    if (byHex.has(h) && picked.length < 3) picked.push(byHex.get(h));
  }
  if (!picked.length) {
    // 默认按偏爱优先 + 稀有度优先选 1~3 只上窗台
    const sorted = [...S.cats].sort((a, b) => {
      const fa = isFavCat(toHex(a.dna)) ? 1 : 0;
      const fb = isFavCat(toHex(b.dna)) ? 1 : 0;
      if (fb !== fa) return fb - fa;
      return traitsFor(b.dna).rarity - traitsFor(a.dna).rarity;
    });
    return sorted.slice(0, Math.min(3, sorted.length));
  }
  return picked;
}

const DEN_SORT_LABELS = {
  'birth-desc': '最新入住',
  'birth-asc': '最早相识',
  'rare-desc': '花色稀有度',
  'name-asc': '按名字排序',
};
const DEN_SORT_LABELS_EN = {
  'birth-desc': 'Newest First',
  'birth-asc': 'Oldest First',
  'rare-desc': 'Highest Rarity',
  'name-asc': 'By Name (A–Z)',
};
const denSortLabels = () => (isEn() ? DEN_SORT_LABELS_EN : DEN_SORT_LABELS);

/** 挂载可复用的「基因与隐性检索」分区（猫舍 / 繁育 / 集市共用） */
function mountTraitFilterSection(host, { dnaList, filter, onChange }) {
  if (!host) return;
  host.innerHTML = `
    <div class="trait-sec-head">
      <h4>${pick('基因与隐性检索', 'Trait & Recessive Search')}</h4>
      <button class="trait-clear-btn" type="button" id="tf-clear" ${hasTraitFilter(filter) ? '' : 'hidden'}>${pick('清空基因条件', 'Clear Filter')}</button>
    </div>
    <div class="trait-controls">
      <button class="pill-btn ${filter.rareRecOnly ? 'on' : ''}" type="button" id="tf-rare-rec">${pick('✦ 含稀有隐性', '✦ Rare Recessive')}</button>
      <div class="trait-scope-seg" role="group" aria-label="${pick('基因检索范围', 'Gene scope')}">
        <button type="button" data-scope="any" class="${filter.scope === 'any' ? 'on' : ''}">${pick('显+隐', 'Both')}</button>
        <button type="button" data-scope="dom" class="${filter.scope === 'dom' ? 'on' : ''}">${pick('仅显性', 'Dom')}</button>
        <button type="button" data-scope="rec" class="${filter.scope === 'rec' ? 'on' : ''}">${pick('仅隐性', 'Rec')}</button>
      </div>
    </div>
    <input type="search" class="trait-search-input" id="tf-query" value="${escHtml(filter.query || '')}" placeholder="${pick('搜性状或基因座，如 异瞳、彩虹、双尾、虚空…', 'Search traits or loci, e.g. Heterochromia, Rainbow, Twin-Tail…')}">
    <div class="filter-sheet-chips" id="tf-chips" style="margin-top:8px"></div>`;

  const clearBtn = host.querySelector('#tf-clear');
  const rareBtn = host.querySelector('#tf-rare-rec');
  const qInput = host.querySelector('#tf-query');
  const chipsHost = host.querySelector('#tf-chips');

  const syncClear = () => {
    if (clearBtn) clearBtn.hidden = !hasTraitFilter(filter);
  };

  const paintChips = () => {
    const items = summarizeTraitCounts(dnaList, {
      scope: filter.scope || 'any',
      query: filter.query || '',
      limit: 12,
    });
    if (!items.length) {
      chipsHost.innerHTML = `<span class="tiny">${pick(`当前范围内没有匹配「${escHtml(filter.query || '')}」的基因`, `No traits matching "${escHtml(filter.query || '')}"`)}</span>`;
      return;
    }
    chipsHost.innerHTML = items.map((it) => {
      const on = filter.locusKey === it.locusKey && filter.alleleIdx === it.alleleIdx;
      const tierCls = it.weight === 1 ? 'legend' : it.weight <= 4 ? 'rare' : '';
      return `<button type="button" class="pill-btn trait-chip ${tierCls} ${on ? 'on' : ''}" data-tk="${it.locusKey}" data-ta="${it.alleleIdx}">${it.locusLabel}·${it.alleleLabel} <small>${it.count}</small></button>`;
    }).join('');
    chipsHost.querySelectorAll('[data-tk]').forEach((btn) => {
      btn.onclick = () => {
        playTap();
        const k = btn.dataset.tk;
        const a = Number(btn.dataset.ta);
        if (filter.locusKey === k && filter.alleleIdx === a) {
          filter.locusKey = null;
          filter.alleleIdx = null;
        } else {
          filter.locusKey = k;
          filter.alleleIdx = a;
        }
        syncClear();
        paintChips();
        onChange();
      };
    });
  };

  rareBtn.onclick = () => {
    playTap();
    filter.rareRecOnly = !filter.rareRecOnly;
    rareBtn.classList.toggle('on', filter.rareRecOnly);
    syncClear();
    onChange();
  };

  host.querySelectorAll('[data-scope]').forEach((btn) => {
    btn.onclick = () => {
      playTap();
      filter.scope = btn.dataset.scope;
      host.querySelectorAll('[data-scope]').forEach((x) => x.classList.toggle('on', x === btn));
      paintChips();
      onChange();
    };
  });

  qInput.oninput = () => {
    filter.query = qInput.value;
    if (filter.query.trim()) {
      filter.locusKey = null;
      filter.alleleIdx = null;
    }
    syncClear();
    paintChips();
    onChange();
  };

  clearBtn.onclick = () => {
    playTap();
    Object.assign(filter, defaultTraitFilter());
    qInput.value = '';
    rareBtn.classList.remove('on');
    host.querySelectorAll('[data-scope]').forEach((x) => x.classList.toggle('on', x.dataset.scope === 'any'));
    syncClear();
    paintChips();
    onChange();
  };

  paintChips();
}

/** 轻量排序浮层：排序是独立动作，不再藏进筛选抽屉的第三段 */
function openSortSheet({ title, labels, current, onPick }) {
  playTap();
  const draw = () => {
    openSheet(`
      ${sheetHead(title)}
      <p class="tiny" style="margin:-4px 0 6px">${pick('选一种排列方式，列表会立刻更新。', 'Choose a sort order to update the list.')}</p>
      <div class="filter-sheet-sec">
        <div class="filter-sheet-chips">
          ${Object.entries(labels).map(([id, label]) => `
            <button class="pill-btn ${current() === id ? 'on' : ''}" type="button" data-sort="${id}">${label}</button>`).join('')}
        </div>
      </div>
      <div class="sheet-actions"><button class="btn primary" data-close>${pick('完成', 'Done')}</button></div>`);
    $('#sheet-body').querySelectorAll('[data-sort]').forEach((b) => {
      b.onclick = () => { playTap(); onPick(b.dataset.sort); draw(); };
    });
  };
  draw();
}

function openDenFilterSheet(counts) {
  const statusOpts = [
    { id: 'all', label: pick(`全部小猫 (${counts.total})`, `All (${counts.total})`) },
    { id: 'fav', label: pick(`我的最爱 (${counts.fav})`, `Favorites (${counts.fav})`) },
    { id: 'ready', label: pick(`精力充沛 (${counts.ready})`, `Ready (${counts.ready})`) },
    { id: 'cool', label: pick(`打盹小憩 (${counts.cool})`, `Napping (${counts.cool})`) },
  ];
  const sortOpts = Object.entries(denSortLabels()).map(([id, label]) => ({ id, label }));

  const draw = () => {
    openSheet(`
      ${sheetHead(pick('筛选与整理猫舍', 'Filter & Sort Cattery'))}
      <p class="tiny" style="margin:-4px 0 4px">${pick('按状态、毛色或显/隐性基因挑出想见的小猫。', 'Filter kitties by status, coat color, or dominant/recessive traits.')}</p>
      <div class="filter-sheet-sec" id="den-trait-sec"></div>
      <div class="filter-sheet-sec">
        <h4>${pick('此刻状态', 'Status')}</h4>
        <div class="filter-sheet-chips">
          ${statusOpts.map((o) => `<button class="pill-btn ${S.denFilter === o.id ? 'on' : ''}" type="button" data-df="${o.id}">${o.label}</button>`).join('')}
        </div>
      </div>
      <div class="filter-sheet-sec">
        <h4>${pick('毛色氛围', 'Coat Palette')}</h4>
        <div class="filter-sheet-chips">
          ${COLOR_GROUPS.map((cg) => `<button class="pill-btn ${S.denColor === cg.id ? 'on' : ''}" type="button" data-dc="${cg.id}">${isEn() ? cg.labelEn : cg.label}</button>`).join('')}
        </div>
      </div>
      <div class="filter-sheet-sec">
        <h4>${pick('排列方式', 'Sort By')}</h4>
        <div class="filter-sheet-chips">
          ${sortOpts.map((so) => `<button class="pill-btn ${S.denSort === so.id ? 'on' : ''}" type="button" data-ds="${so.id}">${so.label}</button>`).join('')}
        </div>
      </div>
      <div class="sheet-actions">
        <button class="btn" id="df-reset">${pick('恢复默认', 'Reset')}</button>
        <button class="btn primary" data-close>${pick('看好啦', 'Done')}</button>
      </div>`);
    const body = $('#sheet-body');
    mountTraitFilterSection(body.querySelector('#den-trait-sec'), {
      dnaList: S.cats.map((c) => c.dna),
      filter: S.denTrait,
      onChange: () => render(),
    });
    body.querySelectorAll('[data-df]').forEach((b) => {
      b.onclick = () => { playTap(); S.denFilter = b.dataset.df; render(); draw(); };
    });
    body.querySelectorAll('[data-dc]').forEach((b) => {
      b.onclick = () => { playTap(); S.denColor = b.dataset.dc; render(); draw(); };
    });
    body.querySelectorAll('[data-ds]').forEach((b) => {
      b.onclick = () => { playTap(); S.denSort = b.dataset.ds; render(); draw(); };
    });
    body.querySelector('#df-reset').onclick = () => {
      playTap();
      S.denFilter = 'all';
      S.denColor = 'all';
      S.denTrait = defaultTraitFilter();
      S.denSort = 'birth-desc';
      render();
      draw();
    };
  };
  draw();
}

function openBreedTraitSheet(us) {
  openSheet(`
    ${sheetHead(pick('按基因筛选繁育候选', 'Filter Breeding Candidates'))}
    <p class="tiny" style="margin:-4px 0 4px">${pick('勾选「仅隐性」快速找出藏着稀有基因的潜在种猫。', 'Select "Rec" to spot kitties carrying hidden rare genes.')}</p>
    <div class="filter-sheet-sec" id="breed-trait-sec"></div>
    <div class="sheet-actions">
      <button class="btn" id="bt-reset">${pick('清空条件', 'Reset')}</button>
      <button class="btn primary" data-close>${pick('应用筛选', 'Apply')}</button>
    </div>`);
  const body = $('#sheet-body');
  mountTraitFilterSection(body.querySelector('#breed-trait-sec'), {
    dnaList: us.map((c) => c.dna),
    filter: S.breedTrait,
    onChange: () => render(),
  });
  body.querySelector('#bt-reset').onclick = () => {
    playTap();
    S.breedTrait = defaultTraitFilter();
    S.breedMatchPartner = false;
    render();
    closeSheet();
  };
}

function openMoodCalendarSheet() {
  const soc = ensureSocialLocal();
  const logs = soc.moodLogs || [];
  const moodMap = Object.fromEntries(MOOD_OPTIONS.map((m) => [m.id, m]));
  openSheet(`
    ${sheetHead(pick('共同心情手账', 'Shared Mood Journal'))}
    <p class="tiny" style="margin:-4px 0 12px">${pick('每一次情绪起伏，窗台上的小猫都认真替你记了下来。', 'Your windowsill kitties remember every mood you share with them.')}</p>
    ${logs.length
      ? logs.slice(0, 20).map((item) => {
          const mm = moodMap[item.moodId] || MOOD_OPTIONS[4];
          return `<div class="mood-log-item">
            <div class="av">${item.catDnaHex ? catArtCutout(fromHex(item.catDnaHex), 54) : ''}</div>
            <div style="flex:1;min-width:0">
              <div class="mood-reply-meta">
                <span>${escHtml(item.date)}</span>
                <span>·</span>
                <span style="color:var(--coral-2)">${isEn() ? mm.labelEn : mm.label}</span>
                <span>· ${escHtml(item.catName)}</span>
              </div>
              <p class="mood-reply-quote" style="margin-top:4px">“${escHtml(item.reply)}”</p>
            </div>
          </div>`;
        }).join('')
      : `<p class="tiny" style="text-align:center;padding:22px 0">${pick('在首页窗台下方点选今日心情贴纸，就能开启与小猫的共同手账哦。', 'Pick a mood sticker under your windowsill to start your shared journal!')}</p>`}
    <div class="sheet-actions"><button class="btn primary wide" data-close>${pick('合上手账', 'Close Journal')}</button></div>`);
}

function openWanderNoteSheet(wander) {
  openSheet(`
    ${sheetHead(pick('猫猫串门小纸条', 'Kitty Visit Note'))}
    <div class="wander-card">
      <div class="wander-top">
        <div class="wander-av">${wander.catDnaHex ? catArtCutout(fromHex(wander.catDnaHex), 64) : ''}</div>
        <div>
          <b style="font-size:14px">${escHtml(wander.catName)} ${pick('刚刚回家啦', 'just got home!')}</b>
          <div class="tiny" style="margin-top:2px">${pick(`去了「${escHtml(wander.targetHouseName)}」做客`, `Visited "${escHtml(wander.targetHouseName)}"`)}</div>
        </div>
      </div>
      <p class="diary-quote" style="margin:10px 0 0">“${escHtml(wander.story)}”</p>
    </div>
    <div class="sheet-actions">
      ${wander.targetLockArgs ? `<button class="btn" id="wn-visit">${pick('回访邻居小屋', 'Visit Neighbor')}</button>` : ''}
      <button class="btn primary" id="wn-claim">${wander.claimed ? pick('已经收下小鱼干', 'Fish Claimed') : pick(`收下 ${wander.fishBonus || 2} 条小鱼干`, `Claim ${wander.fishBonus || 2} Dried Fish`)}</button>
    </div>`);
  const body = $('#sheet-body');
  const claimBtn = body.querySelector('#wn-claim');
  claimBtn.onclick = async () => {
    if (!wander.claimed) {
      playCare('fish');
      confetti(16);
      await syncSocialPatch({ wanderLog: { ...wander, claimed: true } });
      render();
      toast(pick(`收下了「${wander.catName}」带回的 ${wander.fishBonus || 2} 条小鱼干`, `Claimed ${wander.fishBonus || 2} dried fish from "${wander.catName}"`));
    }
    closeSheet();
  };
  const visitBtn = body.querySelector('#wn-visit');
  if (visitBtn) {
    visitBtn.onclick = async () => {
      if (!wander.claimed) {
        await syncSocialPatch({ wanderLog: { ...wander, claimed: true } });
      }
      playTap();
      openVisitHouseSheet(wander.targetLockArgs);
    };
  }
}

function viewDen(animate = false) {
  if (!S.signer) return viewWelcome();

  const page = el('<div class="page"></div>');
  const readyEggs = S.eggs.filter(isEggActionable).length;
  const canBreed = usableCats().length;
  const adopting = isAdopting();
  const soc = ensureSocialLocal();
  const bonds = evaluateBonds(soc.album, S.cats);

  page.appendChild(el(pageHead(
    greetingOf(),
    S.cats.length
      ? pick(`${S.cats.length} 只小猫在屋里${S.eggs.length ? ` · ${S.eggs.length} 枚猫蛋` : ''}`, `${S.cats.length} kitties inside${S.eggs.length ? ` · ${S.eggs.length} eggs` : ''}`)
      : pick('领养你的第一只小猫吧', 'Adopt your first kitty'),
    `<button class="btn primary sm js-adopt" ${adopting ? 'disabled' : ''}><svg class="ic"><use href="#i-plus"/></svg>${adopting ? pick('领养中…', 'Adopting…') : pick('领养小猫', 'Adopt')}</button>`,
  )));

  // 新手引导放在首屏最上方：还没领养时默认展开，每一环都能一键直达
  const tasks = tasksCard();
  if (tasks) page.appendChild(tasks);

  if (!S.cats.length) {
    const freeLeft = freeAdoptLeftOf();
    const paidD = fmtD(paidAdoptTotalOf());
    page.appendChild(el(emptyBox(
      'i-paw',
      pick('猫舍还空荡荡的', 'Your Cattery Is Empty'),
      freeLeft > 0
        ? pick(`前 ${freeAdoptLimitOf()} 只免领养费，之后每只 ${paidD} 钻。`, `First ${freeAdoptLimitOf()} fee-free, then ${paidD} 💎 each.`)
        : pick(`领养初代小猫需 ${fmtD(adoptTotalOf())} 钻，也可以去集市挑一只邻居托付的小猫。`, `Adopting a Gen-0 kitty costs ${fmtD(adoptTotalOf())} 💎, or browse the Market for neighbors' kitties.`),
      `<button class="btn primary js-adopt" ${adopting ? 'disabled' : ''}><svg class="ic"><use href="#i-paw"/></svg>${adopting ? pick('领养中…', 'Adopting…') : pick(`领养小猫（${fmtD(adoptTotalOf())} 钻）`, `Adopt Kitty (${fmtD(adoptTotalOf())} 💎)`)}</button>`,
    )));
    return page;
  }

  // 1. 无框通透昼夜窗台（透明无底图小猫 + 窗格光影 + 软装 3 点位 + 夜间小台灯）
  const tod = timeOfDayMeta();
  const activeTheme = bonds.unlockedWindowThemes.includes(soc.activeWindowTheme)
    ? soc.activeWindowTheme
    : 'default';
  const surfaceCls = activeTheme === 'default' ? tod.cls : `wt-${activeTheme}`;
  const isNightTheme = document.documentElement.dataset.theme === 'night';
  const isDarkWindow = isNightTheme || activeTheme === 'starlight' || (activeTheme === 'default' && tod.cls === 'tod-night');
  const themeObj = WINDOW_THEMES.find((t) => t.id === activeTheme) || WINDOW_THEMES[0];
  const themeName = isEn() ? themeObj.nameEn : themeObj.name;
  const badgeIconId = isDarkWindow ? 'i-moon' : 'i-sun';
  const winCats = getWindowCats();
  const { unlocked: unlockedDecor } = evaluateUnlockedDecor(soc, S.cats, bonds);
  const wd = soc.windowDecor || {};
  const dLeft = wd.left && unlockedDecor.has(wd.left) ? wd.left : '';
  const dCenter = wd.center && unlockedDecor.has(wd.center) ? wd.center : '';
  const dRight = wd.right && unlockedDecor.has(wd.right) ? wd.right : '';

  const particlesHtml = [12, 28, 46, 67, 82, 91].map((leftPct, idx) =>
    `<i style="left:${leftPct}%;top:${20 + (idx * 13) % 52}%;animation-delay:${(idx * 1.1).toFixed(1)}s"></i>`,
  ).join('');

  const lampHtml = isDarkWindow
    ? `<svg class="window-lamp" viewBox="0 0 40 52" aria-hidden="true">
         <circle cx="20" cy="18" r="16" fill="rgba(255,222,148,.22)"/>
         <path d="M10 22h20l-3.5-11h-13L10 22Z" fill="#f7dca4" stroke="#8a6842" stroke-width="1.6"/>
         <path d="M20 22v22M13 44h14" stroke="#d5b892" stroke-width="2" stroke-linecap="round"/>
       </svg>`
    : '';

  // 2. 轻柔提醒（礼盒 / 猫蛋 / 串门纸条）收进窗台角标，不再单独占首屏一整行
  const noticeItems = [];
  if (S.incomingGifts?.length) {
    noticeItems.push({ kind: 'gift', cls: 'is-gift', icon: 'i-gift', label: pick(`${S.incomingGifts.length} 份蝴蝶结礼盒待拆`, `${S.incomingGifts.length} gift box(es) waiting`) });
  }
  if (readyEggs) {
    noticeItems.push({ kind: 'egg', cls: '', icon: 'i-egg', label: pick(`${readyEggs} 枚猫蛋轻轻晃动`, `${readyEggs} egg(s) ready to hatch`) });
  }
  const todayWander = soc.wanderLog && soc.wanderLog.date === todayDateKey() && !soc.wanderLog.claimed ? soc.wanderLog : null;
  if (todayWander) {
    noticeItems.push({ kind: 'wander', cls: 'is-wander', icon: 'i-mail', label: pick(`${todayWander.catName} 串门带回小纸条`, `${todayWander.catName} brought a visit note`) });
  }

  // 2.1 蝴蝶结礼盒：猫舍首屏醒目横幅，点一下直接拆礼盒
  if (S.incomingGifts?.length) {
    const giftCount = S.incomingGifts.length;
    const giftBanner = el(`
      <button class="gift-banner" type="button" id="den-gift-banner">
        <span class="gift-banner-ico"><svg class="ic"><use href="#i-gift"/></svg></span>
        <span class="gift-banner-txt">
          <b>${pick(`${giftCount} 份蝴蝶结礼盒等你拆开 🎁`, `${giftCount} Gift Box(es) Waiting 🎁`)}</b>
          <small>${pick('闺蜜送来的小猫正在门口等你，快拆开看看', 'A friend sent a kitty to your door — tap to unwrap!')}</small>
        </span>
        <svg class="ic"><use href="#i-chevron"/></svg>
      </button>`);
    giftBanner.onclick = () => { playTap(); openReceiveGiftSheet(S.incomingGifts[0]); };
    page.appendChild(giftBanner);
  }

  const winStage = el(`
    <section class="window-stage ${surfaceCls} ${isDarkWindow ? 'is-dark' : ''}">
      <div class="window-particles">${particlesHtml}</div>
      ${lampHtml}
      ${dLeft ? `<div class="window-decor decor-left">${renderDecorSvg(dLeft)}</div>` : ''}
      ${dCenter ? `<div class="window-decor decor-center">${renderDecorSvg(dCenter)}</div>` : ''}
      ${dRight ? `<div class="window-decor decor-right ${dRight === 'chime' ? 'is-hanging' : ''}">${renderDecorSvg(dRight)}</div>` : ''}
      <div class="window-head">
        <span class="window-badge"><svg class="ic"><use href="#${badgeIconId}"/></svg>${tod.label} · ${themeName}</span>
        <div class="window-tools">
          ${noticeItems.length ? `<button class="window-notice-btn" type="button" id="den-notice-btn" aria-label="${pick(`${noticeItems.length} 条新提醒`, `${noticeItems.length} alerts`)}"><svg class="ic"><use href="#${noticeItems[0].icon}"/></svg><em>${noticeItems.length}</em></button>` : ''}
          <span class="window-fish" title="${pick('小鱼干', 'Dried Fish')}"><svg class="ic"><use href="#i-fish"/></svg>${soc.fish ?? 0}</span>
          <button class="window-pill-btn" type="button" id="den-theme-btn"><svg class="ic"><use href="#i-window"/></svg>${pick('装扮', 'Decor')}</button>
        </div>
      </div>
      <div class="window-cats"></div>
    </section>`);
  const winCatsHost = winStage.querySelector('.window-cats');
  for (const wc of winCats) {
    const wg = gradeOf(traitsFor(wc.dna).rarity);
    const slot = el(`
      <div class="wcat ${wg.cls} pet-stage">
        <div class="wcat-art" title="${pick(`摸摸 ${escHtml(nameOf(wc))}`, `Pet ${escHtml(nameOf(wc))}`)}">${catArtCutout(wc.dna, 112)}</div>
        <button class="wcat-name" type="button">${wg.cls === 'legend' ? '<svg class="ic wcat-crown"><use href="#i-crown"/></svg>' : ''}${escHtml(nameOf(wc))}</button>
      </div>`);
    bindPettable(slot, slot.querySelector('.wcat-art'), wc.dna, {
      onPet: () => performCare(wc, 'pet', { silent: true }),
    });
    slot.querySelector('.wcat-name').onclick = (e) => {
      e.stopPropagation();
      playTap();
      openCat(wc);
    };
    winCatsHost.appendChild(slot);
  }
  winStage.querySelector('#den-theme-btn').onclick = () => { playTap(); openWindowThemeSheet(); };
  page.appendChild(winStage);

  const openNotice = (kind) => {
    playTap();
    if (kind === 'gift' && S.incomingGifts?.[0]) openReceiveGiftSheet(S.incomingGifts[0]);
    else if (kind === 'egg') go('breed');
    else if (kind === 'wander' && todayWander) openWanderNoteSheet(todayWander);
  };
  const noticeBtn = winStage.querySelector('#den-notice-btn');
  if (noticeBtn) {
    noticeBtn.onclick = () => {
      playTap();
      openSheet(`
        ${sheetHead(pick('猫舍小纸条', 'Cattery Alerts'))}
        <div class="notice-sheet-list">
          ${noticeItems.map((it) => `
            <button type="button" class="notice-sheet-item ${it.cls}" data-notice="${it.kind}">
              <svg class="ic"><use href="#${it.icon}"/></svg>
              <span>${escHtml(it.label)}</span>
              <svg class="ic"><use href="#i-chevron"/></svg>
            </button>`).join('')}
        </div>`);
      $('#sheet-body').querySelectorAll('[data-notice]').forEach((b) => {
        b.onclick = () => { closeSheet(); openNotice(b.dataset.notice); };
      });
    };
  }

  // 3. 今日心情树洞（移到猫网格之后，首屏优先露出小猫）
  const today = todayDateKey();
  const todayMood = (soc.moodLogs || []).find((x) => x.date === today);
  const heroCat = winCats[0] || S.cats[0];
  const todayMoodOpt = todayMood ? (MOOD_OPTIONS.find((m) => m.id === todayMood.moodId) || MOOD_OPTIONS[4]) : null;
  const moodCard = el(`
    <section class="mood-card">
      <button class="mood-bar" type="button" id="den-mood-toggle">
        <svg class="ic"><use href="#i-heart"/></svg>
        <span class="mood-bar-txt">${todayMood
          ? pick(`今日心情 · ${escHtml(todayMoodOpt.label)}<small>“${escHtml(todayMood.reply)}”</small>`, `Today’s Mood · ${escHtml(todayMoodOpt.labelEn)}<small>“${escHtml(todayMood.reply)}”</small>`)
          : pick(`「${escHtml(nameOf(heroCat))}」问你：此刻心情如何？`, `"${escHtml(nameOf(heroCat))}" asks: How are you feeling?`)}</span>
        <span class="mood-bar-act">${todayMood ? pick('手账 ›', 'Journal ›') : (S.denMoodOpen ? pick('收起', 'Hide') : pick('记一笔', 'Log Mood'))}</span>
      </button>
      <div class="mood-bar-pop" ${S.denMoodOpen && !todayMood ? '' : 'hidden'}>
        <div class="mood-pills">
          ${MOOD_OPTIONS.map((m) => `
            <button class="mood-pill t-${m.tone}" type="button" data-mood="${m.id}">
              <svg class="ic"><use href="#${m.icon}"/></svg>${isEn() ? m.labelEn : m.label}
            </button>`).join('')}
        </div>
        <div class="mood-bar-pop-foot">
          <button class="mood-cal-btn" type="button" id="den-mood-cal"><svg class="ic" style="width:12px;height:12px"><use href="#i-calendar"/></svg>${pick('查看心情手账', 'View Mood Journal')}</button>
        </div>
      </div>
    </section>`);
  moodCard.querySelector('#den-mood-toggle').onclick = () => {
    if (todayMood) {
      playPageTurn();
      openMoodCalendarSheet();
    } else {
      playTap();
      S.denMoodOpen = !S.denMoodOpen;
      render();
    }
  };
  const calBtn = moodCard.querySelector('#den-mood-cal');
  if (calBtn) calBtn.onclick = () => { playPageTurn(); openMoodCalendarSheet(); };
  moodCard.querySelectorAll('[data-mood]').forEach((b) => {
    b.onclick = async () => {
      const mId = b.dataset.mood;
      const reply = moodReplyOf(heroCat.dna, mId);
      playChime();
      vibrate(8);
      S.denMoodOpen = false;
      await syncSocialPatch({
        addMoodLog: {
          date: today,
          moodId: mId,
          catName: nameOf(heroCat),
          catDnaHex: toHex(heroCat.dna),
          reply,
          at: Date.now(),
        },
      });
      render();
      toast(`「${nameOf(heroCat)}」：${reply}`, false, 3600);
    };
  });
  // 心情卡下沉到猫网格之后：猫舍首屏的主角是猫，不是心情问卷

  // 4. 四行筛选 → 单胶囊 + 轻排序 + 抽屉（支持显/隐性基因检索）
  const favCount = S.cats.filter((c) => isFavCat(toHex(c.dna))).length;
  const coolCount = S.cats.filter((c) => isCatCooling(c) && c.breedCount < S.cfg.config.params.maxBreed).length;
  const denHitMap = new Map();
  let filtered = S.cats.filter((c) => {
    if (!matchColorGroup(c.dna, S.denColor)) return false;
    const ev = evalTraitFilter(c.dna, S.denTrait);
    if (!ev.matched) return false;
    if (ev.hitTag) denHitMap.set(toHex(c.dna), ev.hitTag);
    return true;
  });
  if (S.denFilter === 'fav') filtered = filtered.filter((c) => isFavCat(toHex(c.dna)));
  else if (S.denFilter === 'ready') filtered = filtered.filter((c) => !isCatCooling(c) && c.breedCount < S.cfg.config.params.maxBreed);
  else if (S.denFilter === 'cool') filtered = filtered.filter((c) => isCatCooling(c) && c.breedCount < S.cfg.config.params.maxBreed);

  const statusLblMap = isEn()
    ? { all: 'All Kitties', fav: 'Favorites', ready: 'Ready', cool: 'Napping' }
    : { all: '全部小猫', fav: '我的最爱', ready: '精力充沛', cool: '打盹小憩' };
  const colorObj = COLOR_GROUPS.find((c) => c.id === S.denColor);
  const traitLbl = traitFilterLabel(S.denTrait);
  const capParts = [];
  if (S.denFilter !== 'all') capParts.push(statusLblMap[S.denFilter]);
  if (S.denColor !== 'all' && colorObj) capParts.push(isEn() ? colorObj.labelEn : colorObj.label);
  if (traitLbl) capParts.push(traitLbl);
  const capLabel = capParts.length ? capParts.join(' · ') : pick('全部小猫', 'All Kitties');
  const hasFilter = S.denFilter !== 'all' || S.denColor !== 'all' || hasTraitFilter(S.denTrait);

  const tools = el(`
    <div class="tools-row">
      <button class="filter-capsule ${hasFilter ? 'on' : ''}" type="button" id="den-filter-btn">
        <svg class="ic"><use href="#i-filter"/></svg>
        <span class="txt">${capLabel}</span>
        <span class="cnt">${filtered.length}</span>
        <span class="caret">▾</span>
      </button>
      <button class="sort-light" type="button" id="den-sort-btn">
        <svg class="ic"><use href="#i-sort"/></svg>
        <span>${denSortLabels()[S.denSort] || denSortLabels()['birth-desc']}</span>
        <span class="caret">▾</span>
      </button>
    </div>`);
  const openFilter = () => {
    playTap();
    openDenFilterSheet({ total: S.cats.length, fav: favCount, ready: canBreed, cool: coolCount });
  };
  tools.querySelector('#den-filter-btn').onclick = openFilter;
  tools.querySelector('#den-sort-btn').onclick = () => openSortSheet({
    title: pick('整理猫舍', 'Sort Cattery'),
    labels: denSortLabels(),
    current: () => S.denSort,
    onPick: (id) => { S.denSort = id; render(); },
  });
  page.appendChild(tools);

  const shown = sortCats(filtered, S.denSort);
  if (!shown.length) {
    page.appendChild(el(emptyBox(
      'i-paw',
      pick('这个分类下还没有小猫', 'No Kitties Match'),
      pick('换个色系、基因条件或状态看看，或者去集市橱窗逛一逛吧。', 'Try a different color, gene filter, or status—or browse the Market.'),
      `<button class="btn sm" id="den-reset-filter">${pick('看全部小猫', 'Show All')}</button>`,
    )));
    page.querySelector('#den-reset-filter').onclick = () => {
      S.denFilter = 'all';
      S.denColor = 'all';
      S.denTrait = defaultTraitFilter();
      render();
    };
  } else {
    const grid = el('<div class="cat-grid"></div>');
    shown.forEach((cat, i) => grid.appendChild(catCard(cat, animate ? i : -1, { hitTag: denHitMap.get(toHex(cat.dna)) || null })));
    page.appendChild(grid);
  }
  page.appendChild(moodCard);

  return page;
}

/** 新手引导：首屏可见的 4 步上手卡，当前步骤一键直达 */
function tasksCard() {
  const bred = S.eggs.length > 0 || S.cats.some((c) => c.generation > 0);
  const hatched = S.cats.some((c) => c.generation > 0);
  const steps = [
    {
      zh: pick('领养第一只小猫', 'Adopt your first kitty'),
      hint: pick('点一下就能遇见专属于你的花色，前两只免领养费', 'Tap to meet your unique kitty — first two are fee-free'),
      done: S.cats.length > 0,
      action: 'adopt',
      cta: pick('领养小猫', 'Adopt'),
    },
    {
      zh: pick('凑齐两只小伙伴', 'Collect two kitties'),
      hint: pick('再领一只，两只小猫就能在繁育小窝结伴', 'Adopt one more so they can pair up in the Breeding Nest'),
      done: S.cats.length >= 2,
      action: 'adopt',
      cta: pick('再领一只', 'Adopt Another'),
    },
    {
      zh: pick('产下一枚暖暖猫蛋', 'Breed a cozy egg'),
      hint: pick('去繁育页挑两只精力充沛的小猫配对', 'Pick two ready kitties on the Breed tab'),
      done: bred,
      action: 'breed',
      cta: pick('去繁育小窝', 'Go to Breed'),
    },
    {
      zh: pick('迎接小猫破壳', 'Hatch your kitten'),
      hint: pick('猫蛋保温结束后回来接它，收获新宝宝', 'Welcome your new kitten when incubation finishes'),
      done: hatched,
      action: 'breed',
      cta: pick('去接小猫', 'Hatch Now'),
    },
  ];
  const done = steps.filter((s) => s.done).length;
  if (S.taskClosed || done === steps.length) return null;
  const curIdx = steps.findIndex((x) => !x.done);
  const curStep = steps[curIdx] || steps[0];
  // 只在新用户（还没领养）默认展开；老用户默认收起，让小猫出现在首屏。
  // S.denHandnoteOpen 未设置时按上面的默认，用户手动点过之后完全尊重其选择。
  const expanded = done === 0 ? S.denHandnoteOpen !== false : S.denHandnoteOpen === true;

  const box = el(`
    <section class="handnote ${expanded ? 'open' : ''}" id="onboard-card">
      <button class="hn-line" type="button" id="hn-toggle">
        <span class="hn-ico"><svg class="ic"><use href="#i-book"/></svg></span>
        <span class="hn-txt"><b>${pick('新手引导', 'Starter Guide')}</b><small>${pick(`第 ${curIdx + 1} 步 / 共 ${steps.length} 步 · ${curStep.zh}`, `Step ${curIdx + 1}/${steps.length} · ${curStep.zh}`)}</small></span>
        <span class="hn-dots">${steps.map((s) => `<i class="${s.done ? 'on' : ''}"></i>`).join('')}</span>
        <span class="hn-chev">›</span>
      </button>
      <div class="hn-body">
        <div class="hn-current">
          <b>${curStep.zh}</b>
          <small>${curStep.hint}</small>
          <button class="btn primary sm hn-cta" type="button" data-step="${curIdx}">${curStep.cta}<svg class="ic"><use href="#i-chevron"/></svg></button>
        </div>
        <div class="hn-steps">
          ${steps.map((s, i) => `
            <button class="task ${s.done ? 'done' : ''} ${i === curIdx ? 'cur' : ''}" type="button" data-step="${i}">
              <span class="den">${s.done ? '<svg class="ic"><use href="#i-check"/></svg>' : i + 1}</span>
              <span class="tx"><b>${s.zh}</b><small>${s.hint}</small></span>
              ${i === curIdx ? `<span class="go">${pick('现在做', 'Go')}<svg class="ic"><use href="#i-chevron"/></svg></span>` : ''}
            </button>`).join('')}
        </div>
        <div class="hn-foot">
          <button class="js-help" type="button">${pick('玩法小册子', 'Guidebook')}</button>
          <button type="button" data-dismiss>${pick('先自己逛逛', 'Dismiss')}</button>
        </div>
      </div>
    </section>`);
  const runStep = (i) => {
    const step = steps[i];
    if (!step || step.done) return;
    playTap();
    if (step.action === 'adopt') adopt();
    else go('breed');
  };
  box.querySelectorAll('[data-step]').forEach((b) => {
    b.onclick = () => runStep(Number(b.dataset.step));
  });
  box.querySelector('#hn-toggle').onclick = () => {
    playPageTurn();
    S.denHandnoteOpen = !S.denHandnoteOpen;
    render();
  };
  box.querySelector('[data-dismiss]').onclick = (e) => {
    e.stopPropagation();
    S.taskClosed = true;
    try { localStorage.setItem(TASK_KEY, '1'); } catch { /* 忽略 */ }
    render();
  };
  return box;
}

/* ------------------------------ 页签：繁育 ------------------------------ */

function viewBreed() {
  if (!S.signer) return viewWelcome();

  const page = el('<div class="page"></div>');
  const p = S.cfg.config.params;
  const us = usableCats();
  const pool = breedPoolCats();
  const [a, b] = S.pick;
  const both = !!(a && b);
  const same = both && sameCat(a, b);
  const cooling = both && !same && (!us.some((c) => sameCat(c, a)) || !us.some((c) => sameCat(c, b)));
  const valid = both && !same && !cooling;
  const fee = breedFeeOf();
  const totalCost = breedTotalOf();
  const poor = totalCost > (S.info?.balance ?? 0n);
  const canGo = valid && !poor;

  page.appendChild(el(pageHead(
    pick('繁育小窝', 'Breeding Nest'),
    pick('选两只小猫结伴，探索隐性基因惊喜', 'Pair two kitties to discover hidden genetic surprises'),
    us.length >= 2
      ? `<button class="btn sm" id="breed-magic"><svg class="ic"><use href="#i-wand"/></svg>${pick('缘分推荐', 'Best Match')}</button>`
      : '',
  )));
  const magicBtn = page.querySelector('#breed-magic');
  if (magicBtn) {
    magicBtn.onclick = () => {
      const rec = recommendPair(us);
      if (!rec) return;
      S.pick = [rec[0], rec[1]];
      S.previewKey = '';
      playSuccess();
      vibrate(10);
      toast(pick(`已为你挑出契合度最高的组合：${nameOf(rec[0])} × ${nameOf(rec[1])} ✨`, `Best match picked: ${nameOf(rec[0])} × ${nameOf(rec[1])} ✨`));
      render();
    };
  }

  const readyEgg = S.eggs.some(isEggActionable);
  const adopting = isAdopting();
  const step = readyEgg && !valid ? 3 : valid ? 2 : 1;
  const stepNode = (idx, label) => {
    const stateCls = idx < step ? 'is-done' : idx === step ? 'is-active' : 'is-todo';
    const badge = idx < step ? '<svg class="ic"><use href="#i-check"/></svg>' : idx;
    return `<div class="flow-step ${stateCls}"><b>${badge}</b><span>${label}</span></div>`;
  };
  page.appendChild(el(`
    <div class="flow" aria-label="${pick('繁育步骤', 'Breeding steps')}">
      ${stepNode(1, pick('选两只猫', 'Pick Pair'))}
      <span class="flow-line ${step > 1 ? 'is-done' : ''}"></span>
      ${stepNode(2, pick('产下猫蛋', 'Breed'))}
      <span class="flow-line ${step > 2 ? 'is-done' : step === 2 ? 'is-active' : ''}"></span>
      ${stepNode(3, pick('破壳相见', 'Meet Kitten'))}
    </div>`));

  const slotHtml = (i) => {
    const cat = S.pick[i];
    if (!cat) {
      return `<div class="slot" data-slot="${i}">
        <span class="plus"><svg class="ic"><use href="#i-plus"/></svg></span>
        <span>${pick('选一只小猫', 'Pick a Kitty')}</span>
      </div>`;
    }
    return `<div class="slot filled" data-slot="${i}">
      <button class="slot-clear" type="button" data-clear-slot="${i}" aria-label="${pick('取消选择', 'Clear')} ${escHtml(nameOf(cat))}" title="${pick('取消选择', 'Clear')}">✕</button>
      <span class="art">${catArt(cat.dna, 160)}</span>
      <span class="slot-tag"><span>${escHtml(nameOf(cat))}</span><small>${genShort(cat.generation)}</small></span>
    </div>`;
  };
  const pair = el(`
    <div class="breed-pair">
      ${slotHtml(0)}
      <button class="swap-btn ${valid ? 'paired' : ''}" id="breed-swap" aria-label="${pick('交换两只猫的位置', 'Swap kitties')}">
        <svg class="ic"><use href="#${valid ? 'i-heart' : 'i-swap'}"/></svg>
      </button>
      ${slotHtml(1)}
    </div>`);
  pair.querySelectorAll('[data-slot]').forEach((n) => {
    n.onclick = () => pickCat(Number(n.dataset.slot));
  });
  pair.querySelectorAll('[data-clear-slot]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation(); // 不要触发外层软垫的「重新选猫」
      playTap();
      const i = Number(btn.dataset.clearSlot);
      S.pick[i] = null;
      S.previewKey = '';
      vibrate(8);
      render();
    };
  });
  pair.querySelector('#breed-swap').onclick = () => {
    S.pick = [S.pick[1], S.pick[0]];
    vibrate(8);
    render();
  };
  page.appendChild(pair);

  if (same) {
    page.appendChild(el(`<div class="notice bad"><svg class="ic"><use href="#i-help"/></svg>${pick('不能选同一只小猫哦，再挑一位伙伴吧', 'Cannot pair the same kitty with itself — pick another!')}</div>`));
  } else if (cooling) {
    page.appendChild(el(`<div class="notice"><svg class="ic"><use href="#i-clock"/></svg>${pick('有小猫正在小憩休息，换一只或稍等一会儿', 'One of the kitties is resting — pick another or wait a bit')}</div>`));
  }

  if (!both && pool.length) {
    const chosenOne = S.pick[0] || S.pick[1];
    const breedHitMap = new Map();
    const filteredPool = pool.filter((cat) => {
      const ev = evalTraitFilter(cat.dna, S.breedTrait);
      if (!ev.matched) return false;
      let tag = ev.hitTag;
      if (S.breedMatchPartner && chosenOne) {
        if (sameCat(cat, chosenOne)) return false;
        const shared = findSharedRareGenes(chosenOne.dna, cat.dna);
        if (!shared.length) return false;
        tag = `${pick('共·', 'Shared·')}${shared[0].alleleLabel}`;
      }
      if (tag) breedHitMap.set(toHex(cat.dna), tag);
      return true;
    });
    const sortedReady = sortCats(filteredPool.filter((c) => !isCatCooling(c)), S.pickSort);
    const sortedCool = sortCats(filteredPool.filter((c) => isCatCooling(c)), S.pickSort);
    const sortedPool = [...sortedReady, ...sortedCool];

    const btLbl = traitFilterLabel(S.breedTrait);
    const breedTools = el(`
      <div class="breed-filter-row">
        <button class="pill-btn ${hasTraitFilter(S.breedTrait) ? 'on' : ''}" type="button" id="br-trait-btn">
          <svg class="ic" style="width:12px;height:12px;margin-right:3px"><use href="#i-filter"/></svg>${btLbl || pick('按基因/隐性筛', 'Trait / Recessive Filter')}
        </button>
        ${chosenOne ? `<button class="pill-btn ${S.breedMatchPartner ? 'on' : ''}" type="button" id="br-shared-btn">${pick('✦ 找同隐性搭档', '✦ Shared Rare Recessive')}</button>` : ''}
      </div>`);
    breedTools.querySelector('#br-trait-btn').onclick = () => {
      playTap();
      openBreedTraitSheet(pool);
    };
    const sharedBtn = breedTools.querySelector('#br-shared-btn');
    if (sharedBtn) {
      sharedBtn.onclick = () => {
        playTap();
        S.breedMatchPartner = !S.breedMatchPartner;
        render();
      };
    }

    const hintText = sortedCool.length
      ? pick(`${sortedReady.length} 只可配对 · ${sortedCool.length} 只冷却中`, `${sortedReady.length} ready · ${sortedCool.length} resting`)
      : pick(`${sortedReady.length}/${us.length} 只精力充沛`, `${sortedReady.length}/${us.length} ready`);
    page.appendChild(el(`<div class="sec" style="margin-top:2px"><h2 style="font-size:13px">${pick('轻点直接入座', 'Tap to Select')}</h2><span class="hint">${hintText}</span></div>`));
    page.appendChild(breedTools);
    page.appendChild(buildSortBar(S.pickSort, (next) => {
      S.pickSort = next;
      render();
    }));

    if (!sortedPool.length) {
      page.appendChild(el(`<div class="notice" style="justify-content:space-between"><span>${pick('当前基因条件下没有可配对小猫', 'No matching kitties for this filter')}</span><button class="btn sm" id="br-clear-filter">${pick('看全部', 'Show All')}</button></div>`));
      page.querySelector('#br-clear-filter').onclick = () => {
        playTap();
        S.breedTrait = defaultTraitFilter();
        S.breedMatchPartner = false;
        render();
      };
    } else {
      const strip = el(`<div class="pick-strip"></div>`);
      for (const cat of sortedPool) {
        const tag = breedHitMap.get(toHex(cat.dna));
        const coolingCat = isCatCooling(cat);
        const item = el(`<button class="pick${coolingCat ? ' is-cooling' : ''}" type="button">
          ${catArt(cat.dna, 68)}
          ${tag ? `<em class="pick-gene-tag">${escHtml(tag)}</em>` : ''}
          ${coolingCat ? `<em class="pick-cd">${pick('冷却', 'Rest')} ${cdHtml(catCooldownEnd(cat), cooldownBlocks(cat.generation), { doneText: pick('可配对', 'Ready') })}</em>` : ''}
          <span>${escHtml(nameOf(cat))}</span>
        </button>`);
        item.onclick = () => {
          if (isCatCooling(cat)) {
            notifyCatCooling(cat);
            return;
          }
          const slot = S.pick[0] ? 1 : 0;
          if (S.pick[1 - slot] && sameCat(S.pick[1 - slot], cat)) {
            toast(pick('不能选同一只小猫哦', 'Cannot pick the same kitty'), true);
            return;
          }
          S.pick[slot] = cat;
          vibrate(8);
          render();
        };
        strip.appendChild(item);
      }
      page.appendChild(strip);
    }
  }

  if (!both && us.length === 1) {
    page.appendChild(el(`
      <div class="notice" style="justify-content:space-between;padding-right:8px">
        <span style="display:flex;align-items:center;gap:7px">
          <svg class="ic"><use href="#i-paw"/></svg>${pick('还差一位小伙伴就能配对啦', 'Adopt one more kitty to start breeding')}
        </span>
        <button class="btn sm js-adopt" ${adopting ? 'disabled' : ''}>${adopting ? pick('领养中…', 'Adopting…') : pick(`领养小猫（${fmtD(adoptTotalOf())} 钻）`, `Adopt (${fmtD(adoptTotalOf())} 💎)`)}</button>
      </div>`));
  }

  if (valid) {
    const key = opKey(a.outPoint) + '>' + opKey(b.outPoint);
    let fresh = false;
    if (S.previewKey !== key) {
      S.previewKey = key;
      S.previews = [0, 1, 2, 3].map(() =>
        derive(a.dna, b.dna, crypto.getRandomValues(new Uint8Array(32))),
      );
      fresh = true;
    } else if (S.previewFresh) {
      fresh = true;
      S.previewFresh = false;
    }

    // 缘分契合度与隐性基因彩蛋预告卡
    const fc = breedForecast(a.dna, b.dna);
    page.appendChild(el(`
      <div class="forecast-card">
        <div class="forecast-top">
          <span class="forecast-score">💕 ${pick('缘分契合度', 'Harmony')} ${fc.score}%</span>
          <span class="forecast-sub">${fc.label}</span>
        </div>
        ${fc.domHighlights.length
          ? `<div class="forecast-row">
              <small>${pick('高颜值遗传亮点', 'Highlighted Dominant Traits')}</small>
              <div class="chips">${fc.domHighlights.map((h) => `<span class="tchip ${h.tier.en === 'legend' ? 'legend' : 'rare'}"><span class="k">${h.label || h.zh}</span>${h.val}</span>`).join('')}</div>
            </div>`
          : ''}
        ${fc.hiddenSurprises.length
          ? `<div class="forecast-row">
              <small>${pick('✨ 隐性基因彩蛋（有概率惊喜返祖觉醒！）', '✨ Hidden Recessives (chance to awaken!)')}</small>
              <div class="chips">${fc.hiddenSurprises.map((h) => `<span class="tchip legend"><span class="k">${h.label || h.zh}</span>${h.val}${h.both ? pick(' · 双重加持', ' · Both Parents') : ''}</span>`).join('')}</div>
            </div>`
          : `<p class="tiny" style="margin:4px 0 0">${pick('每次繁育还有 1/256 概率触发神秘基因变异惊喜哦 ✨', 'Every breed also has a 1/256 chance for a rare mutation ✨')}</p>`}
      </div>`));

    const pvWrap = el(`
      <div>
        <div class="sec" style="margin:0 0 8px">
          <h2 style="font-size:13px">${pick('宝宝可能的长相（点图放大看）', 'Possible Offspring (tap to preview)')}</h2>
          <button class="act" id="pv-reroll"><svg class="ic"><use href="#i-dice"/></svg>${pick('换一批看看', 'Reroll')}</button>
        </div>
        <div class="preview-strip">${S.previews.map((d, i) => {
          const pg = gradeOf(traitsFor(d).rarity);
          return `<div class="pv${fresh ? ' fresh' : ''}" data-pv="${i}" ${fresh ? `style="animation-delay:${i * 40}ms"` : ''}>
            ${catArt(d, 96)}
            <span class="pv-stars">${'★'.repeat(pg.stars)}</span>
          </div>`;
        }).join('')}</div>
      </div>`);
    pvWrap.querySelector('#pv-reroll').onclick = () => {
      playTap();
      vibrate(8);
      S.previews = [0, 1, 2, 3].map(() =>
        derive(a.dna, b.dna, crypto.getRandomValues(new Uint8Array(32))),
      );
      S.previewFresh = true;
      render();
    };
    pvWrap.querySelectorAll('[data-pv]').forEach((node) => {
      node.onclick = () => {
        playTap();
        const dna = S.previews[Number(node.dataset.pv)];
        if (dna) openPreviewKittenSheet(dna, a, b);
      };
    });
    page.appendChild(pvWrap);
  }

  const costWrap = el(`
    <div>
      <div class="cost-bar">
        <span class="cost-bar-main"><svg class="ic"><use href="#i-gem"/></svg>${pick('繁育花费', 'Breeding Cost')} <b>${fmtD(totalCost)} ${pick('钻', '💎')}</b></span>
        <button class="cost-detail-btn" type="button" id="breed-cost-toggle">
          <svg class="ic"><use href="#i-help"/></svg>${S.breedCostOpen ? pick('收起明细', 'Hide') : pick('费用明细', 'Details')}
        </button>
      </div>
      <div class="cost-detail-pop" id="breed-cost-pop" ${S.breedCostOpen ? '' : 'hidden'}>
        <div><span>${pick('宝宝小金库押金（环游可退）', 'Kitten Deposit (refundable)')}</span><b>${fmtD(EGG_CAPACITY)} ${pick('钻', '💎')}</b></div>
        ${fee > 0n ? `<div><span>${pick('繁育费', 'Breeding Fee')}</span><b>${fmtD(fee)} ${pick('钻', '💎')}</b></div>` : ''}
        <div><span>${pick('破壳阶段', 'Hatching')}</span><b>${pick('免费', 'Free')}</b></div>
      </div>
    </div>`);
  costWrap.querySelector('#breed-cost-toggle').onclick = () => {
    playTap();
    S.breedCostOpen = !S.breedCostOpen;
    render();
  };
  page.appendChild(costWrap);

  const btn = el(`<button class="btn primary wide" id="breed-go" ${canGo ? '' : 'disabled'}>
    ${poor ? pick(`钻石不足（需 ${fmtD(totalCost)} 钻）`, `Need ${fmtD(totalCost)} 💎`) : valid ? pick(`暖窝繁育，迎接宝宝（${fmtD(totalCost)} 钻）`, `Breed & Welcome Kitten (${fmtD(totalCost)} 💎)`) : same ? pick('换一只小猫', 'Pick Another Kitty') : cooling ? pick('等小猫休息好', 'Kitty Is Resting') : pick('先选两只小猫', 'Pick Two Kitties')}
  </button>`);
  btn.onclick = () => doBreed(btn);
  page.appendChild(btn);

  if (S.eggs.length) {
    page.appendChild(el(secHead(pick('保温小窝', 'Incubator'), pick('保温结束就能接小猫破壳', 'Hatch when warm-up completes'))));
    for (const e of S.eggs) page.appendChild(eggCard(e));
  } else if (!us.length) {
    page.appendChild(el(emptyBox(
      'i-egg',
      pick('暂时没有精力充沛的小猫', 'No Ready Kitties'),
      pick('小猫需要小憩结束、且还有繁育活力。先领养小猫，或等它们睡醒吧。', 'Kitties need to finish resting and have breeds left. Adopt a kitty or wait for them to wake up.'),
      `<button class="btn js-adopt" ${adopting ? 'disabled' : ''}>${adopting ? pick('领养中…', 'Adopting…') : pick(`领养小猫（${fmtD(adoptTotalOf())} 钻）`, `Adopt (${fmtD(adoptTotalOf())} 💎)`)}</button>`,
    )));
  }

  return page;
}

function pickCat(slot) {
  const pool = breedPoolCats();
  openSheet(`
    <div class="sheet-head"><h3>${pick(`给 ${slot + 1} 号软垫选一只小猫`, `Pick Kitty for Cushion #${slot + 1}`)}</h3>
      <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
    </div>
    ${pool.length ? '<div id="pick-sort-host" style="margin-bottom:10px"></div><div class="cat-grid" id="pick-grid"></div>' : `<p class="tiny">${pick('现在没有可参与繁育的小猫：大家可能都已经退休，或正在办理其他事项啦。', 'No kitties available to breed right now.')}</p>`}
  `);
  const body = $('#sheet-body');
  if (!pool.length) return;

  const paintPick = () => {
    const sortHost = body.querySelector('#pick-sort-host');
    const grid = body.querySelector('#pick-grid');
    if (!sortHost || !grid) return;
    sortHost.innerHTML = '';
    sortHost.appendChild(buildSortBar(S.pickSort, (next) => {
      S.pickSort = next;
      paintPick();
    }));
    grid.innerHTML = '';
    const ordered = [
      ...sortCats(pool.filter((c) => !isCatCooling(c)), S.pickSort),
      ...sortCats(pool.filter((c) => isCatCooling(c)), S.pickSort),
    ];
    for (const cat of ordered) {
      const c = catCard(cat);
      if (isCatCooling(cat)) {
        c.classList.add('is-cooling');
        const meta = c.querySelector('.card-soft-meta');
        if (meta) {
          meta.innerHTML = `<span class="nap-badge"><span class="nap-zzz">${pick('冷却', 'Rest')}</span>${cdHtml(catCooldownEnd(cat), cooldownBlocks(cat.generation), { doneText: pick('可配对', 'Ready') })}</span>`;
        }
      }
      c.onclick = () => {
        if (isCatCooling(cat)) {
          notifyCatCooling(cat);
          return;
        }
        const other = S.pick[1 - slot];
        if (other && sameCat(other, cat)) {
          toast(pick('不能选同一只小猫哦', 'Cannot pick the same kitty'), true);
          return;
        }
        S.pick[slot] = cat;
        vibrate(8);
        closeSheet();
        render();
      };
      grid.appendChild(c);
    }
  };
  paintPick();
}

/* ------------------------------ 页签：集市 ------------------------------ */

const MARKET_ACC_LABELS = {
  all: '全部配饰',
  head: '佩戴头饰',
  wings: '自带羽翼',
  halo: '拥有光环',
};
const MARKET_ACC_LABELS_EN = {
  all: 'All Accessories',
  head: 'Headwear',
  wings: 'Wings',
  halo: 'Halo',
};
const MARKET_SORT_LABELS = {
  'price-asc': '价格从低到高',
  'price-desc': '价格从高到低',
  'rare-desc': '花色稀有度优先',
};
const MARKET_SORT_LABELS_EN = {
  'price-asc': 'Price: Low to High',
  'price-desc': 'Price: High to Low',
  'rare-desc': 'Highest Rarity',
};
const marketAccLabels = () => (isEn() ? MARKET_ACC_LABELS_EN : MARKET_ACC_LABELS);
const marketSortLabels = () => (isEn() ? MARKET_SORT_LABELS_EN : MARKET_SORT_LABELS);

function openMarketFilterSheet() {
  const boardDnas = (S.board || []).map((l) => Uint8Array.from(l.dna || [])).filter((d) => d.length);
  const draw = () => {
    openSheet(`
      ${sheetHead(pick('筛选猫咪橱窗', 'Filter Market'))}
      <p class="tiny" style="margin:-4px 0 4px">${pick('按毛色、配饰或显/隐性基因挑选有缘分的小伙伴。', 'Filter kitties by coat palette, accessories, or dominant/recessive traits.')}</p>
      <div class="filter-sheet-sec" id="mk-trait-sec"></div>
      <div class="filter-sheet-sec">
        <h4>${pick('毛色氛围', 'Coat Palette')}</h4>
        <div class="filter-sheet-chips">
          ${COLOR_GROUPS.map((cg) => `<button class="pill-btn ${S.marketColor === cg.id ? 'on' : ''}" type="button" data-mc="${cg.id}">${isEn() ? cg.labelEn : cg.label}</button>`).join('')}
        </div>
      </div>
      <div class="filter-sheet-sec">
        <h4>${pick('特别配饰', 'Accessories')}</h4>
        <div class="filter-sheet-chips">
          ${Object.entries(marketAccLabels()).map(([id, lbl]) => `<button class="pill-btn ${S.marketAcc === id ? 'on' : ''}" type="button" data-ma="${id}">${lbl}</button>`).join('')}
        </div>
      </div>
      <div class="filter-sheet-sec">
        <h4>${pick('排列方式', 'Sort By')}</h4>
        <div class="filter-sheet-chips">
          ${Object.entries(marketSortLabels()).map(([id, lbl]) => `<button class="pill-btn ${S.marketSort === id ? 'on' : ''}" type="button" data-ms="${id}">${lbl}</button>`).join('')}
        </div>
      </div>
      <div class="sheet-actions">
        <button class="btn" id="mf-reset">${pick('恢复默认', 'Reset')}</button>
        <button class="btn primary" data-close>${pick('看好啦', 'Done')}</button>
      </div>`);
    const body = $('#sheet-body');
    mountTraitFilterSection(body.querySelector('#mk-trait-sec'), {
      dnaList: boardDnas,
      filter: S.marketTrait,
      onChange: () => render(),
    });
    body.querySelectorAll('[data-mc]').forEach((b) => {
      b.onclick = () => { playTap(); S.marketColor = b.dataset.mc; render(); draw(); };
    });
    body.querySelectorAll('[data-ma]').forEach((b) => {
      b.onclick = () => { playTap(); S.marketAcc = b.dataset.ma; render(); draw(); };
    });
    body.querySelectorAll('[data-ms]').forEach((b) => {
      b.onclick = () => { playTap(); S.marketSort = b.dataset.ms; render(); draw(); };
    });
    body.querySelector('#mf-reset').onclick = () => {
      playTap();
      S.marketColor = 'all';
      S.marketAcc = 'all';
      S.marketTrait = defaultTraitFilter();
      S.marketSort = 'price-asc';
      render();
      draw();
    };
  };
  draw();
}

function viewMarket(animate = false) {
  if (!S.signer) return viewWelcome();

  const page = el('<div class="page"></div>');
  const mineOf = (l) => S.info && l.sellerLock?.args === S.info.lock.args;
  const all = [...(S.board || [])];
  const mine = all.filter(mineOf);
  const wished = all.filter((l) => isWishListing(l.outPoint?.txHash));
  let list = S.marketFilter === 'mine' ? mine : S.marketFilter === 'wish' ? wished : all;

  const mkHitMap = new Map();
  list = list.filter((l) => {
    const dna = Uint8Array.from(l.dna || []);
    if (!dna.length) return false;
    if (!matchColorGroup(dna, S.marketColor)) return false;
    if (S.marketAcc === 'head' && (dna[15] >> 4) === 0) return false;
    if (S.marketAcc === 'wings' && expressedAllele(18, dna[18]) === 0) return false;
    if (S.marketAcc === 'halo' && (dna[19] >> 4) === 0) return false;
    const ev = evalTraitFilter(dna, S.marketTrait);
    if (!ev.matched) return false;
    if (ev.hitTag) mkHitMap.set(l.outPoint?.txHash || toHex(dna), ev.hitTag);
    return true;
  });

  if (S.marketSort === 'rare-desc') {
    list.sort((x, y) => traitsFor(Uint8Array.from(y.dna || [])).rarity - traitsFor(Uint8Array.from(x.dna || [])).rarity);
  } else if (S.marketSort === 'price-desc') {
    list.sort((x, y) => Number(BigInt(y.price) - BigInt(x.price)));
  } else {
    list.sort((x, y) => Number(BigInt(x.price) - BigInt(y.price)));
  }

  const hasMkFilter = S.marketColor !== 'all' || S.marketAcc !== 'all' || hasTraitFilter(S.marketTrait);
  const openListingCat = (l, dna, isMine) => {
    playTap();
    const marketCat = {
      dna,
      nickname: l.nickname,
      generation: Number.isFinite(l.generation) ? l.generation : 0,
      capacity: BigInt(l.capacity || 0),
      breedCount: 0,
      cooldownEnd: 0n,
      outPoint: l.outPoint,
      parentA: new Uint8Array(32),
      parentB: new Uint8Array(32),
    };
    if (Array.isArray(l.raw) && l.raw.length === 134) {
      const hexRaw = '0x' + l.raw.map((b) => b.toString(16).padStart(2, '0')).join('');
      const dec = decodeCat(hexRaw);
      if (dec) Object.assign(marketCat, dec);
    }
    openCat(marketCat, { readonly: true, listing: l, isMineListing: isMine });
  };

  // 挑选「今日橱窗之星」：优先展示邻家稀有度最高的小猫
  let spotlight = null;
  if (S.marketFilter === 'all' && !hasMkFilter && all.length) {
    const valid = all.filter((l) => (l.dna || []).length > 0);
    const others = valid.filter((l) => !mineOf(l));
    const pool = others.length ? others : valid;
    if (pool.length) {
      spotlight = [...pool].sort((a, b) => {
        const ra = traitsFor(Uint8Array.from(a.dna)).rarity;
        const rb = traitsFor(Uint8Array.from(b.dna)).rarity;
        if (rb !== ra) return rb - ra;
        const na = a.sellerNote ? 1 : 0;
        const nb = b.sellerNote ? 1 : 0;
        if (nb !== na) return nb - na;
        return Number(BigInt(a.price || 0) - BigInt(b.price || 0));
      })[0];
    }
  }

  const tod = timeOfDayMeta();
  const isDarkWindow = tod.cls === 'tod-night' || document.documentElement.dataset.theme === 'night';
  const spDna = spotlight ? Uint8Array.from(spotlight.dna || []) : null;
  const spTraits = spDna ? traitsFor(spDna) : null;
  const spGrade = spTraits ? gradeOf(spTraits.rarity) : null;
  const spPersona = spDna ? personaOf(spDna) : null;
  const spMine = spotlight ? mineOf(spotlight) : false;
  const spGen = spotlight && Number.isFinite(spotlight.generation) ? spotlight.generation : 0;

  const boutique = el(`
    <section class="mk-boutique ${tod.cls} ${isDarkWindow ? 'is-dark' : ''}">
      <div class="mk-awning" aria-hidden="true"></div>
      <div class="mk-boutique-inner">
        <div class="mk-boutique-head">
          <div class="mk-title-col">
            <span class="mk-open-tag"><i></i>${tod.label} · ${pick('邻家托付', 'Neighbor Showcase')}</span>
            <h1>${pick('猫咪橱窗', 'Kitty Market')}</h1>
            <p class="mk-sub">${all.length ? pick(`现有 ${all.length} 只小猫在窗台晒太阳，等待有缘人`, `${all.length} kitties sunbathing on the sill, waiting for a home`) : pick('暖阳洒满窗台，正等待第一位小客人', 'Warm sunlight on the sill, awaiting the first kitty')}</p>
          </div>
          <button class="mk-visit-btn" type="button" id="mk-neighbors">
            <svg class="ic"><use href="#i-home"/></svg>
            <span>${pick('串门撸猫', 'Neighbors')}</span>
          </button>
        </div>
        ${spotlight && spDna ? `
          <div class="mk-spotlight ${spGrade.cls}" role="button" tabindex="0" id="mk-spotlight">
            <div class="mk-sp-stage">
              <div class="mk-sp-glow" aria-hidden="true"></div>
              <div class="mk-sp-art">${catArtCutout(spDna, 108)}</div>
              <span class="mk-sp-shadow" aria-hidden="true"></span>
            </div>
            <div class="mk-sp-info">
              <div class="mk-sp-badges">
                <span class="mk-sp-pick"><svg class="ic"><use href="#i-sparkle"/></svg>${pick('今日橱窗之星', 'Spotlight Kitty')}</span>
                <span class="mk-sp-grade g-${spGrade.cls}">${gradeLabel(spGrade)} · ${genShort(spGen)}</span>
              </div>
              <div class="mk-sp-title">
                <b>${escHtml(nameOf({ dna: spDna, nickname: spotlight.nickname }))}</b>
                <span class="temper-pill ${spPersona.temper.cls}">${spPersona.temper.name}</span>
              </div>
              <p class="mk-sp-quote">${spotlight.sellerNote ? `“${escHtml(spotlight.sellerNote)}”` : pick(`“${escHtml(spPersona.voice)}，在窗边等你带我回家～”`, `"${escHtml(spPersona.voice)}, waiting by the window to go home with you~"`)}</p>
              <div class="mk-sp-foot">
                <span class="mk-sp-seller">${spMine ? pick('我的托付', 'My Listing') : escHtml(neighborName(spotlight.sellerLock?.args))}</span>
                <span class="mk-sp-price"><svg class="ic gem-ic"><use href="#i-gem"/></svg><b>${fmtD(BigInt(spotlight.price || 0))}</b><small>${pick('钻', '💎')}</small><i class="chev">›</i></span>
              </div>
            </div>
          </div>` : ''}
      </div>
      <div class="mk-sill" aria-hidden="true"></div>
    </section>`);

  boutique.querySelector('#mk-neighbors').onclick = () => { playTap(); openNeighborsSheet(); };
  const spEl = boutique.querySelector('#mk-spotlight');
  if (spEl && spotlight && spDna) {
    spEl.onclick = () => openListingCat(spotlight, spDna, spMine);
    spEl.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openListingCat(spotlight, spDna, spMine);
      }
    };
  }
  page.appendChild(boutique);

  const seg = el(`
    <div class="segbar mk-segbar">
      <button data-f="all" class="${S.marketFilter === 'all' ? 'on' : ''}">
        <svg class="ic"><use href="#i-store"/></svg><span>${pick('全部', 'All')}</span><em class="seg-cnt">${all.length}</em>
      </button>
      <button data-f="wish" class="${S.marketFilter === 'wish' ? 'on' : ''}">
        <svg class="ic"><use href="#i-heart"/></svg><span>${pick('心动', 'Saved')}</span><em class="seg-cnt">${wished.length}</em>
      </button>
      <button data-f="mine" class="${S.marketFilter === 'mine' ? 'on' : ''}">
        <svg class="ic"><use href="#i-pin"/></svg><span>${pick('托付', 'Mine')}</span><em class="seg-cnt">${mine.length}</em>
      </button>
    </div>`);
  seg.querySelectorAll('[data-f]').forEach((b) => {
    b.onclick = () => { playTap(); S.marketFilter = b.dataset.f; render(); };
  });
  page.appendChild(seg);

  // 单行筛选胶囊 + 轻排序
  const mkParts = [];
  if (S.marketColor !== 'all') {
    const cg = COLOR_GROUPS.find((c) => c.id === S.marketColor);
    if (cg) mkParts.push(isEn() ? cg.labelEn : cg.label);
  }
  if (S.marketAcc !== 'all') mkParts.push(marketAccLabels()[S.marketAcc]);
  const mkTraitLbl = traitFilterLabel(S.marketTrait);
  if (mkTraitLbl) mkParts.push(mkTraitLbl);
  const mkCapLabel = mkParts.length ? mkParts.join(' · ') : pick('筛选毛色与基因', 'Filter Traits & Color');
  const mkTools = el(`
    <div class="tools-row">
      <button class="filter-capsule ${hasMkFilter ? 'on' : ''}" type="button" id="mk-filter-btn">
        <svg class="ic"><use href="#i-filter"/></svg>
        <span class="txt">${mkCapLabel}</span>
        <span class="cnt">${list.length}</span>
        <span class="caret">▾</span>
      </button>
      <button class="sort-light" type="button" id="mk-sort-btn">
        <svg class="ic"><use href="#i-sort"/></svg>
        <span>${marketSortLabels()[S.marketSort] || marketSortLabels()['price-asc']}</span>
        <span class="caret">▾</span>
      </button>
    </div>`);
  mkTools.querySelector('#mk-filter-btn').onclick = () => { playTap(); openMarketFilterSheet(); };
  mkTools.querySelector('#mk-sort-btn').onclick = () => openSortSheet({
    title: pick('整理集市橱窗', 'Sort Market'),
    labels: marketSortLabels(),
    current: () => S.marketSort,
    onPick: (id) => { S.marketSort = id; render(); },
  });
  page.appendChild(mkTools);

  if (!list.length) {
    page.appendChild(el(emptyBox(
      'i-store',
      S.marketFilter === 'mine' ? pick('你还没有托付到橱窗的小猫', 'No Listed Kitties Yet') : S.marketFilter === 'wish' ? pick('还没有心动收藏', 'No Saved Kitties') : pick('橱窗里暂时没有符合条件的小猫', 'No Matching Kitties'),
      S.marketFilter === 'mine'
        ? pick('在小猫档案右上角「···」里选「托付到集市橱窗」，写一句寄语就能托付给有缘人。', 'Open a kitty’s card, tap "···", and choose List in Market.')
        : pick('点右上角「串门撸猫」去邻居家逛逛，或者换个筛选条件看看吧。', 'Tap Neighbors to visit friends, or try another filter.'),
      `<button class="btn" id="mk-clear-btn">${hasMkFilter ? pick('清除筛选', 'Clear Filters') : pick('逛逛邻居小屋', 'Visit Neighbors')}</button>`,
    )));
    page.querySelector('#mk-clear-btn').onclick = () => {
      if (hasMkFilter) {
        S.marketColor = 'all';
        S.marketAcc = 'all';
        S.marketTrait = defaultTraitFilter();
        render();
      } else {
        openNeighborsSheet();
      }
    };
    return page;
  }

  const grid = el('<div class="market-grid"></div>');
  list.forEach((l, i) => {
    const dna = Uint8Array.from(l.dna || []);
    if (!dna.length) return;
    const t = traitsFor(dna);
    const g = gradeOf(t.rarity);
    const p = personaOf(dna);
    const isMine = mineOf(l);
    const lp = listingPendingState(l);
    const wishedOn = isWishListing(l.outPoint?.txHash);
    const hitTag = mkHitMap.get(l.outPoint?.txHash || toHex(dna));
    const gen = Number.isFinite(l.generation) ? l.generation : 0;
    const ribbon = ribbonHtml(g, { showRare: true });
    const featTag = (dna[19] >> 4) > 0
      ? pick('光环', 'Halo')
      : expressedAllele(18, dna[18]) > 0
        ? pick('羽翼', 'Wings')
        : (dna[15] >> 4) > 0
          ? pick('头饰', 'Headwear')
          : '';
    const sellerLabel = isMine ? pick('我的托付', 'My Listing') : neighborName(l.sellerLock?.args);
    const sellerInitial = Array.from(sellerLabel.replace(/^[「『(（\s]+/, ''))[0] || pick('邻', 'N');

    const card = el(`
      <div class="mcard ${g.cls} ${isMine ? 'mine' : ''} ${lp ? 'is-pending' : ''}" role="button" tabindex="0">
        <span class="card-art mcard-art">
          ${ribbon}
          ${hitTag
            ? `<span class="card-gene-hit">${escHtml(hitTag)}</span>`
            : `<span class="mcard-gen">${genShort(gen)}</span>`}
          ${featTag ? `<span class="mcard-feat">${featTag}</span>` : ''}
          <button class="card-fav ${wishedOn ? 'on' : ''}" type="button" data-wish aria-label="${pick('加入心动收藏', 'Save favorite')}">${wishedOn ? '♥' : '♡'}</button>
          ${catArt(dna, 168)}
        </span>
        <div class="mcard-body">
          <div class="card-line">
            <b class="card-name">${escHtml(nameOf({ dna, nickname: l.nickname }))}</b>
            <span class="temper-pill ${p.temper.cls}">${p.temper.name}</span>
          </div>
          ${l.sellerNote ? `<p class="mcard-note">“${escHtml(l.sellerNote)}”</p>` : ''}
          <button class="mcard-seller" type="button" data-visit="${escHtml(l.sellerLock?.args || '')}">
            <span class="mcard-seller-av" aria-hidden="true">${escHtml(sellerInitial)}</span>
            <span class="mcard-seller-name">${escHtml(sellerLabel)}</span>
            ${isMine ? '' : '<i class="mcard-seller-chev">›</i>'}
          </button>
          <div class="mcard-action">
            <span class="mcard-price">
              <svg class="ic gem-ic"><use href="#i-gem"/></svg>
              <b>${fmtD(BigInt(l.price || 0))}</b>
              <small>${pick('钻', '💎')}</small>
            </span>
            ${isMine
              ? `<span class="mcard-mine-actions"><button class="mcard-reprice" type="button" data-reprice ${lp ? 'disabled' : ''}>${pick('改价', 'Price')}</button><span class="mcard-manage">${lp ? pick('接回中…', 'Unlisting…') : pick('管理 ›', 'Manage ›')}</span></span>`
              : (() => {
                  const confirming = Number(l.blockNumber || 0) <= 0;
                  return `<button class="btn primary mcard-buy" type="button" data-buy ${lp || confirming ? 'disabled' : ''}>
                    ${lp ? pick('领养中…', 'Adopting…') : confirming ? pick('确认中…', 'Confirming…') : pick('领养', 'Adopt')}
                  </button>`;
                })()}
          </div>
        </div>
      </div>`);
    if (animate) card.style.animationDelay = `${Math.min(i * 32, 180)}ms`;
    else card.style.animation = 'none';

    const openMarketCat = () => openListingCat(l, dna, isMine);

    card.querySelector('[data-wish]').onclick = (e) => {
      e.stopPropagation();
      toggleWishListing(l.outPoint.txHash);
      render();
    };
    const sellerBtn = card.querySelector('[data-visit]');
    sellerBtn.onclick = (e) => {
      e.stopPropagation();
      if (!isMine && l.sellerLock?.args) {
        playTap();
        openVisitHouseSheet(l.sellerLock.args);
      }
    };
    const repriceCardBtn = card.querySelector('[data-reprice]');
    if (repriceCardBtn) {
      repriceCardBtn.onclick = (e) => {
        e.stopPropagation();
        playTap();
        repriceSheet(l);
      };
    }
    const buyBtn = card.querySelector('[data-buy]');
    if (buyBtn) {
      buyBtn.onclick = (e) => {
        e.stopPropagation();
        playTap();
        confirmBuyListing(l);
      };
    }
    card.onclick = openMarketCat;
    card.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMarketCat();
      }
    };
    grid.appendChild(card);
  });
  page.appendChild(grid);

  return page;
}

/* ------------------------------ 页签：小屋（主理人名片） ------------------------------ */

function openMottoSheet() {
  const soc = ensureSocialLocal();
  const presets = isEn()
    ? [
      'Slow down and enjoy today',
      'A warm lamp is always on here after work',
      'Sunlight, warm tea & fluffy little joys',
      'No rush—just idling away with my kitties',
    ]
    : [
      '慢下来，今天也好好生活',
      '下班后，这里永远亮着一盏暖灯',
      '阳光、热茶与毛茸茸的小确幸',
      '不赶路，只和喜欢的小猫虚度光阴',
    ];
  openSheet(`
    ${sheetHead(pick('写一句小屋暖心格言', 'Edit Cattery Motto'))}
    <div class="field">
      <label for="motto-inp">${pick('展示在主理人名片上的心情签名（最多 32 字）', 'Shown on your keeper card (max 32 chars)')}</label>
      <input class="text-input" id="motto-inp" maxlength="32" value="${escHtml(soc.houseMotto || '')}" placeholder="${presets[0]}" />
      <div class="note-presets">
        ${presets.map((p) => `<button type="button" class="note-preset" data-mp="${escHtml(p)}">${p}</button>`).join('')}
      </div>
    </div>
    <div class="sheet-actions">
      <button class="btn" data-close>${pick('先不改', 'Cancel')}</button>
      <button class="btn primary" id="motto-ok">${pick('保存格言', 'Save Motto')}</button>
    </div>`);
  const body = $('#sheet-body');
  const inp = body.querySelector('#motto-inp');
  body.querySelectorAll('[data-mp]').forEach((b) => {
    b.onclick = () => { playTap(); inp.value = b.dataset.mp; };
  });
  body.querySelector('#motto-ok').onclick = async () => {
    const val = inp.value.trim();
    if (!val) return toast(pick('写一句喜欢的签名吧', 'Please enter a motto'), true);
    await syncSocialPatch({ houseMotto: val });
    playSuccess();
    closeSheet();
    render();
    toast(pick('小屋格言已更新', 'Cattery motto updated'));
  };
}

function openPawBookSheet(initialTab = 'note') {
  const soc = ensureSocialLocal();
  const items = soc.guestbook || [];
  // 留言与纯爪印分成两个面板，打开时默认展示「留言」
  const notes = items.filter((g) => g.type !== 'paw');
  const paws = items.filter((g) => g.type === 'paw');
  const entryHtml = (g) => `
    <div class="guest-entry">
      <div class="g-top"><b>${escHtml(g.fromName)}</b><span>${fmtTimeHM(g.at)}</span></div>
      <div>${escHtml(g.note)}</div>
    </div>`;
  const emptyHtml = (text) => `<p class="tiny" style="text-align:center;padding:22px 0">${text}</p>`;

  openSheet(`
    ${sheetHead(pick('爪印记录', 'Pawprint Guestbook'))}
    <p class="tiny" style="margin:-4px 0 12px">${pick(`邻居串门时留下的小爪印和留言，一共 ${soc.pawCount || 0} 颗 🐾`, `Pawprints & notes left by visiting neighbors (${soc.pawCount || 0} total 🐾)`)}</p>
    <div class="segbar mk-segbar" style="margin-bottom:12px">
      <button type="button" data-paw-tab="note"><svg class="ic"><use href="#i-mail"/></svg><span>${pick('留言', 'Notes')}</span><em class="seg-cnt">${notes.length}</em></button>
      <button type="button" data-paw-tab="paw"><svg class="ic"><use href="#i-paw"/></svg><span>${pick('爪印', 'Paws')}</span><em class="seg-cnt">${paws.length}</em></button>
    </div>
    <div id="paw-panel"></div>
    <div class="sheet-actions"><button class="btn primary wide" data-close>${pick('收好啦', 'Done')}</button></div>`);

  const body = $('#sheet-body');
  const panel = body.querySelector('#paw-panel');
  const draw = (tab) => {
    body.querySelectorAll('[data-paw-tab]').forEach((b) => b.classList.toggle('on', b.dataset.pawTab === tab));
    if (tab === 'paw') {
      panel.innerHTML = paws.length
        ? paws.map(entryHtml).join('')
        : emptyHtml(pick('还没有邻居来串门留爪印哦，去邻居小屋留一颗吧 🐾', 'No neighbor pawprints yet — visit a neighbor first 🐾'));
    } else {
      panel.innerHTML = notes.length
        ? notes.map(entryHtml).join('')
        : emptyHtml(pick('还没有邻居给你留言哦，去邻居小屋写一句暖心话吧 💌', 'No guestbook notes yet — leave one for a neighbor 💌'));
    }
  };
  body.querySelectorAll('[data-paw-tab]').forEach((b) => {
    b.onclick = () => { playTap(); draw(b.dataset.pawTab); };
  });
  draw(initialTab);
}

function viewMe() {
  if (!S.signer || !S.account) return viewWelcome();

  const page = el('<div class="page"></div>');
  const beta = S.cfg?.beta || {};
  const allowDiamonds = beta.allowanceDiamonds || 120;
  const thresholdDiamonds = beta.allowanceThresholdDiamonds || 100;
  const dr = S.dailyReward || {
    careCount: 0,
    visitCount: 0,
    careTarget: beta.dailyRewardCareTarget || 3,
    visitTarget: beta.dailyRewardVisitTarget || 1,
    rewardDiamonds: beta.dailyRewardDiamonds || 40,
    claimedToday: false,
    eligible: false,
  };
  let dailyVal = pick(
    `陪伴 ${Math.min(dr.careCount, dr.careTarget)}/${dr.careTarget} · 串门 ${Math.min(dr.visitCount, dr.visitTarget)}/${dr.visitTarget}`,
    `Care ${Math.min(dr.careCount, dr.careTarget)}/${dr.careTarget} · Visit ${Math.min(dr.visitCount, dr.visitTarget)}/${dr.visitTarget}`,
  );
  if (S.claimingDailyReward) dailyVal = pick('发放中…', 'Sending…');
  else if (dr.claimedToday) dailyVal = pick('今日已领', 'Claimed Today');
  else if (dr.eligible) dailyVal = pick(`可领 +${dr.rewardDiamonds} 钻`, `Claim +${dr.rewardDiamonds} 💎`);
  const now = Date.now();
  const nextAt = S.account.allowanceNextAt || 0;
  const myLockArgsLow = String(S.account?.lockArgs || '').toLowerCase();
  const myListings = (S.listings || []).filter((l) => String(l.sellerLock?.args || '').toLowerCase() === myLockArgsLow);
  const totalAssets =
    BigInt(S.info.balance || 0n) +
    (S.cats || []).reduce((s, c) => s + BigInt(c.capacity || 0), 0n) +
    (S.eggs || []).reduce((s, e) => s + BigInt(e.capacity || 0), 0n) +
    myListings.reduce((s, l) => s + BigInt(l.capacity || 0), 0n);
  const totalDiamonds = toDiamonds(totalAssets);
  const balanceDiamonds = toDiamonds(S.info.balance || 0n);
  const deadlockRescue =
    BigInt(S.info.balance || 0n) < 62n * 100_000_000n &&
    (S.cats || []).length === 0 &&
    myListings.length > 0;
  const soc = ensureSocialLocal();
  const bonds = evaluateBonds(soc.album, S.cats);
  const joinedAt = soc.joinedAt || S.account.joinedAt || Date.now();
  const daysTogether = Math.max(1, Math.floor((Date.now() - joinedAt) / 86400_000) + 1);
  const peekCat = getWindowCats()[0] || S.cats[0] || null;

  let allowVal = `+${allowDiamonds} ${pick('钻', '💎')}`;
  if (S.claimingAllowance) allowVal = pick('发放中…', 'Sending…');
  else if (nextAt > now) allowVal = pick('今日已领', 'Claimed Today');
  else if (balanceDiamonds >= thresholdDiamonds && !deadlockRescue) allowVal = pick(`余额低于 ${thresholdDiamonds} 钻可领`, `Below ${thresholdDiamonds} 💎`);

  // 1. 猫舍主理人名片（去掉与顶栏 HUD 重复的余额，聚焦陪伴身份）
  page.appendChild(el(`
    <section class="keeper-card">
      <div class="keeper-top">
        <h2 class="keeper-name">${escHtml(S.account.houseName)}</h2>
      </div>
      <button class="keeper-motto-btn" type="button" id="me-motto">
        <span>“${escHtml(soc.houseMotto || pick('慢下来，今天也好好生活', 'Slow down and enjoy today'))}”</span>
        <svg class="ic"><use href="#i-edit"/></svg>
      </button>
      <div class="keeper-stats">
        <span class="house-meta-pill">${pick(`陪伴第 ${daysTogether} 天`, `Day ${daysTogether} Together`)}</span>
      </div>
      ${peekCat ? `<div class="keeper-peek">${catArtCutout(peekCat.dna, 108)}</div>` : ''}
    </section>`));

  page.querySelector('#me-motto').onclick = () => { playTap(); openMottoSheet(); };

  // 2. 资产与收藏区（轻览条 + 2 列收藏快捷卡 + 邻居爪印）
  page.appendChild(el(`
    <div class="assetbar">
      <button class="asset" data-go="den"><svg class="ic"><use href="#i-paw"/></svg><span><b>${S.cats.length}</b><span>${pick('只小猫', 'Kitties')}</span></span></button>
      <button class="asset" data-go="breed"><svg class="ic"><use href="#i-egg"/></svg><span><b>${S.eggs.length}</b><span>${pick('枚猫蛋', 'Eggs')}</span></span></button>
      <button class="asset" data-go="market" data-mine="1"><svg class="ic"><use href="#i-store"/></svg><span><b>${S.listings.length}</b><span>${pick('橱窗托付', 'Listed')}</span></span></button>
    </div>`));

  page.appendChild(el(`<div class="nav-group-title">${pick('我的收藏与回忆', 'Collection & Memories')}</div>`));
  const meGrid = el(`
    <div class="me-grid">
      <button class="me-tile" type="button" data-album>
        <svg class="ic"><use href="#i-award"/></svg>
        <span class="me-tile-txt"><b>${pick('暖暖图鉴', 'Kitty Album')}</b><small>${bonds.totalStamps}/${bonds.maxStamps} · ${bonds.doneCount} ${pick('羁绊', 'Bonds')}</small></span>
      </button>
      <button class="me-tile" type="button" data-mood-cal>
        <svg class="ic"><use href="#i-calendar"/></svg>
        <span class="me-tile-txt"><b>${pick('心情手账', 'Mood Journal')}</b><small>${(soc.moodLogs || []).length} ${pick('篇记录', 'entries')}</small></span>
      </button>
      <button class="me-tile" type="button" data-neighbors>
        <svg class="ic"><use href="#i-home"/></svg>
        <span class="me-tile-txt"><b>${pick('邻居小屋', 'Neighbors')}</b><small>${pick('串门合影 · 留爪印', 'Visit · Duo Photo · Paws')}</small></span>
      </button>
      <button class="me-tile" type="button" data-paw-book>
        <svg class="ic"><use href="#i-paw"/></svg>
        <span class="me-tile-txt"><b>${pick('爪印记录', 'Pawprints')}</b><small>${soc.pawCount || 0} ${pick('颗爪印', 'paws')} · ${(soc.guestbook || []).length} ${pick('条留言', 'notes')}</small></span>
      </button>
      <button class="me-tile" type="button" data-gifts>
        <svg class="ic"><use href="#i-gift"/></svg>
        <span class="me-tile-txt"><b>${pick('蝴蝶结礼盒记录', 'Gift History')}</b><small>${(S.giftHistory || []).length} ${pick('份心意', 'gifts')}</small></span>
      </button>
    </div>`);
  meGrid.querySelector('[data-album]').onclick = () => { playTap(); openAlbumSheet(); };
  meGrid.querySelector('[data-mood-cal]').onclick = () => { playPageTurn(); openMoodCalendarSheet(); };
  meGrid.querySelector('[data-neighbors]').onclick = () => { playTap(); openNeighborsSheet(); };
  meGrid.querySelector('[data-paw-book]').onclick = () => { playTap(); openPawBookSheet(); };
  meGrid.querySelector('[data-gifts]').onclick = () => { playTap(); openGiftHistorySheet(); };
  page.appendChild(meGrid);

  const rowHtml = (icon, label, val, attrs = '', cls = '') => `
    <button class="navrow ${cls}" ${attrs}>
      <svg class="ic"><use href="#${icon}"/></svg>
      <span>${label}</span>
      ${val ? `<span class="val">${val}<svg class="ic"><use href="#i-chevron"/></svg></span>` : ''}
    </button>`;

  // 3. 日常福利（非 devMode 置前）
  if (!S.devMode) {
    page.appendChild(el(`<div class="nav-group-title">${pick('日常福利', 'Daily Perks')}</div>`));
    const navDaily = el('<div class="navlist"></div>');
    navDaily.appendChild(el(rowHtml('i-sparkle', pick('暖心日常陪伴奖', 'Daily Care Reward'), dailyVal, 'data-daily-reward')));
    navDaily.appendChild(el(rowHtml('i-gem', pick('领低保', 'Beta Allowance'), allowVal, 'data-allowance')));
    page.appendChild(navDaily);
    navDaily.querySelector('[data-daily-reward]').onclick = () => claimDailyReward();
    navDaily.querySelector('[data-allowance]').onclick = () => claimAllowance();
  }

  // 4. 小屋设置（低频操作统一下沉）
  page.appendChild(el(`<div class="nav-group-title">${pick('小屋设置', 'Settings')}</div>`));
  const navSys = el('<div class="navlist"></div>');

  if (S.devMode) {
    const houseNo = (S.account.devIndex ?? 0) + 1;
    navSys.appendChild(el(rowHtml('i-swap', pick('切换体验小屋', 'Switch Demo House'), `${houseNo} / ${S.devAccounts.length}`, 'data-dev-accounts')));
    navSys.appendChild(el(rowHtml('i-book', pick('玩法小册子', 'Guidebook'), pick('4 步上手', '4 Steps'), 'data-help')));
    navSys.appendChild(el(rowHtml('i-globe', pick('界面语言 / Language', 'Language / 界面语言'), isEn() ? 'English' : '简体中文', 'data-lang-toggle')));
    navSys.appendChild(el(rowHtml('i-swap', pick('切回邀请码内测模式', 'Exit Dev Mode'), '', 'data-exit-dev')));
    page.appendChild(navSys);

    navSys.querySelector('[data-dev-accounts]').onclick = () => openDevAccounts();
    navSys.querySelector('[data-help]').onclick = () => helpSheet();
    navSys.querySelector('[data-lang-toggle]').onclick = () => { playTap(); toggleLang(); };
    navSys.querySelector('[data-exit-dev]').onclick = () => { location.href = location.pathname; };
  } else {
    const isCcc = S.account.authType === 'ccc';
    navSys.appendChild(el(rowHtml('i-user', pick('修改小屋名字', 'Rename Cattery'), escHtml(S.account.houseName), 'data-rename')));
    navSys.appendChild(el(rowHtml('i-home', isCcc ? pick('CCC 钱包地址', 'CCC Wallet') : pick('我的小屋钥匙', 'House Keys & ID'), escHtml(S.account.houseCode || shortHouseCode(S.account.address)), 'data-key')));
    if (!isCcc) {
      navSys.appendChild(el(rowHtml('i-edit', pick('修改小屋暗号', 'Change PIN'), pick('定期更换更安心', 'Keep your house safe'), 'data-change-pin')));
    }
    navSys.appendChild(el(rowHtml('i-book', pick('玩法小册子', 'Guidebook'), pick('4 步上手', '4 Steps'), 'data-help')));
    navSys.appendChild(el(rowHtml('i-moon', pick('夜间主题', 'Appearance'), themeModeLabel(), 'data-theme-mode')));
    navSys.appendChild(el(rowHtml('i-globe', pick('界面语言 / Language', 'Language / 界面语言'), isEn() ? 'English' : '简体中文', 'data-lang-toggle')));
    navSys.appendChild(el(rowHtml('i-swap', pick('退出当前小屋', 'Sign Out'), '', 'data-logout', 'danger')));
    page.appendChild(navSys);

    navSys.querySelector('[data-theme-mode]').onclick = () => {
      playTap();
      const i = THEME_MODES.findIndex((m) => m.id === getThemeMode());
      const next = THEME_MODES[(i + 1) % THEME_MODES.length];
      setThemeMode(next.id);
      toast(pick(`夜间主题：${next.label}`, `Appearance: ${next.labelEn}`), false, 1600);
      render();
    };
    navSys.querySelector('[data-lang-toggle]').onclick = () => { playTap(); toggleLang(); };

    navSys.querySelector('[data-rename]').onclick = () => openRenameHouseSheet();
    navSys.querySelector('[data-key]').onclick = () => openHouseKeySheet();
    const pinBtn = navSys.querySelector('[data-change-pin]');
    if (pinBtn) pinBtn.onclick = () => openChangePinSheet();
    navSys.querySelector('[data-help]').onclick = () => helpSheet();
    navSys.querySelector('[data-logout]').onclick = () => openLogoutSheet();
  }

  page.appendChild(el(`<p class="footnote">${pick('暖暖猫舍 · 愿每一天都被毛茸茸的温柔接住', 'Warm Cattery · May every day be wrapped in fluffy warmth')}</p>`));
  return page;
}

async function claimDailyReward() {
  if (S.claimingDailyReward) return;
  S.claimingDailyReward = true;
  render();
  toast(pick('正在领取今日暖心日常奖…', 'Claiming daily reward…'));
  try {
    const res = await apiJson('/api/social/daily-reward', { method: 'POST', body: {} });
    if (res.dailyReward) S.dailyReward = res.dailyReward;
    await clearClientCache(S.client);
    await refreshBalance();
    confetti(26);
    toast(pick(`已领取暖心日常奖 +${res.diamonds} 钻石，继续开心撸猫吧！`, `Claimed +${res.diamonds} 💎 daily reward!`), false, 3400);
  } catch (e) {
    if (e.data?.dailyReward) S.dailyReward = e.data.dailyReward;
    toast(e.message || pick('暂时还不能领取哦', 'Not eligible yet'), true, 3200);
  } finally {
    S.claimingDailyReward = false;
    render();
  }
}

async function claimAllowance() {
  if (S.claimingAllowance) return;
  S.claimingAllowance = true;
  render();
  toast(pick('正在把低保资金送往你的小屋…', 'Sending beta allowance to your cattery…'));
  try {
    const res = await apiJson('/api/allowance', { method: 'POST', body: {} });
    if (res.allowanceNextAt) S.account.allowanceNextAt = res.allowanceNextAt;
    await clearClientCache(S.client);
    await refreshBalance();
    confetti(22);
    toast(pick(`已收到 ${res.diamonds} 钻石低保资金，快去挑只小猫吧！`, `Received ${res.diamonds} 💎 allowance!`), false, 3400);
  } catch (e) {
    if (e.data?.allowanceNextAt) S.account.allowanceNextAt = e.data.allowanceNextAt;
    toast(e.message || pick('领取低保资金失败，请稍后再试', 'Failed to claim allowance, please retry'), true, 3200);
  } finally {
    S.claimingAllowance = false;
    render();
  }
}

function bindPinToggle(root) {
  root.querySelectorAll('[data-pin-toggle]').forEach((btn) => {
    btn.onclick = () => {
      const inp = root.querySelector(`#${btn.dataset.pinToggle}`);
      if (!inp) return;
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.textContent = show ? pick('隐藏', 'Hide') : pick('显示', 'Show');
    };
  });
}

function openHouseKeySheet() {
  if (!S.account) return;
  const doorCode = S.account.houseCode || shortHouseCode(S.account.address);
  openSheet(`
    ${sheetHead(pick('我的小屋钥匙与门牌', 'House Keys & Public ID'))}
    <div class="key-box">
      <small>${pick('公开门牌号（可分享给好友串门 / 送礼）', 'Public House ID (share with friends for visits & gifts)')}</small>
      <strong>${escHtml(doorCode)}</strong>
      <button class="btn sm" id="copy-door"><svg class="ic"><use href="#i-copy"/></svg>${pick('复制门牌号', 'Copy House ID')}</button>
    </div>
    <div class="key-box" style="margin-top:10px">
      <small>${pick('专属邀请码（登录钥匙，请勿泄露给他人）', 'Private Invite Code (login key — keep secret!)')}</small>
      <strong>${escHtml(S.account.code)}</strong>
      <button class="btn sm" id="copy-key"><svg class="ic"><use href="#i-copy"/></svg>${pick('复制邀请码', 'Copy Invite Code')}</button>
    </div>
    <p class="confirm-text">
      ${pick('以后如果<strong>换手机</strong>或<strong>清理了浏览器缓存</strong>，打开猫舍首页后输入这串邀请码和你设的小屋暗号，所有小猫和钻石都会原封不动地等你回家。', 'If you <strong>switch devices</strong> or <strong>clear browser data</strong>, sign back in with this Invite Code + your PIN to keep all your kitties and diamonds.')}
    </p>
    <p class="tiny">${pick('如果忘记小屋暗号，直接找服主帮你一键重置就行，小猫不会丢。', 'Forgot your PIN? Ask the host to reset it—your kitties are always safe.')}</p>
    <div class="sheet-actions">
      <button class="btn primary" data-close>${pick('记住啦', 'Got It')}</button>
    </div>`);
  $('#sheet-body').querySelector('#copy-door').onclick = async () => {
    try {
      await navigator.clipboard.writeText(doorCode);
      toast(pick('门牌号已复制，快发给好友来串门吧', 'House ID copied!'));
    } catch {
      toast(`${pick('门牌号：', 'House ID: ')}${doorCode}`);
    }
  };
  $('#sheet-body').querySelector('#copy-key').onclick = async () => {
    try {
      await navigator.clipboard.writeText(S.account.code);
      toast(pick('邀请码已复制（请妥善保管）', 'Invite code copied (keep it safe!)'));
    } catch {
      toast(`${pick('邀请码：', 'Invite Code: ')}${S.account.code}`);
    }
  };
}

function openChangePinSheet() {
  if (!S.account) return;
  openSheet(`
    ${sheetHead(pick('修改小屋暗号', 'Change House PIN'))}
    <p class="tiny" style="margin:-4px 0 6px">${pick('修改后其他已登录的旧设备会自动下线，当前设备保持登录。', 'Other signed-in devices will be signed out; this device stays signed in.')}</p>
    <div class="field">
      <label for="cp-old">${pick('当前小屋暗号', 'Current PIN')}</label>
      <div class="pin-wrap">
        <input class="text-input" id="cp-old" type="password" inputmode="numeric" maxlength="12" placeholder="${pick('输入正在使用的暗号', 'Enter current PIN')}" />
        <button class="pin-eye" type="button" data-pin-toggle="cp-old">${pick('显示', 'Show')}</button>
      </div>
    </div>
    <div class="field">
      <label for="cp-new">${pick('新的小屋暗号（4~12 位，推荐 4~6 位数字）', 'New PIN (4–12 chars, 4–6 digits recommended)')}</label>
      <div class="pin-wrap">
        <input class="text-input" id="cp-new" type="password" inputmode="numeric" maxlength="12" placeholder="${pick('输入新的暗号', 'Enter new PIN')}" />
        <button class="pin-eye" type="button" data-pin-toggle="cp-new">${pick('显示', 'Show')}</button>
      </div>
    </div>
    <div class="field">
      <label for="cp-new2">${pick('再次确认新暗号', 'Confirm New PIN')}</label>
      <div class="pin-wrap">
        <input class="text-input" id="cp-new2" type="password" inputmode="numeric" maxlength="12" placeholder="${pick('再输入一次新暗号', 'Re-enter new PIN')}" />
        <button class="pin-eye" type="button" data-pin-toggle="cp-new2">${pick('显示', 'Show')}</button>
      </div>
    </div>
    <div class="invite-err" id="cp-err" hidden></div>
    <div class="sheet-actions">
      <button class="btn" data-close>${pick('取消', 'Cancel')}</button>
      <button class="btn primary" id="cp-ok">${pick('确认修改', 'Update PIN')}</button>
    </div>`);
  const body = $('#sheet-body');
  bindPinToggle(body);
  const oldInp = body.querySelector('#cp-old');
  const newInp = body.querySelector('#cp-new');
  const new2Inp = body.querySelector('#cp-new2');
  const errEl = body.querySelector('#cp-err');
  const okBtn = body.querySelector('#cp-ok');
  setTimeout(() => oldInp.focus(), 60);

  const showErr = (msg) => {
    errEl.textContent = msg;
    errEl.hidden = !msg;
  };

  const submit = async () => {
    const oldPin = oldInp.value.trim();
    const newPin = newInp.value.trim();
    const newPin2 = new2Inp.value.trim();
    if (!oldPin) return showErr(pick('请先输入当前的小屋暗号', 'Enter your current PIN'));
    if (newPin.length < 4 || newPin.length > 12) return showErr(pick('新暗号请设 4~12 位（推荐 4~6 位数字）', 'New PIN must be 4–12 characters'));
    if (/\s/.test(newPin)) return showErr(pick('新暗号里不要包含空格哦', 'PIN cannot contain spaces'));
    if (newPin !== newPin2) return showErr(pick('两次输入的新暗号不一致，请检查一下', 'New PINs do not match'));
    if (newPin === oldPin) return showErr(pick('新暗号不能和原来的完全一样哦', 'New PIN must differ from current PIN'));
    showErr('');
    okBtn.disabled = true;
    okBtn.textContent = pick('修改中…', 'Updating…');
    try {
      const res = await apiJson('/api/auth/change-pin', {
        method: 'POST',
        body: { oldPin, newPin },
      });
      closeSheet();
      const extra = res.revokedOthers > 0 ? pick(`，已下线 ${res.revokedOthers} 台其他设备`, ` (${res.revokedOthers} other session(s) signed out)`) : '';
      toast(pick(`小屋暗号已更新${extra}`, `PIN updated${extra}`));
    } catch (e) {
      showErr(e.message || pick('修改失败，请稍后再试', 'Failed to update PIN'));
      okBtn.disabled = false;
      okBtn.textContent = pick('确认修改', 'Update PIN');
    }
  };

  okBtn.onclick = submit;
  new2Inp.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

function openRenameHouseSheet() {
  if (!S.account) return;
  openSheet(`
    ${sheetHead(pick('修改小屋名字', 'Rename Cattery'))}
    <p class="tiny" style="margin:-4px 0 4px">${pick('你在集市寄售小猫时，邻居们会看到这个名字哦。', 'Neighbors see this name when you list kitties in the Market.')}</p>
    <div class="field">
      <label for="rename-input">${pick('新的小屋名字（最多 16 字）', 'New Cattery Name (max 16 chars)')}</label>
      <input class="text-input" id="rename-input" type="text" maxlength="16" value="${escHtml(S.account.houseName)}" placeholder="${pick('例如 小明的猫窝', 'e.g. Mochi Haven')}" />
    </div>
    <div class="sheet-actions">
      <button class="btn" data-close>${pick('取消', 'Cancel')}</button>
      <button class="btn primary" id="rename-ok">${pick('保存名字', 'Save')}</button>
    </div>`);
  const body = $('#sheet-body');
  const inp = body.querySelector('#rename-input');
  const ok = body.querySelector('#rename-ok');
  setTimeout(() => inp.focus(), 60);
  const submit = async () => {
    const houseName = inp.value.trim();
    if (!houseName) return toast(pick('小屋名字不能为空哦', 'Name cannot be empty'), true);
    ok.disabled = true;
    ok.textContent = pick('保存中…', 'Saving…');
    try {
      const res = await apiJson('/api/profile/name', { method: 'POST', body: { houseName } });
      S.account.houseName = res.houseName;
      if (S.account.lockArgs) S.profiles[S.account.lockArgs.toLowerCase()] = res.houseName;
      closeSheet();
      render();
      toast(pick(`小屋已改名为「${res.houseName}」`, `Renamed cattery to "${res.houseName}"`));
    } catch (e) {
      toast(e.message || pick('改名失败，请稍后再试', 'Failed to rename'), true);
      ok.disabled = false;
      ok.textContent = pick('保存名字', 'Save');
    }
  };
  ok.onclick = submit;
  inp.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

function openLogoutSheet() {
  if (!S.account) return;
  const isCcc = S.account.authType === 'ccc';
  openSheet(`
    ${sheetHead(pick('退出当前小屋？', 'Sign Out?'))}
    <p class="confirm-text">
      ${isCcc
        ? pick('退出不会删除任何小猫或钻石。下次重新连接 CCC 钱包即可随时回来。', 'Signing out won’t delete any kitties or diamonds. Reconnect your CCC wallet anytime to come back.')
        : pick(`退出不会删除任何小猫或钻石。下次只需再次输入邀请码 <strong>${escHtml(S.account.code)}</strong> 和小屋暗号就能随时回来。`, `Signing out won’t delete any kitties or diamonds. Sign back in anytime with Invite Code <strong>${escHtml(S.account.code)}</strong> and your PIN.`)}
    </p>
    <div class="sheet-actions">
      <button class="btn" data-close>${pick('先留在这', 'Stay')}</button>
      <button class="btn danger" id="logout-ok">${pick('确认退出', 'Sign Out')}</button>
    </div>`);
  $('#sheet-body').querySelector('#logout-ok').onclick = async () => {
    try { await apiJson('/api/auth/logout', { method: 'POST', body: {} }); } catch { /* 忽略 */ }
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem('cellcat_ccc_wallet_v1');
    S.sessionToken = '';
    S.signer = null;
    S.info = null;
    S.account = null;
    S.social = null;
    S.incomingGifts = [];
    S.giftHistory = [];
    S.dailyReward = null;
    S.lastBalance = 0n;
    S.cats = [];
    S.dataReady = false;
    S.eggs = [];
    S.listings = [];
    S.knownListingKeys = null;
    S.pick = [null, null];
    S.activities = [];
    S.tab = 'den';
    closeSheet();
    render();
    toast(pick('已退出小屋，欢迎随时回家', 'Signed out — welcome back anytime'));
  };
}

// 欢迎页 / 邀请码入住流程已拆到 web/entry-ui.js；下方直接注入依赖使用。

// 家谱解析 / 家族画报 / 双猫合影已拆到 web/pedigree-ui.js；下方注入宿主能力。
const {
  hasParents, nonZeroBytes,
  resolveParents, resolvePedigree, jumpToTraitSearch, findChildrenOf,
  openFamilyTreeSheet, openDuoPhotoSheet,
} = createPedigreeUI({
  $, el, getState: () => S,
  rpc, decodeCat, decodeEgg, toHex,
  openSheet, sheetHead, closeSheet, playTap, playSuccess, toast,
  catArt, nameOf, genLong, sameCat, getWindowCats, render,
  defaultTraitFilter, DUO_SCENES,
  renderFamilyTreePostcardDataUrl, renderDuoPostcardDataUrl, triggerPngDownload,
  openCat,
});

function openCat(cat, { readonly = false, backStack = [], listing = null, isMineListing = false, neighborHouse = null } = {}) {
  const body = $('#sheet-body');
  const t = traitsFor(cat.dna);
  const g = gradeOf(t.rarity);
  const p = personaOf(cat.dna);
  const secrets = hiddenSecretsOf(cat.dna, 3);
  const max = S.cfg.config.params.maxBreed;
  const breedCount = Number(cat.breedCount || 0);
  const left = msLeft(catCooldownEnd(cat));
  const maxed = breedCount >= max;
  const pState = readonly ? null : catPendingState(cat);
  const usable = !readonly && !pState && !maxed && left <= 0;
  const sorted = [...t.list].sort((x, y) => x.weight - y.weight);
  const top = sorted.slice(0, 8);
  const showParents = hasParents(cat);
  const children = findChildrenOf(cat);
  const prevEntry = backStack.length ? backStack[backStack.length - 1] : null;
  const currentDnaHex = toHex(cat.dna);
  const soc = ensureSocialLocal();
  const careObj = soc.care?.[currentDnaHex];
  const care = careProgress(careObj);
  const diaries = careObj?.diaries || [];
  const fav = isFavCat(currentDnaHex);
  const pinned = isPinnedCat(currentDnaHex);
  const chubby = chubbyTagOf(cat.capacity);
  const feastIds = soc.feastBadges?.[currentDnaHex] || [];
  const feastObjs = feastIds.map((id) => AFTERNOON_TEA_TREATS.find((tr) => tr.id === id)).filter(Boolean);
  const curTab = readonly ? 'story' : (S.catSheetTab === 'story' ? 'story' : 'journal');

  const traitHtml = (list, origins = null) => list.map((x) => {
    const orig = origins?.get(`${x.i}:d`);
    const showOrig = orig && (x.weight <= 4 || orig.cls === 'origin-mut' || orig.cls === 'origin-wake');
    const lbl = x.label || x.zh;
    const val = x.domLabel || x.dom;
    return `
    <button type="button" class="tchip tchip-btn ${x.tier.en === 'legend' ? 'legend' : x.tier.en === 'rare' ? 'rare' : ''}" data-jump-locus="${x.key}" data-jump-allele="${x.domIdx}" data-jump-scope="any" data-jump-label="${lbl}·${val}" title="${pick('点此在猫舍搜索携带同基因的小猫', 'Tap to search kitties with this trait')}">
      <span class="k">${lbl}</span>${val}${x.tier.en === 'legend' ? '<svg class="ic"><use href="#i-star"/></svg>' : ''}<em class="origin-tag ${showOrig ? orig.cls : ''}" data-origin="${x.i}:d">${showOrig ? orig.label : ''}</em>
    </button>`;
  }).join('');

  const pips = Array.from({ length: max }, (_, i) => `<i class="${i < breedCount ? 'on' : ''}"></i>`).join('');

  const secretHtml = secrets.length
    ? `<div class="secret-box">
        <h4><svg class="ic"><use href="#i-sparkle"/></svg>${pick('藏起来的基因小秘密（隐性潜力）', 'Hidden Gene Secrets (Recessive Potential)')}</h4>
        <div class="chips" id="cat-secrets">
          ${secrets.map((s) => {
            const sLbl = s.label || s.zh;
            const sVal = s.recLabel || s.rec;
            return `<button type="button" class="tchip tchip-btn ${s.tier.en === 'legend' ? 'legend' : 'rare'}" data-jump-locus="${s.key}" data-jump-allele="${s.recIdx}" data-jump-scope="rec" data-jump-label="${pick('隐·', 'Rec·')}${sVal}" title="${pick('点此在猫舍搜携带同隐性基因的潜在搭档', 'Tap to find partners carrying this recessive gene')}"><span class="k">${sLbl}</span>${sVal}<em class="origin-tag" data-origin="${s.i}:r"></em></button>`;
          }).join('')}
        </div>
        <p>${pick('繁育时有概率触发隐性返祖，点任意基因标签可一键搜猫舍同款携带者。', 'Recessive traits may awaken during breeding. Tap any chip to search carriers.')}</p>
      </div>`
    : '';

  const diaryListHtml = diaries.length
    ? `<div class="diary-timeline">${diaries.slice(0, 5).map((d) => `
        <div class="diary-card">
          <div class="d-head"><span>${escHtml(nameOf(cat))}${pick(' 的暖暖日记', '’s Diary')}</span><span>${escHtml(d.date)} · ${escHtml(d.mood)}</span></div>
          <div class="diary-quote">“${escHtml(d.text)}”</div>
        </div>`).join('')}</div>`
    : `<p class="tiny" style="margin:10px 0 0;text-align:center">${pick('今天给它梳梳毛或喂条小鱼干，解锁写给你的手账日记', 'Brush or feed dried fish today to unlock a new diary entry')}</p>`;

  const teaBadgesHtml = feastObjs.length
    ? `<div class="tea-badges">${feastObjs.map((tr) => `<span class="tea-badge"><svg class="ic"><use href="#i-tea"/></svg>${isEn() ? tr.nameEn : tr.name}</span>`).join('')}</div>`
    : '';

  const careHtml = readonly
    ? ''
    : `<div class="care-panel" id="care-panel">
        <div class="care-head">
          <span class="care-lv" id="care-lv-lbl">Lv.${care.lv} · ${care.title}</span>
          <span class="care-fish" id="care-fish-lbl" style="display:inline-flex;align-items:center;gap:4px"><svg class="ic"><use href="#i-fish"/></svg>${soc.fish ?? 0}</span>
        </div>
        <div class="care-bar"><i id="care-bar-fill" style="width:${care.pct}%"></i></div>
        <div class="care-btns">
          <button class="care-btn" type="button" data-care="brush"><svg class="ic"><use href="#i-brush"/></svg>${pick('梳毛', 'Brush')}<small>${pick('免费 +10', 'Free +10')}</small></button>
          <button class="care-btn" type="button" data-care="fish"><svg class="ic"><use href="#i-fish"/></svg>${pick('小鱼干', 'Fish')}<small>${pick('1条 +14', '1 fish +14')}</small></button>
          <button class="care-btn" type="button" data-care="toy"><svg class="ic"><use href="#i-feather"/></svg>${pick('逗猫棒', 'Wand')}<small>${pick('免费 +12', 'Free +12')}</small></button>
          <button class="care-btn gold" type="button" data-feast ${pState ? 'disabled' : ''}><svg class="ic"><use href="#i-tea"/></svg>${pick('下午茶', 'Tea Time')}<small>${pick('定制礼遇', 'Treat')}</small></button>
        </div>
        ${teaBadgesHtml}
        <div id="diary-host">${diaryListHtml}</div>
      </div>`;

  const marketMatchHtml = listing && S.cats.length
    ? `<div class="forecast-card" style="margin-top:12px" id="mk-match-box">
        <div class="forecast-top">
          <span class="forecast-score">${pick('跟我家猫合拍预览', 'Match Preview with My Kitties')}</span>
          <button class="forecast-btn" type="button" id="mk-match-btn"><svg class="ic"><use href="#i-sparkle"/></svg><span>${pick('试算宝宝', 'Simulate')}</span></button>
        </div>
        <p class="tiny" style="margin:0">${pick('带回家前，先看看它和你家小猫能生出什么样的小宝宝。', 'Preview potential kittens with your kitties before adopting.')}</p>
        <div id="mk-match-out" style="margin-top:8px" hidden></div>
      </div>`
    : '';

  const sellerNoteHtml = listing?.sellerNote
    ? `<div class="diary-card" style="margin-bottom:10px">
         <div class="d-head"><span>${pick('原主人的托付寄语', 'Seller Note')}</span><span>${neighborName(listing.sellerLock?.args)}</span></div>
         <div class="diary-quote">“${escHtml(listing.sellerNote)}”</div>
       </div>`
    : '';

  const childrenHtml = children.length
    ? `<div class="parents-wrap">
        <div class="sec-mini"><h4>${pick(`它的宝宝们（${children.length} 只）`, `Offspring (${children.length})`)}</h4><span class="tiny">${pick('点击看孩子手账', 'Tap to view')}</span></div>
        <div class="pick-strip" id="cat-children"></div>
      </div>`
    : '';

  const footerActionsHtml = listing
    ? `<div class="detail-actions">
        ${isMineListing
          ? `<button class="btn" data-mk-reprice>${pick('修改价格', 'Edit Price')}</button><button class="btn primary" data-mk-cancel>${pick('把小猫接回猫舍', 'Bring Home')}</button>`
          : (() => {
              const confirming = Number(listing.blockNumber || 0) <= 0;
              return `<button class="btn" data-mk-visit>${pick('去卖家小屋', 'Visit Seller')}</button><button class="btn primary" data-mk-buy ${confirming ? 'disabled' : ''}>${confirming ? pick('上架确认中…', 'Confirming…') : pick(`带它回家 · ${fmtD(listing.price)} 钻`, `Adopt · ${fmtD(listing.price)} 💎`)}</button>`;
            })()}
      </div>`
    : neighborHouse
      ? `<div class="detail-actions">
          <button class="btn" data-duo-photo><svg class="ic"><use href="#i-camera"/></svg>${pick('拍闺蜜合影', 'Duo Photo')}</button>
        </div>`
      : readonly
        ? ''
        : `<div class="detail-actions">
            <button class="btn primary" data-breed ${usable ? '' : 'disabled'}>${pState === 'breed' ? pick('繁育中…', 'Breeding…') : maxed ? pick('荣誉猫主子', 'Retired') : left > 0 ? `${pick('打盹中', 'Resting')} · ${fmtNapTime(left)}` : pick('去繁育小窝', 'Breed')}</button>
            <button class="btn" data-postcard><svg class="ic"><use href="#i-camera"/></svg>${pick('拍立得晒猫', 'Share Card')}</button>
          </div>`;

  const moreMenuHtml = readonly
    ? ''
    : `<button class="sheet-x" type="button" id="cat-more-btn" aria-label="${pick('更多管理', 'More options')}"><svg class="ic"><use href="#i-more"/></svg></button>
       <div class="more-pop" id="cat-more-pop" hidden>
         <button class="more-item" type="button" data-rename-cat ${pState ? 'disabled' : ''}><svg class="ic"><use href="#i-edit"/></svg>${pick('给它起专属名', 'Rename Kitty')}</button>
         <button class="more-item" type="button" data-list ${pState ? 'disabled' : ''}><svg class="ic"><use href="#i-store"/></svg>${pState === 'list' ? pick('托付中…', 'Listing…') : pick('托付到猫咪橱窗', 'List in Market')}</button>
         <button class="more-item" type="button" data-gift ${pState ? 'disabled' : ''}><svg class="ic"><use href="#i-gift"/></svg>${pState === 'gift' ? pick('装礼盒中…', 'Wrapping…') : pick('装进礼盒送闺蜜', 'Gift to Friend')}</button>
         <button class="more-item subtle" type="button" data-melt ${pState ? 'disabled' : ''}><svg class="ic"><use href="#i-compass"/></svg>${pState === 'melt' ? pick('打包出发中…', 'Packing…') : pick('送它开启毕业环游', 'Send Traveling')}</button>
       </div>`;

  body.innerHTML = `
    <div class="sheet-head">
      ${prevEntry
        ? `<button class="sheet-back" type="button" data-prev><svg class="ic"><use href="#i-chevron"/></svg>${escHtml(nameOf(prevEntry.cat))}</button>`
        : `<h3>${listing ? pick('橱窗小猫手账', 'Market Kitty Profile') : neighborHouse ? pick(`${escHtml(neighborHouse.houseName)}的小猫`, `${escHtml(neighborHouse.houseName)}’s Kitty`) : pick('小猫手账', 'Kitty Profile')}</h3>`}
      <div class="sheet-head-actions">
        ${moreMenuHtml}
        <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
      </div>
    </div>

    <div class="detail-hero ${g.cls}">
      ${g.cls === 'legend' ? `<span class="detail-hero-rays" aria-hidden="true"></span><span class="ribbon legend detail-legend-crest"><svg class="ic crown-ic"><use href="#i-crown"/></svg><span class="ribbon-txt">${gradeLabel(g)} · ★★★★★</span><i class="ribbon-gem" aria-hidden="true">✦</i></span>` : ''}
      <div class="detail-hero-stage pet-stage">
        <div class="detail-hero-art" title="${pick('轻轻摸摸它', 'Tap to pet')}">${catArtCutout(cat.dna, 188)}</div>
      </div>
      <h3 class="detail-hero-name">${escHtml(nameOf(cat))}</h3>
      <div class="detail-hero-sub">
        <span class="temper-pill ${p.temper.cls}">${p.temper.name} · ${p.temper.tag}</span>
        <span>${pick(`叫声「${p.voice}」`, `"${p.voice}"`)}</span>
        <span>${chubby.label}</span>
        ${readonly ? `<span>${pick(`繁育 ${breedCount}/${max} 次`, `Breeds ${breedCount}/${max}`)}</span>` : ''}
      </div>
      ${breedCount >= 5 ? `
        <div class="detail-breed-warn" role="note">
          <svg class="ic"><use href="#i-help"/></svg>
          <span>${pick(`这只小猫已经繁育 <b>${breedCount}/${max}</b> 次啦，次数偏高，之后再结伴记得让它多休息哦～`, `This kitty has bred <b>${breedCount}/${max}</b> times — let it rest well between pairs!`)}</span>
        </div>` : ''}
      <div class="detail-quick-bar">
        ${readonly
          ? `<button class="btn sm" type="button" data-postcard><svg class="ic"><use href="#i-camera"/></svg>${pick('生成拍立得纪念卡', 'Polaroid Card')}</button>`
          : `<button class="btn sm" type="button" data-fav-cat>${fav ? pick('♥ 已标最爱', '♥ Favorited') : pick('♡ 设为最爱', '♡ Favorite')}</button>
             <button class="btn sm" type="button" data-pin-cat><svg class="ic"><use href="#i-pin"/></svg>${pinned ? pick('在窗台上', 'On Sill') : pick('放上窗台', 'Pin to Sill')}</button>`}
      </div>
    </div>

    ${readonly
      ? ''
      : `<div class="detail-tabs" role="tablist">
          <button type="button" class="${curTab === 'journal' ? 'on' : ''}" data-ctab="journal">${pick('陪伴手账', 'Care & Diary')}</button>
          <button type="button" class="${curTab === 'story' ? 'on' : ''}" data-ctab="story">${pick('身世与秘密', 'Genes & Lineage')}</button>
        </div>`}

    <div id="cat-pane-journal" ${curTab === 'journal' ? '' : 'hidden'}>
      <div class="persona-box" style="margin-bottom:10px">
        <p class="persona-bio" style="margin:0">${p.summary}</p>
      </div>
      ${careHtml}
    </div>

    <div id="cat-pane-story" ${curTab === 'story' ? '' : 'hidden'}>
      ${sellerNoteHtml}
      ${readonly ? `<div class="persona-box" style="margin-bottom:10px"><p class="persona-bio" style="margin:0">${p.summary}</p></div>` : ''}
      ${secretHtml}
      ${marketMatchHtml}
      <div class="sec-mini" style="margin-top:12px">
        <h4>${pick('家族血脉', 'Lineage')}</h4>
        <button type="button" id="cat-family-btn"><svg class="ic" style="width:12px;height:12px;margin-right:3px"><use href="#i-tree"/></svg>${pick('生成家族树画报', 'Family Poster')}</button>
      </div>
      ${showParents ? `
        <div class="parents-wrap" id="cat-parents-wrap" style="margin-top:4px">
          <div class="parents-grid" id="cat-parents">
            <div class="sk parent-sk"></div>
            <div class="sk parent-sk"></div>
          </div>
        </div>` : `<p class="tiny" style="margin:0 0 8px">${genLong(cat.generation)} · ${pick('创世花色缘起', 'Genesis Origin')}</p>`}
      ${childrenHtml}
      <div class="sec-mini" style="margin-top:14px"><h4>${pick('外貌特征', 'Traits')}</h4><button data-all>${pick(`全部 ${t.list.length} 项`, `All ${t.list.length}`)}</button></div>
      <div class="chips" id="cat-traits">${traitHtml(top)}</div>
      <div class="rows">
        <div class="row"><span>${pick('花色评级', 'Rarity Grade')}</span><b class="g-${g.cls}">${gradeLabel(g)} · ${genLong(cat.generation)}</b></div>
        <div class="row"><span>${pick('结伴记录', 'Breeds')}</span><b><div class="pips" style="margin:0;justify-content:flex-end">${pips}<span>${breedCount}/${max}</span></div></b></div>
        <div class="row"><span>${pick('随身旅行基金', 'Keepsake Fund')}</span><b class="gold">${fmtGem(cat.capacity || 0n)}</b></div>
      </div>
    </div>

    ${footerActionsHtml}`;

  body.dataset.catDna = currentDnaHex;
  bindPettable(body.querySelector('.detail-hero-stage'), body.querySelector('.detail-hero-art'), cat.dna, {
    onPet: readonly ? null : async () => {
      const res = await performCare(cat, 'pet', { silent: true });
      if (res?.care && body.dataset.catDna === currentDnaHex) {
        const cp = careProgress(res.care);
        const lv = body.querySelector('#care-lv-lbl');
        const bar = body.querySelector('#care-bar-fill');
        if (lv) lv.textContent = `Lv.${cp.lv} · ${cp.title}`;
        if (bar) bar.style.width = `${cp.pct}%`;
      }
    },
  });
  body.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => closeSheet()));
  const prevBtn = body.querySelector('[data-prev]');
  if (prevBtn && prevEntry) {
    prevBtn.onclick = () => openCat(prevEntry.cat, {
      readonly: prevEntry.readonly,
      listing: prevEntry.listing,
      isMineListing: prevEntry.isMineListing,
      neighborHouse: prevEntry.neighborHouse,
      backStack: backStack.slice(0, -1),
    });
  }
  body.querySelectorAll('[data-ctab]').forEach((b) => {
    b.onclick = () => {
      playPageTurn();
      S.catSheetTab = b.dataset.ctab;
      body.querySelectorAll('[data-ctab]').forEach((x) => x.classList.toggle('on', x === b));
      body.querySelector('#cat-pane-journal').hidden = S.catSheetTab !== 'journal';
      body.querySelector('#cat-pane-story').hidden = S.catSheetTab !== 'story';
    };
  });
  const famBtn = body.querySelector('#cat-family-btn');
  if (famBtn) famBtn.onclick = () => { playTap(); openFamilyTreeSheet(cat); };

  const moreBtn = body.querySelector('#cat-more-btn');
  const morePop = body.querySelector('#cat-more-pop');
  if (moreBtn && morePop) {
    moreBtn.onclick = (e) => {
      e.stopPropagation();
      playTap();
      morePop.hidden = !morePop.hidden;
    };
    body.addEventListener('click', (e) => {
      if (!morePop.hidden && !e.target.closest('#cat-more-pop') && !e.target.closest('#cat-more-btn')) {
        morePop.hidden = true;
      }
    });
  }

  let resolvedOrigins = null;
  const bindTraitJumpBtns = (root) => {
    root.querySelectorAll('[data-jump-locus]').forEach((btn) => {
      btn.onclick = () => {
        playTap();
        jumpToTraitSearch(
          btn.dataset.jumpLocus,
          Number(btn.dataset.jumpAllele),
          btn.dataset.jumpScope || 'any',
          btn.dataset.jumpLabel || '',
        );
      };
    });
  };
  bindTraitJumpBtns(body);

  body.querySelector('[data-all]').onclick = (e) => {
    playTap();
    const btn = e.currentTarget;
    const all = btn.dataset.showing !== '1';
    btn.dataset.showing = all ? '1' : '0';
    const host = body.querySelector('#cat-traits');
    host.innerHTML = traitHtml(all ? sorted : top, resolvedOrigins);
    bindTraitJumpBtns(host);
    btn.textContent = all ? pick('只看重点', 'Highlights') : pick(`全部 ${t.list.length} 项`, `All ${t.list.length}`);
  };

  if (children.length) {
    const chHost = body.querySelector('#cat-children');
    children.forEach((child) => {
      const item = el(`<button class="pick" type="button">${catArt(child.dna, 68)}<span>${escHtml(nameOf(child))}</span></button>`);
      item.onclick = () => {
        playTap();
        openCat(child, {
          readonly: false,
          backStack: [...backStack, { cat, readonly, listing, isMineListing, neighborHouse }],
        });
      };
      chHost.appendChild(item);
    });
  }

  body.querySelectorAll('[data-postcard]').forEach((btn) => {
    btn.onclick = () => { playTap(); openPostcardSheet(cat); };
  });

  if (listing) {
    const matchBtn = body.querySelector('#mk-match-btn');
    if (matchBtn) {
      let pickIdx = 0;
      const runMatch = () => {
        const myCat = S.cats[pickIdx % S.cats.length];
        pickIdx += 1;
        const fc = breedForecast(cat.dna, myCat.dna);
        const sims = [0, 1, 2, 3].map(() => derive(cat.dna, myCat.dna, crypto.getRandomValues(new Uint8Array(32))));
        const out = body.querySelector('#mk-match-out');
        out.hidden = false;
        out.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:11.5px;font-weight:700">
            <span>${pick(`与我家「${escHtml(nameOf(myCat))}」契合度`, `Harmony with "${escHtml(nameOf(myCat))}"`)} <b style="color:var(--berry)">${fc.score}%</b></span>
            <span style="color:var(--ink-3)">${pick('点上方换一只自家猫', 'Tap above to switch')}</span>
          </div>
          <div class="preview-strip">${sims.map((d) => `<div class="pv">${catArt(d, 80)}</div>`).join('')}</div>`;
        matchBtn.classList.add('again');
        matchBtn.innerHTML = S.cats.length > 1
          ? `<svg class="ic"><use href="#i-dice"/></svg><span>${pick('换一只试算', 'Try Another')}</span>`
          : `<svg class="ic"><use href="#i-dice"/></svg><span>${pick('再摇一批', 'Reroll')}</span>`;
      };
      matchBtn.onclick = () => { playTap(); runMatch(); };
    }
    const buyBtn = body.querySelector('[data-mk-buy]');
    if (buyBtn) buyBtn.onclick = () => buySheet(listing);
    const repriceBtn = body.querySelector('[data-mk-reprice]');
    if (repriceBtn) repriceBtn.onclick = () => repriceSheet(listing);
    const cancelBtn = body.querySelector('[data-mk-cancel]');
    if (cancelBtn) cancelBtn.onclick = () => cancelSheet(listing);
    const visitBtn = body.querySelector('[data-mk-visit]');
    if (visitBtn) {
      visitBtn.onclick = () => {
        if (listing.sellerLock?.args) openVisitHouseSheet(listing.sellerLock.args);
        else toast(pick('这间邻居小屋暂时没开放串门哦', 'This neighbor cattery is not open for visits'));
      };
    }
  }

  if (neighborHouse) {
    const duoBtn = body.querySelector('[data-duo-photo]');
    if (duoBtn) duoBtn.onclick = () => { playTap(); openDuoPhotoSheet(neighborHouse, cat); };
  }

  if (!readonly) {
    body.querySelector('[data-rename-cat]').onclick = () => { playTap(); openRenameCatSheet(cat); };
    body.querySelector('[data-fav-cat]').onclick = () => {
      toggleFavCat(cat);
      render();
      openCat(cat, { readonly, backStack });
    };
    body.querySelector('[data-pin-cat]').onclick = () => {
      togglePinCat(cat);
      render();
      openCat(cat, { readonly, backStack });
    };
    body.querySelectorAll('[data-care]').forEach((btn) => {
      btn.onclick = async () => {
        const res = await performCare(cat, btn.dataset.care);
        if (res && body.dataset.catDna === currentDnaHex) {
          const cp = careProgress(res.care);
          const lv = body.querySelector('#care-lv-lbl');
          const fi = body.querySelector('#care-fish-lbl');
          const bar = body.querySelector('#care-bar-fill');
          if (lv) lv.textContent = `Lv.${cp.lv} · ${cp.title}`;
          if (fi) fi.innerHTML = `<svg class="ic"><use href="#i-fish"/></svg>${res.fish}`;
          if (bar) bar.style.width = `${cp.pct}%`;
          if (res.care?.diaries?.length) {
            const dh = body.querySelector('#diary-host');
            if (dh) {
              dh.innerHTML = `<div class="diary-timeline">${res.care.diaries.slice(0, 5).map((d) => `
                <div class="diary-card"><div class="d-head"><span>${escHtml(nameOf(cat))}${pick(' 的暖暖日记', '’s Diary')}</span><span>${escHtml(d.date)} · ${escHtml(d.mood)}</span></div><div class="diary-quote">“${escHtml(d.text)}”</div></div>`).join('')}</div>`;
            }
          }
          render();
        }
      };
    });
    const feastBtn = body.querySelector('[data-feast]');
    if (feastBtn) feastBtn.onclick = () => { playTap(); openFeastSheet(cat); };
    body.querySelector('[data-breed]').onclick = () => {
      playTap();
      closeSheet();
      S.tab = 'breed';
      if (!S.pick[0]) S.pick[0] = cat;
      else if (!sameCat(S.pick[0], cat)) S.pick[1] = cat;
      render();
    };
    body.querySelector('[data-list]').onclick = () => { playTap(); priceSheet(cat); };
    body.querySelector('[data-gift]').onclick = () => { playTap(); openGiftSheet(cat); };
    body.querySelector('[data-melt]').onclick = () => { playTap(); meltSheet(cat); };
  }

  openSheet();

  if (showParents) {
    resolvePedigree(cat).then((ped) => {
      if ($('#sheet').hidden || body.dataset.catDna !== currentDnaHex) return;
      const box = body.querySelector('#cat-parents');
      const wrap = body.querySelector('#cat-parents-wrap');
      if (!box) return;
      const [pA, pB] = ped.parents;
      if (!pA && !pB) {
        if (wrap) wrap.hidden = true;
        return;
      }

      const [gpA, gpB] = ped.grandparents;
      const hasGP = [...gpA, ...gpB].some(Boolean);
      const nextBackStack = [...backStack, { cat, readonly, listing, isMineListing, neighborHouse }];
      const openAncestor = (entry) => {
        playTap();
        vibrate(8);
        openCat(entry.cat, { readonly: entry.readonly, backStack: nextBackStack });
      };

      // 计算并填充显/隐性基因的血脉来源标签
      resolvedOrigins = traceGeneOrigins(cat.dna, {
        parents: [pA?.cat?.dna || null, pB?.cat?.dna || null],
        grandparents: [
          [gpA[0]?.cat?.dna || null, gpA[1]?.cat?.dna || null],
          [gpB[0]?.cat?.dna || null, gpB[1]?.cat?.dna || null],
        ],
      });
      body.querySelectorAll('[data-origin]').forEach((tag) => {
        const key = tag.dataset.origin;
        const info = resolvedOrigins.get(key);
        if (!info) return;
        const isRec = key.endsWith(':r');
        const locusIdx = Number(key.split(':')[0]);
        const traitItem = t.list[locusIdx];
        if (!isRec && traitItem && traitItem.weight > 4 && info.cls !== 'origin-mut' && info.cls !== 'origin-wake') {
          return;
        }
        tag.textContent = info.label;
        tag.className = `origin-tag ${info.cls}`;
      });

      const tree = el('<div class="pedigree-tree"></div>');

      if (hasGP) {
        const gpRoles = isEn() ? ['Pat. G.Sire', 'Pat. G.Dam', 'Mat. G.Sire', 'Mat. G.Dam'] : ['爷爷', '奶奶', '外公', '外婆'];
        const gpNodes = [gpA[0], gpA[1], gpB[0], gpB[1]];
        const gpRow = el('<div class="ped-row ped-gp"></div>');
        gpNodes.forEach((entry, idx) => {
          if (!entry) {
            gpRow.appendChild(el(`<div class="ped-gp-node empty"><small>${gpRoles[idx]}</small><span>${pick('创世缘起', 'Genesis')}</span></div>`));
            return;
          }
          const btn = el(`
            <button class="ped-gp-node" type="button" aria-label="${pick('查看', 'View ')}${gpRoles[idx]} ${escHtml(nameOf(entry.cat))}">
              <span class="ped-gp-art">${catArt(entry.cat.dna, 44)}</span>
              <b>${escHtml(nameOf(entry.cat))}</b>
              <small>${gpRoles[idx]} · ${genShort(entry.cat.generation)}</small>
            </button>`);
          btn.onclick = () => openAncestor(entry);
          gpRow.appendChild(btn);
        });
        tree.appendChild(gpRow);
        tree.appendChild(el('<div class="ped-branches" aria-hidden="true"><span></span><span></span></div>'));
      }

      const pRow = el('<div class="parents-grid"></div>');
      [pA, pB].forEach((entry, i) => {
        const role = i === 0 ? pick('爸爸', 'Sire') : pick('妈妈', 'Dam');
        if (!entry) {
          pRow.appendChild(el(`<div class="parent-card empty"><span class="parent-info"><b>${pick('未知', 'Unknown')}</b><small>${role}</small></span></div>`));
          return;
        }
        const { cat: pCat, readonly: pReadonly } = entry;
        const pg = gradeOf(traitsFor(pCat.dna).rarity);
        const card = el(`
          <button class="parent-card" type="button" aria-label="${pick('查看', 'View ')}${role} ${escHtml(nameOf(pCat))}">
            <span class="parent-art">${catArt(pCat.dna, 72)}</span>
            <span class="parent-info">
              <b>${escHtml(nameOf(pCat))}</b>
              <small class="g-${pg.cls}">${role} · ${genShort(pCat.generation)}${pReadonly ? pick(' · 历史', ' · Past') : ''}</small>
            </span>
            <svg class="ic chev"><use href="#i-chevron"/></svg>
          </button>`);
        card.onclick = () => openAncestor(entry);
        pRow.appendChild(card);
      });
      tree.appendChild(pRow);

      tree.appendChild(el('<div class="ped-stem" aria-hidden="true"></div>'));
      tree.appendChild(el(`
        <div class="ped-self">
          <span class="ped-self-art">${catArt(cat.dna, 40)}</span>
          <span><b>${escHtml(nameOf(cat))}</b><small>${genLong(cat.generation)} · ${pick('当前主角', 'Current')}</small></span>
        </div>`));

      box.replaceWith(tree);
      tree.id = 'cat-parents';
    });
  }
}

/* ------------------------------ 弹层基础 ------------------------------ */

function openSheet(html, { isActivity = false } = {}) {
  S.activitySheetOpen = isActivity;
  const body = $('#sheet-body');
  if (html !== undefined) body.innerHTML = html;
  body.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => closeSheet()));
  $('#sheet').hidden = false;
  $('.sheet-panel').scrollTop = 0;
}

function closeSheet(force = false) {
  if ((S.sheetLocked || (S.pending && !S.pendingMinimized)) && !force) return;
  S.activitySheetOpen = false;
  $('#sheet').hidden = true;
}

// 用函数声明（而非 const 箭头）：上方拆出的 UI 模块在实例化时就要注入它们，
// const 会触发 TDZ，导致整个 game.js 模块初始化失败、页面只剩外壳。
function sheetHead(title) {
  return `
  <div class="sheet-head">
    <h3>${escHtml(title)}</h3>
    <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
  </div>`;
}

function catLine(cat, extra = '') {
  const g = gradeOf(traitsFor(cat.dna).rarity);
  const gen = Number.isFinite(cat.generation) ? ` · ${genLong(cat.generation)}` : '';
  return `<div class="confirm-cat">
    <div class="art">${catArt(cat.dna, 96)}</div>
    <div>
      <b>${escHtml(nameOf(cat))}</b>
      <small class="g-${g.cls}">${gradeLabel(g)}${gen}${extra}</small>
    </div>
  </div>`;
}

/* ------------------------------ 暖暖图鉴手账 & 主题羁绊 & 窗台换装 ------------------------------ */

// 图鉴 UI 已拆到 web/album-ui.js；窗台跳转用惰性包装避免初始化顺序耦合。
const { openAlbumSheet } = createAlbumUI({
  $, openSheet, sheetHead, playPageTurn, playTap,
  ALBUM_AXES, LOCI, evaluateBonds, ensureSocialLocal,
  getState: () => S,
  openWindowThemeSheet: () => openWindowThemeSheet(),
});
// 猫舍装扮 UI 已拆到 web/decor-ui.js；这里只注入宿主能力。
const { openWindowThemeSheet } = createDecorUI({
  $, openSheet, sheetHead, render, toast, playTap, playChime,
  WINDOW_THEMES, renderDecorSvg, evaluateBonds, evaluateUnlockedDecor,
  ensureSocialLocal, syncSocialPatch, openAlbumSheet,
  getState: () => S,
});

// 欢迎页与入住/回家流程已拆到 web/entry-ui.js。
// 必须放在其他 UI 工厂之前：它们的依赖里含 openEntrySheet 这个 const。
const { viewWelcome, openEntrySheet, openPublicJoinSheet, openDevAccounts, openInviteSheet, openCccConnectSheet } = createEntryUI({
  $, el, getState: () => S,
  catArt, bindPettable, shortHouseCode, escHtml,
  openSheet, closeSheet, bindPinToggle,
  apiJson, connectAccount, connectDevAccount, confetti, toast,
  freeAdoptLimitOf, paidAdoptTotalOf, adoptPriceText, fmtD,
  createSignersController, refreshCccWallets, isRealCccSigner, connectCccSigner, signCccMessage,
});

// 交易确认页与链上异步操作已拆到 web/market-actions-ui.js；下方注入宿主能力。
const {
  priceSheet, buySheet, cancelSheet, repriceSheet, meltSheet,
  adopt, doBreed, doHatch, doRecycleEgg, doList, confirmBuyListing, doBuy,
  doCancel, doReprice, doRenameCat, doFeedCat, doGiftCat, doMelt,
} = createMarketActionsUI({
  $, el, getState: () => S,
  toDiamonds, fromDiamonds, fmtD, fmtGem, fmtDur, gemIcon,
  CAT_CAPACITY, EGG_CAPACITY, DIAMOND,
  openSheet, closeSheet, sheetHead, catLine, escHtml,
  playTap, playSuccess, playGiftOpen, confetti, toast,
  nameOf, genLong, gradeOf, traitsFor, catArt, neighborName,
  LISTING_NOTE_PRESETS, TRAVEL_LUGGAGE, pickTravelDestination,
  openCat, openEntrySheet, openPostcardSheet, openRenameCatSheet,
  reveal, applyOptimisticTx,
  runPending, recordActivity, clearActivity, refresh, render, go, waitUntil, boardRemove, markListingConsumedInternally,
  syncSocialPatch, ensureSocialLocal, persistSocialLocal, loadStore, saveStore,
  freeAdoptLimitOf, adoptCountOf, adoptFeeOf, adoptTotalOf, breedTotalOf, onChainGenesisFeeOf,
  opKey, sameCat, isEggReady, msLeft, toHex, apiJson,
  mintCat, mintDirect, commitGenesisEgg, breed, breedDirect, hatch, recycleEgg, meltCat, renameCat, feedCat, giftCat,
  buyListing, cancelListing, listCatBroadcast, repriceCatBroadcast, walletInfo,
  getWindowCats, usableCats, openPreviewKittenSheet, openFeastSheet,
  ccc, AFTERNOON_TEA_TREATS, decodeCat, unhex, catPendingState,
});

/* ------------------------------ 预览宝宝 / 改名 / 豪华加餐 / 拍立得晒猫卡 ------------------------------ */

function openPreviewKittenSheet(dna, parentA, parentB) {
  const t = traitsFor(dna);
  const g = gradeOf(t.rarity);
  const p = personaOf(dna);
  const top = [...t.list].filter((x) => x.dom !== '无').sort((a, b) => a.weight - b.weight).slice(0, 8);
  openSheet(`
    ${sheetHead(pick('未来宝宝灵感预览', 'Future Kitten Preview'))}
    <div class="detail-top">
      <div class="detail-art-wrap pet-stage">
        <div class="detail-art">${catArt(dna, 168)}</div>
        <span class="pet-hint">${pick('模拟预览 · 轻点听叫声', 'Preview · Tap to hear meow')}</span>
      </div>
      <div class="detail-id">
        <span class="grade-chip g-${g.cls}"><span>${gradeLabel(g)}</span><span class="rar">${starScale(g.stars)}</span></span>
        <h3>${pick('未来小宝宝', 'Future Kitten')}</h3>
        <p class="detail-sub">${escHtml(nameOf(parentA))} × ${escHtml(nameOf(parentB))} · ${pick('魅力值', 'Charm')} ${t.rarity}</p>
        <span class="temper-pill ${p.temper.cls}" style="margin-top:6px">${p.temper.name} · ${p.voice}</span>
      </div>
    </div>
    <div class="chips">${top.map((x) => `<span class="tchip ${x.tier.en === 'legend' ? 'legend' : x.tier.en === 'rare' ? 'rare' : ''}"><span class="k">${x.label || x.zh}</span>${x.domLabel || x.dom}</span>`).join('')}</div>
    <p class="tiny" style="margin-top:10px">${pick('这是基于双亲基因实时演算出的一种可能长相，真正破壳时还有机会触发隐性返祖惊喜哦 ✨', 'Simulated from both parents’ genes — real offspring may also awaken hidden recessive traits ✨')}</p>
    <div class="sheet-actions">
      <button class="btn primary wide" data-close>${pick('好可爱，回去送进暖窝', 'So Cute! Back to Nest')}</button>
    </div>`);
  const body = $('#sheet-body');
  bindPettable(body.querySelector('.detail-art-wrap'), body.querySelector('.detail-art'), dna);
}

function openRenameCatSheet(cat) {
  const curName = nameOf(cat);
  openSheet(`
    ${sheetHead(pick('给小猫起个专属小名', 'Rename Kitty'))}
    ${catLine(cat)}
    <div class="field">
      <label for="cat-rename-inp">${pick('新名字（最多 5 个汉字 / 16 字节，永久刻进档案）', 'New Name (up to 16 bytes, saved permanently on-chain)')}</label>
      <div style="display:flex;gap:8px">
        <input class="text-input" id="cat-rename-inp" type="text" maxlength="16" value="${escHtml(curName)}" placeholder="${pick('比如 芋泥波波', 'e.g. Mochi')}" />
        <button class="btn" type="button" id="cat-name-dice" style="flex:0 0 auto"><svg class="ic"><use href="#i-dice"/></svg>${pick('灵感', 'Inspire')}</button>
      </div>
    </div>
    <p class="tiny">${pick('点右边「灵感」可以随机抽选甜品系/花茶系软萌名字哦～', 'Tap Inspire for cute random dessert & tea names~')}</p>
    <div class="sheet-actions">
      <button class="btn" data-back>${pick('取消', 'Cancel')}</button>
      <button class="btn primary" id="cat-rename-ok">${pick('保存专属名字', 'Save Name')}</button>
    </div>`);
  const body = $('#sheet-body');
  const inp = body.querySelector('#cat-rename-inp');
  setTimeout(() => inp.focus(), 60);
  body.querySelector('#cat-name-dice').onclick = () => {
    playTap();
    inp.value = randomCuteName(inp.value);
  };
  body.querySelector('[data-back]').onclick = () => openCat(cat);
  const submit = () => {
    const val = inp.value.trim();
    if (!val) return toast(pick('给小猫写一个可爱的名字吧', 'Please enter a cute name'), true);
    // P6：链上名字只有 16 字节（UTF-8，一个汉字 3 字节），超长时直接提示，不再静默截断
    const bytes = new TextEncoder().encode(val).length;
    if (bytes > 16) {
      return toast(pick(`小猫名字太长啦（${bytes}/16 字节，最多约 5 个汉字或 16 个字母）`, `Name is too long (${bytes}/16 bytes max)`), true, 3200);
    }
    doRenameCat(cat, val);
  };
  body.querySelector('#cat-rename-ok').onclick = submit;
  inp.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

function openFeastSheet(cat) {
  let picked = AFTERNOON_TEA_TREATS[1];
  openSheet(`
    ${sheetHead(pick('请它享用定制下午茶', 'Serve Afternoon Tea'))}
    ${catLine(cat)}
    <p class="confirm-text">
      ${pick(
        `挑一份精致的午后茶点宠宠「${escHtml(nameOf(cat))}」：它会在手账里点亮专属甜品印章，茶点心意也会一并存进它的随身旅行基金，永不流失。`,
        `Treat "${escHtml(nameOf(cat))}" to a special dessert: unlocks a dessert stamp in its diary and adds the diamonds to its refundable travel fund.`,
      )}
    </p>
    <div class="luggage-grid" style="margin-top:10px">
      ${AFTERNOON_TEA_TREATS.map((tr) => `
        <button type="button" class="luggage-opt ${tr.id === picked.id ? 'on' : ''}" data-tr="${tr.id}">
          <b>${isEn() ? tr.nameEn : tr.name} · ${gemIcon}${tr.diamonds}</b>
          <small>${isEn() ? tr.noteEn : tr.note}</small>
        </button>`).join('')}
    </div>
    <div class="paysum">
      <div><span>${pick('本次下午茶心意', 'Tea Treat Cost')}</span><b id="feast-add">${gemIcon} ${picked.diamonds}</b></div>
      <div><span>${pick('存入后随身旅行基金', 'New Travel Fund')}</span><b id="feast-next">${fmtGem(cat.capacity + fromDiamonds(picked.diamonds))}</b></div>
      <div><span>${pick('当前小屋钻石', 'Your Balance')}</span><b>${fmtGem(S.info.balance)}</b></div>
    </div>
    <div class="sheet-actions">
      <button class="btn" data-back>${pick('先喂小鱼干', 'Back')}</button>
      <button class="btn primary" id="feast-ok">${pick('端上这份下午茶', 'Serve Tea')}</button>
    </div>`);
  const body = $('#sheet-body');
  const sync = () => {
    body.querySelectorAll('[data-tr]').forEach((b) => b.classList.toggle('on', b.dataset.tr === picked.id));
    body.querySelector('#feast-add').innerHTML = `${gemIcon} ${picked.diamonds}`;
    body.querySelector('#feast-next').innerHTML = fmtGem(cat.capacity + fromDiamonds(picked.diamonds));
  };
  body.querySelectorAll('[data-tr]').forEach((b) => {
    b.onclick = () => {
      playTap();
      picked = AFTERNOON_TEA_TREATS.find((x) => x.id === b.dataset.tr) || picked;
      sync();
    };
  });
  body.querySelector('[data-back]').onclick = () => openCat(cat);
  body.querySelector('#feast-ok').onclick = () => {
    if (fromDiamonds(picked.diamonds) > S.info.balance) {
      return toast(pick('小屋钻石不够啦，可以先去「我」页面领一笔低保资金', 'Not enough diamonds — claim a beta allowance on the Me tab'), true);
    }
    doFeedCat(cat, picked.diamonds, picked);
  };
}

async function openPostcardSheet(cat, { miracleText = '' } = {}) {
  const soc = ensureSocialLocal();
  const bonds = evaluateBonds(soc.album, S.cats);
  let curFrame = bonds.unlockedCardFrames.includes(soc.activeCardFrame) ? soc.activeCardFrame : 'polaroid';
  const g = gradeOf(traitsFor(cat.dna).rarity);
  const p = personaOf(cat.dna);

  openSheet(`
    ${sheetHead(pick('拍立得手账晒猫卡', 'Polaroid Kitty Card'))}
    <div class="postcard-preview-box" id="pc-preview">
      <div class="sk" style="width:260px;height:346px;border-radius:20px"></div>
    </div>
    <div class="sec-mini"><h4>${pick('选择手账相框', 'Choose Frame')}</h4><span class="tiny">${pick('完成羁绊可解锁更多相框', 'Unlock more via Album bonds')}</span></div>
    <div class="frame-picker" id="pc-frames"></div>
    <div class="sheet-actions">
      <button class="btn" id="pc-copy">${pick('复制晒娃文案', 'Copy Caption')}</button>
      <button class="btn primary" id="pc-dl"><svg class="ic"><use href="#i-camera"/></svg>${pick('保存高清图', 'Save Image')}</button>
    </div>`);

  const body = $('#sheet-body');
  let latestUrl = '';
  let resolvedParents = [];
  if (hasParents(cat)) {
    resolvedParents = (await resolveParents(cat).catch(() => [])).map((x) => x.cat);
  }

  const draw = async () => {
    const host = body.querySelector('#pc-preview');
    if (!host) return;
    try {
      latestUrl = await renderPostcardDataUrl({
        dna: cat.dna,
        name: nameOf(cat),
        grade: g,
        genLabel: genLong(cat.generation || 0),
        houseName: S.account?.houseName || pick('暖暖猫舍', 'Warm Cattery'),
        inviteCode: S.account?.houseCode || shortHouseCode(S.account?.address || ''),
        frame: curFrame,
        parents: resolvedParents,
        miracleText,
      });
      host.innerHTML = `<img src="${latestUrl}" alt="${pick('拍立得晒猫卡', 'Polaroid Kitty Card')}">`;
    } catch {
      host.innerHTML = `<p class="tiny">${pick('生成预览失败，请重试一下', 'Failed to generate preview')}</p>`;
    }
  };

  const paintFrames = () => {
    const fHost = body.querySelector('#pc-frames');
    fHost.innerHTML = CARD_FRAMES.map((f) => {
      const unlocked = bonds.unlockedCardFrames.includes(f.id);
      return `<button class="frame-opt ${curFrame === f.id ? 'on' : ''} ${unlocked ? '' : 'locked'}" type="button" data-fr="${f.id}">
        <b>${unlocked ? '' : '🔒 '}${isEn() ? f.nameEn : f.name}</b>
        <small>${unlocked ? pick('已解锁', 'Unlocked') : (isEn() ? f.descEn : f.desc)}</small>
      </button>`;
    }).join('');
    fHost.querySelectorAll('[data-fr]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.fr;
        if (!bonds.unlockedCardFrames.includes(id)) {
          return toast(pick('去「暖暖图鉴」解锁更多主题羁绊即可免费使用这款相框哦 ✨', 'Unlock more theme bonds in the Album to use this frame ✨'));
        }
        playTap();
        curFrame = id;
        syncSocialPatch({ activeCardFrame: id });
        paintFrames();
        draw();
      };
    });
  };

  paintFrames();
  await draw();

  body.querySelector('#pc-dl').onclick = () => {
    if (!latestUrl) return;
    playSuccess();
    triggerPngDownload(latestUrl, `${pick('暖暖猫舍', 'CellCat')}-${nameOf(cat)}.png`);
    toast(pick('高清拍立得猫卡已保存，快去晒崽吧 ✨', 'Polaroid card saved! ✨'));
  };
  body.querySelector('#pc-copy').onclick = async () => {
    const txt = isEn()
      ? `Met my ${gradeLabel(g)} kitty "${nameOf(cat)}" at "${S.account?.houseName || 'Warm Cattery'}"! ${p.temper.name} (${p.temper.tag}), says "${p.voice}"~ ${p.temper.lines[0]} 🐾`
      : `在「${S.account?.houseName || '暖暖猫舍'}」遇见了我的${g.zh}小猫「${nameOf(cat)}」！它是${p.temper.name}小性格（${p.temper.tag}），叫声是「${p.voice}」～ ${p.temper.lines[0]} 🐾`;
    try {
      await navigator.clipboard.writeText(txt);
      playSuccess();
      toast(pick('晒娃文案已复制，发朋友圈/小红书直接粘贴即可 💕', 'Caption copied to clipboard 💕'));
    } catch {
      toast(txt);
    }
  };
}

/* ------------------------------ 邻里串门撸猫 / 蝴蝶结礼盒 ------------------------------ */

// 邻里串门 / 礼盒 UI 已拆到 web/social-ui.js；这里只注入宿主能力。
const {
  openNeighborsSheet, openVisitHouseSheet, openGiftSheet, openReceiveGiftSheet, openGiftHistorySheet,
} = createSocialUI({
  $, escHtml, openSheet, sheetHead, closeSheet, playTap, playSuccess, playGiftOpen,
  vibrate, confetti, toast, apiJson, catCard, catLine, catArt, openCat,
  fromHex, traitsFor, gradeOf, fmtTimeHM, syncChrome, refresh, render,
  doGiftCat,
  getState: () => S,
});
/* ------------------------------ 玩法小册子 ------------------------------ */

function helpSheet() {
  const adoptCost = fmtD(adoptTotalOf());
  const breedCost = fmtD(breedTotalOf());
  const eggDep = fmtD(EGG_CAPACITY);
  const fee = breedFeeOf();
  openSheet(`
    ${sheetHead(pick('暖暖猫舍玩法小册子', 'Warm Cattery Guidebook'))}
    <div class="help-step">
      <span class="n">1</span>
      <div><b>${pick('领养初代小猫', 'Adopt a Gen-0 Kitty')}</b><p>${pick(`点一下「领养小猫」（花费 ${adoptCost} 钻，全额存入小猫小金库，毕业环游可全额退还），每只小猫的毛色、瞳色和配饰全凭缘分，独一无二。`, `Tap Adopt (${adoptCost} 💎 — deposited into the kitty’s refundable travel fund). Every kitty has unique coat, eye, and accessory genes.`)}</p></div>
    </div>
    <div class="help-step">
      <span class="n">2</span>
      <div><b>${pick('暖窝配对繁育', 'Cozy Breeding')}</b><p>${pick(`挑两只精力充沛、还有繁育活力的小猫结伴产蛋，共花费 ${breedCost} 钻（含 ${eggDep} 钻宝宝小金库押金${fee > 0n ? ` + ${fmtD(fee)} 钻繁育费` : ''}），破壳时不再额外收费。`, `Pair two ready kitties (${breedCost} 💎 total, including ${eggDep} 💎 refundable deposit${fee > 0n ? ` + ${fmtD(fee)} 💎 fee` : ''}). Hatching is free.`)}</p></div>
    </div>
    <div class="help-step">
      <span class="n">3</span>
      <div><b>${pick('静待猫蛋破壳', 'Hatch Your Egg')}</b><p>${pick('猫蛋保温结束后会开心地摇晃，点「接它破壳」就能揭晓小宝宝的新模样。', 'When warm-up finishes, the egg wobbles happily — tap Hatch to meet your new kitten!')}</p></div>
    </div>
    <div class="help-step">
      <span class="n">4</span>
      <div><b>${pick('集市橱窗、串门与环游', 'Market, Visits & World Travel')}</b><p>${pick('在集市点小猫可先试撸看隐性基因、试算合拍宝宝；还能去闺蜜小屋串门留爪印、包礼盒送猫，或祝福小猫毕业环游世界并领回全额押金。', 'Preview traits & simulate matches in the Market, visit neighbors for pawprints & duo photos, gift-wrap kitties for friends, or send them traveling for a full deposit refund.')}</p></div>
    </div>
    <div class="faq">
      <details>
        <summary>${pick('为什么小猫入住或改名需要等几秒钟？', 'Why do adoptions or renames take a few seconds?')}</summary>
        <p>${pick(`猫舍里的每一只小猫档案都会永久妥善保存，按当前区块间隔与等待参数估算，邮差小猫大约需要 ${expectedWaitSec} 秒仔细送达。等待期间可以点「知道了」收起到顶部继续逛猫舍哦。`, `Every kitty is saved permanently on-chain (~${expectedWaitSec}s). You can minimize the progress card anytime and keep browsing.`)}</p>
      </details>
      <details>
        <summary>${pick('隐性基因是什么？为什么普通猫也很珍贵？', 'What are recessive genes?')}</summary>
        <p>${pick('每只小猫除了看得见的显性外观，还藏着隐性小基因！繁育时有 12.5% 概率发生“隐性返祖”，普通小猫也有机会生出稀有的异瞳、蝶翅或传说花色哦。', 'Besides visible dominant traits, every kitty carries hidden recessive genes! There is a 12.5% chance of recessive awakening during breeding.')}</p>
      </details>
      <details>
        <summary>${pick('为什么小猫繁育后要小憩一会儿？', 'Why do kitties rest after breeding?')}</summary>
        <p>${pick(`每只小猫一生最多结伴 ${S.cfg.config.params.maxBreed} 次，之后成为荣誉猫主子悠闲养老。每次结伴后打个盹恢复精力，让每一只新宝宝都格外珍贵。`, `Each kitty can breed up to ${S.cfg.config.params.maxBreed} times before retiring, resting briefly after each pair.`)}</p>
      </details>
      <details>
        <summary>${pick('豪华加餐与毕业环游退押金是什么？', 'How do Afternoon Tea & World Travel refunds work?')}</summary>
        <p>${pick('每只小猫都带着自己的小金库押金，豪华加餐可以把钻石存进它的小金库里；若以后送它去环游世界，这笔小金库押金会完整退回你的小屋。', 'Every kitty holds a diamond deposit. Afternoon Tea adds to its travel fund; if you ever send it traveling, the full fund is refunded to you.')}</p>
      </details>
    </div>
    <div class="sheet-actions">
      <button class="btn primary wide" data-close>${pick('知道啦', 'Got It')}</button>
    </div>`);
}


/* ------------------------------- 交互绑定 ------------------------------- */

function bindNav() {
  $$('#tabs button').forEach((b) => {
    b.onclick = () => {
      playTap();
      go(b.dataset.tab);
    };
  });
  $('#hud-home').onclick = () => { playTap(); go('den'); };
  $('#hud-help').onclick = () => { playTap(); helpSheet(); };
  $('#hud-sound').onclick = () => {
    const muted = toggleMute();
    syncChrome();
    toast(muted ? pick('已切换为安静静音模式', 'Sound muted') : pick('已开启温润轻音效', 'Soft SFX enabled'), false, 1800);
  };
  const hudLang = $('#hud-lang');
  if (hudLang) {
    hudLang.onclick = () => {
      playTap();
      const next = toggleLang();
      toast(next === 'en' ? 'Switched to English' : '已切换为简体中文', false, 1600);
    };
  }
  $('#hud-tasks').onclick = () => { playTap(); closeHudMenu(); openActivitySheet(); };
  $('#hud-balance').onclick = () => { playTap(); (S.signer ? go('me') : openEntrySheet()); };
  const hudMore = $('#hud-more');
  const hudMenu = $('#hud-menu');
  const closeHudMenu = () => {
    hudMenu.hidden = true;
    hudMore.setAttribute('aria-expanded', 'false');
  };
  hudMore.onclick = (e) => {
    e.stopPropagation();
    playTap();
    const open = hudMenu.hidden;
    hudMenu.hidden = !open;
    hudMore.setAttribute('aria-expanded', String(open));
  };
  hudMenu.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => { closeHudMenu(); });
  });
  document.addEventListener('click', (e) => {
    if (!hudMenu.hidden && !hudMenu.contains(e.target) && !hudMore.contains(e.target)) closeHudMenu();
  });
  $('#offline-retry').onclick = async () => {
    toast(pick('正在重新连接猫舍…', 'Reconnecting to cattery…'));
    await refresh();
    render();
  };

  $('#sheet').onclick = (e) => {
    if (e.target.id === 'sheet') closeSheet();
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (S.pending && !S.pendingMinimized) minimizePending();
      else closeSheet();
    }
  });

  document.addEventListener('click', (e) => {
    if (S.pending && !S.pendingMinimized) return;
    const goEl = e.target.closest('[data-go]');
    if (goEl && !e.target.closest('.card')) {
      if (goEl.dataset.go === 'market' && goEl.dataset.mine) S.marketFilter = 'mine';
      go(goEl.dataset.go);
      return;
    }
    const adoptEl = e.target.closest('.js-adopt');
    if (adoptEl) {
      e.preventDefault();
      adopt();
      return;
    }
    if (e.target.closest('.js-connect')) return openEntrySheet();
    if (e.target.closest('.js-ccc-connect')) return openCccConnectSheet();
    if (e.target.closest('.js-invite-code')) return openInviteSheet();
    const retEl = e.target.closest('.js-return-home');
    if (retEl) return openInviteSheet(retEl.dataset.code || '');
    if (e.target.closest('.js-help')) return helpSheet();
  });
}

// 每秒更新倒计时
setInterval(tickCountdowns, 1000);

// 每 4 秒静默同步猫舍最新时间进度（切到后台标签页时暂停轮询，切回时立即补一次）
async function syncTipTick() {
  if (!S.signer || !S.dataReady || S.pending || document.hidden) return;
  prewarmChainState(S.client, S.signer);
  try {
    const tip = await tipNumber(S.cfg.rpc);
    if (tip !== S.tip) {
      S.tip = tip;
      syncChrome();
      if (S.tab === 'breed' || S.tab === 'den') render();
    }
  } catch { /* 忽略 */ }
}
setInterval(syncTipTick, 3000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) syncTipTick();
});

syncMotion();
applyStaticI18n();
onLangChange(() => {
  applyStaticI18n();
  render();
});
boot();
