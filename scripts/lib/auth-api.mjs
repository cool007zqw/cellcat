// 内测账号鉴权 API：邀请码校验、入住、回家、暗号管理与会话。
// 从 serve.mjs 拆出，依赖全部由 createAuthApi 注入。JoyID 迁移的截止判断
// 仍由注入的 migrationStatus() 提供，本模块不直接读环境变量。

import { randomBytes } from 'node:crypto';

export function createAuthApi({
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
}) {
  const cccChallenges = new Map();
  const CCC_CHALLENGE_TTL_MS = 5 * 60_000;

  function pruneCccChallenges(now = Date.now()) {
    for (const [id, item] of cccChallenges.entries()) {
      if (!item || item.expiresAt <= now) cccChallenges.delete(id);
    }
  }

  return async function authApi(path, req, res, url) {
    const reply = (status, body) => {
      sendJson(res, status, body);
      return true;
    };

    // 公测自助入住：查询当前余量与开放状态（不设 IP 限流）
    if (path === '/api/auth/public-status' && req.method === 'GET') {
      const state = loadState();
      const summary = getPublicBetaSummary(state);
      return reply(200, {
        ok: true,
        ...summary,
        powDifficulty: powManager ? powManager.difficulty : 0,
        starterDiamonds: Number(STARTER_CKB / DIAMOND_CKB),
      });
    }

    // 公测自助入住：签发一次性轻量 PoW 挑战（不设 IP 限流）
    if (path === '/api/auth/pow-challenge' && req.method === 'POST') {
      if (!migrationStatus().legacyLoginAllowed) {
        return reply(403, { ok: false, error: '公测账号入住已截止，请绑定 JoyID 后继续' });
      }
      const state = loadState();
      const summary = getPublicBetaSummary(state);
      if (!summary.enabled) {
        return reply(403, { ok: false, error: '当前暂未开放自助公测入住，请使用邀请码进入' });
      }
      if (summary.remainingSlots <= 0) {
        return reply(409, {
          ok: false,
          code: 'SLOTS_FULL',
          error: `本批公测名额已满（${summary.maxSlots}/${summary.maxSlots}），请关注后续放号通知`,
        });
      }
      if (summary.hourlyLimit > 0 && summary.hourlyUsed >= summary.hourlyLimit) {
        const waitMin = Math.max(1, Math.ceil(summary.nextHourlySlotSec / 60));
        return reply(429, {
          ok: false,
          code: 'HOURLY_LIMIT',
          retryAfterSec: summary.nextHourlySlotSec,
          error: `本小时公测放流名额已领完，约 ${waitMin} 分钟后会释放新名额，请稍后再来`,
        });
      }
      const ch = powManager.issue();
      return reply(200, { ok: true, ...ch });
    }

    // 公测自助入住：校验 PoW + 原子扣减名额池 + 自动签发专属 8 位门牌码（不设 IP 限流）
    if (path === '/api/auth/public-join' && req.method === 'POST') {
      if (!migrationStatus().legacyLoginAllowed) {
        return reply(403, { ok: false, error: '公测账号入住已截止，请绑定 JoyID 后继续' });
      }

      const body = await readJsonBody(req);
      const houseName = sanitizeHouseName(body.houseName);
      if (!houseName) return reply(400, { ok: false, error: '给你的小屋起一个好听的名字吧' });

      const pinCheck = validatePin(body.pin);
      if (!pinCheck.ok) return reply(400, { ok: false, error: pinCheck.error });

      // 轻量 PoW 人机校验（一次性消费，防重放与批量脚本刷号）
      if (powManager && powManager.difficulty > 0) {
        const powRes = powManager.consume(body.challengeId, body.nonce);
        if (!powRes.ok) {
          return reply(400, { ok: false, code: 'POW_INVALID', error: powRes.error });
        }
      }

      const prep = await withState(async (state, markDirty) => {
        const pb = ensurePublicBetaState(state);
        if (!pb.enabled) {
          return { code: 403, error: '当前暂未开放自助公测入住，请使用邀请码进入' };
        }
        if (pb.usedSlots >= pb.maxSlots) {
          return {
            code: 409,
            errCode: 'SLOTS_FULL',
            error: `本批公测名额已满（${pb.maxSlots}/${pb.maxSlots}），请关注后续放号通知`,
          };
        }
        const now = Date.now();
        const cutoff = now - PUBLIC_BETA_WINDOW_MS;
        pb.recentJoins = pb.recentJoins.map(Number).filter((ts) => Number.isFinite(ts) && ts > cutoff);
        if (pb.hourlyLimit > 0 && pb.recentJoins.length >= pb.hourlyLimit) {
          const oldest = Math.min(...pb.recentJoins);
          const retryAfterSec = Math.max(1, Math.ceil((oldest + PUBLIC_BETA_WINDOW_MS - now) / 1000));
          const waitMin = Math.max(1, Math.ceil(retryAfterSec / 60));
          return {
            code: 429,
            errCode: 'HOURLY_LIMIT',
            retryAfterSec,
            error: `本小时公测放流名额已领完，约 ${waitMin} 分钟后会释放新名额，请稍后再来`,
          };
        }
        if (isHouseNameTaken(state, houseName)) {
          return { code: 409, error: '这个小屋名字已经被邻居先用啦，换一个更特别的吧' };
        }

        let code = '';
        let key = '';
        for (let tries = 0; tries < 50; tries++) {
          code = randomInviteCode('', 8);
          key = normalizeCodeKey(code);
          if (key && !state.invites[key]) break;
        }
        if (!key || state.invites[key]) {
          return { code: 500, error: '生成专属小屋码失败，请重试一次' };
        }

        const wallet = await createPlayerWallet(CKB_RPC);
        const { salt, hash } = await hashPinAsync(pinCheck.pin);
        const inv = {
          code,
          note: '公测自助入住',
          source: 'public-beta',
          status: 'active',
          createdAt: now,
          player: {
            houseName,
            pinSalt: salt,
            pinHash: hash,
            privateKey: wallet.privateKey,
            address: wallet.address,
            lock: wallet.lock,
            lockArgs: wallet.lockArgs,
            joinedAt: now,
            fundedAt: 0,
            fundTxHash: '',
            lastAllowanceAt: 0,
            allowanceCount: 0,
          },
        };
        state.invites[key] = inv;
        pb.usedSlots += 1;
        pb.recentJoins.push(now);

        const token = newSessionToken();
        state.sessions[token] = createSessionRecord(key, now);
        pruneSessions(state, key);
        markDirty();
        auditKeyIssued(inv, 'public_join');
        return {
          ok: true,
          key,
          code,
          token,
          account: playerPayload(inv),
          publicBeta: getPublicBetaSummary(state, now),
        };
      });

      if (!prep.ok) {
        return reply(prep.code, {
          ok: false,
          ...(prep.errCode ? { code: prep.errCode } : {}),
          ...(prep.retryAfterSec ? { retryAfterSec: prep.retryAfterSec } : {}),
          error: prep.error,
        });
      }

      // 后台发放迎新钻石（受国库每小时熔断保护；若触熔断则由 fund-status / 下次登录自动补发）
      ensureStarterFunded(prep.key).catch((e) => {
        if (e?.code !== 'TREASURY_RATE_LIMITED') {
          console.error('[beta] 公测发放迎新钻石失败（下次登录自动补发）:', e?.message || e);
        }
      });

      return reply(200, {
        ok: true,
        code: prep.code,
        sessionToken: prep.token,
        account: prep.account,
        starterDiamonds: Number(STARTER_CKB / DIAMOND_CKB),
        publicBeta: prep.publicBeta,
      });
    }
    if (path === '/api/auth/check' && req.method === 'POST') {
      const ipLimit = checkIpRateLimit('auth_check', clientIp(req), { maxHits: AUTH_IP_LIMIT_CHECK, windowMs: 60_000 });
      if (!ipLimit.ok) return reply( 429, { ok: false, error: ipLimit.error });

      const body = await readJsonBody(req);
      const key = normalizeCodeKey(body.code);
      if (!key) return reply( 400, { ok: false, error: '请先输入邀请码哦' });

      const state = loadState();
      const inv = state.invites[key];
      if (!inv) return reply( 404, { ok: false, error: '没有找到这个邀请码，请核对一下有没有输错' });
      if (inv.status === 'revoked') return reply( 403, { ok: false, error: '这个邀请码已经失效啦' });

      if (inv.status === 'active' && inv.player) {
        return reply( 200, {
          ok: true,
          status: 'active',
          code: inv.code,
          houseName: inv.player.houseName,
        });
      }

      const suggestedName = inv.note ? sanitizeHouseName(`${inv.note}的小屋`) : '';
      return reply( 200, {
        ok: true,
        status: 'new',
        code: inv.code,
        suggestedName,
        starterDiamonds: Number(STARTER_CKB / DIAMOND_CKB),
      });
    }

    if (path === '/api/auth/join' && req.method === 'POST') {
      if (!migrationStatus().legacyLoginAllowed) {
        return reply( 403, { ok: false, error: '内测账号入住已截止，请绑定 JoyID 后继续' });
      }
      const ipLimit = checkIpRateLimit('auth_join', clientIp(req), { maxHits: AUTH_IP_LIMIT_JOIN, windowMs: 60_000 });
      if (!ipLimit.ok) return reply( 429, { ok: false, error: ipLimit.error });

      const body = await readJsonBody(req);
      const key = normalizeCodeKey(body.code);
      if (!key) return reply( 400, { ok: false, error: '请先输入邀请码哦' });

      const houseName = sanitizeHouseName(body.houseName);
      if (!houseName) return reply( 400, { ok: false, error: '给你的小屋起一个好听的名字吧' });

      const pinCheck = validatePin(body.pin);
      if (!pinCheck.ok) return reply( 400, { ok: false, error: pinCheck.error });

      // 先检查状态并生成钱包，写入磁盘（发币成功后再标记 fundedAt；已创建玩家绝不允许无鉴权覆盖暗号）
      const prep = await withState(async (state, markDirty) => {
        const inv = state.invites[key];
        if (!inv) return { code: 404, error: '没有找到这个邀请码，请核对一下有没有输错' };
        if (inv.status === 'revoked') return { code: 403, error: '这个邀请码已经失效啦' };
        if (inv.status === 'active' && inv.player) {
          return {
            code: 409,
            error: inv.player.fundedAt
              ? '这个邀请码已经入住过啦，请直接输入暗号回家'
              : '这个邀请码已经搭好小屋啦，请直接用你刚才设的暗号登录，系统会自动补发迎新钻石',
          };
        }
        if (isHouseNameTaken(state, houseName, key)) {
          return { code: 409, error: '这个小屋名字已经被邻居先用啦，换一个更特别的吧' };
        }

        const wallet = await createPlayerWallet(CKB_RPC);
        const { salt, hash } = await hashPinAsync(pinCheck.pin);
        inv.status = 'active';
        inv.player = {
          houseName,
          pinSalt: salt,
          pinHash: hash,
          privateKey: wallet.privateKey,
          address: wallet.address,
          lock: wallet.lock,
          lockArgs: wallet.lockArgs,
          joinedAt: Date.now(),
          fundedAt: 0,
          fundTxHash: '',
          lastAllowanceAt: 0,
          allowanceCount: 0,
        };
        markDirty();
        return { ok: true };
      });

      if (!prep.ok) return reply( prep.code, { ok: false, error: prep.error });

      // P9：迎新发钻要等链上确认（最长约 90 秒），会超过反代 60 秒超时让入住页拿到 504。
      // 改为后台发放、立即返回会话；ensureStarterFunded 自带落盘预占与幂等，失败时下次登录会自动补发。
      ensureStarterFunded(key).catch((e) => {
        console.error('[beta] 发放迎新钻石失败（下次登录自动补发）:', e?.message || e);
      });

      const issued = await withState((state, markDirty) => {
        const inv = state.invites[key];
        const token = newSessionToken();
        state.sessions[token] = createSessionRecord(key);
        pruneSessions(state, key);
        markDirty();
        auditKeyIssued(inv, 'join');
        return { token, account: playerPayload(inv) };
      });

      return reply( 200, {
        ok: true,
        sessionToken: issued.token,
        account: issued.account,
        starterDiamonds: Number(STARTER_CKB / DIAMOND_CKB),
      });
    }

    if (path === '/api/auth/login' && req.method === 'POST') {
      if (!migrationStatus().legacyLoginAllowed) {
        return reply( 403, { ok: false, error: '内测账号登录已截止，请绑定 JoyID 后继续' });
      }
      const ipLimit = checkIpRateLimit('auth_login', clientIp(req), { maxHits: AUTH_IP_LIMIT_LOGIN, windowMs: 60_000 });
      if (!ipLimit.ok) return reply( 429, { ok: false, error: ipLimit.error });

      const body = await readJsonBody(req);
      const key = normalizeCodeKey(body.code);
      if (!key) return reply( 400, { ok: false, error: '请先输入邀请码哦' });

      const limit = checkPinRateLimit(key);
      if (!limit.ok) return reply( 429, { ok: false, error: limit.error });

      const pin = String(body.pin || '').trim();
      if (!pin) return reply( 400, { ok: false, error: '请输入你的小屋暗号' });

      const state = loadState();
      const inv = state.invites[key];
      if (!inv || inv.status !== 'active' || !inv.player) {
        return reply( 404, { ok: false, error: '这个邀请码还没入住过哦' });
      }

      if (!(await verifyPinAsync(pin, inv.player.pinSalt, inv.player.pinHash))) {
        recordPinFailure(key);
        return reply( 401, { ok: false, error: '小屋暗号不对哦，再想想看（忘了可以让服主帮你重置）' });
      }
      clearPinFailure(key);

      if (!inv.player.fundedAt) {
        // P9：同上，后台补发，不阻塞登录响应
        ensureStarterFunded(key).catch((e) => {
          console.error('[beta] 补发迎新钻石失败:', e?.message || e);
        });
      }

      const issued = await withState((st, markDirty) => {
        const cur = st.invites[key];
        const token = newSessionToken();
        st.sessions[token] = createSessionRecord(key);
        pruneSessions(st, key);
        markDirty();
        auditKeyIssued(cur, 'login');
        return { token, account: playerPayload(cur) };
      });

      return reply( 200, { ok: true, sessionToken: issued.token, account: issued.account });
    }

    // 迎新钻石改为后台上链发放后，join/login 响应里拿不到“是否已到账”。
    // 前端在入住弹窗里轮询这个轻量状态，确认到账后才进主界面，避免玩家一进来看到 0 钻石。
    if (path === '/api/auth/fund-status' && req.method === 'GET') {
      const state = loadState();
      const s = sessionOf(state, req);
      if (!s) return reply(401, { ok: false, error: '登录已失效，请用邀请码重新回家' });
      const player = s.inv.player;
      if (s.inv.authType === 'ccc' && !s.inv.starterEligible && !player.fundedAt) {
        return reply(200, {
          ok: true,
          funded: true,
          eligible: false,
          rateLimited: false,
          retryAfterSec: 0,
          starterDiamonds: 0,
        });
      }
      let rateLimited = false;
      let retryAfterSec = 0;
      if (!player.fundedAt) {
        const guard = getStarterFundGuardStatus ? getStarterFundGuardStatus(state) : null;
        if (guard?.limited && !player.starterFundPendingAt) {
          rateLimited = true;
          retryAfterSec = guard.retryAfterSec;
        } else {
          // 幂等兜底：刷新页面/服务重启后由查询重新触发补发；并发调用会复用在途任务，不会重复打款。
          ensureStarterFunded(s.codeKey).catch((e) => {
            // “正在发放确认中”与国库熔断是正常分支，不刷错误日志
            if (e?.code !== 'TREASURY_RATE_LIMITED' && !/正在发放确认中/.test(e?.message || '')) {
              console.error('[beta] 查询状态时补发迎新钻石失败:', e?.message || e);
            }
          });
        }
      }
      return reply(200, {
        ok: true,
        funded: !!player.fundedAt,
        rateLimited,
        retryAfterSec,
        starterDiamonds: Number(STARTER_CKB / DIAMOND_CKB),
      });
    }

    if (path === '/api/auth/me' && req.method === 'GET') {
      const state = loadState();
      const s = sessionOf(state, req);
      if (!s) return reply( 401, { ok: false, error: '登录已失效，请用邀请码重新回家' });
      auditKeyIssued(s.inv, 'session_restore');
      return reply( 200, { ok: true, account: playerPayload(s.inv) });
    }

    if (path === '/api/auth/change-pin' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const oldPin = String(body.oldPin || '').trim();
      if (!oldPin) return reply( 400, { ok: false, error: '请先输入当前的小屋暗号' });

      const pinCheck = validatePin(body.newPin);
      if (!pinCheck.ok) return reply( 400, { ok: false, error: pinCheck.error });

      const snap = loadState();
      const s0 = sessionOf(snap, req);
      if (!s0) return reply( 401, { ok: false, error: '请先进入你的小屋' });

      const limit = checkPinRateLimit(s0.codeKey);
      if (!limit.ok) return reply( 429, { ok: false, error: limit.error });

      if (!(await verifyPinAsync(oldPin, s0.inv.player.pinSalt, s0.inv.player.pinHash))) {
        recordPinFailure(s0.codeKey);
        return reply( 401, { ok: false, error: '当前小屋暗号不对哦，请再核对一下' });
      }
      clearPinFailure(s0.codeKey);

      const { salt, hash } = await hashPinAsync(pinCheck.pin);
      const out = await withState((state, markDirty) => {
        const s = sessionOf(state, req);
        if (!s) return { code: 401, error: '登录已失效，请重新回家' };
        s.inv.player.pinSalt = salt;
        s.inv.player.pinHash = hash;
        const revokedOthers = revokeSessionsForCode(state, s.codeKey, s.token);
        markDirty();
        return { ok: true, revokedOthers };
      });
      if (!out.ok) return reply( out.code, { ok: false, error: out.error });
      return reply( 200, out);
    }

    if (path === '/api/auth/ccc-challenge' && req.method === 'POST') {
      const ip = clientIp(req);
      const ipLimit = checkIpRateLimit(ip, 'ccc-challenge', AUTH_IP_LIMIT_CHECK);
      if (!ipLimit.ok) return reply(429, { ok: false, error: ipLimit.error });

      const now = Date.now();
      if (cccChallenges.size > 500) pruneCccChallenges(now);
      const challengeId = randomBytes(16).toString('hex');
      const nonce = randomBytes(16).toString('hex');
      const message = `CellCat Wallet Login\nNonce: ${nonce}\nIssuedAt: ${new Date(now).toISOString()}`;
      const expiresAt = now + CCC_CHALLENGE_TTL_MS;
      cccChallenges.set(challengeId, { message, expiresAt });
      return reply(200, { ok: true, challengeId, message, expiresAt });
    }

    if (path === '/api/auth/ccc-login' && req.method === 'POST') {
      if (!ccc) return reply(501, { ok: false, error: '当前服务端未启用 CCC 鉴权' });
      const ip = clientIp(req);
      const ipLimit = checkIpRateLimit(ip, 'ccc-login', AUTH_IP_LIMIT_LOGIN);
      if (!ipLimit.ok) return reply(429, { ok: false, error: ipLimit.error });

      const body = await readJsonBody(req);
      const challengeId = String(body.challengeId || '').trim();
      const address = String(body.address || '').trim();
      const signature = body.signature;
      if (!challengeId || !address || !signature || typeof signature !== 'object') {
        return reply(400, { ok: false, error: '缺少钱包登录签名参数' });
      }

      const ch = cccChallenges.get(challengeId);
      cccChallenges.delete(challengeId);
      if (!ch || ch.expiresAt <= Date.now()) {
        return reply(401, { ok: false, error: '登录签名已过期，请重新连接钱包' });
      }

      let verified = false;
      try {
        verified = await ccc.Signer.verifyMessage(ch.message, signature);
      } catch {
        verified = false;
      }
      if (!verified) {
        return reply(401, { ok: false, error: '钱包签名校验失败，请确认后重试' });
      }

      let addrObj;
      try {
        const client = address.startsWith('ckb1')
          ? new ccc.ClientPublicMainnet()
          : new ccc.ClientPublicTestnet();
        addrObj = await ccc.Address.fromString(address, client);
      } catch {
        return reply(400, { ok: false, error: '钱包地址格式无效' });
      }

      const lock = addrObj.script;
      const norm = normLock || ((s) => String(s || '').toLowerCase());
      const lockArgs = norm(lock.args);
      const codeKey = `ccc:${lockArgs}`;
      const sigSignType = String(signature.signType ?? '');
      const sigIdentity = String(signature.identity ?? '');
      const requestedName = sanitizeHouseName(body.houseName);
      const powChallengeId = String(body.powChallengeId || '').trim();
      const powNonce = body.powNonce;

      let powValid = false;
      if (powChallengeId && powNonce !== undefined) {
        if (!powManager || powManager.difficulty <= 0) {
          powValid = true;
        } else {
          powValid = powManager.consume(powChallengeId, powNonce).ok;
        }
      }

      const out = await withState(async (state, markDirty) => {
        const now = Date.now();
        let inv = state.invites[codeKey];
        if (!inv) {
          inv = Object.values(state.invites || {}).find(
            (x) => x?.authType === 'ccc' && x?.status === 'active' && norm(x?.player?.lockArgs) === lockArgs,
          );
        }

        if (inv) {
          if (
            inv.cccIdentity &&
            (String(inv.cccIdentity.signType ?? '') !== sigSignType ||
              String(inv.cccIdentity.identity ?? '') !== sigIdentity)
          ) {
            return { code: 403, error: '该钱包地址已绑定其他签名身份' };
          }
          if (!inv.cccIdentity) {
            inv.cccIdentity = { signType: sigSignType, identity: sigIdentity };
          }
          // 若老 CCC 账号此前尚未领过迎新钻石，且公测名额充足并通过 PoW，则补发一次；
          // 若此前已获得资格但尚未到账，也触发一次幂等补发。
          let starterFundedQueued = false;
          if (!inv.player?.fundedAt && !inv.player?.starterFundPendingAt) {
            if (inv.starterEligible) {
              starterFundedQueued = true;
            } else {
              const pb = ensurePublicBetaState(state);
              const cutoff = now - PUBLIC_BETA_WINDOW_MS;
              pb.recentJoins = pb.recentJoins.map(Number).filter((ts) => Number.isFinite(ts) && ts > cutoff);
              const canFund =
                pb.enabled &&
                pb.usedSlots < pb.maxSlots &&
                (pb.hourlyLimit <= 0 || pb.recentJoins.length < pb.hourlyLimit) &&
                (!powManager || powManager.difficulty <= 0 || powValid);
              if (canFund) {
                pb.usedSlots += 1;
                pb.recentJoins.push(now);
                inv.starterEligible = true;
                starterFundedQueued = true;
              }
            }
          }
          const token = newSessionToken();
          state.sessions[token] = createSessionRecord(inv.codeKey || codeKey, now);
          pruneSessions(state, now);
          markDirty();
          return {
            ok: true,
            isNew: false,
            starterFundedQueued,
            sessionToken: token,
            account: playerPayload(inv),
          };
        }

        let houseName = requestedName;
        if (houseName) {
          if (isHouseNameTaken(state, houseName)) {
            return { code: 409, error: '这个小屋名字已经被邻居先用啦，换一个更特别的吧' };
          }
        } else {
          houseName = `暖暖小屋-${lockArgs.slice(2, 6).toUpperCase()}`;
          if (isHouseNameTaken(state, houseName)) {
            houseName = `暖暖小屋-${randomBytes(2).toString('hex').toUpperCase()}`;
          }
        }

        // 若公测开放中、未满额且通过了 PoW，则原子扣减公测名额并赠送迎新钻石
        let starterEligible = false;
        const pb = ensurePublicBetaState(state);
        const cutoff = now - PUBLIC_BETA_WINDOW_MS;
        pb.recentJoins = pb.recentJoins.map(Number).filter((ts) => Number.isFinite(ts) && ts > cutoff);
        const canFund =
          pb.enabled &&
          pb.usedSlots < pb.maxSlots &&
          (pb.hourlyLimit <= 0 || pb.recentJoins.length < pb.hourlyLimit) &&
          (!powManager || powManager.difficulty <= 0 || powValid);

        if (canFund) {
          pb.usedSlots += 1;
          pb.recentJoins.push(now);
          starterEligible = true;
        }

        const code = `CCC-${lockArgs.slice(2, 8).toUpperCase()}`;
        const newInv = {
          code,
          codeKey,
          authType: 'ccc',
          status: 'active',
          starterEligible,
          cccIdentity: { signType: sigSignType, identity: sigIdentity },
          createdAt: now,
          activatedAt: now,
          player: {
            houseName,
            address: addrObj.toString(),
            lockArgs,
            lock: {
              codeHash: lock.codeHash,
              hashType: lock.hashType,
              args: lock.args,
            },
            joinedAt: now,
          },
        };
        state.invites[codeKey] = newInv;
        const token = newSessionToken();
        state.sessions[token] = createSessionRecord(codeKey, now);
        pruneSessions(state, now);
        markDirty();
        return {
          ok: true,
          isNew: true,
          starterFundedQueued: starterEligible,
          sessionToken: token,
          account: playerPayload(newInv),
        };
      });

      if (!out.ok) return reply(out.code, { ok: false, error: out.error });

      if (out.starterFundedQueued) {
        ensureStarterFunded(codeKey).catch((e) => {
          if (e?.code !== 'TREASURY_RATE_LIMITED' && !/正在发放确认中/.test(e?.message || '')) {
            console.error('[ccc] 后台补发迎新钻石失败:', e?.message || e);
          }
        });
      }

      return reply(200, {
        ok: true,
        isNew: out.isNew,
        starterFundedQueued: out.starterFundedQueued,
        starterDiamonds: out.starterFundedQueued ? Number(STARTER_CKB / DIAMOND_CKB) : 0,
        sessionToken: out.sessionToken,
        account: out.account,
      });
    }

    if (path === '/api/auth/logout' && req.method === 'POST') {
      const token = bearerToken(req);
      if (token) {
        await withState((state, markDirty) => {
          if (state.sessions[token]) {
            delete state.sessions[token];
            markDirty();
          }
        });
      }
      return reply( 200, { ok: true });
    }

    if (path === '/api/profile/name' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const houseName = sanitizeHouseName(body.houseName);
      if (!houseName) return reply( 400, { ok: false, error: '小屋名字不能为空哦' });

      const out = await withState((state, markDirty) => {
        const s = sessionOf(state, req);
        if (!s) return { code: 401, error: '请先进入你的小屋' };
        if (isHouseNameTaken(state, houseName, s.codeKey)) {
          return { code: 409, error: '这个小屋名字已经被邻居先用啦，换一个更特别的吧' };
        }
        s.inv.player.houseName = houseName;
        markDirty();
        return { ok: true, houseName };
      });
      if (!out.ok) return reply( out.code, { ok: false, error: out.error });
      return reply( 200, out);
    }
    return false;
  };
}
