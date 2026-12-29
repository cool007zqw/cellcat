#!/usr/bin/env node
// 极简静态服务器 + CKB RPC 代理 + 内测邀请码账号服务：node scripts/serve.mjs [port]
//
// 面向单台低配服务器同时跑 CKB devnet 与游戏服务端：
//   - /rpc            代理到本机 CKB devnet（127.0.0.1:8114）
//   - /listings       集市挂单广播板
//   - /api/config     公开链配置（剥离 devnet 预置账户私钥）
//   - /api/profiles   邻居小屋昵称表
//   - /api/auth/*     邀请码入住 / 暗号回家 / 会话恢复 / 退出
//   - /api/allowance  低余额免费领低保资金（服务端串行发钻）

import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit } from './lib/audit-log.mjs';
import { createSocialApi } from './lib/social-api.mjs';
import { createAuthApi } from './lib/auth-api.mjs';
import { createPowManager } from './lib/pow.mjs';
import { listingKey, reconcileChainListings } from './lib/listings-reconcile.mjs';
import { CONFIG_LEN, decodeConfig } from './lib/config-layout.mjs';
import {
  ADMIN_TOKEN_FILE,
  DATA_DIR,
  PUBLIC_BETA_WINDOW_MS,
  STARTER_FUND_HOURLY_LIMIT,
  checkIpRateLimit,
  checkPinRateLimit,
  clearPinFailure,
  createSessionRecord,
  ensurePublicBetaState,
  extractProfiles,
  formatInviteCode,
  getPublicBetaSummary,
  getStarterFundGuardStatus,
  hashPinAsync,
  isHouseNameTaken,
  isSessionExpired,
  loadState,
  newSessionToken,
  normalizeCodeKey,
  pruneSessions,
  publicHouseCode,
  randomInviteCode,
  recordPinFailure,
  recordStarterFundDispatch,
  revokeSessionsForCode,
  sanitizeHouseName,
  validatePin,
  verifyPinAsync,
  withState,
} from './lib/beta-store.mjs';
import {
  ALLOWANCE_CKB,
  ALLOWANCE_COOLDOWN_SEC,
  ALLOWANCE_THRESHOLD_CKB,
  CKB,
  DAILY_REWARD_CARE_TARGET,
  DAILY_REWARD_CKB,
  DAILY_REWARD_VISIT_TARGET,
  DIAMOND_CKB,
  FREE_ADOPT_LIMIT,
  PAID_ADOPT_TOTAL_DIAMONDS,
  STARTER_CKB,
  createPlayerWallet,
  fundPlayerAddress,
  getHouseCats,
  getPlayerBalance,
  getPublicConfig,
  getTreasuryBalance,
  readRawDevnetConfig,
} from './lib/treasury.mjs';
import { ccc } from '@ckb-ccc/shell';
import { CAT_CAPACITY, FLAG_COOLDOWN_PENDING, unhex } from '../web/catdata.js';
import { traitsOf } from '../web/gene.js';
import { FEE_DOMAIN_GENESIS, feeNonce, outPointEvent } from '../web/tx-builder.js';
import { decodeCat, isOfficialCatType, listEggs, listMarketListings, parseSaleLockArgs, rpc as ckbRpc } from '../web/chain.js';
import {
  applyDailyCheckIn,
  careLevelForXp,
  ensureCatCare,
  ensureDailyStats,
  ensurePlayer,
  flushSocialStateSync,
  loadSocialState,
  normLock,
  sanitizeNote,
  todayKey,
  uid,
  withSocialState,
} from './lib/social-store.mjs';

const ROOT = fileURLToPath(new URL('../web', import.meta.url));
const LISTINGS = process.env.CELLCAT_LISTINGS_FILE || fileURLToPath(new URL('../listings.json', import.meta.url));
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.argv[2] || process.env.PORT || 5178);
const CKB_RPC = process.env.CKB_RPC || 'http://127.0.0.1:8114';
const DISABLE_DEV_ACCOUNTS = process.env.DISABLE_DEV_ACCOUNTS === '1' || process.env.NODE_ENV === 'production';
const ALLOW_REMOTE_DEV = process.env.ALLOW_REMOTE_DEV === '1';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const TRUST_CLOUDFLARE = process.env.TRUST_CLOUDFLARE === '1';
const ALLOWANCE_MAX_COUNT = Math.max(1, Number(process.env.ALLOWANCE_MAX_COUNT || 5));
const DEV_KEY = process.env.DEV_KEY || '';
const HEALTH_MIN_TREASURY_CKB = BigInt(process.env.HEALTH_MIN_TREASURY_CKB || 10_000);
const SERVER_STARTED_AT = Date.now();
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const AUTH_IP_LIMIT_CHECK = Math.max(5, Number(process.env.AUTH_IP_LIMIT_CHECK || 300));
const AUTH_IP_LIMIT_LOGIN = Math.max(5, Number(process.env.AUTH_IP_LIMIT_LOGIN || 300));
const AUTH_IP_LIMIT_JOIN = Math.max(5, Number(process.env.AUTH_IP_LIMIT_JOIN || 300));
const RPC_IP_LIMIT_PER_MIN = Math.max(20, Number(process.env.RPC_IP_LIMIT_PER_MIN || 1500));
// 轻量只读方法：tip 走服务端缓存，get_transaction / get_header 是确认轮询与区块头查询，单次开销很小
const RPC_LIGHT_METHODS = new Set(['get_tip_block_number', 'get_tip_header', 'get_transaction', 'get_header', 'get_header_by_number']);
// JoyID 迁移:详见 docs/joyid-migration.md。默认硬截止 2027-01-31,之后旧邀请码/暗号登录停用。
const JOYID_ENABLED = process.env.JOYID_ENABLED === '1';
const JOYID_CUTOFF_DATE = process.env.JOYID_CUTOFF_DATE || '2027-01-31';

// 纵深防御：页面/脚本均同源加载，无 inline script/style，无 eval。
// 收紧 CSP 可让链上 nickname 注入的 payload 即使漏过前端转义也无法执行。
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://cota.nervina.dev",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': CSP,
};

const ALLOWED_RPC_READ_METHODS = new Set([
  'get_tip_block_number',
  'get_tip_header',
  'get_header',
  'get_header_by_number',
  'get_block',
  'get_block_by_number',
  'get_block_hash',
  'get_block_median_time',
  'get_current_epoch',
  'get_epoch_by_number',
  'get_transaction',
  'get_live_cell',
  'get_cells',
  'get_cells_capacity',
  'get_transactions',
  'get_indexer_tip',
  'get_fee_rate_statics',
  'get_fee_rate_statistics',
  'tx_pool_info',
  'estimate_cycles',
  'test_tx_pool_accept',
  'get_blockchain_info',
  'get_consensus',
]);
const HEAVY_RPC_METHODS = new Set([
  'get_cells',
  'get_transactions',
  'estimate_cycles',
  'test_tx_pool_accept',
]);
const MAX_RPC_BATCH = 20;
const MAX_RPC_HEAVY_BATCH = 5;

const ADMIN_TOKEN = process.env.ADMIN_TOKEN || randomBytes(24).toString('hex');
try {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(ADMIN_TOKEN_FILE, ADMIN_TOKEN + '\n', { encoding: 'utf8', mode: 0o600 });
} catch {
  // 忽略写入失败（仅影响 CLI 直连管理接口）
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
};

const readBody = (req, limit = MAX_BODY_BYTES) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > limit) {
        req.destroy();
        reject(new Error('请求体过大'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });

const sendJson = (res, code, body) => {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...SECURITY_HEADERS,
  });
  res.end(JSON.stringify(body));
};

const readJsonBody = async (req, limit = 64 * 1024) => {
  const raw = (await readBody(req, limit)).toString('utf8');
  return raw ? JSON.parse(raw) : {};
};

const bearerToken = (req) => {
  const auth = String(req.headers.authorization || '');
  const m = auth.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
  return m ? m[1] : '';
};

const isDirectLoopback = (req) => {
  if (
    req.headers['x-forwarded-for'] ||
    req.headers['x-real-ip'] ||
    req.headers['forwarded'] ||
    req.headers['cf-connecting-ip'] ||
    req.headers['x-forwarded-host']
  ) {
    return false;
  }
  const ip = req.socket?.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
};

const clientIp = (req) => {
  if (TRUST_PROXY) {
    // 仅在显式声明 TRUST_CLOUDFLARE=1 时才信任 CF-Connecting-IP，防止普通 Nginx/Caddy 反代未剥离该头导致伪造绕过限流（MED-2）。
    // 否则优先读取反代覆写的 X-Real-IP；若读 X-Forwarded-For，必须取最右侧（反代追加的真实对端）。
    const cf = TRUST_CLOUDFLARE ? String(req.headers['cf-connecting-ip'] || '').trim() : '';
    if (cf) return cf;
    const real = String(req.headers['x-real-ip'] || '').trim();
    if (real) return real;
    const xffParts = String(req.headers['x-forwarded-for'] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (xffParts.length) return xffParts[xffParts.length - 1];
  }
  return String(req.socket?.remoteAddress || 'unknown');
};

const isValidAdminReq = (req) => {
  if (!isDirectLoopback(req)) return false;
  const got = String(req.headers['x-admin-token'] || '');
  if (!got || !ADMIN_TOKEN) return false;
  const a = Buffer.from(got, 'utf8');
  const b = Buffer.from(ADMIN_TOKEN, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
};

// 生产环境彻底关闭 dev 调试账户：任何远程开关 / key 都不放行。
// 调试 key 改走 header（URL 查询参数会进入访问日志、Referer 与浏览器历史）。
const canAccessDevAccounts = (req) => {
  if (DISABLE_DEV_ACCOUNTS) return false;
  if (isDirectLoopback(req)) return true;
  if (ALLOW_REMOTE_DEV) {
    audit('dev_access', { via: 'allow_remote_dev', ip: clientIp(req) });
    return true;
  }
  const key = String(req.headers['x-dev-key'] || '');
  if (DEV_KEY && key) {
    const a = Buffer.from(key, 'utf8');
    const b = Buffer.from(DEV_KEY, 'utf8');
    if (a.length === b.length && timingSafeEqual(a, b)) {
      audit('dev_access', { via: 'dev_key', ip: clientIp(req) });
      return true;
    }
  }
  return false;
};

// get_tip_block_number 1.5 秒合并缓存（200 人心跳轮询只向 CKB 发 ~0.6 QPS）
const TIP_CACHE_TTL_MS = 1000;
let tipCache = { result: null, at: 0 };
let tipInFlight = null;

async function fetchTipCached() {
  const now = Date.now();
  if (tipCache.result !== null && now - tipCache.at < TIP_CACHE_TTL_MS) {
    return tipCache.result;
  }
  if (!tipInFlight) {
    tipInFlight = fetch(CKB_RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"jsonrpc":"2.0","id":1,"method":"get_tip_block_number","params":[]}',
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        if (data?.result !== undefined) {
          tipCache = { result: data.result, at: Date.now() };
          return data.result;
        }
        throw new Error(data?.error?.message || 'RPC 返回异常');
      })
      .finally(() => {
        tipInFlight = null;
      });
  }
  return tipInFlight;
}

// AUD-04 / V-04 防线：在途创世领养预占计数器 + 串行核验队列，彻底消除异步 await 导致的并发 TOCTOU 绕过
const adoptInFlightCounts = new Map();
let genesisInspectChain = Promise.resolve();
function reserveAdoptInFlight(lockArgsList, count) {
  for (const args of lockArgsList) {
    adoptInFlightCounts.set(args, (adoptInFlightCounts.get(args) || 0) + count);
  }
}
function releaseAdoptInFlight(lockArgsList, count) {
  for (const args of lockArgsList) {
    const next = (adoptInFlightCounts.get(args) || 0) - count;
    if (next <= 0) adoptInFlightCounts.delete(args);
    else adoptInFlightCounts.set(args, next);
  }
}

/**
 * 在 /rpc 代理层对 send_transaction 做创世领养（Gen0 创世猫蛋 Commit 与遗留直铸）费用强校验（AUD-02 / AUD-04 / V-04）：
 * - 识别创世猫蛋 Commit（egg-type 且双亲 DNA/outpoint/代数全 0）以及任何无蛋输入的新生 Gen0 cat-type 输出；
 * - 对含创世输出的交易走串行核验链，彻底杜绝并发 await TOCTOU；
 * - 强制要求全部输入 Cell 为已确认 live cell（防 mempool 链式未确认 inputs[1..] 藏匿出资锁）；
 * - 核对全部输出收款锁与全部输入出资锁的已用额度；索引器查询失败时 Fail-Closed；未注册临时锁不得享有免费额度（防女巫绕过）；
 * - 超过 FREE_ADOPT_LIMIT 或链上 genesisFee > 0 时强制核验向金库支付足额领养费。
 */
