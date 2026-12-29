// 内测邀请码与玩家小屋持久化存储（零数据库依赖，单文件原子写入）
//
// 数据默认存放在 data/beta-state.json（不放在 web/ 下，绝不作为静态文件暴露）。
// 每次读写都从磁盘加载最新文件并原子替换，保证 CLI（scripts/invite.mjs）与
// 运行中的服务端（scripts/serve.mjs）实时互通，新增邀请码无需重启服务。

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { withFileLock, withFileLockSync } from './file-lock.mjs';

const scryptAsync = promisify(scrypt);

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const DATA_DIR = process.env.CELLCAT_DATA_DIR || join(ROOT, 'data');
export const STATE_FILE = join(DATA_DIR, 'beta-state.json');
export const STATE_BACKUP_FILE = join(DATA_DIR, 'beta-state.json.bak');
export const ADMIN_TOKEN_FILE = join(DATA_DIR, '.admin-token');

export const SESSION_TTL_MS = Math.max(1, Number(process.env.SESSION_TTL_DAYS || 30)) * 24 * 60 * 60 * 1000;
export const MAX_SESSIONS_PER_ACCOUNT = Math.max(1, Number(process.env.MAX_SESSIONS_PER_ACCOUNT || 5));

export const DEFAULT_PUBLIC_BETA_ENABLED = process.env.PUBLIC_BETA_ENABLED !== '0';
export const DEFAULT_PUBLIC_BETA_MAX_SLOTS = Math.max(0, Number(process.env.PUBLIC_BETA_MAX_SLOTS ?? 50));
export const DEFAULT_PUBLIC_BETA_HOURLY_LIMIT = Math.max(0, Number(process.env.PUBLIC_BETA_HOURLY_LIMIT ?? 15));
export const STARTER_FUND_HOURLY_LIMIT = Math.max(0, Number(process.env.STARTER_FUND_HOURLY_LIMIT ?? 20));
export const PUBLIC_BETA_WINDOW_MS = 60 * 60 * 1000;

// 去掉易混淆字符 0/O/1/I
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** 把用户输入的邀请码归一化为内部索引键（去空格与连字符、转大写） */
export function normalizeCodeKey(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-_]+/g, '');
}

/** 格式化展示用邀请码，例如 7K4P9X2M -> 7K4P-9X2M */
export function formatInviteCode(key) {
  const clean = normalizeCodeKey(key);
  if (clean.length === 8) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  return clean;
}

