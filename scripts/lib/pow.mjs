// 轻量级 Proof-of-Work（SHA-256 前导零）人机验证模块。
// 零外部依赖，仅用 Node 内置 crypto；用于公测主页自助注册防脚本批量刷号。
// 挑战一次性有效（用后即毁，防重放），内存存储并自动清理过期条目。

import { createHash, randomBytes } from 'node:crypto';

export const DEFAULT_POW_BITS = Math.max(
  0,
  Math.min(26, Number(process.env.PUBLIC_BETA_POW_BITS ?? 18)),
);
export const POW_TTL_MS = Math.max(
  30_000,
  Number(process.env.PUBLIC_BETA_POW_TTL_MS || 3 * 60_000),
);
const MAX_CHALLENGES = 2000;

/** 检查 Buffer 的前 bits 个二进制位是否全为 0 */
export function hasLeadingZeroBits(buf, bits) {
  if (bits <= 0) return true;
  const fullBytes = bits >> 3;
  const remBits = bits & 7;
  if (fullBytes > buf.length) return false;
  for (let i = 0; i < fullBytes; i++) {
    if (buf[i] !== 0) return false;
  }
  if (remBits > 0) {
    if (fullBytes >= buf.length) return false;
    const mask = (0xff << (8 - remBits)) & 0xff;
    if ((buf[fullBytes] & mask) !== 0) return false;
  }
  return true;
}

/** 校验给定 salt 与 nonce 的 SHA-256 摘要是否满足前导零位数要求 */
export function verifyPowSolution(salt, nonce, difficulty) {
  if (difficulty <= 0) return true;
  const s = String(salt || '');
  const n = String(nonce ?? '');
  if (!s || !n || n.length > 64) return false;
  const digest = createHash('sha256').update(`${s}:${n}`).digest();
  return hasLeadingZeroBits(digest, difficulty);
}

/** 在 Node 侧求解 PoW（主要供自动化测试使用） */
export function solvePow(salt, difficulty) {
  if (difficulty <= 0) return '0';
  for (let n = 0; ; n++) {
    const nonce = String(n);
    if (verifyPowSolution(salt, nonce, difficulty)) return nonce;
  }
}

/** 创建带过期与防重放的 PoW 挑战管理器 */
export function createPowManager({
  difficulty = DEFAULT_POW_BITS,
  ttlMs = POW_TTL_MS,
  nowFn = () => Date.now(),
} = {}) {
  const challenges = new Map();

  function prune(now) {
    for (const [id, rec] of challenges.entries()) {
      if (now >= rec.expiresAt) challenges.delete(id);
    }
    if (challenges.size > MAX_CHALLENGES) {
      const overflow = challenges.size - MAX_CHALLENGES;
      let removed = 0;
      for (const id of challenges.keys()) {
        challenges.delete(id);
        if (++removed >= overflow) break;
      }
    }
  }

  function issue() {
    const now = nowFn();
    prune(now);
    const challengeId = randomBytes(12).toString('hex');
    const salt = randomBytes(16).toString('hex');
    const expiresAt = now + ttlMs;
    const diff = Math.max(0, Math.min(26, Number(difficulty) || 0));
    challenges.set(challengeId, { salt, difficulty: diff, expiresAt });
    return { challengeId, salt, difficulty: diff, expiresAt };
  }

  /**
   * 校验并一次性消费挑战。无论成功还是解错（只要 challengeId 命中）都立即销毁，
   * 避免攻击者反复复用同一个挑战做试探。
   */
  function consume(challengeId, nonce) {
    const now = nowFn();
    const id = String(challengeId || '').trim();
    if (!id) return { ok: false, error: '缺少安全验证凭证，请重试一次' };
    const rec = challenges.get(id);
    if (!rec) return { ok: false, error: '安全验证已失效或已使用，请重新点击入住' };
    challenges.delete(id);
    if (now >= rec.expiresAt) {
      return { ok: false, error: '安全验证已超时，请重新点击入住' };
    }
    if (!verifyPowSolution(rec.salt, nonce, rec.difficulty)) {
      return { ok: false, error: '安全验证未通过，请重新点击入住' };
    }
    return { ok: true };
  }

  return {
    issue,
    consume,
    get difficulty() {
      return Math.max(0, Math.min(26, Number(difficulty) || 0));
    },
    size: () => challenges.size,
  };
}