async function inspectSendTransaction(tx, req = null) {
  // HIGH-3 防线（Fail-Closed）：禁止缺少有效 inputs/outputs 数组的畸形交易跳过核验
  if (!tx || typeof tx !== 'object' || !Array.isArray(tx.outputs) || !Array.isArray(tx.inputs) || !tx.inputs.length) {
    return { ok: false, error: '无效的交易结构，缺少 inputs 或 outputs 数组' };
  }
  let cfg;
  try {
    cfg = readRawDevnetConfig();
  } catch {
    return { ok: false, error: '链配置暂不可用，无法核验创世领养交易，请稍后再试' };
  }
  const catCodeHash = String(cfg?.cat?.codeHash || '').toLowerCase();
  const eggCodeHash = String(cfg?.egg?.codeHash || '').toLowerCase();
  if (!catCodeHash && !eggCodeHash) {
    return { ok: false, error: '链配置缺少合约哈希，无法核验创世领养交易' };
  }

  const scriptKey = (s) =>
    s ? `${String(s.code_hash || '').toLowerCase()}:${String(s.hash_type || '').toLowerCase()}:${String(s.args || '').toLowerCase()}` : '';

  const isGenesisCatData = (hexData) => {
    const clean = String(hexData || '').replace(/^0x/i, '');
    if (clean.length < 134 * 2) return false;
    const genHex = clean.slice(33 * 2, 35 * 2);
    const parentsHex = clean.slice(53 * 2, 117 * 2);
    return genHex === '0000' && /^0+$/.test(parentsHex);
  };
  const isGenesisEggData = (hexData) => {
    const clean = String(hexData || '').replace(/^0x/i, '');
    if (clean.length !== 147 * 2 || clean.slice(0, 2) !== '01') return false;
    const dnasHex = clean.slice(1 * 2, 65 * 2);
    const parentsHex = clean.slice(73 * 2, 145 * 2);
    const genHex = clean.slice(145 * 2, 147 * 2);
    return genHex === '0000' && /^0+$/.test(dnasHex) && /^0+$/.test(parentsHex);
  };

  const gen0CatOutIdxs = [];
  const gen0EggOutIdxs = [];
  for (let i = 0; i < tx.outputs.length; i++) {
    const ch = String(tx.outputs[i]?.type?.code_hash || '').toLowerCase();
    if (catCodeHash && ch === catCodeHash && isGenesisCatData(tx.outputs_data?.[i])) {
      gen0CatOutIdxs.push(i);
    } else if (eggCodeHash && ch === eggCodeHash && isGenesisEggData(tx.outputs_data?.[i])) {
      gen0EggOutIdxs.push(i);
    }
  }
  if (!gen0CatOutIdxs.length && !gen0EggOutIdxs.length) {
    return { ok: true };
  }

  // 与合约 cat_common::MAX_CELLS = 64 对齐：拒绝 > 64 个输入的创世交易（MED-1）
  if (tx.inputs.length > 64) {
    return { ok: false, error: '创世领养交易输入数不得超过 64' };
  }

  const runSerialized = async () => {
    const liveInputs = await Promise.all(
      tx.inputs.map((inp) =>
        ckbRpc(CKB_RPC, 'get_live_cell', [inp.previous_output, false]).catch(() => null),
      ),
    );
    const inputCatTypeKeys = new Set();
    const inputEggTypeKeys = new Set();
    const inputEggOutPoints = new Set();
    for (let idx = 0; idx < Math.min(liveInputs.length, 64); idx++) {
      const li = liveInputs[idx];
      if (!li || li.status !== 'live') continue;
      const t = li.cell?.output?.type;
      const tHash = String(t?.code_hash || '').toLowerCase();
      if (catCodeHash && tHash === catCodeHash) inputCatTypeKeys.add(scriptKey(t));
      if (eggCodeHash && tHash === eggCodeHash) {
        inputEggTypeKeys.add(scriptKey(t));
        if (String(t?.hash_type || '') === 'data1') {
          const po = tx.inputs[idx]?.previous_output;
          if (po?.tx_hash && po.index != null) {
            inputEggOutPoints.add(outPointEvent({ txHash: po.tx_hash, index: BigInt(po.index) }).toLowerCase());
          }
        }
      }
    }

    // F-04 + 0-conf 兼容：只有 args[0..36] 匹配本次交易某输入 outpoint（且非由蛋孵化），才是新创世直出猫；
    // 0-conf 繁育/改名/喂食/买卖中的旧 Gen0 猫，其 args[0..36] 为历史出生 outpoint，不在此列。
    const allInputOutPoints = new Set(
      tx.inputs
        .map((inp) => inp?.previous_output)
        .filter((po) => po?.tx_hash && po.index != null)
        .map((po) => outPointEvent({ txHash: po.tx_hash, index: BigInt(po.index) }).toLowerCase()),
    );
    const isFreshGenesisEvent = (outType) => {
      const argsHex = String(outType?.args || '').toLowerCase();
      if (argsHex.length < 2 + 36 * 2) return false;
      return allInputOutPoints.has(argsHex.slice(0, 2 + 36 * 2));
    };
    const isHatchedFromConsumedEgg = (outType) => {
      const argsHex = String(outType?.args || '').toLowerCase();
      if (argsHex.length < 2 + 36 * 2) return false;
      return inputEggOutPoints.has(argsHex.slice(0, 2 + 36 * 2));
    };
    const newGen0EggOutIdxs = gen0EggOutIdxs.filter((idx) => !inputEggTypeKeys.has(scriptKey(tx.outputs[idx]?.type)));
    const newGen0CatOutIdxs = gen0CatOutIdxs.filter(
      (idx) =>
        !inputCatTypeKeys.has(scriptKey(tx.outputs[idx]?.type)) &&
        !isHatchedFromConsumedEgg(tx.outputs[idx]?.type) &&
        isFreshGenesisEvent(tx.outputs[idx]?.type),
    );
    const genesisOutIdxs = [...newGen0EggOutIdxs, ...newGen0CatOutIdxs];
    if (!genesisOutIdxs.length) {
      return { ok: true };
    }

    // 0-conf 极速模式：允许消费尚未进块的未确认 UTXO（仅对能查到 live 的输入检查 lock）
    const st = loadSocialState({ force: true });
    const knownHouseLocks = new Set(
      listAllKnownHouses(req ? canAccessDevAccounts(req) : !DISABLE_DEV_ACCOUNTS).map((h) => h.lockArgs),
    );
    const locksToCheck = [];
    const seenLockArgs = new Set();
    const pushLock = (lock) => {
      const a = normLock(lock?.args);
      if (!a || !lock || seenLockArgs.has(a)) return;
      seenLockArgs.add(a);
      locksToCheck.push({
        args: a,
        lock: { codeHash: lock.code_hash, hashType: lock.hash_type, args: lock.args },
      });
    };
    for (const idx of genesisOutIdxs) pushLock(tx.outputs[idx]?.lock);
    for (const li of liveInputs) {
      pushLock(li.cell?.output?.lock);
    }

    let usedCount = 0;
    for (const item of locksToCheck) {
      // V-04 防线：未注册的一次性外部地址不得白嫖 FREE_ADOPT_LIMIT（防女巫转钱刷免费 Gen0）
      if (!knownHouseLocks.has(item.args)) {
        usedCount = Math.max(usedCount, FREE_ADOPT_LIMIT);
        continue;
      }
      const rec = Number(st.players?.[item.args]?.adoptCount || 0);
      const inFlight = adoptInFlightCounts.get(item.args) || 0;
      let gen0OnChain = 0;
      try {
        const [cats, eggs] = await Promise.all([
          getHouseCats(CKB_RPC, item.lock),
          eggCodeHash
            ? listEggs(CKB_RPC, item.lock, eggCodeHash, { cfgHash: cfg.config?.scriptHash })
            : Promise.resolve([]),
        ]);
        const gen0Cats = cats.filter((c) => Number(c.generation || 0) === 0).length;
        const gen0Eggs = eggs.filter((e) => Boolean(e.isGenesis)).length;
        gen0OnChain = gen0Cats + gen0Eggs;
      } catch {
        // V-04 Fail-Closed：索引器异常时不得降级为 0 放行免费创世
        return { ok: false, error: '链节点查询异常，无法核验创世领养额度，请稍后再试' };
      }
      usedCount = Math.max(usedCount, rec + inFlight, gen0OnChain + inFlight);
    }

    const onChainGenesisFee = BigInt(cfg?.config?.params?.genesisFee || 0);
    const totalReq = BigInt(PAID_ADOPT_TOTAL_DIAMONDS) * DIAMOND_CKB * CKB;
    const offChainUnitFee = totalReq > CAT_CAPACITY ? totalReq - CAT_CAPACITY : 0n;
    // 领养费按「本次」交易收取，与前端 adoptFeeOf() 一致：
    // - 链上 genesisFee > 0 时每只都收 genesisFee；
    // - 否则只有超出 FREE_ADOPT_LIMIT 的只数按每只收 offChainUnitFee。
    // 旧实现把历史已付费只数累计进本次（paidMintCount = usedCount + 本次 - 限额），
    // 导致第 4 只起服务端要 120 钻、前端只付 60 钻，领养必然失败。
    const onChainRequiredFee = onChainGenesisFee * BigInt(genesisOutIdxs.length);
    const offChainRequiredFee = usedCount >= FREE_ADOPT_LIMIT
      ? offChainUnitFee * BigInt(genesisOutIdxs.length)
      : 0n;
    const requiredFee = onChainRequiredFee > offChainRequiredFee ? onChainRequiredFee : offChainRequiredFee;

    if (requiredFee > 0n) {
      const tLock = cfg?.config?.params?.treasuryLock;
      if (tLock) {
        const firstPo = tx.inputs[0].previous_output;
        const expectedNonce = feeNonce(
          ccc,
          outPointEvent({ txHash: firstPo.tx_hash, index: BigInt(firstPo.index || 0) }),
          FEE_DOMAIN_GENESIS,
        ).toLowerCase();
        let paid = 0n;
        for (let oi = 0; oi < tx.outputs.length; oi++) {
          const o = tx.outputs[oi];
          if (o?.type) continue;
          if (
            String(o?.lock?.code_hash || '').toLowerCase() === String(tLock.codeHash || '').toLowerCase() &&
            String(o?.lock?.hash_type || '').toLowerCase() === String(tLock.hashType || '').toLowerCase() &&
            String(o?.lock?.args || '').toLowerCase() === String(tLock.args || '').toLowerCase() &&
            String(tx.outputs_data?.[oi] || '0x').toLowerCase() === expectedNonce
          ) {
            paid += BigInt(o.capacity || 0);
          }
        }
        if (paid < requiredFee) {
          const feeD = Number(requiredFee / (DIAMOND_CKB * CKB));
          return {
            ok: false,
            error: `超出免费领养限额（每号限 ${FREE_ADOPT_LIMIT} 只）或链上要求缴纳领养费，需向金库支付 ${feeD} 钻石领养费`,
          };
        }
      }
    }

    const trackArgs = [...seenLockArgs];
    reserveAdoptInFlight(trackArgs, genesisOutIdxs.length);
    return {
      ok: true,
      adoptTrackArgs: trackArgs,
      adoptMintCount: genesisOutIdxs.length,
    };
  };

  const task = genesisInspectChain.then(runSerialized, runSerialized);
  genesisInspectChain = task.then(() => {}, () => {});
  return task;
}

async function recordAdoptServerSide(lockArgsList, txHash, mintCount = 1) {
  const hash = String(txHash || '').trim().toLowerCase();
  const inc = Math.max(1, Number(mintCount) || 1);
  if (!hash || !lockArgsList?.length) return;
  await withSocialState((st, markDirty) => {
    for (const args of lockArgsList) {
      const p = ensurePlayer(st, args);
      if (p.adoptedTxs.includes(hash)) continue;
      p.adoptCount = (p.adoptCount || 0) + inc;
      p.adoptedTxs.unshift(hash);
      if (p.adoptedTxs.length > 100) p.adoptedTxs.length = 100;
      markDirty();
    }
  });
}

