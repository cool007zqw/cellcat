#!/usr/bin/env node
// 公测主页自助入住 + 三层防刷（名额池/放流、轻量 PoW、国库发币熔断）回归测试
// 零外部链依赖，不依赖 web/devnet.json，可在任意环境直接运行。

import assert from 'node:assert/strict';
import test from 'node:test';
import { createPowManager, solvePow, verifyPowSolution } from './lib/pow.mjs';
import { solvePowClient } from '../web/pow-client.js';
import { createAuthApi } from './lib/auth-api.mjs';
import {
  DEFAULT_PUBLIC_BETA_MAX_SLOTS,
  PUBLIC_BETA_WINDOW_MS,
  createSessionRecord,
  defaultPublicBetaState,
  ensurePublicBetaState,
  getPublicBetaSummary,
  getStarterFundGuardStatus,
  hashPinAsync,
  isHouseNameTaken,
  newSessionToken,
  normalizeCodeKey,
  pruneSessions,
  randomInviteCode,
  recordStarterFundDispatch,
  revokeSessionsForCode,
  sanitizeHouseName,
  validatePin,
  verifyPinAsync,
} from './lib/beta-store.mjs';

function makeAuthHarness({
  maxSlots = 50,
  hourlyLimit = 15,
  powDifficulty = 10,
  starterFundHourlyLimit = 20,
} = {}) {
  const state = {
    version: 1,
    invites: {},
    sessions: {},
    publicBeta: {
      ...defaultPublicBetaState(),
      enabled: true,
      maxSlots,
      usedSlots: 0,
      hourlyLimit,
      recentJoins: [],
    },
    starterFundHistory: [],
  };

  let fundCalls = 0;
  let walletSeq = 0;
  const powManager = createPowManager({ difficulty: powDifficulty });

  const authApi = createAuthApi({
    readJsonBody: async (req) => req._body || {},
    sendJson: (res, status, body) => {
      res.status = status;
      res.body = body;
    },
    loadState: () => state,
    withState: async (fn) => fn(state, () => {}),
    // 故意把 IP 限流设为“调用就失败”，验证公测自助接口确实不做 IP 限流
    checkIpRateLimit: () => ({ ok: false, error: 'IP 限流不应被公测接口触发' }),
    checkPinRateLimit: () => ({ ok: true }),
    recordPinFailure: () => {},
    clearPinFailure: () => {},
    clientIp: () => '198.51.100.1',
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
    getStarterFundGuardStatus: (st) => getStarterFundGuardStatus(st, { hourlyLimit: starterFundHourlyLimit }),
    PUBLIC_BETA_WINDOW_MS,
    powManager,
    sessionOf: (st, req) => {
      const token = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
      const sess = st.sessions[token];
      if (!sess) return null;
      const inv = st.invites[sess.codeKey];
      if (!inv?.player) return null;
      return { token, codeKey: sess.codeKey, inv };
    },
    bearerToken: (req) => String(req.headers?.authorization || '').replace(/^Bearer\s+/i, ''),
    playerPayload: (inv) => ({
      code: inv.code,
      houseName: inv.player.houseName,
      address: inv.player.address,
      lockArgs: inv.player.lockArgs,
      joinedAt: inv.player.joinedAt,
    }),
    auditKeyIssued: () => {},
    migrationStatus: () => ({ legacyLoginAllowed: true }),
    ensureStarterFunded: async (key) => {
      fundCalls++;
      const guard = getStarterFundGuardStatus(state, { hourlyLimit: starterFundHourlyLimit });
      if (guard.limited) {
        const err = new Error('TREASURY_RATE_LIMITED');
        err.code = 'TREASURY_RATE_LIMITED';
        throw err;
      }
      recordStarterFundDispatch(state);
      const inv = state.invites[key];
      if (inv?.player) inv.player.fundedAt = Date.now();
    },
    createPlayerWallet: async () => {
      walletSeq++;
      const hex = walletSeq.toString(16).padStart(40, '0');
      return {
        privateKey: '0x' + walletSeq.toString(16).padStart(64, 'a'),
        address: `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq${hex.slice(-10)}`,
        lock: { codeHash: '0x' + '11'.repeat(32), hashType: 'type', args: '0x' + hex },
        lockArgs: '0x' + hex,
      };
    },
    CKB_RPC: 'http://127.0.0.1:8114',
    STARTER_CKB: 5000n,
    DIAMOND_CKB: 10n,
    AUTH_IP_LIMIT_CHECK: 30,
    AUTH_IP_LIMIT_JOIN: 30,
    AUTH_IP_LIMIT_LOGIN: 30,
  });

  async function call(method, path, body = {}, headers = {}) {
    const req = { method, _body: body, headers };
    const res = { status: 0, body: null };
    const handled = await authApi(path, req, res, new URL(`http://localhost${path}`));
    assert.equal(handled, true, `路由未处理: ${method} ${path}`);
    return res;
  }

  return { state, powManager, call, getFundCalls: () => fundCalls };
}

