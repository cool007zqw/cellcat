// 真环境 Bot HTTP API 客户端与邀请码名册管理（直连 serve.mjs）

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  normalizeCodeKey,
  randomInviteCode,
  withState,
} from '../lib/beta-store.mjs';

export class ApiClient {
  constructor(baseUrl, sessionToken = '') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.sessionToken = sessionToken;
  }

  async req(path, { method = 'GET', body, timeoutMs = 45_000 } = {}) {
    const headers = {};
    if (this.sessionToken) headers.authorization = `Bearer ${this.sessionToken}`;
    if (body !== undefined) headers['content-type'] = 'application/json';

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const t0 = Date.now();
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text.slice(0, 300) };
      }
      return {
        ok: res.ok,
        status: res.status,
        data: json,
        ms: Date.now() - t0,
      };
    } catch (e) {
      return {
        ok: false,
        status: 0,
        data: { error: e?.name === 'AbortError' ? `HTTP超时(${timeoutMs}ms)` : e?.message || String(e) },
        ms: Date.now() - t0,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  getConfig() {
    return this.req('/api/config');
  }
  getListings() {
    return this.req('/listings');
  }
  addListing(item) {
    return this.req('/listings', { method: 'POST', body: { op: 'add', item } });
  }
  removeListing(key) {
    return this.req('/listings', { method: 'POST', body: { op: 'remove', key } });
  }
  join({ code, houseName, pin }) {
    return this.req('/api/auth/join', { method: 'POST', body: { code, houseName, pin }, timeoutMs: 120_000 });
  }
  login({ code, pin }) {
    return this.req('/api/auth/login', { method: 'POST', body: { code, pin }, timeoutMs: 120_000 });
  }
  claimAllowance() {
    return this.req('/api/allowance', { method: 'POST', timeoutMs: 120_000 });
  }
  claimDailyReward() {
    return this.req('/api/social/daily-reward', { method: 'POST', body: {}, timeoutMs: 120_000 });
  }
  getSocialState() {
    return this.req('/api/social/state');
  }
  careCat({ dnaHex, action, diaryText, mood }) {
    return this.req('/api/social/care', { method: 'POST', body: { dnaHex, action, diaryText, mood } });
  }
  getNeighbors() {
    return this.req('/api/social/neighbors');
  }
  getHouse(lockArgs) {
    return this.req(`/api/social/house?lockArgs=${encodeURIComponent(lockArgs)}`);
  }
  visitHouse({ targetLockArgs, note }) {
    return this.req('/api/social/visit', { method: 'POST', body: { targetLockArgs, note } });
  }
  recordAdopt(txHash) {
    return this.req('/api/social/adopt/record', { method: 'POST', body: { txHash } });
  }
  recordGift(payload) {
    return this.req('/api/social/gift', { method: 'POST', body: payload });
  }
  openGift(id) {
    return this.req('/api/social/gift/open', { method: 'POST', body: { id } });
  }
}

/**
 * 为机器人军团准备/复用邀请码（写入 beta-store.mjs，带 BOT 前缀，持久化到 rosterFile 便于重启复用）
 */
export async function ensureBotRoster(rosterFile, specs, { fresh = false, protocol = '' } = {}) {
  let saved = {};
  if (existsSync(rosterFile)) {
    try {
      const parsed = JSON.parse(readFileSync(rosterFile, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        saved = parsed;
        // fresh 只清空邀请码、保留其它 Bot 条目，避免 --bots 2 把 10 人名册冲掉
        if (fresh) {
          for (const k of Object.keys(saved)) {
            if (k !== '__protocol__' && saved[k] && typeof saved[k] === 'object') delete saved[k].code;
          }
        }
      }
    } catch {
      saved = {};
    }
  }

  const results = [];
  await withState((state, markDirty) => {
    for (const spec of specs) {
      const existing = saved[spec.id];
      if (existing?.code) {
        const key = normalizeCodeKey(existing.code);
        const inv = state.invites[key];
        if (inv && inv.status !== 'revoked') {
          results.push({ ...spec, code: inv.code, pin: existing.pin || '2026', isNew: inv.status !== 'active' });
          continue;
        }
      }

      let code = '';
      let key = '';
      for (let tries = 0; tries < 80; tries++) {
        code = randomInviteCode('BOT', 4);
        key = normalizeCodeKey(code);
        if (!state.invites[key]) break;
      }
      state.invites[key] = {
        code,
        note: `Bot:${spec.role}:${spec.id}`,
        status: 'unused',
        createdAt: Date.now(),
        player: null,
      };
      markDirty();
      const pin = '2026';
      // 小屋名在服务端全局唯一；协议升级重建名册时旧账号仍占着原名，给新账号加码后缀避免 409
      const uniqueHouseName = `${spec.houseName}-${code.slice(-4)}`;
      saved[spec.id] = { code, pin, houseName: uniqueHouseName, role: spec.role };
      results.push({ ...spec, houseName: uniqueHouseName, code, pin, isNew: true });
    }
  });

  // 协议指纹：合约升级（cfg scriptHash 变化）后旧账号的领养次数/资产会卡住新协议 bot，需换新号
  if (protocol) saved.__protocol__ = protocol;
  mkdirSync(dirname(rosterFile), { recursive: true });
  writeFileSync(rosterFile, JSON.stringify(saved, null, 2) + '\n', 'utf8');
  return results;
}