async function proxyRpc(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { jsonrpc: '2.0', error: { code: -32600, message: '仅支持 POST' } });
  }
  // AUD-09 防线：对 /rpc 代理实施 IP 限流，防止匿名高开销 batch 放大 DoS。
  // P3：等待确认的轮询（get_transaction）与走缓存的 get_tip_block_number 单独计入宽松的轻量桶，
  // 避免玩家一次正常买卖的确认轮询就把整份配额耗光、让后续交易构造报 429。
  // 解析前先过一层粗粒度总闸（普通桶上限的 4 倍），解析后再按方法分别计入普通桶 / 轻量桶。
  const rpcGate = checkIpRateLimit('rpc_proxy_gate', clientIp(req), { maxHits: RPC_IP_LIMIT_PER_MIN * 4, windowMs: 60_000 });
  if (!rpcGate.ok) {
    return sendJson(res, 429, { jsonrpc: '2.0', id: null, error: { code: -32005, message: rpcGate.error } });
  }
  let adoptTrackArgs = null;
  let adoptMintCount = 1;
  try {
    const body = await readBody(req);
    let parsed = null;
    if (body.length > 0 && body.length <= MAX_BODY_BYTES) {
      try {
        parsed = JSON.parse(body.toString('utf8'));
      } catch {
        parsed = null;
      }
    }

    if (!parsed || typeof parsed !== 'object') {
      return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: '无效的 JSON-RPC 请求' } });
    }

    {
      const isLight = !Array.isArray(parsed) && RPC_LIGHT_METHODS.has(parsed.method);
      const lim = isLight
        ? checkIpRateLimit('rpc_proxy_light', clientIp(req), { maxHits: RPC_IP_LIMIT_PER_MIN * 3, windowMs: 60_000 })
        : checkIpRateLimit('rpc_proxy', clientIp(req), { maxHits: RPC_IP_LIMIT_PER_MIN, windowMs: 60_000 });
      if (!lim.ok) {
        return sendJson(res, 429, { jsonrpc: '2.0', id: parsed?.id ?? null, error: { code: -32005, message: lim.error } });
      }
    }

    const MAX_INDEXER_PAGE_LIMIT = 256n;
    const validateReadParams = (method, params) => {
      if (params !== undefined && !Array.isArray(params)) {
        return 'RPC 参数必须为标准数组格式';
      }
      if ((method === 'get_cells' || method === 'get_transactions') && Array.isArray(params) && params[2] != null) {
        try {
          const lim = BigInt(params[2]);
          if (lim <= 0n || lim > MAX_INDEXER_PAGE_LIMIT) {
            return `单页查询条数需在 1-${MAX_INDEXER_PAGE_LIMIT} 之间`;
          }
        } catch {
          return '分页参数格式非法';
        }
      }
      return null;
    };

    // 批量请求仅允许白名单只读方法，禁止在 batch 中夹带 send_transaction，并按高开销子请求计权限流
    if (Array.isArray(parsed)) {
      if (parsed.length === 0 || parsed.length > MAX_RPC_BATCH) {
        return sendJson(res, 400, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: `批量 RPC 数量需在 1-${MAX_RPC_BATCH} 之间` },
        });
      }
      let heavyCount = 0;
      for (const item of parsed) {
        const m = item && typeof item === 'object' ? item.method : null;
        if (typeof m !== 'string' || !ALLOWED_RPC_READ_METHODS.has(m)) {
          return sendJson(res, 403, {
            jsonrpc: '2.0',
            id: item?.id ?? null,
            error: { code: -32601, message: `RPC 方法未开放或不允许批量调用: ${String(m || '')}` },
          });
        }
        const paramErr = validateReadParams(m, item.params);
        if (paramErr) {
          return sendJson(res, 400, {
            jsonrpc: '2.0',
            id: item?.id ?? null,
            error: { code: -32602, message: paramErr },
          });
        }
        if (HEAVY_RPC_METHODS.has(m)) heavyCount += 1;
      }
      if (heavyCount > MAX_RPC_HEAVY_BATCH) {
        return sendJson(res, 429, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32005, message: `单次批量高开销 RPC 不得超过 ${MAX_RPC_HEAVY_BATCH} 条` },
        });
      }
      const extraCost = Math.max(0, parsed.length - 1 + heavyCount * 2);
      if (extraCost > 0) {
        const batchLim = checkIpRateLimit('rpc_proxy', clientIp(req), {
          maxHits: RPC_IP_LIMIT_PER_MIN,
          windowMs: 60_000,
          cost: extraCost,
        });
        if (!batchLim.ok) {
          return sendJson(res, 429, { jsonrpc: '2.0', id: null, error: { code: -32005, message: batchLim.error } });
        }
      }
    } else {
      const method = parsed.method;
      if (typeof method !== 'string' || (method !== 'send_transaction' && !ALLOWED_RPC_READ_METHODS.has(method))) {
        return sendJson(res, 403, {
          jsonrpc: '2.0',
          id: parsed.id ?? null,
          error: { code: -32601, message: `RPC 方法未开放: ${String(method || '')}` },
        });
      }
      if (method !== 'send_transaction') {
        const paramErr = validateReadParams(method, parsed.params);
        if (paramErr) {
          return sendJson(res, 400, {
            jsonrpc: '2.0',
            id: parsed.id ?? null,
            error: { code: -32602, message: paramErr },
          });
        }
      }
    }

    if (!Array.isArray(parsed) && parsed.method === 'get_tip_block_number') {
      const result = await fetchTipCached();
      return sendJson(res, 200, { jsonrpc: '2.0', id: parsed.id ?? 1, result });
    }

    let sendTxInputs = null;
    if (!Array.isArray(parsed) && parsed.method === 'send_transaction') {
      // HIGH-3 防线：严禁 JSON-RPC 命名参数（Params::Map）绕过 params[0] 交易核验与挂单剔除
      if (!Array.isArray(parsed.params) || parsed.params.length < 1 || parsed.params.length > 2) {
        return sendJson(res, 200, {
          jsonrpc: '2.0',
          id: parsed.id ?? 1,
          error: { code: -32602, message: 'send_transaction 仅支持标准数组参数 [tx, outputs_validator?]' },
        });
      }
      const txParam = parsed.params[0];
      const check = await inspectSendTransaction(txParam, req);
      if (!check.ok) {
        return sendJson(res, 200, {
          jsonrpc: '2.0',
          id: parsed.id ?? 1,
          error: { code: -32000, message: check.error },
        });
      }
      adoptTrackArgs = check.adoptTrackArgs || null;
      adoptMintCount = check.adoptMintCount || 1;
      if (Array.isArray(txParam?.inputs) && txParam.inputs.length) {
        sendTxInputs = txParam.inputs;
      }
    }

    // F-04 防线：转发经 JSON.parse 校验后重新序列化的规范 JSON，彻底消除 JS/Rust 重复键解析差异
    const r = await fetch(CKB_RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed),
    });
    const buf = Buffer.from(await r.arrayBuffer());

    if ((adoptTrackArgs?.length || sendTxInputs?.length) && r.ok) {
      try {
        const resp = JSON.parse(buf.toString('utf8'));
        if (resp?.result && typeof resp.result === 'string' && !resp.error) {
          if (adoptTrackArgs?.length) {
            await recordAdoptServerSide(adoptTrackArgs, resp.result, adoptMintCount);
          }
          if (sendTxInputs?.length) {
            await evictConsumedListings(sendTxInputs);
          }
        }
      } catch {
        // 记账/剔除异常不影响 RPC 返回
      }
    }

    res.writeHead(r.status, {
      'content-type': 'application/json',
      'content-length': buf.length,
      'cache-control': 'no-store',
      ...SECURITY_HEADERS,
    });
    res.end(buf);
  } catch (e) {
    sendJson(res, 502, { jsonrpc: '2.0', error: { code: -1, message: `devnet 不可达: ${e.message}` } });
  } finally {
    if (adoptTrackArgs?.length) {
      releaseAdoptInFlight(adoptTrackArgs, adoptMintCount);
    }
  }
}

/* --------------------------- 挂单板（带链上自动活检清理） ---------------------------
 * 真实成交在链上原子完成；服务端每次 GET /listings 时按 3s 节流并发核验链上存活状态，
 * 自动剔除已成交/撤单/广播失败的幽灵挂单，并阻止未授权删除仍在售的链上挂单。
 */
let listingsCache = null;
let listingsOpChain = Promise.resolve();
let listingsWriteChain = Promise.resolve();
let lastListingsPruneAt = 0;
let listingsPruneInFlight = null;
const LISTING_PRUNE_TTL_MS = 3_000;
// 与落盘上限一致：前端 loadBoard 会逐条验活，不能把扫链得到的上千条全丢给它
const LISTINGS_MAX = 200;
// devnet 实测广播到确认约 37~45s；宽限期必须覆盖在途时间，否则在途挂单会被对账误删、
// 也会被 bot 误报为幽灵单。默认 60s，可由 LISTING_GRACE_MS 覆盖。
const LISTING_PENDING_GRACE_MS = Number(process.env.LISTING_GRACE_MS || 60_000);
// A-04 防线：记录刚经 /rpc 入池消费而被瞬时剔除的挂单，防止确认前 GET /listings 扫链将其短暂复活
const recentlyEvictedListings = new Map();
const LISTING_EVICT_TTL_MS = Math.max(60_000, LISTING_PENDING_GRACE_MS);

function pruneRecentlyEvicted(now = Date.now()) {
  for (const [k, at] of recentlyEvictedListings.entries()) {
    if (now - at >= LISTING_EVICT_TTL_MS) recentlyEvictedListings.delete(k);
  }
}

/** A-04 防线：串行化挂单板的读-改-写临界区，避免并发上架/买单剔除/对账互相覆盖 */
function withListingsState(fn) {
  const run = async () => {
    const items = [...(await readListings())];
    return await fn(items);
  };
  const next = listingsOpChain.then(run, run);
  listingsOpChain = next.then(() => {}, () => {});
  return next;
}

async function readListings() {
  if (listingsCache !== null) return listingsCache;
  try {
    const parsed = JSON.parse(await readFile(LISTINGS, 'utf8'));
    listingsCache = Array.isArray(parsed) ? parsed : [];
  } catch {
    listingsCache = [];
  }
  return listingsCache;
}

/** 买单/撤单交易进入节点 mempool 的瞬间，0ms 同步从挂单板剔除被消费的 sale-lock outPoint，杜绝抢单空窗 */
async function evictConsumedListings(txInputs) {
  if (!Array.isArray(txInputs) || !txInputs.length) return;
  const consumed = new Set();
  for (const inp of txInputs) {
    const po = inp?.previous_output;
    if (!po?.tx_hash || po.index == null) continue;
    consumed.add(`${String(po.tx_hash).toLowerCase()}:${Number(BigInt(po.index))}`);
  }
  if (!consumed.size) return;
  const now = Date.now();
  await withListingsState(async (items) => {
    pruneRecentlyEvicted(now);
    for (const k of consumed) recentlyEvictedListings.set(k, now);
    if (!items.length) return;
    const next = items.filter((x) => {
      const k = `${String(x?.outPoint?.txHash || '').toLowerCase()}:${Number(x?.outPoint?.index ?? 0)}`;
      return !consumed.has(k);
    });
    if (next.length !== items.length) {
      await persistListings(next);
    }
  });
}

let listingsSaveSeq = 0;
async function persistListings(items) {
  const trimmed = items.slice(0, LISTINGS_MAX);
  listingsCache = trimmed;
  const payload = JSON.stringify(trimmed, null, 2);
  listingsWriteChain = listingsWriteChain
    .then(async () => {
      const tmp = `${LISTINGS}.tmp.${process.pid}.${Date.now()}.${++listingsSaveSeq}`;
      await writeFile(tmp, payload);
      for (let i = 0; i < 6; i++) {
        try {
          await rename(tmp, LISTINGS);
          return;
        } catch (e) {
          if (!/EPERM|EBUSY|EACCES/.test(String(e?.code || '')) || i === 5) {
            await writeFile(LISTINGS, payload);
            await unlink(tmp).catch(() => {});
            return;
          }
          await new Promise((r) => setTimeout(r, 20 * (i + 1)));
        }
      }
    })
    .catch((e) => console.error('[listings] 落盘失败:', e?.message || e));
  await listingsWriteChain;
  return trimmed;
}

async function isListingLiveOnChain(item) {
  if (!item?.outPoint?.txHash || item.outPoint.index == null) return false;
  let cfg;
  try {
    cfg = readRawDevnetConfig();
  } catch {
    return true;
  }
  const idxHex = '0x' + BigInt(item.outPoint.index).toString(16);
  const res = await ckbRpc(CKB_RPC, 'get_live_cell', [
    { tx_hash: item.outPoint.txHash, index: idxHex },
    false,
  ]).catch(() => null);
  if (!res) return true; // RPC 抖动时保守不误删
  if (res.status !== 'live') return false;
  const catHash = String(cfg?.cat?.codeHash || '').toLowerCase();
  const saleHash = String(cfg?.sale?.codeHash || '').toLowerCase();
  const cfgHash = cfg?.config?.scriptHash || null;
  const outLock = res.cell?.output?.lock;
  if (
    saleHash &&
    (String(outLock?.code_hash || '').toLowerCase() !== saleHash || String(outLock?.hash_type || '') !== 'data1')
  ) {
    return false;
  }
  if (catHash && !isOfficialCatType(res.cell?.output?.type, catHash, cfgHash)) return false;
  return true;
}

/** 根据已注册玩家表构建 ownerLockHash -> sellerLock 反查表，用于无状态链上重建挂单 */
function buildOwnerLockIndex() {
  const map = new Map();
  try {
    const st = loadState();
    for (const rec of Object.values(st?.invites || {})) {
      // beta-state 里钱包锁在 player.lock，而不是 wallet.lock
      const lock = rec?.player?.lock;
      if (!lock?.codeHash || !lock?.args) continue;
      const hash = ccc.Script.from(lock).hash().toLowerCase();
      map.set(hash, {
        lock: { codeHash: lock.codeHash, hashType: lock.hashType || 'type', args: lock.args },
        houseName: rec.houseName || '',
      });
    }
  } catch {
    // 忽略状态读取异常
  }
  return map;
}

/**
 * 无状态链上挂单同步 + 活检清理：
 * 1. 通过 CKB Indexer 扫描全链 sale-lock 猫 Cell，作为价格与存活状态的权威来源；
 * 2. 自动清理已成交/撤回的幽灵挂单，并用链上 sale-lock args 校准价格；
 * 3. 若本地 listings.json 缺失或有跨节点挂单，自动从链上重建条目。
 */
async function pruneDeadListings(force = false) {
  const now = Date.now();
  if (!force && now - lastListingsPruneAt < LISTING_PRUNE_TTL_MS) {
    return await readListings();
  }
  if (listingsPruneInFlight) return await listingsPruneInFlight;

  listingsPruneInFlight = (async () => {
    const existing = [...(await readListings())];
    const keyOf = listingKey;

    let cfg = null;
    try {
      cfg = readRawDevnetConfig();
    } catch {
      cfg = null;
    }

    let chainListings = null;
    if (cfg?.sale?.codeHash && cfg?.cat?.codeHash) {
      try {
        chainListings = await listMarketListings(CKB_RPC, cfg.sale.codeHash, cfg.cat.codeHash, { cfgHash: cfg.config?.scriptHash });
      } catch {
        chainListings = null;
      }
    }

    let fallbackAliveKeys = null;
    if (chainListings === null) {
      // Indexer 扫链失败时退回逐条 get_live_cell 活检（耗时 RPC 放在互斥锁外）
      const checks = await Promise.all(
        existing.map(async (it) => ({ k: keyOf(it), alive: await isListingLiveOnChain(it) })),
      );
      fallbackAliveKeys = new Map(checks.map((c) => [c.k, c.alive]));
    }

    return await withListingsState(async (current) => {
      const nowAtCommit = Date.now();
      pruneRecentlyEvicted(nowAtCommit);
      let nextList;
      if (chainListings !== null) {
        const ownerIndex = buildOwnerLockIndex();
        const filteredChain = chainListings.filter((it) => !recentlyEvictedListings.has(keyOf(it)));
        nextList = reconcileChainListings({
          existing: current,
          chainListings: filteredChain,
          ownerIndex,
          now: nowAtCommit,
          graceMs: LISTING_PENDING_GRACE_MS,
          hashLock: (lock) => ccc.Script.from(lock).hash().toLowerCase(),
        });
      } else {
        nextList = current.filter((it) => {
          const k = keyOf(it);
          if (recentlyEvictedListings.has(k)) return false;
          if (fallbackAliveKeys.has(k) && fallbackAliveKeys.get(k)) return true;
          const age = nowAtCommit - Number(it._addedAt || 0);
          return Boolean(it._addedAt) && age < LISTING_PENDING_GRACE_MS;
        });
      }

      lastListingsPruneAt = nowAtCommit;
      if (JSON.stringify(nextList) !== JSON.stringify(current)) {
        return await persistListings(nextList);
      }
      return nextList.slice(0, LISTINGS_MAX);
    });
  })().finally(() => {
    listingsPruneInFlight = null;
  });

  return await listingsPruneInFlight;
}