test('默认公测名额上限为 50', () => {
  assert.equal(DEFAULT_PUBLIC_BETA_MAX_SLOTS, 50);
  const pb = defaultPublicBetaState();
  assert.equal(pb.maxSlots, 50);
  assert.equal(pb.enabled, true);
});

test('前后端轻量 PoW 求解器与服务端校验完全互通，且防重放与超时', async () => {
  for (const bits of [0, 8, 12, 15]) {
    const salt = `test-salt-${bits}-abcdef0123456789`;
    const nonce = await solvePowClient(salt, bits);
    assert.equal(verifyPowSolution(salt, nonce, bits), true, `客户端解出 ${bits} bit 应通过服务端校验`);
  }

  let fakeNow = 1_000_000;
  const mgr = createPowManager({ difficulty: 10, ttlMs: 60_000, nowFn: () => fakeNow });

  // 正常消费一次后即失效（防重放）
  const ch1 = mgr.issue();
  const nonce1 = solvePow(ch1.salt, ch1.difficulty);
  assert.equal(mgr.consume(ch1.challengeId, nonce1).ok, true);
  assert.equal(mgr.consume(ch1.challengeId, nonce1).ok, false, '同一个 PoW 挑战不能重复使用');

  // 错误解也会销毁挑战（防试探）
  const ch2 = mgr.issue();
  const badRes = mgr.consume(ch2.challengeId, 'definitely-wrong-nonce-xyz');
  assert.equal(badRes.ok, false);
  const goodNonce2 = solvePow(ch2.salt, ch2.difficulty);
  assert.equal(mgr.consume(ch2.challengeId, goodNonce2).ok, false, '输错后挑战应立即作废');

  // 过期挑战被拒绝
  const ch3 = mgr.issue();
  const goodNonce3 = solvePow(ch3.salt, ch3.difficulty);
  fakeNow += 61_000;
  assert.equal(mgr.consume(ch3.challengeId, goodNonce3).ok, false, '过期挑战应被拒绝');
});

