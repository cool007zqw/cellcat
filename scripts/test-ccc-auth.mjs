// CCC 钱包鉴权与浏览器私钥共存回归测试（纯 Node，不依赖运行中的服务）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { ccc } from '@ckb-ccc/shell';
import { createAuthApi } from './lib/auth-api.mjs';
import { createPowManager } from './lib/pow.mjs';
import { solvePowClient } from '../web/pow-client.js';

function makeAuthHarness({ publicBetaEnabled = false, powDifficulty = 0 } = {}) {
  const fundedCalls = [];
  const state = {
    invites: {
      LEG12345: {
        code: 'LEG1-2345',
        codeKey: 'LEG12345',
        status: 'active',
        player: {
          houseName: '旧私钥小屋',
          address: 'ckt1qyq000000000000000000000000000000000000000',
          lockArgs: '0x1111111111111111111111111111111111111111',
          privateKey: '0x' + '11'.repeat(32),
          joinedAt: 1000,
        },
      },
    },
    sessions: {},
    publicBeta: {
      enabled: publicBetaEnabled,
      maxSlots: publicBetaEnabled ? 10 : 0,
      usedSlots: 0,
      hourlyLimit: 10,
      recentJoins: [],
    },
  };
  let seq = 0;
  const normLock = (s) => String(s || '').toLowerCase();

  const authApi = createAuthApi({
    readJsonBody: async (req) => req._body || {},
    sendJson: (res, status, body) => {
      res.status = status;
      res.body = body;
    },
    loadState: () => state,
    withState: async (fn) => fn(state, () => {}),
    checkIpRateLimit: () => ({ ok: true }),
    checkPinRateLimit: () => ({ ok: true }),
    recordPinFailure: () => {},
    clearPinFailure: () => {},
    clientIp: () => '127.0.0.1',
    normalizeCodeKey: (s) => String(s || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase(),
    randomInviteCode: () => 'TESTCODE',
    sanitizeHouseName: (s) => String(s || '').trim().slice(0, 16),
    validatePin: () => ({ ok: true, pin: '123456' }),
    isHouseNameTaken: (st, name, selfKey) =>
      Object.entries(st.invites).some(
        ([k, v]) => k !== selfKey && v?.player?.houseName === name,
      ),
    hashPinAsync: async () => ({ salt: 's', hash: 'h' }),
    verifyPinAsync: async () => true,
    newSessionToken: () => `tok_${++seq}`,
    createSessionRecord: (codeKey, now) => ({ codeKey, createdAt: now, lastUsedAt: now }),
    pruneSessions: () => {},
    revokeSessionsForCode: () => 0,
    ensurePublicBetaState: (st) => st.publicBeta,
    getPublicBetaSummary: () => ({
      enabled: state.publicBeta.enabled,
      remainingSlots: Math.max(0, state.publicBeta.maxSlots - state.publicBeta.usedSlots),
      maxSlots: state.publicBeta.maxSlots,
      hourlyLimit: state.publicBeta.hourlyLimit,
      hourlyUsed: state.publicBeta.recentJoins.length,
      nextHourlySlotSec: 0,
    }),
    getStarterFundGuardStatus: () => ({ limited: false }),
    PUBLIC_BETA_WINDOW_MS: 3600_000,
    powManager: powDifficulty > 0 ? createPowManager({ difficulty: powDifficulty }) : null,
    sessionOf: (st, req) => {
      const tok = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
      const s = st.sessions[tok];
      if (!s) return null;
      const inv = st.invites[s.codeKey];
      return inv ? { token: tok, codeKey: s.codeKey, inv } : null;
    },
    bearerToken: (req) => String(req.headers?.authorization || '').replace(/^Bearer\s+/i, ''),
    playerPayload: (inv) => ({
      code: inv.code,
      authType: inv.authType || 'legacy',
      houseCode: '#TEST',
      houseName: inv.player.houseName,
      address: inv.player.address,
      lockArgs: inv.player.lockArgs,
      ...(inv.player.privateKey ? { privateKey: inv.player.privateKey } : {}),
      joinedAt: inv.player.joinedAt,
    }),
    auditKeyIssued: () => {},
    migrationStatus: () => ({ enabled: true, legacyLoginAllowed: true }),
    ensureStarterFunded: async (k) => { fundedCalls.push(k); },
    createPlayerWallet: async () => ({}),
    ccc,
    normLock,
    CKB_RPC: 'http://127.0.0.1:8114',
    STARTER_CKB: 500n * 100_000_000n,
    DIAMOND_CKB: 100_000_000n,
    AUTH_IP_LIMIT_CHECK: 60,
    AUTH_IP_LIMIT_JOIN: 20,
    AUTH_IP_LIMIT_LOGIN: 20,
  });

  const call = async (method, path, body = null, headers = {}) => {
    const req = { method, headers, _body: body };
    const res = { status: 0, body: null };
    const handled = await authApi(path, req, res, new URL(`http://localhost${path}`));
    assert.equal(handled, true);
    return res;
  };

  return { state, fundedCalls, call };
}

test('CCC 钱包挑战签名登录、防重放、身份绑定及与旧私钥账号共存', async () => {
  const { state, call } = makeAuthHarness();
  const client = new ccc.ClientPublicTestnet();
  const signer1 = new ccc.SignerCkbPrivateKey(client, '0x' + '22'.repeat(32));
  const addr1 = await signer1.getRecommendedAddress();

  // 1. 签发 challenge
  const chRes = await call('POST', '/api/auth/ccc-challenge', {});
  assert.equal(chRes.status, 200);
  assert.ok(chRes.body.challengeId);
  assert.ok(chRes.body.message.includes('CellCat Wallet Login'));

  // 2. 正确签名登录（首次入住）
  const sig1 = await signer1.signMessage(chRes.body.message);
  const loginRes = await call('POST', '/api/auth/ccc-login', {
    challengeId: chRes.body.challengeId,
    address: addr1,
    signature: sig1,
    houseName: 'CCC小猫窝',
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.isNew, true);
  assert.equal(loginRes.body.account.authType, 'ccc');
  assert.equal(loginRes.body.account.houseName, 'CCC小猫窝');
  assert.equal('privateKey' in loginRes.body.account, false);
  assert.ok(loginRes.body.sessionToken);

  // 3. challenge 一次性消费，重放应被拒绝
  const replayRes = await call('POST', '/api/auth/ccc-login', {
    challengeId: chRes.body.challengeId,
    address: addr1,
    signature: sig1,
  });
  assert.equal(replayRes.status, 401);

  // 4. 用 /api/auth/me 恢复会话，仍返回 authType='ccc' 且无 privateKey
  const meRes = await call('GET', '/api/auth/me', null, {
    authorization: `Bearer ${loginRes.body.sessionToken}`,
  });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.account.authType, 'ccc');
  assert.equal('privateKey' in meRes.body.account, false);

  // 5. 其他签名身份冒充同一地址应被拦截 (403)
  const signer2 = new ccc.SignerCkbPrivateKey(client, '0x' + '33'.repeat(32));
  const ch2 = await call('POST', '/api/auth/ccc-challenge', {});
  const sig2 = await signer2.signMessage(ch2.body.message);
  const hijackRes = await call('POST', '/api/auth/ccc-login', {
    challengeId: ch2.body.challengeId,
    address: addr1,
    signature: sig2,
  });
  assert.equal(hijackRes.status, 403);

  // 6. 旧私钥账号依然完整保留在 state.invites 中，两者共存
  assert.ok(state.invites.LEG12345?.player?.privateKey);
  assert.equal(Object.keys(state.invites).length, 2);
});

test('公测开放时首次 CCC 登录自动排队发放迎新钻石并扣减名额', async () => {
  const { state, fundedCalls, call } = makeAuthHarness({ publicBetaEnabled: true });
  const client = new ccc.ClientPublicTestnet();
  const signer = new ccc.SignerCkbPrivateKey(client, '0x' + '44'.repeat(32));
  const addr = await signer.getRecommendedAddress();

  const chRes = await call('POST', '/api/auth/ccc-challenge', {});
  const sig = await signer.signMessage(chRes.body.message);
  const loginRes = await call('POST', '/api/auth/ccc-login', {
    challengeId: chRes.body.challengeId,
    address: addr,
    signature: sig,
    houseName: '公测CCC猫舍',
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.isNew, true);
  assert.equal(loginRes.body.starterFundedQueued, true);
  assert.equal(loginRes.body.starterDiamonds, 500);
  assert.equal(state.publicBeta.usedSlots, 1);
  assert.equal(fundedCalls.length, 1);
});

test('启用 PoW 时前端 solvePowClient(salt, difficulty) 与 CCC 迎新发钻全链路互通（含未领钻老号补发）', async () => {
  const { state, fundedCalls, call } = makeAuthHarness({ publicBetaEnabled: true, powDifficulty: 8 });
  const client = new ccc.ClientPublicTestnet();
  const signer = new ccc.SignerCkbPrivateKey(client, '0x' + '44'.repeat(32));
  const address = await signer.getRecommendedAddress();

  // 1) 首次未带 PoW 登录 -> 不扣名额也不发钻
  const ch1 = await call('POST', '/api/auth/ccc-challenge', {});
  const sig1 = await signer.signMessage(ch1.body.message);
  const res1 = await call('POST', '/api/auth/ccc-login', {
    challengeId: ch1.body.challengeId,
    address,
    signature: sig1,
  });
  assert.equal(res1.status, 200);
  assert.equal(res1.body.starterFundedQueued, false);
  assert.equal(fundedCalls.length, 0);

  // 2) 再次登录并携带 solvePowClient(salt, difficulty) 求解的 PoW -> 自动补发迎新钻石并扣减名额
  const powRes = await call('POST', '/api/auth/pow-challenge', {});
  assert.equal(powRes.status, 200);
  assert.ok(powRes.body.salt);
  const powNonce = await solvePowClient(powRes.body.salt, powRes.body.difficulty);

  const ch2 = await call('POST', '/api/auth/ccc-challenge', {});
  const sig2 = await signer.signMessage(ch2.body.message);
  const res2 = await call('POST', '/api/auth/ccc-login', {
    challengeId: ch2.body.challengeId,
    address,
    signature: sig2,
    powChallengeId: powRes.body.challengeId,
    powNonce,
  });
  assert.equal(res2.status, 200);
  assert.equal(res2.body.starterFundedQueued, true);
  assert.equal(state.publicBeta.usedSlots, 1);
  assert.equal(fundedCalls.length, 1);
});