async function listingsApi(req, res) {
  try {
    await listingsApiInner(req, res);
  } catch (e) {
    sendJson(res, 400, { ok: false, error: e.message });
  }
}

async function listingsApiInner(req, res) {
  if (req.method === 'GET') {
    const live = await pruneDeadListings(false);
    return sendJson(res, 200, live);
  }

  const listIpLimit = checkIpRateLimit('listings_write', clientIp(req), { maxHits: 30, windowMs: 60_000 });
  if (!listIpLimit.ok) {
    return sendJson(res, 429, { ok: false, error: listIpLimit.error });
  }

  const body = (await readJsonBody(req)) || {};
  // V-09：统一使用大小写无关的 listingKey，防止同一挂单变大小写重复刷屏
  const key = listingKey;

  if (body.op === 'add' && body.item) {
    const it = body.item;
    if (!it?.outPoint?.txHash || it.outPoint.index == null || !it.price || !it.sellerLock?.args) {
      return sendJson(res, 400, { ok: false, error: '挂单字段不完整' });
    }
    if (!/^0x[0-9a-fA-F]{64}$/.test(String(it.outPoint.txHash))) {
      return sendJson(res, 400, { ok: false, error: '挂单 txHash 格式非法' });
    }
    const outIndex = Number(it.outPoint.index);
    if (!Number.isInteger(outIndex) || outIndex < 0 || outIndex > 1024) {
      return sendJson(res, 400, { ok: false, error: '挂单输出下标非法' });
    }
    const actor = resolveActor(req, new URL(req.url, 'http://localhost'), body);
    const sellerArgs = normLock(it.sellerLock?.args);
    if (!actor || actor.lockArgs !== sellerArgs) {
      return sendJson(res, 403, { ok: false, error: '请先进入你的小屋后再上架小猫' });
    }
    // 防刷假挂单顶出真实挂单：校验该挂单至少已存在于链上或节点 mempool，且 lock/price/卖家一致
    let sellerLockNorm;
    try {
      const s = ccc.Script.from(it.sellerLock);
      sellerLockNorm = { codeHash: s.codeHash, hashType: s.hashType, args: s.args };
    } catch {
      return sendJson(res, 400, { ok: false, error: '卖家 lock 格式非法' });
    }
    const expectedHash = ccc.Script.from(sellerLockNorm).hash().toLowerCase();
    let priceBig;
    try {
      priceBig = BigInt(it.price);
      if (priceBig <= 0n) throw new Error('bad price');
    } catch {
      return sendJson(res, 400, { ok: false, error: '挂单价格非法' });
    }
    let chainCap = null;
    let chainTypeArgs = null;
    let chainRaw = null;
    let chainDecoded = null;
    let chainBlockNumber = 0;
    let cfg = null;
    try {
      cfg = readRawDevnetConfig();
    } catch {
      cfg = null;
    }
    if (!cfg) {
      return sendJson(res, 503, { ok: false, error: '链配置暂不可用，无法核验挂单有效性，请稍后再试' });
    }
    {
      const idxHex = '0x' + BigInt(outIndex).toString(16);
      let cellOutput = null;
      let outputDataHex = null;
      const live = await ckbRpc(CKB_RPC, 'get_live_cell', [
        { tx_hash: it.outPoint.txHash, index: idxHex },
        true,
      ]).catch(() => null);
      if (!live) {
        // AUD-05 防线（Fail-Closed）：链节点不可达时拒绝凭空写入未核验挂单
        return sendJson(res, 503, { ok: false, error: '链节点暂时不可达，无法核验挂单有效性，请稍后再试' });
      }
      if (live.status === 'live') {
        cellOutput = live.cell?.output || null;
        outputDataHex = live.cell?.data?.content || null;
        // MEDIUM-1 防线：从链上权威交易/区块头获取真实块高，绝不采信客户端提交的 it.blockNumber
        const txInfo = await ckbRpc(CKB_RPC, 'get_transaction', [it.outPoint.txHash]).catch(() => null);
        const blockHash = txInfo?.tx_status?.block_hash;
        if (blockHash) {
          const hdr = await ckbRpc(CKB_RPC, 'get_header', [blockHash]).catch(() => null);
          if (hdr?.number != null) chainBlockNumber = Number(BigInt(hdr.number));
        }
      } else {
        // AUD-05 防线：get_live_cell 已表明非 live，仅允许刚广播在途（pending/proposed）的交易，严禁回放历史已消费的 committed 交易
        const txInfo = await ckbRpc(CKB_RPC, 'get_transaction', [it.outPoint.txHash]).catch(() => null);
        const status = txInfo?.tx_status?.status;
        if (!txInfo?.transaction || (status !== 'pending' && status !== 'proposed')) {
          return sendJson(res, 400, { ok: false, error: '该挂单在链上已失效或不存在于内存池，已拒绝写入挂单板' });
        }
        cellOutput = txInfo.transaction.outputs?.[outIndex] || null;
        outputDataHex = txInfo.transaction.outputs_data?.[outIndex] || null;
      }
      // AUD-05 防线（Fail-Closed）：outIndex 越界或缺少输出数据时必须直接拒绝，不得跳过后续校验
      if (!cellOutput || !outputDataHex) {
        return sendJson(res, 400, { ok: false, error: '挂单输出下标越界或缺少链上 Cell 数据，已拒绝写入挂单板' });
      }
      const lock = cellOutput.lock;
      if (
        cfg?.sale?.codeHash &&
        (String(lock?.code_hash || '').toLowerCase() !== String(cfg.sale.codeHash).toLowerCase() ||
          String(lock?.hash_type || '') !== 'data1')
      ) {
        return sendJson(res, 400, { ok: false, error: '链上 Cell 不是规范 sale-lock 挂单' });
      }
      const parsed = parseSaleLockArgs(lock?.args);
      if (!parsed || parsed.ownerLockHash !== expectedHash || parsed.price !== priceBig) {
        return sendJson(res, 400, { ok: false, error: '挂单卖家或价格与链上 sale-lock 不一致' });
      }
      // CRIT-2 防线：必须核验 type 是本协议官方 cat-type（含 cfgHash），且 outputData 是合法 134 字节猫数据
      if (cfg?.cat?.codeHash && !isOfficialCatType(cellOutput.type, cfg.cat.codeHash, cfg.config?.scriptHash)) {
        return sendJson(res, 400, { ok: false, error: '链上 Cell 不是本协议官方认证的小猫（cfgHash 或脚本不匹配）' });
      }
      const decoded = decodeCat(outputDataHex);
      if (!decoded) {
        return sendJson(res, 400, { ok: false, error: '链上挂单 Cell 数据不是合法的 134 字节小猫数据' });
      }
      // LOW-2 防线：在途（blockNumber=0）挂单不允许仍携带 FLAG_COOLDOWN_PENDING，防止确认前展示“伪零冷却”诱导买家
      if (chainBlockNumber <= 0 && (Number(decoded.flags || 0) & FLAG_COOLDOWN_PENDING) !== 0) {
        return sendJson(res, 400, { ok: false, error: '在途挂单尚未锚定冷却状态，请通过官方界面重新上架' });
      }
      chainCap = BigInt(cellOutput.capacity || 0).toString();
      chainTypeArgs = String(cellOutput.type?.args || '');
      chainRaw = Array.from(unhex(outputDataHex));
      chainDecoded = decoded;
    }
    // A-04 防线：在互斥锁内基于最新列表校验上限并增量写入，避免并发上架/买单剔除互相覆盖
    const normTxHash = String(it.outPoint.txHash).toLowerCase();
    const normKey = `${normTxHash}:${outIndex}`;
    const addRes = await withListingsState(async (items) => {
      const ownCount = items.filter((x) => normLock(x?.sellerLock?.args) === sellerArgs && key(x) !== normKey).length;
      if (ownCount >= 30) {
        return { error: '当前上架数量已达上限（最多 30 只）', status: 429 };
      }
      const existingItem = items.find((x) => key(x) === normKey);
      // 字段白名单过滤；凡链上/内存池已查到真实输出，一律以链上字段覆盖客户端输入；已存在条目不刷新 _addedAt（防无限续期）
      const stamped = {
        txHash: normTxHash,
        outPoint: { txHash: normTxHash, index: outIndex },
        price: priceBig.toString(),
        capacity: chainCap ?? String(it.capacity || ''),
        typeArgs: chainTypeArgs ?? String(it.typeArgs || ''),
        raw: chainRaw ?? (Array.isArray(it.raw) ? it.raw.slice(0, 134).map((b) => Number(b) & 0xff) : []),
        dna: chainDecoded ? Array.from(chainDecoded.dna) : (Array.isArray(it.dna) ? it.dna.slice(0, 32).map((b) => Number(b) & 0xff) : []),
        generation: chainDecoded ? chainDecoded.generation : Number(it.generation || 0),
        breedCount: chainDecoded ? chainDecoded.breedCount : Number(it.breedCount || 0),
        cooldownEnd: chainDecoded ? String(chainDecoded.cooldownEnd ?? 0n) : String(it.cooldownEnd || 0),
        flags: chainDecoded ? Number(chainDecoded.flags ?? 0) : Number(it.flags || 0),
        nickname: chainDecoded ? sanitizeNote(chainDecoded.nickname, 16) : sanitizeNote(it.nickname, 16),
        sellerLock: sellerLockNorm,
        ownerLockHash: expectedHash,
        sellerName: sanitizeNote(it.sellerName || actor.houseName, 20),
        sellerNote: sanitizeNote(it.sellerNote, 48),
        blockNumber: chainBlockNumber,
        _addedAt: existingItem?._addedAt || Date.now(),
      };
      recentlyEvictedListings.delete(normKey);
      const next = [stamped, ...items.filter((x) => key(x) !== key(stamped))];
      const trimmed = await persistListings(next);
      return { ok: true, count: trimmed.length };
    });
    if (!addRes.ok) {
      return sendJson(res, addRes.status || 429, { ok: false, error: addRes.error });
    }
    return sendJson(res, 200, { ok: true, count: addRes.count });
  } else if (body.op === 'remove' && body.key) {
    const removeKey = String(body.key).toLowerCase();
    const target = (await readListings()).find((x) => key(x) === removeKey);
    if (target) {
      let protectedListing = await isListingLiveOnChain(target);
      // MED-3 防线：刚广播在途（mempool 或宽限期内）的挂单同样不允许未鉴权第三方删除
      if (!protectedListing) {
        const inGrace = Boolean(target._addedAt) && Date.now() - Number(target._addedAt) < LISTING_PENDING_GRACE_MS;
        let inMempool = false;
        if (target?.outPoint?.txHash) {
          const txInfo = await ckbRpc(CKB_RPC, 'get_transaction', [target.outPoint.txHash]).catch(() => null);
          const st = txInfo?.tx_status?.status;
          if (st === 'pending' || st === 'proposed') inMempool = true;
        }
        protectedListing = inGrace || inMempool;
      }
      if (protectedListing) {
        const actor = resolveActor(req, new URL(req.url, 'http://localhost'), body);
        const sellerArgs = normLock(target.sellerLock?.args);
        if (!actor || actor.lockArgs !== sellerArgs) {
          return sendJson(res, 403, { ok: false, error: '该挂单仍在链上生效或在途确认中，只有卖家本人可撤回' });
        }
      }
    }
    const rmRes = await withListingsState(async (items) => {
      const next = items.filter((x) => key(x) !== removeKey);
      if (next.length !== items.length) {
        const trimmed = await persistListings(next);
        return { count: trimmed.length };
      }
      return { count: items.length };
    });
    return sendJson(res, 200, { ok: true, count: rmRes.count });
  }

  const cur = await readListings();
  sendJson(res, 200, { ok: true, count: cur.length });
}

/* --------------------------- 内测邀请码与小屋账号 API --------------------------- */

function nextMidnightMs(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return next.getTime();
}

function nextAllowanceAtOf(p) {
  if (!p) return 0;
  const today = todayKey();
  if (p.lastAllowanceDate === today) return nextMidnightMs();
  if (!p.lastAllowanceDate && p.lastAllowanceAt) {
    if (todayKey(new Date(p.lastAllowanceAt)) === today) return nextMidnightMs();
  }
  return 0;
}

const allowanceInFlight = new Set();
const dailyRewardInFlight = new Set();
const starterFundInFlight = new Map();

function dailyRewardPayloadOf(player) {
  const ds = ensureDailyStats(player);
  const claimedToday = player.lastDailyRewardDate === todayKey();
  const eligible =
    !claimedToday &&
    ds.careCount >= DAILY_REWARD_CARE_TARGET &&
    ds.visitCount >= DAILY_REWARD_VISIT_TARGET;
  return {
    careCount: ds.careCount,
    visitCount: ds.visitCount,
    careTarget: DAILY_REWARD_CARE_TARGET,
    visitTarget: DAILY_REWARD_VISIT_TARGET,
    rewardDiamonds: Number(DAILY_REWARD_CKB / DIAMOND_CKB),
    claimedToday,
    eligible,
    totalClaims: player.dailyRewardCount || 0,
  };
}

function playerPayload(inv) {
  const p = inv.player;
  return {
    code: inv.code,
    authType: inv.authType || 'legacy',
    houseCode: publicHouseCode(p.lockArgs, p.address),
    houseName: p.houseName,
    address: p.address,
    lockArgs: p.lockArgs,
    ...(p.privateKey ? { privateKey: p.privateKey } : {}),
    joinedAt: p.joinedAt || Date.now(),
    allowanceNextAt: nextAllowanceAtOf(p),
  };
}