test('公测自助入住：自动签发门牌码、无 IP 限流、支持每小时放流与总名额上限', async () => {
  const { state, call } = makeAuthHarness({ maxSlots: 3, hourlyLimit: 2, powDifficulty: 10 });

  // 1. 查询公测余量（不会触发 IP 限流）
  const st0 = await call('GET', '/api/auth/public-status');
  assert.equal(st0.status, 200);
  assert.equal(st0.body.remainingSlots, 3);
  assert.equal(st0.body.hourlyRemaining, 2);

  // 2. 第 1 位玩家自助入住
  const ch1 = await call('POST', '/api/auth/pow-challenge');
  assert.equal(ch1.status, 200);
  const nonce1 = await solvePowClient(ch1.body.salt, ch1.body.difficulty);
  const j1 = await call('POST', '/api/auth/public-join', {
    houseName: '橘猫暖窝',
    pin: '1234',
    challengeId: ch1.body.challengeId,
    nonce: nonce1,
  });
  assert.equal(j1.status, 200);
  assert.equal(j1.body.ok, true);
  assert.match(j1.body.code, /^[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/);
  assert.equal(j1.body.publicBeta.usedSlots, 1);
  assert.equal(j1.body.publicBeta.remainingSlots, 2);

  // 3. 重放同一个 PoW 挑战必须被拒
  const replay = await call('POST', '/api/auth/public-join', {
    houseName: '重放猫窝',
    pin: '1234',
    challengeId: ch1.body.challengeId,
    nonce: nonce1,
  });
  assert.equal(replay.status, 400);
  assert.equal(replay.body.code, 'POW_INVALID');

  // 4. 第 2 位玩家同名被拒且不扣名额
  const chDup = await call('POST', '/api/auth/pow-challenge');
  const nonceDup = await solvePowClient(chDup.body.salt, chDup.body.difficulty);
  const dup = await call('POST', '/api/auth/public-join', {
    houseName: '橘猫暖窝',
    pin: '5678',
    challengeId: chDup.body.challengeId,
    nonce: nonceDup,
  });
  assert.equal(dup.status, 409);
  assert.equal(state.publicBeta.usedSlots, 1);

  // 5. 第 2 位玩家正常入住 -> 触发每小时放流上限（2/小时）
  const ch2 = await call('POST', '/api/auth/pow-challenge');
  const nonce2 = await solvePowClient(ch2.body.salt, ch2.body.difficulty);
  const j2 = await call('POST', '/api/auth/public-join', {
    houseName: '布偶小屋',
    pin: '5678',
    challengeId: ch2.body.challengeId,
    nonce: nonce2,
  });
  assert.equal(j2.status, 200);
  assert.equal(j2.body.publicBeta.hourlyUsed, 2);

  // 6. 第 3 位玩家在同小时内被每小时放流拦下（429）
  const ch3Blocked = await call('POST', '/api/auth/pow-challenge');
  assert.equal(ch3Blocked.status, 429);
  assert.equal(ch3Blocked.body.code, 'HOURLY_LIMIT');
  assert.ok(ch3Blocked.body.retryAfterSec > 0);

  // 7. 模拟 1 小时过去，窗口释放，第 3 位玩家成功入住 -> 满总名额 3/3
  state.publicBeta.recentJoins = state.publicBeta.recentJoins.map((ts) => ts - PUBLIC_BETA_WINDOW_MS - 1000);
  const ch3 = await call('POST', '/api/auth/pow-challenge');
  assert.equal(ch3.status, 200);
  const nonce3 = await solvePowClient(ch3.body.salt, ch3.body.difficulty);
  const j3 = await call('POST', '/api/auth/public-join', {
    houseName: '三花猫舍',
    pin: '9999',
    challengeId: ch3.body.challengeId,
    nonce: nonce3,
  });
  assert.equal(j3.status, 200);
  assert.equal(j3.body.publicBeta.remainingSlots, 0);

  // 8. 总名额已满（3/3）-> 第 4 位玩家被拦下（409 SLOTS_FULL）
  const ch4 = await call('POST', '/api/auth/pow-challenge');
  assert.equal(ch4.status, 409);
  assert.equal(ch4.body.code, 'SLOTS_FULL');
});

test('第三层防线：国库每小时迎新发币熔断生效并向 fund-status 返回排队状态', async () => {
  const { state, call, getFundCalls } = makeAuthHarness({
    maxSlots: 10,
    hourlyLimit: 10,
    powDifficulty: 8,
    starterFundHourlyLimit: 1,
  });

  // 第 1 户入住，消耗唯一的 1 笔/小时发币配额
  const ch1 = await call('POST', '/api/auth/pow-challenge');
  const n1 = await solvePowClient(ch1.body.salt, ch1.body.difficulty);
  const j1 = await call('POST', '/api/auth/public-join', {
    houseName: '一号猫窝',
    pin: '1111',
    challengeId: ch1.body.challengeId,
    nonce: n1,
  });
  assert.equal(j1.status, 200);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(getStarterFundGuardStatus(state, { hourlyLimit: 1 }).limited, true);

  // 第 2 户入住：建档成功，但后台发币触熔断，不会发币
  const ch2 = await call('POST', '/api/auth/pow-challenge');
  const n2 = await solvePowClient(ch2.body.salt, ch2.body.difficulty);
  const j2 = await call('POST', '/api/auth/public-join', {
    houseName: '二号猫窝',
    pin: '2222',
    challengeId: ch2.body.challengeId,
    nonce: n2,
  });
  assert.equal(j2.status, 200);
  await new Promise((r) => setTimeout(r, 20));

  const callsBeforePoll = getFundCalls();
  const fs = await call('GET', '/api/auth/fund-status', {}, { authorization: `Bearer ${j2.body.sessionToken}` });
  assert.equal(fs.status, 200);
  assert.equal(fs.body.funded, false);
  assert.equal(fs.body.rateLimited, true);
  assert.ok(fs.body.retryAfterSec > 0);
  assert.equal(getFundCalls(), callsBeforePoll, '熔断期间查询 fund-status 不应重复触发打款');

  // 模拟 1 小时过去，熔断解除，再次查询 fund-status 自动触发补发
  state.starterFundHistory = state.starterFundHistory.map((ts) => ts - PUBLIC_BETA_WINDOW_MS - 1000);
  await call('GET', '/api/auth/fund-status', {}, { authorization: `Bearer ${j2.body.sessionToken}` });
  await new Promise((r) => setTimeout(r, 20));
  const fsAfter = await call('GET', '/api/auth/fund-status', {}, { authorization: `Bearer ${j2.body.sessionToken}` });
  assert.equal(fsAfter.body.funded, true);
  assert.equal(fsAfter.body.rateLimited, false);
});
