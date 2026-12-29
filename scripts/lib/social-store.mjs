// 暖暖猫舍 — 情绪陪伴、图鉴、邻里串门、礼盒送猫与闺蜜结亲持久化存储
//
// 零数据库依赖，单文件原子落盘至 data/social-state.json（与 beta-store.json 同风格）。
// 以玩家链上 lockArgs（小写）为统一主键，同时兼容内测邀请码模式与本地 ?dev=1 调试模式。

import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync, statSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { withFileLock, withFileLockSync } from './file-lock.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const DATA_DIR = process.env.CELLCAT_DATA_DIR || join(ROOT, 'data');
export const SOCIAL_FILE = join(DATA_DIR, 'social-state.json');

export const normLock = (s) => String(s || '').trim().toLowerCase();

export function todayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
}

function emptySocial() {
  return { version: 1, players: {}, gifts: [] };
}

// 内存缓存 + mtime 感知。写入改为「读-改-写后立即落盘」而不是 1.5 秒防抖：
// 防抖的整包快照会覆盖另一个进程刚写入的数据，而且进程正常退出时窗口内数据会丢。
// 进程内仍用 Promise 链串行，进程间用文件锁，二者结合保证多实例也不丢更新。
let cachedSocial = null;
let cachedMtimeMs = -1;
let lastStatAt = 0;

function readSocialFromDisk() {
  if (!existsSync(SOCIAL_FILE)) {
    cachedSocial = emptySocial();
    cachedMtimeMs = 0;
    lastStatAt = Date.now();
    return cachedSocial;
  }
  try {
    const st = statSync(SOCIAL_FILE);
    const raw = JSON.parse(readFileSync(SOCIAL_FILE, 'utf8'));
    cachedSocial = {
      version: 1,
      players: raw?.players && typeof raw.players === 'object' ? raw.players : {},
      gifts: Array.isArray(raw?.gifts) ? raw.gifts : [],
    };
    cachedMtimeMs = st.mtimeMs;
    lastStatAt = Date.now();
    return cachedSocial;
  } catch {
    cachedSocial = emptySocial();
    cachedMtimeMs = Date.now();
    lastStatAt = Date.now();
    return cachedSocial;
  }
}

export function loadSocialState({ force = false } = {}) {
  if (cachedSocial) {
    if (!force && Date.now() - lastStatAt < 1000) return cachedSocial;
    try {
      if (statSync(SOCIAL_FILE).mtimeMs === cachedMtimeMs) {
        lastStatAt = Date.now();
        return cachedSocial;
      }
    } catch {
      // 文件刚被删/换掉，下面重新读
    }
  }
  return readSocialFromDisk();
}

let saveSeq = 0;

function atomicReplaceSync(tmp, target) {
  for (let i = 0; i < 6; i++) {
    try {
      renameSync(tmp, target);
      return;
    } catch (e) {
      if (!/EPERM|EBUSY|EACCES/.test(String(e?.code || e?.message || '')) || i === 5) {
        if (/EPERM|EBUSY|EACCES/.test(String(e?.code || e?.message || ''))) {
          writeFileSync(target, readFileSync(tmp));
          try {
            unlinkSync(tmp);
          } catch {
            // ignore
          }
          return;
        }
        throw e;
      }
      const until = Date.now() + 15 * (i + 1);
      while (Date.now() < until) {}
    }
  }
}