/** 列出全部已知小屋（内测账号 + 本地调试模式下预置的 20 个体验小屋） */
function listAllKnownHouses(includeDev = false) {
  const out = [];
  const seen = new Set();
  const state = loadState();
  for (const inv of Object.values(state.invites || {})) {
    const p = inv?.player;
    if (!p?.lockArgs || !p?.lock) continue;
    const k = normLock(p.lockArgs);
    if (seen.has(k)) continue;
    seen.add(k);
    const houseCode = publicHouseCode(p.lockArgs, p.address);
    out.push({
      code: houseCode,
      houseCode,
      houseName: p.houseName || '暖暖小屋',
      address: p.address || '',
      lockArgs: k,
      lock: p.lock,
      joinedAt: p.joinedAt || Date.now(),
      isDev: false,
    });
  }
  if (includeDev) {
    try {
      const raw = readRawDevnetConfig();
      (raw.accounts || []).forEach((a, i) => {
        const k = normLock(a?.lock?.args);
        if (!k || seen.has(k)) return;
        seen.add(k);
        const houseCode = publicHouseCode(k, a.address);
        out.push({
          code: houseCode,
          houseCode,
          houseName: `${i + 1} 号暖暖小屋`,
          address: a.address,
          lockArgs: k,
          lock: a.lock,
          joinedAt: Date.now() - 86400_000 * 3,
          isDev: true,
        });
      });
    } catch { /* 忽略 */ }
  }
  return out;
}

/* ------------------------------ 邻居小屋猫咪数后台统计 ------------------------------ */
// 串门卡片一次性展示每间小屋的猫数量：服务端定时扫链并缓存，前端不再逐间请求。
const HOUSE_CAT_SCAN_MS = Math.max(15_000, Number(process.env.HOUSE_CAT_SCAN_MS || 60_000));
const houseCatCounts = new Map();
let houseCatScanAt = 0;
let houseCatScanning = false;

async function refreshHouseCatCounts() {
  if (houseCatScanning || Date.now() - houseCatScanAt < HOUSE_CAT_SCAN_MS) return;
  houseCatScanning = true;
  houseCatScanAt = Date.now();
  try {
    const houses = listAllKnownHouses(true);
    let cursor = 0;
    const worker = async () => {
      while (cursor < houses.length) {
        const h = houses[cursor++];
        try {
          const cats = await getHouseCats(CKB_RPC, h.lock);
          houseCatCounts.set(normLock(h.lockArgs), cats.length);
        } catch { /* 单间失败保留上一次统计 */ }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, Math.max(1, houses.length)) }, worker));
  } finally {
    houseCatScanning = false;
  }
}

// 启动后先跑一轮；首次未完成时 neighbors 返回 catCount:null，前端显示「统计中」。
setTimeout(() => { void refreshHouseCatCounts(); }, 1_500).unref?.();
setInterval(() => { void refreshHouseCatCounts(); }, HOUSE_CAT_SCAN_MS).unref?.();

/** 解析当前请求对应的玩家身份（支持内测 session 与本机 dev 调试模式） */
function resolveActor(req, url, body = null) {
  const state = loadState();
  const s = sessionOf(state, req);
  if (s) {
    const p = s.inv.player;
    const houseCode = publicHouseCode(p.lockArgs, p.address);
    return {
      code: houseCode,
      houseCode,
      houseName: p.houseName,
      address: p.address,
      lockArgs: normLock(p.lockArgs),
      lock: p.lock,
      joinedAt: p.joinedAt || Date.now(),
      isDev: false,
    };
  }
  const wantLock = normLock(
    req.headers['x-dev-lock'] || url.searchParams.get('lockArgs') || body?.lockArgs || '',
  );
  if (wantLock && canAccessDevAccounts(req, url)) {
    const hit = listAllKnownHouses(true).find((h) => h.lockArgs === wantLock);
    if (hit) return hit;
  }
  return null;
}

/** 迁移窗口状态:前端据此显示横幅,服务端据此在硬截止后停用旧登录 */
function migrationStatus() {
  const cutoffMs = Date.parse(`${JOYID_CUTOFF_DATE}T23:59:59Z`);
  const legacyLoginAllowed = !Number.isFinite(cutoffMs) || Date.now() <= cutoffMs;
  return {
    enabled: JOYID_ENABLED,
    cutoffDate: JOYID_CUTOFF_DATE,
    legacyLoginAllowed,
    daysLeft: Number.isFinite(cutoffMs) ? Math.max(0, Math.ceil((cutoffMs - Date.now()) / 86_400_000)) : null,
  };
}

/** 发玩家私钥给浏览器时留痕（只记 lockArgs，不记私钥本身） */
function auditKeyIssued(inv, reason) {
  if (!inv?.player?.privateKey) return;
  audit('private_key_issued', {
    reason,
    lockArgs: normLock(inv?.player?.lockArgs),
  });
}