/** 生成 8 位高熵易读邀请码（默认无固定前缀），例如 7K4P-9X2M */
export function randomInviteCode(prefix = '', len = 8) {
  const bytes = randomBytes(len);
  let tail = '';
  for (let i = 0; i < len; i++) tail += ALPHABET[bytes[i] % ALPHABET.length];
  const p = String(prefix || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  if (p) return `${p}-${tail}`;
  return tail.length === 8 ? `${tail.slice(0, 4)}-${tail.slice(4)}` : tail;
}

export function hashPin(pin, salt = randomBytes(16).toString('hex')) {
  const derived = scryptSync(String(pin), salt, 32).toString('hex');
  return { salt, hash: derived };
}

export async function hashPinAsync(pin, salt = randomBytes(16).toString('hex')) {
  const derived = (await scryptAsync(String(pin), salt, 32)).toString('hex');
  return { salt, hash: derived };
}

export function verifyPin(pin, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const actual = scryptSync(String(pin), salt, 32);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export async function verifyPinAsync(pin, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const actual = await scryptAsync(String(pin), salt, 32);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function newSessionToken() {
  return randomBytes(24).toString('hex');
}

/** 生成公开展示与串门搜索用的门牌号（绝不暴露登录邀请码） */
export function publicHouseCode(lockArgs, address = '') {
  const addr = String(address || '').trim();
  if (addr.length >= 6) return `#${addr.slice(-6).toUpperCase()}`;
  const clean = String(lockArgs || '').replace(/^0x/i, '').trim();
  if (clean.length >= 6) return `#${clean.slice(-6).toUpperCase()}`;
  return '#000000';
}

export function createSessionRecord(codeKey, now = Date.now()) {
  return {
    codeKey,
    createdAt: now,
    lastUsedAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
}

export function isSessionExpired(sess, now = Date.now()) {
  if (!sess) return true;
  if (sess.expiresAt) return now > Number(sess.expiresAt);
  if (sess.createdAt) return now - Number(sess.createdAt) > SESSION_TTL_MS;
  return false;
}

/** 清理过期会话，并限制单账号最多保留 MAX_SESSIONS_PER_ACCOUNT 个最新会话 */
export function pruneSessions(state, codeKey = '') {
  const sessions = state?.sessions;
  if (!sessions || typeof sessions !== 'object') return 0;
  const now = Date.now();
  let removed = 0;
  for (const [tk, sess] of Object.entries(sessions)) {
    if (!sess || !sess.codeKey || isSessionExpired(sess, now) || !state.invites?.[sess.codeKey]?.player) {
      delete sessions[tk];
      removed++;
    }
  }
  if (codeKey) {
    const owned = Object.entries(sessions)
      .filter(([, s]) => s.codeKey === codeKey)
      .sort((a, b) => (b[1].lastUsedAt || b[1].createdAt || 0) - (a[1].lastUsedAt || a[1].createdAt || 0));
    for (let i = MAX_SESSIONS_PER_ACCOUNT; i < owned.length; i++) {
      delete sessions[owned[i][0]];
      removed++;
    }
  }
  return removed;
}

/** 撤销指定账号的所有会话（可选保留当前 token） */
export function revokeSessionsForCode(state, codeKey, keepToken = '') {
  const sessions = state?.sessions;
  if (!sessions || typeof sessions !== 'object') return 0;
  let removed = 0;
  for (const [tk, sess] of Object.entries(sessions)) {
    if (sess?.codeKey === codeKey && tk !== keepToken) {
      delete sessions[tk];
      removed++;
    }
  }
  return removed;
}

/** 检查小屋名字是否已被其他已入住账号占用（忽略大小写） */
export function isHouseNameTaken(state, houseName, excludeCodeKey = '') {
  const target = String(houseName || '').trim().toLowerCase();
  if (!target) return false;
  for (const [k, inv] of Object.entries(state?.invites || {})) {
    if (k === excludeCodeKey) continue;
    if (inv?.status === 'active' && inv?.player?.houseName) {
      if (String(inv.player.houseName).trim().toLowerCase() === target) {
        return true;
      }
    }
  }
  return false;
}

export function defaultPublicBetaState() {
  return {
    enabled: DEFAULT_PUBLIC_BETA_ENABLED,
    maxSlots: DEFAULT_PUBLIC_BETA_MAX_SLOTS,
    usedSlots: 0,
    hourlyLimit: DEFAULT_PUBLIC_BETA_HOURLY_LIMIT,
    recentJoins: [],
  };
}

/** 确保 state.publicBeta 结构完整（兼容旧版 beta-state.json） */
export function ensurePublicBetaState(state) {
  if (!state.publicBeta || typeof state.publicBeta !== 'object') {
    state.publicBeta = defaultPublicBetaState();
  }
  const pb = state.publicBeta;
  if (typeof pb.enabled !== 'boolean') pb.enabled = DEFAULT_PUBLIC_BETA_ENABLED;
  if (!Number.isFinite(Number(pb.maxSlots)) || Number(pb.maxSlots) < 0) {
    pb.maxSlots = DEFAULT_PUBLIC_BETA_MAX_SLOTS;
  } else {
    pb.maxSlots = Math.floor(Number(pb.maxSlots));
  }
  if (!Number.isFinite(Number(pb.usedSlots)) || Number(pb.usedSlots) < 0) {
    pb.usedSlots = 0;
  } else {
    pb.usedSlots = Math.floor(Number(pb.usedSlots));
  }
  if (!Number.isFinite(Number(pb.hourlyLimit)) || Number(pb.hourlyLimit) < 0) {
    pb.hourlyLimit = DEFAULT_PUBLIC_BETA_HOURLY_LIMIT;
  } else {
    pb.hourlyLimit = Math.floor(Number(pb.hourlyLimit));
  }
  if (!Array.isArray(pb.recentJoins)) pb.recentJoins = [];
  return pb;
}

/** 计算当前公测名额与每小时放流窗口状态（纯读不修改 state） */
export function getPublicBetaSummary(state, now = Date.now()) {
  const raw = state?.publicBeta && typeof state.publicBeta === 'object' ? state.publicBeta : defaultPublicBetaState();
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_PUBLIC_BETA_ENABLED;
  const maxSlots = Math.max(0, Math.floor(Number(raw.maxSlots ?? DEFAULT_PUBLIC_BETA_MAX_SLOTS) || 0));
  const usedSlots = Math.max(0, Math.floor(Number(raw.usedSlots ?? 0) || 0));
  const remainingSlots = Math.max(0, maxSlots - usedSlots);
  const hourlyLimit = Math.max(0, Math.floor(Number(raw.hourlyLimit ?? DEFAULT_PUBLIC_BETA_HOURLY_LIMIT) || 0));
  const cutoff = now - PUBLIC_BETA_WINDOW_MS;
  const recent = Array.isArray(raw.recentJoins)
    ? raw.recentJoins.map(Number).filter((ts) => Number.isFinite(ts) && ts > cutoff).sort((a, b) => a - b)
    : [];
  const hourlyUsed = recent.length;
  const hourlyRemaining = hourlyLimit > 0 ? Math.max(0, hourlyLimit - hourlyUsed) : null;
  let nextHourlySlotSec = 0;
  if (hourlyLimit > 0 && hourlyUsed >= hourlyLimit && recent.length > 0) {
    const oldest = recent[0];
    nextHourlySlotSec = Math.max(1, Math.ceil((oldest + PUBLIC_BETA_WINDOW_MS - now) / 1000));
  }
  const availableNow = enabled && remainingSlots > 0 && (hourlyLimit === 0 || hourlyUsed < hourlyLimit);
  return {
    enabled,
    maxSlots,
    usedSlots,
    remainingSlots,
    hourlyLimit,
    hourlyUsed,
    hourlyRemaining,
    nextHourlySlotSec,
    availableNow,
  };
}

/** 国库每小时迎新发币熔断查询（纯读不修改 state） */
export function getStarterFundGuardStatus(state, { now = Date.now(), hourlyLimit = STARTER_FUND_HOURLY_LIMIT } = {}) {
  const limit = Math.max(0, Math.floor(Number(hourlyLimit) || 0));
  const cutoff = now - PUBLIC_BETA_WINDOW_MS;
  const recent = Array.isArray(state?.starterFundHistory)
    ? state.starterFundHistory.map(Number).filter((ts) => Number.isFinite(ts) && ts > cutoff).sort((a, b) => a - b)
    : [];
  const hourlyUsed = recent.length;
  const limited = limit > 0 && hourlyUsed >= limit;
  let retryAfterSec = 0;
  if (limited && recent.length > 0) {
    retryAfterSec = Math.max(1, Math.ceil((recent[0] + PUBLIC_BETA_WINDOW_MS - now) / 1000));
  }
  return {
    hourlyLimit: limit,
    hourlyUsed,
    hourlyRemaining: limit > 0 ? Math.max(0, limit - hourlyUsed) : null,
    limited,
    retryAfterSec,
  };
}

/** 记录一次迎新发币放行（在 withState 锁内调用） */
export function recordStarterFundDispatch(state, now = Date.now()) {
  const cutoff = now - PUBLIC_BETA_WINDOW_MS;
  const prev = Array.isArray(state.starterFundHistory) ? state.starterFundHistory : [];
  state.starterFundHistory = prev.map(Number).filter((ts) => Number.isFinite(ts) && ts > cutoff);
  state.starterFundHistory.push(now);
  return state.starterFundHistory.length;
}

function emptyState() {
  return {
    version: 1,
    invites: {},
    sessions: {},
    publicBeta: defaultPublicBetaState(),
    starterFundHistory: [],
  };
}

// 内存缓存 + mtime 感知（既消除并发读盘解析，又保证 CLI invite.mjs 新增邀请码 1 秒内生效）
let cachedState = null;
let cachedMtimeMs = -1;
let lastStatAt = 0;

function readStateFromDisk() {
  if (!existsSync(STATE_FILE)) {
    cachedState = emptyState();
    cachedMtimeMs = 0;
    lastStatAt = Date.now();
    return cachedState;
  }
  try {
    const st = statSync(STATE_FILE);
    if (cachedState && st.mtimeMs === cachedMtimeMs) {
      lastStatAt = Date.now();
      return cachedState;
    }
    const raw = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    cachedState = {
      version: 1,
      invites: raw?.invites && typeof raw.invites === 'object' ? raw.invites : {},
      sessions: raw?.sessions && typeof raw.sessions === 'object' ? raw.sessions : {},
      publicBeta: raw?.publicBeta && typeof raw.publicBeta === 'object' ? raw.publicBeta : defaultPublicBetaState(),
      starterFundHistory: Array.isArray(raw?.starterFundHistory) ? raw.starterFundHistory : [],
    };
    cachedMtimeMs = st.mtimeMs;
    lastStatAt = Date.now();
    return cachedState;
  } catch (e) {
    throw new Error(`读取内测数据失败 (${STATE_FILE}): ${e.message}`);
  }
}

export function loadState({ force = false } = {}) {
  if (!force && cachedState && Date.now() - lastStatAt < 1000) {
    return cachedState;
  }
  return readStateFromDisk();
}

let saveSeq = 0;
let lastCleanupAt = 0;

function cleanupTempFilesBestEffort() {
  const now = Date.now();
  if (now - lastCleanupAt < 60_000) return;
  lastCleanupAt = now;
  try {
    const entries = readdirSync(DATA_DIR);
    for (const name of entries) {
      if (!name.startsWith('beta-state.json.tmp.')) continue;
      const full = join(DATA_DIR, name);
      try {
        const st = statSync(full);
        if (name.endsWith('.del') || now - st.mtimeMs > 60_000) {
          unlinkSync(full);
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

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
            try {
              renameSync(tmp, `${tmp}.del`);
            } catch {
              // ignore
            }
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

function saveStateUnlocked(state) {
  mkdirSync(DATA_DIR, { recursive: true });
  if (existsSync(STATE_FILE)) {
    try {
      copyFileSync(STATE_FILE, STATE_BACKUP_FILE);
      chmodSync(STATE_BACKUP_FILE, 0o600);
    } catch {
      // 备份或 chmod 失败不阻塞主写入
    }
  }
  const tmp = `${STATE_FILE}.tmp.${process.pid}.${Date.now()}.${++saveSeq}`;
  // beta-state 含玩家托管私钥，必须以 0600 落盘（POSIX）
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  atomicReplaceSync(tmp, STATE_FILE);
  try {
    chmodSync(STATE_FILE, 0o600);
  } catch {
    // Windows 忽略 POSIX 权限
  }
  cachedState = state;
  try {
    cachedMtimeMs = statSync(STATE_FILE).mtimeMs;
  } catch {
    cachedMtimeMs = Date.now();
  }
  lastStatAt = Date.now();
  cleanupTempFilesBestEffort();
}

/** 直接写盘（自带跨进程锁）；读-改-写场景请用 withState */
export function saveState(state) {
  return withFileLockSync(STATE_FILE, () => saveStateUnlocked(state));
}

// 进程内串行 + 跨进程文件锁：单进程内仍按顺序执行，多进程间也不会互相覆盖。
// 注意：回调里的异步操作（如创建钱包）会一直持有文件锁，故超时放宽到 60 秒。
let stateChain = Promise.resolve();
export function withState(fn) {
  const run = stateChain.then(() =>
    withFileLock(
      STATE_FILE,
      async () => {
        const state = loadState({ force: true });
        let dirty = false;
        const markDirty = () => {
          dirty = true;
        };
        const result = await fn(state, markDirty);
        if (dirty) saveStateUnlocked(state);
        return result;
      },
      { timeoutMs: 60_000 }
    )
  );
  stateChain = run.catch(() => {});
  return run;
}

/** 校验小屋名称 */
export function sanitizeHouseName(raw) {
  const name = String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) return '';
  if ([...name].length > 16) return [...name].slice(0, 16).join('');
  return name;
}

/** 校验小屋暗号（4~12 位，推荐 4~6 位数字） */
export function validatePin(raw) {
  const pin = String(raw || '').trim();
  if (pin.length < 4 || pin.length > 12) {
    return { ok: false, error: '小屋暗号请设 4~12 位（推荐 4~6 位数字）' };
  }
  if (/\s/.test(pin)) {
    return { ok: false, error: '小屋暗号里不要包含空格哦' };
  }
  return { ok: true, pin };
}

/** 提取公开的邻居小屋名映射：lockArgs -> houseName */
export function extractProfiles(state) {
  const out = {};
  for (const inv of Object.values(state.invites || {})) {
    const p = inv?.player;
    if (p?.lockArgs && p?.houseName) {
      out[p.lockArgs.toLowerCase()] = p.houseName;
    }
  }
  return out;
}

/** 防暗号暴力猜解（按邀请码键做内存指数退避冷却） */
const pinFailures = new Map();
export function checkPinRateLimit(codeKey) {
  const rec = pinFailures.get(codeKey);
  if (!rec) return { ok: true };
  const now = Date.now();
  if (rec.until && now < rec.until) {
    const waitSec = Math.ceil((rec.until - now) / 1000);
    const waitText = waitSec >= 60 ? `${Math.ceil(waitSec / 60)} 分钟` : `${waitSec} 秒`;
    return { ok: false, error: `暗号输错次数有点多，请 ${waitText} 后再试` };
  }
  return { ok: true };
}

export function recordPinFailure(codeKey) {
  const now = Date.now();
  const prev = pinFailures.get(codeKey);
  const count = prev && now - prev.at < 30 * 60_000 ? prev.count + 1 : 1;
  let lockMs = 0;
  if (count >= 12) lockMs = 60 * 60_000;
  else if (count >= 10) lockMs = 30 * 60_000;
  else if (count >= 8) lockMs = 5 * 60_000;
  else if (count >= 5) lockMs = 60_000;
  pinFailures.set(codeKey, { count, at: now, until: lockMs ? now + lockMs : 0 });
}

export function clearPinFailure(codeKey) {
  pinFailures.delete(codeKey);
}

/** 按 IP 维度的接口限流（防枚举邀请码与全服密码喷洒） */
const ipRateBuckets = new Map();
export function checkIpRateLimit(bucket, ip, { maxHits = 30, windowMs = 60_000, cost = 1 } = {}) {
  const now = Date.now();
  const key = `${bucket}:${ip || 'unknown'}`;
  if (ipRateBuckets.size > 4000) {
    for (const [k, v] of ipRateBuckets.entries()) {
      if (now >= v.resetAt) ipRateBuckets.delete(k);
    }
  }
  let rec = ipRateBuckets.get(key);
  if (!rec || now >= rec.resetAt) {
    rec = { count: 0, resetAt: now + windowMs };
    ipRateBuckets.set(key, rec);
  }
  rec.count += Math.max(1, Number(cost) || 1);
  if (rec.count > maxHits) {
    const waitSec = Math.max(1, Math.ceil((rec.resetAt - now) / 1000));
    return { ok: false, waitSec, error: `操作太频繁啦，请 ${waitSec} 秒后再试` };
  }
  return { ok: true };
}