function saveSocialStateUnlocked(state) {
  cachedSocial = state;
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${SOCIAL_FILE}.tmp.${process.pid}.${Date.now()}.${++saveSeq}`;
  writeFileSync(tmp, JSON.stringify(state) + '\n', 'utf8');
  atomicReplaceSync(tmp, SOCIAL_FILE);
  try {
    cachedMtimeMs = statSync(SOCIAL_FILE).mtimeMs;
  } catch {
    cachedMtimeMs = Date.now();
  }
  lastStatAt = Date.now();
}

/** 直接写盘（自带跨进程锁）；读-改-写场景请用 withSocialState */
export function saveSocialState(state) {
  return withFileLockSync(SOCIAL_FILE, () => saveSocialStateUnlocked(state));
}

/** 兼容 serve.mjs 的退出钩子；现在每次修改已即时落盘，这里无需额外操作 */
export function flushSocialStateSync() {}

let socialChain = Promise.resolve();
export function withSocialState(fn) {
  const run = socialChain.then(() =>
    withFileLock(SOCIAL_FILE, async () => {
      const state = loadSocialState({ force: true });
      let dirty = false;
      const markDirty = () => {
        dirty = true;
      };
      const result = await fn(state, markDirty);
      if (dirty) saveSocialStateUnlocked(state);
      return result;
    })
  );
  socialChain = run.catch(() => {});
  return run;
}

export function ensurePlayer(state, lockArgs, joinedAt) {
  const k = normLock(lockArgs);
  if (!k) return null;
  if (!state.players[k]) {
    state.players[k] = {
      joinedAt: joinedAt || Date.now(),
      pinnedCats: [],
      favorites: [],
      wishlist: [],
      fish: 12,
      lastCheckIn: '',
      care: {},
      album: {},
      activeWindowTheme: 'default',
      activeCardFrame: 'polaroid',
      houseMotto: '慢下来，今天也好好生活',
      windowDecor: { left: '', center: '', right: '' },
      moodLogs: [],
      feastBadges: {},
      wanderLog: null,
      guestbook: [],
      pawCount: 0,
      adoptCount: 0,
      adoptedTxs: [],
      dailyStats: { date: todayKey(), careCount: 0, visitCount: 0 },
      lastDailyRewardDate: '',
      dailyRewardCount: 0,
    };
  }
  const p = state.players[k];
  if (joinedAt && (!p.joinedAt || joinedAt < p.joinedAt)) p.joinedAt = joinedAt;
  if (!Array.isArray(p.pinnedCats)) p.pinnedCats = [];
  if (!Array.isArray(p.favorites)) p.favorites = [];
  if (!Array.isArray(p.wishlist)) p.wishlist = [];
  if (typeof p.fish !== 'number') p.fish = 12;
  if (!p.care || typeof p.care !== 'object') p.care = {};
  if (!p.album || typeof p.album !== 'object') p.album = {};
  if (!p.activeWindowTheme) p.activeWindowTheme = 'default';
  if (!p.activeCardFrame) p.activeCardFrame = 'polaroid';
  if (typeof p.houseMotto !== 'string' || !p.houseMotto) p.houseMotto = '慢下来，今天也好好生活';
  if (!p.windowDecor || typeof p.windowDecor !== 'object') p.windowDecor = { left: '', center: '', right: '' };
  if (!Array.isArray(p.moodLogs)) p.moodLogs = [];
  if (!p.feastBadges || typeof p.feastBadges !== 'object') p.feastBadges = {};
  if (!Array.isArray(p.guestbook)) p.guestbook = [];
  if (typeof p.pawCount !== 'number') p.pawCount = 0;
  if (typeof p.adoptCount !== 'number') p.adoptCount = 0;
  if (!Array.isArray(p.adoptedTxs)) p.adoptedTxs = [];
  if (typeof p.lastDailyRewardDate !== 'string') p.lastDailyRewardDate = '';
  if (typeof p.dailyRewardCount !== 'number') p.dailyRewardCount = 0;
  ensureDailyStats(p);
  return p;
}

/** 获取（并在跨日时自动重置）玩家今日陪伴/串门统计 */
export function ensureDailyStats(player) {
  const today = todayKey();
  if (!player.dailyStats || typeof player.dailyStats !== 'object' || player.dailyStats.date !== today) {
    player.dailyStats = { date: today, careCount: 0, visitCount: 0 };
  }
  if (typeof player.dailyStats.careCount !== 'number') player.dailyStats.careCount = 0;
  if (typeof player.dailyStats.visitCount !== 'number') player.dailyStats.visitCount = 0;
  return player.dailyStats;
}

/** 每日首次打开自动补给 6 条小鱼干（上限 30） */
export function applyDailyCheckIn(player) {
  const today = todayKey();
  if (player.lastCheckIn === today) return false;
  player.lastCheckIn = today;
  player.fish = Math.min(30, (player.fish || 0) + 6);
  return true;
}

export function ensureCatCare(player, dnaHex) {
  const k = String(dnaHex || '').toLowerCase();
  if (!player.care[k]) {
    player.care[k] = {
      xp: 0,
      level: 1,
      totalPets: 0,
      lastCareDate: '',
      dailyActions: { pet: 0, brush: 0, fish: 0, toy: 0 },
      diaries: [],
    };
  }
  const c = player.care[k];
  const today = todayKey();
  if (c.lastCareDate !== today) {
    c.lastCareDate = today;
    c.dailyActions = { pet: 0, brush: 0, fish: 0, toy: 0 };
  }
  if (!Array.isArray(c.diaries)) c.diaries = [];
  return c;
}

export function careLevelForXp(xp) {
  const thresholds = [0, 20, 50, 95, 160, 250, 380, 550, 780, 1080];
  let lv = 1;
  for (let i = 0; i < thresholds.length; i++) {
    if (xp >= thresholds[i]) lv = i + 1;
  }
  return lv;
}

export function sanitizeNote(raw, maxLen = 60) {
  const s = String(raw || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, maxLen).join('');
}