function findHouseByQuery(query, includeDev = false) {
  const raw = String(query || '').trim();
  if (!raw) return null;
  const low = raw.toLowerCase();
  const normDoor = raw.replace(/^#/, '').trim().toUpperCase();
  const houses = listAllKnownHouses(includeDev);
  return (
    houses.find((h) => h.lockArgs === low) ||
    houses.find((h) => h.address.toLowerCase() === low) ||
    houses.find((h) => h.houseCode.replace(/^#/, '').toUpperCase() === normDoor) ||
    houses.find((h) => h.houseName.toLowerCase() === low) ||
    houses.find((h) => h.houseName.toLowerCase().includes(low)) ||
    null
  );
}

function sessionOf(state, req) {
  const token = bearerToken(req);
  if (!token) return null;
  const sess = state.sessions[token];
  if (!sess || isSessionExpired(sess)) return null;
  const inv = state.invites[sess.codeKey];
  if (!inv || inv.status !== 'active' || !inv.player) return null;
  const now = Date.now();
  sess.lastUsedAt = now;
  return { token, codeKey: sess.codeKey, inv };
}

/** 幂等补发迎新钻石（带并发锁、落盘预占标记与国库每小时发币熔断，防止崩溃双发或被刷空金库） */
async function ensureStarterFunded(codeKey) {
  const existing = starterFundInFlight.get(codeKey);
  if (existing) return existing;

  const task = (async () => {
    const dispatchAt = Date.now();
    const pre = await withState((state, markDirty) => {
      const inv = state.invites[codeKey];
      if (!inv?.player) return { error: '小屋档案不存在' };
      if (inv.player.fundedAt) return { already: true, txHash: inv.player.fundTxHash };
      if (inv.player.starterFundPendingAt && dispatchAt - Number(inv.player.starterFundPendingAt) < 10 * 60_000) {
        return { error: '迎新钻石正在发放确认中，请稍候刷新重试' };
      }
      // 第三层防线：国库每小时发币速率熔断
      const guard = getStarterFundGuardStatus(state, { now: dispatchAt });
      if (guard.limited) {
        return {
          rateLimited: true,
          retryAfterSec: guard.retryAfterSec,
          error: `当前迎新钻石发放达到每小时保护上限（${guard.hourlyLimit} 笔/小时），约 ${Math.max(1, Math.ceil(guard.retryAfterSec / 60))} 分钟后自动恢复补发`,
        };
      }
      inv.player.starterFundPendingAt = dispatchAt;
      recordStarterFundDispatch(state, dispatchAt);
      markDirty();
      return { lock: inv.player.lock, dispatchAt };
    });
    if (pre.rateLimited) {
      const err = new Error(pre.error);
      err.code = 'TREASURY_RATE_LIMITED';
      err.retryAfterSec = pre.retryAfterSec;
      throw err;
    }
    if (pre.error) throw new Error(pre.error);
    if (pre.already) return { already: true, txHash: pre.txHash };

    let txHash;
    try {
      ({ txHash } = await fundPlayerAddress(CKB_RPC, pre.lock, STARTER_CKB, {
        splits: 4,
        waitConfirm: true,
      }));
    } catch (fundErr) {
      await withState((state, markDirty) => {
        const inv = state.invites[codeKey];
        if (inv?.player?.starterFundPendingAt) {
          delete inv.player.starterFundPendingAt;
          markDirty();
        }
        // 链上发币失败时回滚本次熔断计数，避免节点抖动浪费配额
        if (Array.isArray(state.starterFundHistory)) {
          const idx = state.starterFundHistory.lastIndexOf(pre.dispatchAt);
          if (idx >= 0) {
            state.starterFundHistory.splice(idx, 1);
            markDirty();
          }
        }
      });
      throw fundErr;
    }

    await withState((state, markDirty) => {
      const inv = state.invites[codeKey];
      if (inv?.player) {
        inv.player.fundedAt = Date.now();
        inv.player.fundTxHash = txHash;
        delete inv.player.starterFundPendingAt;
        markDirty();
      }
    });
    return { already: false, txHash };
  })().finally(() => {
    starterFundInFlight.delete(codeKey);
  });

  starterFundInFlight.set(codeKey, task);
  return task;
}

let healthTreasuryCache = { at: 0, balanceCkb: null, error: null };
const HEALTH_TREASURY_TTL_MS = 30_000;
let configParityStatus = { checked: false, ok: true, warning: '' };

/** F-01 防线：启动时校验本地配置与链上 ConfigCell 256B v2 布局及 codeHash 一致性 */
async function verifyOnChainConfigParity() {
  try {
    const cfg = readRawDevnetConfig();
    const cell = cfg?.config?.cell;
    if (!cell?.txHash || cell.index == null) return;
    const idxHex = '0x' + BigInt(cell.index).toString(16);
    const live = await ckbRpc(CKB_RPC, 'get_live_cell', [
      { tx_hash: cell.txHash, index: idxHex },
      true,
    ]).catch(() => null);
    if (!live || live.status !== 'live') {
      configParityStatus = { checked: false, ok: true, warning: '' };
      return;
    }
    const rawHex = String(live.cell?.data?.content || '0x');
    const bytes = unhex(rawHex);
    if (bytes.length !== CONFIG_LEN) {
      const warning = `链上 ConfigCell 长度为 ${bytes.length}B（期望 ${CONFIG_LEN}B v2），请重新运行 deploy 升级合约与 ConfigCell`;
      configParityStatus = { checked: true, ok: false, warning };
      console.warn(`⚠️  [config-parity] ${warning}`);
      return;
    }
    const decoded = decodeConfig(bytes);
    const catMatch = decoded.catCodeHash.toLowerCase() === String(cfg.cat?.codeHash || '').toLowerCase();
    const eggMatch = decoded.eggCodeHash.toLowerCase() === String(cfg.egg?.codeHash || '').toLowerCase();
    if (!catMatch || !eggMatch) {
      const warning = '本地配置的 cat/egg codeHash 与链上 ConfigCell 不一致，交易将被链上拒绝';
      configParityStatus = { checked: true, ok: false, warning };
      console.warn(`⚠️  [config-parity] ${warning}`);
      return;
    }
    if (decoded.genesisFee === 0n && DISABLE_DEV_ACCOUNTS) {
      const warning = '链上 ConfigCell.genesisFee=0，公网直连 RPC 可零费铸造 Gen0，请配置非零 GENESIS_FEE_CKB 并重新部署 ConfigCell';
      configParityStatus = { checked: true, ok: false, warning };
      console.warn(`⚠️  [config-parity] ${warning}`);
      return;
    }
    configParityStatus = { checked: true, ok: true, warning: '' };
  } catch {
    // 节点尚未就绪或离线测试环境不阻断启动
  }
}

// 社交 API 模块化:serve.mjs 只负责注入依赖与路由委托。
const socialApi = createSocialApi({
  readJsonBody,
  resolveActor,
  sendJson,
  withSocialState,
  loadSocialState,
  normLock,
  sanitizeNote,
  uid,
  todayKey,
  ensurePlayer,
  applyDailyCheckIn,
  ensureCatCare,
  ensureDailyStats,
  careLevelForXp,
  dailyRewardPayloadOf,
  dailyRewardInFlight,
  canAccessDevAccounts,
  listAllKnownHouses,
  findHouseByQuery,
  getHouseCats,
  getHouseCatCounts: () => houseCatCounts,
  refreshHouseCatCounts,
  fundPlayerAddress,
  checkIpRateLimit,
  clientIp,
  ckbRpc,
  readRawDevnetConfig,
  CKB_RPC,
  DAILY_REWARD_CKB,
  DIAMOND_CKB,
});

// 轻量 PoW 挑战管理器（用于公测主页自助注册防刷）
const powManager = createPowManager();

// 鉴权 API 模块化:serve.mjs 只负责注入依赖与路由委托。
const authApi = createAuthApi({
  readJsonBody,
  sendJson,
  loadState,
  withState,
  checkIpRateLimit,
  checkPinRateLimit,
  recordPinFailure,
  clearPinFailure,
  clientIp,
  normalizeCodeKey,
  randomInviteCode,
  sanitizeHouseName,
  validatePin,
  isHouseNameTaken,
  hashPinAsync,
  verifyPinAsync,
  newSessionToken,
  createSessionRecord,
  pruneSessions,
  revokeSessionsForCode,
  ensurePublicBetaState,
  getPublicBetaSummary,
  getStarterFundGuardStatus,
  PUBLIC_BETA_WINDOW_MS,
  powManager,
  sessionOf,
  bearerToken,
  playerPayload,
  auditKeyIssued,
  migrationStatus,
  ensureStarterFunded,
  createPlayerWallet,
  ccc,
  normLock,
  CKB_RPC,
  STARTER_CKB,
  DIAMOND_CKB,
  AUTH_IP_LIMIT_CHECK,
  AUTH_IP_LIMIT_JOIN,
  AUTH_IP_LIMIT_LOGIN,
});

const DASHBOARD_CACHE_TTL_MS = Math.max(2_000, Number(process.env.DASHBOARD_CACHE_TTL_MS || 5_000));
const DIAMOND_SHANNON = Number(DIAMOND_CKB * CKB);
const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const toDiamondsNum = (shannon) => round2(Number(BigInt(shannon || 0n)) / DIAMOND_SHANNON);

let dashboardCache = { at: 0, data: null };
let dashboardInFlight = null;

async function buildAdminDashboardSnapshot(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && dashboardCache.data && now - dashboardCache.at < DASHBOARD_CACHE_TTL_MS) {
    return dashboardCache.data;
  }
  if (dashboardInFlight) return dashboardInFlight;

  dashboardInFlight = (async () => {
    const t0 = Date.now();
    let tipBlock = null;
    let chainError = null;
    try {
      tipBlock = Number(BigInt(await fetchTipCached()));
    } catch (e) {
      chainError = e?.message || '链节点不可达';
    }

    if (forceRefresh || now - healthTreasuryCache.at >= HEALTH_TREASURY_TTL_MS) {
      try {
        const shannon = await getTreasuryBalance(CKB_RPC);
        healthTreasuryCache = { at: Date.now(), balanceCkb: Number(shannon / CKB), error: null };
      } catch (e) {
        healthTreasuryCache = { at: Date.now(), balanceCkb: null, error: e?.message || '金库查询失败' };
      }
    }

    const state = loadState();
    const social = loadSocialState();
    const invEntries = Object.entries(state.invites || {});
    let activeInvites = 0;
    let unusedInvites = 0;
    let revokedInvites = 0;
    const activePlayers = [];

    for (const [codeKey, inv] of invEntries) {
      if (!inv) continue;
      if (inv.status === 'active') {
        activeInvites++;
        if (inv.player?.lock) activePlayers.push({ codeKey, inv });
      } else if (inv.status === 'unused') {
        unusedInvites++;
      } else if (inv.status === 'revoked') {
        revokedInvites++;
      }
    }

    // 统计每个账号的最新会话活跃时间
    const lastSeenByCode = new Map();
    let activeSessions = 0;
    for (const sess of Object.values(state.sessions || {})) {
      if (!sess || !sess.codeKey || isSessionExpired(sess, now)) continue;
      activeSessions++;
      const t = Number(sess.lastUsedAt || sess.createdAt || 0);
      if (t > (lastSeenByCode.get(sess.codeKey) || 0)) {
        lastSeenByCode.set(sess.codeKey, t);
      }
    }

    let cfg = null;
    try {
      cfg = readRawDevnetConfig();
    } catch {
      cfg = null;
    }
    const eggCodeHash = cfg?.egg?.codeHash || '';
    const cfgHash = cfg?.config?.scriptHash || null;

    // 并发拉取所有已入住玩家的链上余额、猫与蛋（限流 6 并发）
    const playerRows = new Array(activePlayers.length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < activePlayers.length) {
        const idx = cursor++;
        const { codeKey, inv } = activePlayers[idx];
        const p = inv.player;
        const lockKey = normLock(p.lockArgs || p.lock?.args);
        const sp = social.players?.[lockKey] || {};
        const lastSeenAt = lastSeenByCode.get(codeKey) || Number(p.lastLoginAt || p.fundedAt || p.joinedAt || 0);
        const online = lastSeenAt > 0 && now - lastSeenAt <= 15 * 60_000;

        let walletShannon = 0n;
        let cats = [];
        let eggs = [];
        let chainOk = true;
        try {
          const [balRes, catsRes, eggsRes] = await Promise.all([
            getPlayerBalance(CKB_RPC, p.lock),
            getHouseCats(CKB_RPC, p.lock),
            eggCodeHash ? listEggs(CKB_RPC, p.lock, eggCodeHash, { cfgHash }) : Promise.resolve([]),
          ]);
          walletShannon = balRes || 0n;
          cats = Array.isArray(catsRes) ? catsRes : [];
          eggs = Array.isArray(eggsRes) ? eggsRes : [];
        } catch {
          chainOk = false;
        }

        const walletD = toDiamondsNum(walletShannon);
        const catsCapD = cats.reduce((s, c) => s + toDiamondsNum(c.capacity), 0);
        const eggsCapD = eggs.reduce((s, e) => s + toDiamondsNum(e.capacity), 0);
        const lockedD = round2(catsCapD + eggsCapD);
        const totalD = round2(walletD + lockedD);

        let maxRarity = 0;
        let rareCount = 0;
        let gen0Count = 0;
        let maxGen = 0;
        let raritySum = 0;
        const evaluatedCats = [];

        for (const c of cats) {
          const gen = Number(c.generation || 0);
          if (gen === 0) gen0Count++;
          if (gen > maxGen) maxGen = gen;
          let rarity = 0;
          let catRareCount = 0;
          try {
            const dna = c.dna instanceof Uint8Array ? c.dna : unhex(c.dna);
            const tr = traitsOf(dna);
            rarity = Number(tr.rarity || 0);
            catRareCount = Number(tr.rareCount || 0);
          } catch { /* ignore */ }
          raritySum += rarity;
          if (rarity > maxRarity) maxRarity = rarity;
          if (catRareCount >= 2) rareCount++;
          evaluatedCats.push({
            nickname: c.nickname || '',
            generation: gen,
            rarity,
            rareCount: catRareCount,
            breedCount: Number(c.breedCount || 0),
          });
        }
        evaluatedCats.sort((a, b) => b.rarity - a.rarity);

        const daily = sp.dailyStats && sp.dailyStats.date === todayKey() ? sp.dailyStats : { careCount: 0, visitCount: 0 };
        playerRows[idx] = {
          code: inv.code,
          note: inv.note || '',
          houseName: p.houseName || '暖暖小屋',
          houseCode: publicHouseCode(p.lockArgs, p.address),
          joinedAt: Number(p.joinedAt || inv.createdAt || 0),
          lastSeenAt,
          online,
          chainOk,
          walletD,
          lockedD,
          totalD,
          cats: cats.length,
          eggs: eggs.length,
          raritySum,
          maxRarity,
          rareCount,
          gen0Count,
          maxGen,
          genList: cats.map((c) => Number(c.generation || 0)),
          allowanceCount: Number(p.allowanceCount || 0),
          adoptCount: Number(sp.adoptCount || 0),
          fish: typeof sp.fish === 'number' ? sp.fish : 0,
          careToday: Number(daily.careCount || 0),
          visitToday: Number(daily.visitCount || 0),
          pawCount: Number(sp.pawCount || 0),
          dailyRewardCount: Number(sp.dailyRewardCount || 0),
          guestbookCount: Array.isArray(sp.guestbook) ? sp.guestbook.length : 0,
          albumCount: sp.album && typeof sp.album === 'object' ? Object.keys(sp.album).length : 0,
          windowTheme: sp.activeWindowTheme || 'default',
          topCats: evaluatedCats.slice(0, 5),
        };
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, Math.max(1, activePlayers.length)) }, worker));

    // 汇总生态大盘
    const genDist = {};
    let totalCats = 0;
    let totalEggs = 0;
    let totalWalletD = 0;
    let totalLockedD = 0;
    let totalRaritySum = 0;
    let maxRarity = 0;
    let rareCatCount = 0;
    let totalAllowanceCount = 0;
    let totalDailyRewardCount = 0;
    let totalAdoptCount = 0;
    let totalFish = 0;
    let totalPaws = 0;
    let onlineCount = 0;
    let activePlayers24h = 0;

    for (const row of playerRows) {
      if (!row) continue;
      totalCats += row.cats;
      totalEggs += row.eggs;
      totalWalletD += row.walletD;
      totalLockedD += row.lockedD;
      totalRaritySum += row.raritySum;
      if (row.maxRarity > maxRarity) maxRarity = row.maxRarity;
      rareCatCount += row.rareCount;
      totalAllowanceCount += row.allowanceCount;
      totalDailyRewardCount += row.dailyRewardCount;
      totalAdoptCount += row.adoptCount;
      totalFish += row.fish;
      totalPaws += row.pawCount;
      if (row.online) onlineCount++;
      if (row.lastSeenAt > 0 && now - row.lastSeenAt <= 24 * 3600_000) activePlayers24h++;
      for (const g of row.genList) {
        const gKey = `Gen${g}`;
        genDist[gKey] = (genDist[gKey] || 0) + 1;
      }
      delete row.raritySum;
      delete row.genList;
    }

    // 集市挂单快照
    const rawListings = await readListings().catch(() => []);
    const listings = Array.isArray(rawListings) ? rawListings : [];
    let floorPriceD = null;
    let totalListedD = 0;
    const parsedListings = [];
    for (const l of listings) {
      const priceD = toDiamondsNum(BigInt(l?.price || 0));
      if (priceD > 0) {
        totalListedD += priceD;
        if (floorPriceD === null || priceD < floorPriceD) floorPriceD = priceD;
      }
      let rarity = 0;
      try {
        if (l?.dna) rarity = Number(traitsOf(unhex(l.dna)).rarity || 0);
      } catch { /* ignore */ }
      parsedListings.push({
        houseName: l?.houseName || l?.sellerHouseName || '-',
        nickname: l?.nickname || '',
        generation: Number(l?.generation || 0),
        rarity,
        priceD,
      });
    }
    parsedListings.sort((a, b) => a.priceD - b.priceD);

    const treasuryBalanceCkb = healthTreasuryCache.balanceCkb;
    const treasuryLow = treasuryBalanceCkb !== null && BigInt(Math.floor(treasuryBalanceCkb)) < HEALTH_MIN_TREASURY_CKB;
    const treasuryOk = treasuryBalanceCkb !== null && !healthTreasuryCache.error && !treasuryLow;

    const snapshot = {
      ok: true,
      generatedAt: Date.now(),
      buildMs: Date.now() - t0,
      server: {
        now: Date.now(),
        uptimeSec: Math.floor((now - SERVER_STARTED_AT) / 1000),
        production: DISABLE_DEV_ACCOUNTS,
        tipBlock,
        chainReachable: tipBlock !== null && !chainError,
        ...(chainError ? { chainError } : {}),
        treasury: {
          ok: treasuryOk,
          balanceCkb: treasuryBalanceCkb,
          balanceDiamonds: treasuryBalanceCkb !== null ? Math.floor(treasuryBalanceCkb / Number(DIAMOND_CKB)) : null,
          minCkb: Number(HEALTH_MIN_TREASURY_CKB),
          low: treasuryLow,
        },
      },
      beta: {
        invites: {
          total: invEntries.length,
          active: activeInvites,
          unused: unusedInvites,
          revoked: revokedInvites,
        },
        publicBeta: getPublicBetaSummary(state),
        powDifficulty: powManager.difficulty,
        starterFundGuard: getStarterFundGuardStatus(state),
        activeSessions,
        onlinePlayers15m: onlineCount,
        activePlayers24h,
      },
      economy: {
        totalPlayers: playerRows.length,
        onlineCount,
        totalCats,
        totalEggs,
        genDist,
        avgRarity: totalCats > 0 ? round2(totalRaritySum / totalCats) : 0,
        maxRarity,
        rareCatCount,
        totalWalletD: round2(totalWalletD),
        totalLockedD: round2(totalLockedD),
        totalAssetsD: round2(totalWalletD + totalLockedD),
        totalAllowanceCount,
        totalDailyRewardCount,
        totalAdoptCount,
        totalFish,
        totalPaws,
      },
      market: {
        listingsCount: listings.length,
        floorPriceD,
        totalListedD: round2(totalListedD),
        topListings: parsedListings.slice(0, 8),
      },
      players: playerRows,
    };

    dashboardCache = { at: Date.now(), data: snapshot };
    return snapshot;
  })();

  try {
    return await dashboardInFlight;
  } finally {
    dashboardInFlight = null;
  }
}

async function handleApi(req, res, url) {
  const path = url.pathname;

  if (path === '/api/health' && req.method === 'GET') {
    let tipBlock = null;
    let chainError = null;
    try {
      const tipHex = await fetchTipCached();
      tipBlock = Number(BigInt(tipHex));
    } catch (e) {
      chainError = e?.message || '链节点不可达';
    }

    const now = Date.now();
    if (now - healthTreasuryCache.at >= HEALTH_TREASURY_TTL_MS) {
      try {
        const shannon = await getTreasuryBalance(CKB_RPC);
        healthTreasuryCache = { at: now, balanceCkb: Number(shannon / CKB), error: null };
      } catch (e) {
        healthTreasuryCache = { at: now, balanceCkb: null, error: e?.message || '金库查询失败' };
      }
    }

    const st = loadState();
    const invs = Object.values(st.invites || {});
    const active = invs.filter((x) => x.status === 'active').length;
    const unused = invs.filter((x) => x.status === 'unused').length;

    const chainOk = tipBlock !== null && !chainError;
    const treasuryBalanceCkb = healthTreasuryCache.balanceCkb;
    const treasuryLow = treasuryBalanceCkb !== null && BigInt(Math.floor(treasuryBalanceCkb)) < HEALTH_MIN_TREASURY_CKB;
    const treasuryOk = treasuryBalanceCkb !== null && !healthTreasuryCache.error && !treasuryLow;
    const ok = chainOk && treasuryOk;

    return sendJson(res, ok ? 200 : 503, {
      ok,
      status: ok ? 'ok' : 'degraded',
      uptimeSec: Math.floor((now - SERVER_STARTED_AT) / 1000),
      env: {
        production: DISABLE_DEV_ACCOUNTS,
        trustProxy: TRUST_PROXY,
      },
      chain: {
        reachable: chainOk,
        tipBlock,
        ...(chainError ? { error: chainError } : {}),
      },
      treasury: {
        ok: treasuryOk,
        balanceCkb: treasuryBalanceCkb,
        balanceDiamonds: treasuryBalanceCkb !== null ? Math.floor(treasuryBalanceCkb / Number(DIAMOND_CKB)) : null,
        minCkb: Number(HEALTH_MIN_TREASURY_CKB),
        low: treasuryLow,
        ...(healthTreasuryCache.error ? { error: healthTreasuryCache.error } : {}),
      },
      beta: {
        active,
        unused,
        publicBeta: getPublicBetaSummary(st),
        starterFundGuard: getStarterFundGuardStatus(st),
      },
      configParity: configParityStatus,
      ts: now,
    });
  }

  if (path === '/api/config' && req.method === 'GET') {
    try {
      const st = loadState();
      return sendJson(res, 200, {
        ...getPublicConfig(),
        migration: migrationStatus(),
        publicBeta: {
          ...getPublicBetaSummary(st),
          powDifficulty: powManager.difficulty,
        },
      });
    } catch (e) {
      return sendJson(res, 503, { ok: false, error: `猫舍配置尚未就绪: ${e.message}` });
    }
  }

  if (path === '/api/profiles' && req.method === 'GET') {
    const state = loadState();
    return sendJson(res, 200, { ok: true, profiles: extractProfiles(state) });
  }

  /* --------------------------- 本机管理接口（供 scripts/invite.mjs 与 dashboard 并发安全调用） --------------------------- */
  if (path === '/api/admin/dashboard' && req.method === 'GET') {
    if (!isValidAdminReq(req)) {
      return sendJson(res, 403, { ok: false, error: '仅限本机管理员携带有效令牌访问' });
    }
    try {
      const force = url.searchParams.get('refresh') === '1';
      const snap = await buildAdminDashboardSnapshot(force);
      return sendJson(res, 200, snap);
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e?.message || '仪表盘数据聚合失败' });
    }
  }

  if (path.startsWith('/api/admin/invite/')) {
    if (!isValidAdminReq(req)) {
      return sendJson(res, 403, { ok: false, error: '仅限本机管理员携带有效令牌访问' });
    }

    if (path === '/api/admin/invite/list' && req.method === 'GET') {
      const state = loadState();
      const rows = Object.values(state.invites || {})
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
        .map((r) => ({
          code: r.code,
          note: r.note || '',
          status: r.status,
          createdAt: r.createdAt || 0,
          player: r.player
            ? {
                houseName: r.player.houseName,
                houseCode: publicHouseCode(r.player.lockArgs, r.player.address),
                fundedAt: r.player.fundedAt || 0,
                allowanceCount: r.player.allowanceCount || 0,
              }
            : null,
        }));
      return sendJson(res, 200, { ok: true, invites: rows });
    }

    if (path === '/api/admin/invite/gen' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const count = Math.max(1, Math.min(200, Number(body.count) || 1));
      const prefix = String(body.prefix || '');
      const note = String(body.note || '');
      const created = await withState((state, markDirty) => {
        const list = [];
        for (let i = 0; i < count; i++) {
          let code = '';
          let key = '';
          for (let tries = 0; tries < 50; tries++) {
            code = randomInviteCode(prefix, 8);
            key = normalizeCodeKey(code);
            if (!state.invites[key]) break;
          }
          state.invites[key] = {
            code,
            note,
            status: 'unused',
            createdAt: Date.now(),
            player: null,
          };
          list.push(code);
        }
        markDirty();
        return list;
      });
      return sendJson(res, 200, { ok: true, created });
    }

    if (path === '/api/admin/invite/revoke' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const key = normalizeCodeKey(body.code);
      if (!key) return sendJson(res, 400, { ok: false, error: '请提供要作废的邀请码' });
      const out = await withState((state, markDirty) => {
        const inv = state.invites[key];
        if (!inv) return { code: 404, error: `找不到邀请码：${formatInviteCode(key)}` };
        if (inv.status === 'active') {
          return { code: 409, error: `邀请码 ${inv.code} 已被「${inv.player?.houseName}」激活入住，不能直接作废。` };
        }
        inv.status = 'revoked';
        markDirty();
        return { ok: true, code: inv.code };
      });
      if (!out.ok) return sendJson(res, out.code, { ok: false, error: out.error });
      return sendJson(res, 200, out);
    }

    if (path === '/api/admin/invite/reset-pin' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const key = normalizeCodeKey(body.code);
      if (!key) return sendJson(res, 400, { ok: false, error: '请提供邀请码' });
      const v = validatePin(body.pin);
      if (!v.ok) return sendJson(res, 400, { ok: false, error: v.error });
      const { salt, hash } = await hashPinAsync(v.pin);
      const out = await withState((state, markDirty) => {
        const inv = state.invites[key];
        if (!inv || !inv.player) {
          return { code: 404, error: `邀请码 ${formatInviteCode(key)} 不存在或尚未入住。` };
        }
        inv.player.pinSalt = salt;
        inv.player.pinHash = hash;
        const revokedSessions = revokeSessionsForCode(state, key);
        markDirty();
        return { ok: true, code: inv.code, houseName: inv.player.houseName, revokedSessions };
      });
      if (!out.ok) return sendJson(res, out.code, { ok: false, error: out.error });
      clearPinFailure(key);
      return sendJson(res, 200, out);
    }

    if (path === '/api/admin/invite/beta-status' && req.method === 'GET') {
      const state = loadState();
      return sendJson(res, 200, {
        ok: true,
        publicBeta: getPublicBetaSummary(state),
        powDifficulty: powManager.difficulty,
        starterFundGuard: getStarterFundGuardStatus(state),
      });
    }

    if (path === '/api/admin/invite/beta-config' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const out = await withState((state, markDirty) => {
        const pb = ensurePublicBetaState(state);
        if (typeof body.enabled === 'boolean') {
          pb.enabled = body.enabled;
          markDirty();
        }
        if (body.maxSlots !== undefined) {
          const n = Math.floor(Number(body.maxSlots));
          if (!Number.isFinite(n) || n < 0 || n > 100_000) {
            return { code: 400, error: 'maxSlots 须为 0~100000 的整数' };
          }
          pb.maxSlots = n;
          markDirty();
        }
        if (body.hourlyLimit !== undefined) {
          const n = Math.floor(Number(body.hourlyLimit));
          if (!Number.isFinite(n) || n < 0 || n > 10_000) {
            return { code: 400, error: 'hourlyLimit 须为 0~10000 的整数（0 表示不限速）' };
          }
          pb.hourlyLimit = n;
          markDirty();
        }
        if (body.resetHourly === true) {
          pb.recentJoins = [];
          markDirty();
        }
        return {
          ok: true,
          publicBeta: getPublicBetaSummary(state),
          powDifficulty: powManager.difficulty,
          starterFundGuard: getStarterFundGuardStatus(state),
        };
      });
      if (!out.ok) return sendJson(res, out.code, { ok: false, error: out.error });
      return sendJson(res, 200, out);
    }

    return sendJson(res, 404, { ok: false, error: '管理接口不存在' });
  }

  // 鉴权 API 已拆到 scripts/lib/auth-api.mjs；这里只保留路由委托。
  if (await authApi(path, req, res, url)) return;

  if (path === '/api/allowance' && req.method === 'POST') {
    const state = loadState({ force: true });
    const s = sessionOf(state, req);
    if (!s) return sendJson(res, 401, { ok: false, error: '请先进入你的小屋' });

    // V-01 防线：必须在第一个 await 之前同步占用 allowanceInFlight 锁，彻底消除并发 TOCTOU 抽干金库
    if (allowanceInFlight.has(s.codeKey)) {
      return sendJson(res, 429, { ok: false, error: '低保资金正在送往你的小屋，请稍等几秒哦' });
    }
    allowanceInFlight.add(s.codeKey);
    try {
      const p = s.inv.player;
      const now = Date.now();
      const nextAt = nextAllowanceAtOf(p);
      if (nextAt > now) {
        return sendJson(res, 429, {
          ok: false,
          error: '今天已经领过低保资金啦，明天 0 点后再来领吧',
          allowanceNextAt: nextAt,
        });
      }

      if ((p.allowanceCount || 0) >= ALLOWANCE_MAX_COUNT) {
        return sendJson(res, 429, {
          ok: false,
          error: `本账号累计低保资金领取已达上限（最多 ${ALLOWANCE_MAX_COUNT} 次）`,
        });
      }

      // 低保资金门槛按「可用余额」：裸 CKB（无 type、data 为空） + 9 字节收款回执 Cell，
      // 与前端 getSpendableBalance 口径一致。任意 RPC 异常一律 Fail-Closed 返回 503。
      let spendableShannon = 0n;
      try {
        const lockRpcScript = {
          code_hash: p.lock.codeHash ?? p.lock.code_hash,
          hash_type: p.lock.hashType ?? p.lock.hash_type,
          args: p.lock.args,
        };
        const [plainRes, receiptRes] = await Promise.all([
          ckbRpc(CKB_RPC, 'get_cells_capacity', [
            { script: lockRpcScript, script_type: 'lock', filter: { script_len_range: ['0x0', '0x1'], output_data_len_range: ['0x0', '0x1'] } },
          ]),
          ckbRpc(CKB_RPC, 'get_cells_capacity', [
            { script: lockRpcScript, script_type: 'lock', filter: { script_len_range: ['0x0', '0x1'], output_data_len_range: ['0x9', '0xa'] } },
          ]),
        ]);
        if (plainRes?.capacity == null || receiptRes?.capacity == null) {
          throw new Error('get_cells_capacity 返回空值');
        }
        spendableShannon = BigInt(plainRes.capacity) + BigInt(receiptRes.capacity);
      } catch {
        return sendJson(res, 503, {
          ok: false,
          error: '链节点暂时不可达，无法核验小屋余额，请稍后再试',
        });
      }
      const thresholdShannon = ALLOWANCE_THRESHOLD_CKB * CKB;
      if (spendableShannon >= thresholdShannon) {
        const thD = Number(ALLOWANCE_THRESHOLD_CKB / DIAMOND_CKB);
        const allowD = Number(ALLOWANCE_CKB / DIAMOND_CKB);
        return sendJson(res, 400, {
          ok: false,
          error: `小屋里可用钻石还够用哦（可用余额低于 ${thD} 钻石时每天可领 1 次 ${allowD} 钻石）`,
        });
      }

      // 诚实内测玩家模式下跳过 7200 块出账审计；如需开启可设 STRICT_ALLOWANCE_AUDIT=1
      if (process.env.STRICT_ALLOWANCE_AUDIT === '1') {
        try {
        const cfg = readRawDevnetConfig();
        const myLockHash = ccc.Script.from(p.lock).hash().toLowerCase();
        const treasuryLockHash = cfg?.config?.params?.treasury
          ? String(cfg.config.params.treasury).toLowerCase()
          : '';
        const saleCodeHash = String(cfg?.sale?.codeHash || '').toLowerCase();
        const catCodeHash = String(cfg?.cat?.codeHash || '').toLowerCase();
        const cfgHash = cfg?.config?.scriptHash || null;
        const lockRpcScript = {
          code_hash: p.lock.codeHash ?? p.lock.code_hash,
          hash_type: p.lock.hashType ?? p.lock.hash_type,
          args: p.lock.args,
        };
        const tipHex = await fetchTipCached();
        if (tipHex == null) throw new Error('get_tip_block_number 返回空值');
        const tipNum = BigInt(tipHex);
        const lookbackBlocks = BigInt(process.env.ALLOWANCE_OUTBOUND_LOOKBACK_BLOCKS || 7200);
        const minBlock = tipNum > lookbackBlocks ? tipNum - lookbackBlocks : 0n;
        const outboundCapThreshold = BigInt(process.env.ALLOWANCE_OUTBOUND_THRESHOLD_CKB || 500) * CKB;
        const PAGE_LIMIT = 100;
        const MAX_PAGES = 20;
        let recentOutboundShannon = 0n;
        let cursor = null;
        let reachedWindowEnd = false;

        const prevTxCache = new Map();
        for (let page = 0; page < MAX_PAGES; page++) {
          const txPage = await ckbRpc(CKB_RPC, 'get_transactions', [
            { script: lockRpcScript, script_type: 'lock', group_by_transaction: true },
            'desc',
            `0x${PAGE_LIMIT.toString(16)}`,
            ...(cursor ? [cursor] : []),
          ]);
          const objects = txPage?.objects;
          if (!Array.isArray(objects)) throw new Error('get_transactions 返回异常');
          if (!objects.length) {
            reachedWindowEnd = true;
            break;
          }
          for (const rec of objects) {
            const blk = rec?.block_number != null ? BigInt(rec.block_number) : 0n;
            if (blk < minBlock) {
              reachedWindowEnd = true;
              break;
            }
            const myInputIndices = Array.isArray(rec.cells)
              ? rec.cells.filter((c) => c?.[0] === 'input' && c?.[1] != null).map((c) => Number(BigInt(c[1])))
              : rec.io_type === 'input' && rec.io_index != null
                ? [Number(BigInt(rec.io_index))]
                : [];
            if (!myInputIndices.length || !rec.tx_hash) continue;
            const txInfo = await ckbRpc(CKB_RPC, 'get_transaction', [rec.tx_hash]);
            const outs = txInfo?.transaction?.outputs;
            if (!Array.isArray(outs)) throw new Error('get_transaction 返回异常');
            let retainedCap = 0n;
            let nonSelfOutCap = 0n;
            let receivedOfficialCat = false;
            for (const o of outs) {
              const l = o?.lock;
              if (!l?.code_hash) continue;
              const cap = BigInt(o.capacity || 0);
              const outLockHash = ccc.Script.from({
                codeHash: l.code_hash,
                hashType: l.hash_type,
                args: l.args,
              })
                .hash()
                .toLowerCase();
              const isSelfOrAllowed =
                outLockHash === myLockHash ||
                (treasuryLockHash && outLockHash === treasuryLockHash) ||
                (saleCodeHash &&
                  String(l.code_hash).toLowerCase() === saleCodeHash &&
                  String(l.hash_type) === 'data1' &&
                  String(l.args || '').toLowerCase().startsWith(myLockHash));
              if (isSelfOrAllowed) {
                retainedCap += cap;
                if (outLockHash === myLockHash && catCodeHash && isOfficialCatType(o.type, catCodeHash, cfgHash)) {
                  receivedOfficialCat = true;
                }
              } else {
                nonSelfOutCap += cap;
              }
            }
            if (nonSelfOutCap > 0n) {
              // A-03(b) 防线：多方交易（如闺蜜结亲、买单）中仅按本账号实际净转出额计入（myInCap - retainedCap）；
              // 同时识别官方集市买猫交易（输入含 sale-lock 且本账号收到官方小猫），不将其误判为恶意转移资产。
              const txInputs = Array.isArray(txInfo?.transaction?.inputs) ? txInfo.transaction.inputs : [];
              let txOutbound = nonSelfOutCap;
              if (txInputs.length > myInputIndices.length) {
                const myInSet = new Set(myInputIndices);
                let hasSaleLockInput = false;
                const getPrevOut = async (po) => {
                  const prevHash = String(po?.tx_hash || '').toLowerCase();
                  if (!prevHash || po?.index == null) throw new Error('交易输入引用缺失');
                  let prevTx = prevTxCache.get(prevHash);
                  if (prevTx === undefined) {
                    prevTx = await ckbRpc(CKB_RPC, 'get_transaction', [prevHash]);
                    prevTxCache.set(prevHash, prevTx);
                  }
                  const prevOut = prevTx?.transaction?.outputs?.[Number(BigInt(po.index))];
                  if (!prevOut) throw new Error('无法回查输入 Cell 容量');
                  return prevOut;
                };
                if (receivedOfficialCat && saleCodeHash) {
                  for (let idx = 0; idx < txInputs.length; idx++) {
                    if (myInSet.has(idx)) continue;
                    const prevOut = await getPrevOut(txInputs[idx]?.previous_output);
                    if (
                      String(prevOut?.lock?.code_hash || '').toLowerCase() === saleCodeHash &&
                      String(prevOut?.lock?.hash_type || '') === 'data1'
                    ) {
                      hasSaleLockInput = true;
                      break;
                    }
                  }
                }
                if (hasSaleLockInput) {
                  txOutbound = 0n;
                } else {
                  let myInCap = 0n;
                  for (const inIdx of myInputIndices) {
                    const prevOut = await getPrevOut(txInputs[inIdx]?.previous_output);
                    myInCap += BigInt(prevOut.capacity || 0);
                  }
                  const netOut = myInCap > retainedCap ? myInCap - retainedCap : 0n;
                  txOutbound = netOut < nonSelfOutCap ? netOut : nonSelfOutCap;
                }
              }
              recentOutboundShannon += txOutbound;
            }
            if (recentOutboundShannon >= outboundCapThreshold) {
              return sendJson(res, 400, {
                ok: false,
                error: '检测到近期存在大额资产转出，暂不可领取低保资金，请 24 小时后再试',
              });
            }
          }
          if (reachedWindowEnd) break;
          cursor = txPage.last_cursor;
          if (!cursor || objects.length < PAGE_LIMIT) {
            reachedWindowEnd = true;
            break;
          }
        }
        if (!reachedWindowEnd) {
          return sendJson(res, 400, {
            ok: false,
            error: '近期交易笔数过多，暂不可领取低保资金，请 24 小时后再试',
          });
        }
        } catch {
          return sendJson(res, 503, {
            ok: false,
            error: '链节点暂时不可达，无法核验近期转出记录，请稍后再试',
          });
        }
      }

      // HIGH-2 防线：发币前先原子持久化 allowancePendingDate，消除广播后等待确认期间重启导致的双发低保资金窗口
      const today = todayKey();
      const pre = await withState((st, markDirty) => {
        const inv = st.invites[s.codeKey];
        if (!inv?.player) return { ok: false, code: 401, error: '请先进入你的小屋' };
        const curNext = nextAllowanceAtOf(inv.player);
        if (curNext > Date.now() || inv.player.allowancePendingDate === today) {
          return {
            ok: false,
            code: 429,
            error: '今天已经领过或正在发放低保资金啦，明天 0 点后再来领吧',
            allowanceNextAt: curNext || nextMidnightMs(),
          };
        }
        if ((inv.player.allowanceCount || 0) >= ALLOWANCE_MAX_COUNT) {
          return {
            ok: false,
            code: 429,
            error: `本账号累计低保资金领取已达上限（最多 ${ALLOWANCE_MAX_COUNT} 次）`,
          };
        }
        inv.player.allowancePendingDate = today;
        markDirty();
        return { ok: true };
      });
      if (!pre.ok) {
        return sendJson(res, pre.code, {
          ok: false,
          error: pre.error,
          ...(pre.allowanceNextAt ? { allowanceNextAt: pre.allowanceNextAt } : {}),
        });
      }

      let txHash;
      try {
        ({ txHash } = await fundPlayerAddress(CKB_RPC, p.lock, ALLOWANCE_CKB, {
          splits: 2,
          waitConfirm: true,
        }));
      } catch (fundErr) {
        await withState((st, markDirty) => {
          const inv = st.invites[s.codeKey];
          if (inv?.player?.allowancePendingDate === today) {
            delete inv.player.allowancePendingDate;
            markDirty();
          }
        });
        throw fundErr;
      }

      const updated = await withState((st, markDirty) => {
        const inv = st.invites[s.codeKey];
        if (!inv?.player) return { nextAt: 0 };
        inv.player.lastAllowanceAt = Date.now();
        inv.player.lastAllowanceDate = today;
        delete inv.player.allowancePendingDate;
        inv.player.allowanceCount = (inv.player.allowanceCount || 0) + 1;
        markDirty();
        return { nextAt: nextMidnightMs() };
      });

      return sendJson(res, 200, {
        ok: true,
        txHash,
        diamonds: Number(ALLOWANCE_CKB / DIAMOND_CKB),
        allowanceNextAt: updated.nextAt,
      });
    } finally {
      allowanceInFlight.delete(s.codeKey);
    }
  }

  // 社交 API 已拆到 scripts/lib/social-api.mjs；这里只保留路由委托。
  if (await socialApi(path, req, res, url)) return;

  return sendJson(res, 404, { ok: false, error: '接口不存在' });
}

/* --------------------------- 静态资源内存缓存 + Gzip + ETag --------------------------- */
const COMPRESSIBLE_EXT = new Set(['.html', '.js', '.css', '.svg', '.json', '.txt']);
const STATIC_CACHE = new Map();
const STATIC_STAT_TTL_MS = 5000;
let staticCacheBytes = 0;
const STATIC_CACHE_MAX_BYTES = 32 * 1024 * 1024;

function cacheControlFor(urlPath) {
  if (/^\/dist\//.test(urlPath)) {
    return 'public, max-age=31536000, immutable';
  }
  if (/^\/vendor\//.test(urlPath) || (/^\/(art5|art2)\//.test(urlPath) && /\.(webp|png|jpg|svg)$/i.test(urlPath))) {
    return 'public, max-age=2592000';
  }
  return 'no-cache';
}

const ROOT_RESOLVED = resolve(ROOT);
const DIST_INDEX_PATH = resolve(ROOT_RESOLVED, 'dist', 'index.html');
async function resolveStaticPath(urlPath) {
  if (urlPath === '/index.html' && process.env.CELLCAT_NO_DIST !== '1') {
    try {
      const distSt = await stat(DIST_INDEX_PATH);
      if (distSt.isFile()) return { fullPath: DIST_INDEX_PATH, st: distSt };
    } catch {
      // 未构建 dist 时回退到 web/index.html
    }
  }
  const fullPath = resolve(ROOT_RESOLVED, '.' + urlPath);
  if (fullPath !== ROOT_RESOLVED && !fullPath.startsWith(ROOT_RESOLVED + sep)) {
    throw new Error('path traversal blocked');
  }
  const st = await stat(fullPath);
  if (!st.isFile()) throw new Error('not a file');
  return { fullPath, st };
}

async function getStaticEntry(urlPath) {
  const now = Date.now();
  const prev = STATIC_CACHE.get(urlPath);
  if (prev && now - prev.checkedAt < STATIC_STAT_TTL_MS) {
    return prev;
  }

  const { fullPath, st } = await resolveStaticPath(urlPath);
  if (prev && prev.fullPath === fullPath && prev.mtimeMs === st.mtimeMs && prev.size === st.size) {
    prev.checkedAt = now;
    return prev;
  }

  const buf = await readFile(fullPath);
  const ext = extname(urlPath);
  const mime = MIME[ext] || 'application/octet-stream';
  const etag = `"${createHash('sha1').update(buf).digest('base64url').slice(0, 16)}"`;
  const compressible = COMPRESSIBLE_EXT.has(ext) && buf.length >= 1024;
  const gz = compressible ? gzipSync(buf, { level: 6 }) : null;
  const br = compressible
    ? brotliCompressSync(buf, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } })
    : null;
  const entry = {
    fullPath,
    buf,
    gz,
    br,
    etag,
    mime,
    size: st.size,
    mtimeMs: st.mtimeMs,
    checkedAt: now,
    cacheControl: cacheControlFor(urlPath),
  };

  const entrySize = buf.length + (gz ? gz.length : 0) + (br ? br.length : 0);
  if (prev) staticCacheBytes -= prev.buf.length + (prev.gz ? prev.gz.length : 0) + (prev.br ? prev.br.length : 0);
  if (staticCacheBytes + entrySize <= STATIC_CACHE_MAX_BYTES) {
    STATIC_CACHE.set(urlPath, entry);
    staticCacheBytes += entrySize;
  }
  return entry;
}

/** 兜底：任何请求出错都不许把整个站点带走 */
process.on('uncaughtException', (e) => console.error('[serve] uncaught', e?.message || e));
process.on('unhandledRejection', (e) => console.error('[serve] unhandled', e?.message || e));
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    flushSocialStateSync();
    process.exit(0);
  });
}

createServer(async (req, res) => {
  try {
    // 防止 protocol-relative 路径（如 GET //devnet.json）被 new URL 解析成 host='devnet.json', pathname='/'
    const rawReqUrl = String(req.url || '/');
    const safeReqUrl = rawReqUrl.startsWith('//') ? '/' + rawReqUrl.replace(/^\/+/, '') : rawReqUrl;
    const url = new URL(safeReqUrl, 'http://localhost');

    if (url.pathname === '/rpc') return await proxyRpc(req, res);
    if (url.pathname === '/listings') return await listingsApi(req, res);
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('400');
      return;
    }
    let path = normalize(decodedPath)
      .replace(/\\/g, '/')
      .replace(/\/+/g, '/')
      .replace(/^(\.\.\/)+/, '');
    if (path === '/' || path === '') path = '/index.html';
    if (!path.startsWith('/')) path = '/' + path;
    const lowerPath = path.toLowerCase();

    // V-09 / LOW-4 防线：拒绝 Windows NTFS 备选数据流（:）、8.3 短文件名（~）或尾部点/空格变体
    if (lowerPath.includes(':') || lowerPath.includes('~') || /[. ](\/|$)/.test(lowerPath)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('404');
      return;
    }

    // 保护 devnet.json：必须在解码与路径归一化后做大小写无关拦截，防止 /%64evnet.json、/./devnet.json、/DEVNET.JSON 绕过
    if (lowerPath === '/devnet.json') {
      return sendJson(res, 200, canAccessDevAccounts(req, url) ? readRawDevnetConfig() : getPublicConfig());
    }

    // 生产/内测模式下屏蔽内部调试与美术预览页面（大小写无关，兼容 Windows），仅保留游戏主入口 /index.html
    if (DISABLE_DEV_ACCOUNTS && lowerPath.endsWith('.html') && lowerPath !== '/index.html') {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('404');
      return;
    }

    try {
      const entry = await getStaticEntry(path);
      if (req.headers['if-none-match'] === entry.etag) {
        res.writeHead(304, {
          etag: entry.etag,
          'cache-control': entry.cacheControl,
          ...SECURITY_HEADERS,
        });
        res.end();
        return;
      }

      const acceptEnc = String(req.headers['accept-encoding'] || '');
      if (entry.br && /\bbr\b/i.test(acceptEnc)) {
        res.writeHead(200, {
          'content-type': entry.mime,
          'content-encoding': 'br',
          'content-length': entry.br.length,
          vary: 'Accept-Encoding',
          etag: entry.etag,
          'cache-control': entry.cacheControl,
          ...SECURITY_HEADERS,
        });
        res.end(entry.br);
      } else if (entry.gz && /\bgzip\b/i.test(acceptEnc)) {
        res.writeHead(200, {
          'content-type': entry.mime,
          'content-encoding': 'gzip',
          'content-length': entry.gz.length,
          vary: 'Accept-Encoding',
          etag: entry.etag,
          'cache-control': entry.cacheControl,
          ...SECURITY_HEADERS,
        });
        res.end(entry.gz);
      } else {
        res.writeHead(200, {
          'content-type': entry.mime,
          'content-length': entry.buf.length,
          etag: entry.etag,
          'cache-control': entry.cacheControl,
          ...SECURITY_HEADERS,
        });
        res.end(entry.buf);
      }
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('404');
    }
  } catch (e) {
    console.error('[serve] request error:', e?.message || e);
    sendJson(res, 500, { ok: false, error: '服务器刚刚走了下神，请稍后再试' });
  }
}).listen(PORT, HOST, () => {
  const st = loadState();
  const invs = Object.values(st.invites);
  const active = invs.filter((x) => x.status === 'active').length;
  const unused = invs.filter((x) => x.status === 'unused').length;
  console.log(`暖暖猫舍（CellCat） → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`运行模式            → ${DISABLE_DEV_ACCOUNTS ? '生产内测（已禁用 dev 调试账户与内部页）' : '本地开发'}${TRUST_PROXY ? ' · TRUST_PROXY=1' : ''}`);
  if (DISABLE_DEV_ACCOUNTS && (ALLOW_REMOTE_DEV || DEV_KEY)) {
    console.warn('⚠️  生产模式下 ALLOW_REMOTE_DEV / DEV_KEY 已配置为忽略（远程 dev 后门被强制关闭）');
  }
  if (!DISABLE_DEV_ACCOUNTS && (ALLOW_REMOTE_DEV || DEV_KEY)) {
    console.warn('⚠️  当前开启远程 dev 调试访问，仅限内网；上线前必须关闭 ALLOW_REMOTE_DEV / DEV_KEY');
  }
  console.log(`JoyID 迁移          → ${JOYID_ENABLED ? '已开启' : '未开启'} · 旧账号硬截止 ${JOYID_CUTOFF_DATE}（剩余 ${migrationStatus().daysLeft} 天）`);
  console.log(`CKB devnet RPC      → ${CKB_RPC}`);
  console.log(`健康检查            → http://127.0.0.1:${PORT}/api/health`);
  console.log(`内测邀请码          → 已入住 ${active} / 可用 ${unused}（生成命令：npm run invite -- gen 5）`);
  void verifyOnChainConfigParity();
});
