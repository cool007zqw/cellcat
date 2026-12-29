#!/usr/bin/env node
// 服主邀请码管理命令行
//
// 用法：
//   npm run invite -- gen 5                    生成 5 个邀请码
//   npm run invite -- gen --note 小明          给小明生成 1 个带备注的邀请码
//   npm run invite -- gen 3 --url http://ip:5178  生成并输出可直接发微信的邀请文案
//   npm run invite -- list                     查看所有邀请码与入住状态
//   npm run invite -- revoke 7K4P-9X2M         作废未使用的邀请码
//   npm run invite -- reset-pin 7K4P-9X2M 1234 帮忘记暗号的朋友重置暗号（自动踢出旧会话并清限流）

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DIAMOND_CKB, STARTER_CKB } from './lib/treasury.mjs';

// 默认管理测试网实例（5179 / testnet/data），与 testnet/start.mjs 完全一致。
// 之前 CLI 默认指向根目录 data/beta-state.json，而线上服务读 testnet/data/beta-state.json，
// 两边不是同一份文件 —— 生成的码服务端根本不认识，这就是「邀请码用不了」的根因。
// 要操作本地 devnet，请显式设置 CELLCAT_ADMIN_URL=http://127.0.0.1:5178 与
// CELLCAT_DATA_DIR=<仓库>/data。
//
// 注意：beta-store.mjs 在模块加载时就按 CELLCAT_DATA_DIR 算出 STATE_FILE，
// 所以必须先设好环境变量、再动态 import，静态 import 会被提升而失效。
process.env.CELLCAT_ADMIN_URL ||= 'http://127.0.0.1:5179';
process.env.CELLCAT_DATA_DIR ||= fileURLToPath(new URL('../testnet/data', import.meta.url));
const {
  ADMIN_TOKEN_FILE,
  STATE_FILE,
  clearPinFailure,
  ensurePublicBetaState,
  formatInviteCode,
  getPublicBetaSummary,
  getStarterFundGuardStatus,
  hashPin,
  loadState,
  normalizeCodeKey,
  randomInviteCode,
  revokeSessionsForCode,
  validatePin,
  withState,
} = await import('./lib/beta-store.mjs');

const args = process.argv.slice(2);
const cmd = args[0] || 'help';

function readFlag(name) {
  const idx = args.indexOf(name);
  if (idx < 0) return '';
  return args[idx + 1] || '';
}

function readAdminToken() {
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN.trim();
  if (existsSync(ADMIN_TOKEN_FILE)) {
    try {
      return readFileSync(ADMIN_TOKEN_FILE, 'utf8').trim();
    } catch {
      return '';
    }
  }
  return '';
}

async function callAdminApi(path, { method = 'GET', body } = {}) {
  const token = readAdminToken();
  if (!token) return { offline: true };
  const base = (process.env.CELLCAT_ADMIN_URL || `http://127.0.0.1:${process.env.PORT || 5178}`).replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const headers = { 'x-admin-token': token };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => null);
    if (res.status === 403 && !data?.ok) {
      // 可能是旧 token 或非本机服务，尝试离线兜底前先报错提示
      return { offline: false, ok: false, status: res.status, error: data?.error || '管理令牌校验失败' };
    }
    return { offline: false, ok: res.ok && Boolean(data?.ok), status: res.status, data, error: data?.error };
  } catch {
    return { offline: true };
  } finally {
    clearTimeout(timer);
  }
}

async function cmdGen() {
  const note = readFlag('--note');
  const prefix = readFlag('--prefix') || '';
  const baseUrl = readFlag('--url').replace(/\/+$/, '');
  const countArg = args.slice(1).find((a, i, arr) => !a.startsWith('--') && !arr[i - 1]?.startsWith('--'));
  const count = Math.max(1, Math.min(200, Number(countArg) || 1));

  let created = [];
  let viaServer = false;
  const resp = await callAdminApi('/api/admin/invite/gen', {
    method: 'POST',
    body: { count, prefix, note },
  });
  if (!resp.offline) {
    if (!resp.ok) {
      console.error(resp.error || '通过服务端生成邀请码失败');
      process.exit(1);
    }
    created = resp.data.created || [];
    viaServer = true;
  } else {
    // 离线兜底也必须走跨进程锁：运行中服务端可能同时在写同一份 beta-state.json
    created = await withState((state, markDirty) => {
      const out = [];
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
          note: note || '',
          status: 'unused',
          createdAt: Date.now(),
          player: null,
        };
        out.push(code);
      }
      markDirty();
      return out;
    });
  }

  const modeHint = viaServer
    ? `已通过运行中服务安全同步（${process.env.CELLCAT_ADMIN_URL}）`
    : `已离线写入 ${STATE_FILE}（服务未连接；启动对应实例后即可使用）`;
  console.log(`\n已生成 ${created.length} 个内测邀请码（${modeHint}）：\n`);
  for (const code of created) {
    const suffix = note ? `  (${note})` : '';
    console.log(`  ${code}${suffix}`);
    if (baseUrl) {
      console.log(`    直达链接: ${baseUrl}/?code=${encodeURIComponent(code)}`);
    }
  }
  console.log('\n发给朋友的话术示例：');
  const sample = created[0];
  console.log(`  来帮我内测一个养猫小游戏「暖暖猫舍」吧！${baseUrl ? `\n  打开：${baseUrl}` : ''}`);
  const starterD = Number(STARTER_CKB / DIAMOND_CKB);
  console.log(`  点「推开猫舍大门」，输入你的专属邀请码：${sample}（送 ${starterD} 迎新钻石，免费玩～）\n`);
}

async function cmdList() {
  let rows = [];
  const resp = await callAdminApi('/api/admin/invite/list');
  if (!resp.offline && resp.ok) {
    rows = resp.data.invites || [];
  } else {
    const state = loadState();
    rows = Object.values(state.invites).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  if (!rows.length) {
    console.log('还没有生成任何邀请码。运行：npm run invite -- gen 5');
    return;
  }

  const unused = rows.filter((r) => r.status === 'unused').length;
  const active = rows.filter((r) => r.status === 'active').length;
  console.log(`\n共 ${rows.length} 个邀请码：已入住 ${active} / 未使用 ${unused}\n`);
  console.log('邀请码        状态      备注          小屋名              发钻状态');
  console.log('------------------------------------------------------------------------');
  for (const r of rows) {
    const st = r.status === 'active' ? '已入住' : r.status === 'revoked' ? '已作废' : '未使用';
    const note = (r.note || '-').slice(0, 10).padEnd(10, ' ');
    const house = (r.player?.houseName || '-').slice(0, 14).padEnd(14, ' ');
    const funded = r.player
      ? r.player.fundedAt
        ? `已发(领低保资金${r.player.allowanceCount || 0}次)`
        : '待补发'
      : '-';
    console.log(`${(r.code || '').padEnd(12, ' ')}  ${st.padEnd(6, ' ')}  ${note}  ${house}  ${funded}`);
  }
  console.log('');
}

async function cmdRevoke() {
  const key = normalizeCodeKey(args[1]);
  if (!key) {
    console.error('请提供要作废的邀请码，例如：npm run invite -- revoke 7K4P-9X2M');
    process.exit(1);
  }
  const resp = await callAdminApi('/api/admin/invite/revoke', {
    method: 'POST',
    body: { code: key },
  });
  if (!resp.offline) {
    if (!resp.ok) {
      console.error(resp.error || '作废邀请码失败');
      process.exit(1);
    }
    console.log(`已作废邀请码：${resp.data.code}（已通过运行中服务安全同步）`);
    return;
  }

  const out = await withState((state, markDirty) => {
    const inv = state.invites[key];
    if (!inv) return { error: `找不到邀请码：${formatInviteCode(key)}` };
    if (inv.status === 'active') {
      return { error: `邀请码 ${inv.code} 已被「${inv.player?.houseName}」激活入住，不能直接作废。` };
    }
    inv.status = 'revoked';
    markDirty();
    return { code: inv.code };
  });
  if (out.error) {
    console.error(out.error);
    process.exit(1);
  }
  console.log(`已作废邀请码：${out.code}`);
}

async function cmdResetPin() {
  const key = normalizeCodeKey(args[1]);
  const newPin = args[2];
  if (!key || !newPin) {
    console.error('用法：npm run invite -- reset-pin <邀请码> <新暗号>');
    process.exit(1);
  }
  const v = validatePin(newPin);
  if (!v.ok) {
    console.error(v.error);
    process.exit(1);
  }

  const resp = await callAdminApi('/api/admin/invite/reset-pin', {
    method: 'POST',
    body: { code: key, pin: v.pin },
  });
  if (!resp.offline) {
    if (!resp.ok) {
      console.error(resp.error || '重置暗号失败');
      process.exit(1);
    }
    const { houseName, code, revokedSessions = 0 } = resp.data;
    console.log(
      `已重置「${houseName}」(${code}) 的小屋暗号为：${v.pin}（已踢出 ${revokedSessions} 个旧登录会话并清除错误冷却）`,
    );
    return;
  }

  const { salt, hash } = hashPin(v.pin);
  const out = await withState((state, markDirty) => {
    const inv = state.invites[key];
    if (!inv || !inv.player) return { error: `邀请码 ${formatInviteCode(key)} 不存在或尚未入住。` };
    inv.player.pinSalt = salt;
    inv.player.pinHash = hash;
    const revokedSessions = revokeSessionsForCode(state, key);
    markDirty();
    return { houseName: inv.player.houseName, code: inv.code, revokedSessions };
  });
  if (out.error) {
    console.error(out.error);
    process.exit(1);
  }
  clearPinFailure(key);
  console.log(
    `已重置「${out.houseName}」(${out.code}) 的小屋暗号为：${v.pin}（离线写入，已清理 ${out.revokedSessions} 个旧会话）`,
  );
}

function printBetaStatus(publicBeta, starterFundGuard, powDifficulty, viaServer) {
  const mode = viaServer ? '运行中服务' : '离线文件';
  console.log(`\n公测自助入住配置（${mode}）：`);
  console.log(`  开放状态：${publicBeta.enabled ? '已开放 ✅' : '已关闭 ⏸️'}`);
  console.log(`  总名额池：已入住 ${publicBeta.usedSlots} / 上限 ${publicBeta.maxSlots}（剩余 ${publicBeta.remainingSlots} 席）`);
  console.log(
    `  每小时放流：本小时 ${publicBeta.hourlyUsed} / ${publicBeta.hourlyLimit || '不限'}` +
      (publicBeta.nextHourlySlotSec ? `（约 ${Math.ceil(publicBeta.nextHourlySlotSec / 60)} 分钟后释放）` : ''),
  );
  if (powDifficulty !== undefined) {
    console.log(`  PoW 难度：${powDifficulty} bit（环境变量 PUBLIC_BETA_POW_BITS 可调）`);
  }
  if (starterFundGuard) {
    console.log(
      `  国库发币熔断：本小时已发 ${starterFundGuard.hourlyUsed} / ${starterFundGuard.hourlyLimit || '不限'} 笔` +
        (starterFundGuard.limited ? `（熔断保护中，约 ${Math.ceil(starterFundGuard.retryAfterSec / 60)} 分钟后恢复）` : ''),
    );
  }
  console.log('');
}

async function cmdBeta() {
  const sub = args[1] || 'status';
  if (sub === 'status' || sub === 'show' || sub === 'info') {
    const resp = await callAdminApi('/api/admin/invite/beta-status', { method: 'GET' });
    if (!resp.offline) {
      if (!resp.ok) {
        console.error(resp.error || '查询公测状态失败');
        process.exit(1);
      }
      printBetaStatus(resp.data.publicBeta, resp.data.starterFundGuard, resp.data.powDifficulty, true);
      return;
    }
    const st = loadState({ force: true });
    printBetaStatus(getPublicBetaSummary(st), getStarterFundGuardStatus(st), undefined, false);
    return;
  }

  if (sub === 'set' || sub === 'config') {
    const patch = {};
    if (args.includes('--on') || args.includes('--enable')) patch.enabled = true;
    if (args.includes('--off') || args.includes('--disable')) patch.enabled = false;
    const maxRaw = readFlag('--max');
    if (maxRaw !== '') patch.maxSlots = Number(maxRaw);
    const hourlyRaw = readFlag('--hourly');
    if (hourlyRaw !== '') patch.hourlyLimit = Number(hourlyRaw);
    if (args.includes('--reset-hourly')) patch.resetHourly = true;

    if (!Object.keys(patch).length) {
      console.error('请提供至少一个参数：--max <总名额> | --hourly <每小时上限> | --on | --off | --reset-hourly');
      process.exit(1);
    }

    const resp = await callAdminApi('/api/admin/invite/beta-config', { method: 'POST', body: patch });
    if (!resp.offline) {
      if (!resp.ok) {
        console.error(resp.error || '更新公测配置失败');
        process.exit(1);
      }
      printBetaStatus(resp.data.publicBeta, resp.data.starterFundGuard, resp.data.powDifficulty, true);
      return;
    }

    const out = await withState((state, markDirty) => {
      const pb = ensurePublicBetaState(state);
      if (typeof patch.enabled === 'boolean') pb.enabled = patch.enabled;
      if (patch.maxSlots !== undefined) pb.maxSlots = Math.max(0, Math.floor(patch.maxSlots));
      if (patch.hourlyLimit !== undefined) pb.hourlyLimit = Math.max(0, Math.floor(patch.hourlyLimit));
      if (patch.resetHourly) pb.recentJoins = [];
      markDirty();
      return {
        publicBeta: getPublicBetaSummary(state),
        starterFundGuard: getStarterFundGuardStatus(state),
      };
    });
    printBetaStatus(out.publicBeta, out.starterFundGuard, undefined, false);
    return;
  }

  console.error(`未知子命令：beta ${sub}。可用：beta status | beta set --max 100 --hourly 20 --on|--off`);
  process.exit(1);
}

function cmdHelp() {
  console.log(`
暖暖猫舍 · 内测与公测管理

  npm run invite -- beta                                    查看公测自助入住名额、放流与国库熔断状态
  npm run invite -- beta set --max 100 --hourly 20          调整公测总名额与每小时放流上限（支持 --on / --off）
  npm run invite -- gen [数量] [--note 备注] [--url 网址]   生成定向邀请码（默认 1 个）
  npm run invite -- list                                    查看所有邀请码与入住情况
  npm run invite -- revoke <邀请码>                         作废未使用的邀请码
  npm run invite -- reset-pin <邀请码> <新暗号>              帮朋友重置忘记的小屋暗号（自动下线旧设备）

 默认目标：测试网服务 http://127.0.0.1:5179 + testnet/data（与 node testnet/start.mjs 一致）。
 操作本地 devnet 时先设置 CELLCAT_ADMIN_URL=http://127.0.0.1:5178 和 CELLCAT_DATA_DIR=<仓库>/data。
`);
}

switch (cmd) {
  case 'beta':
    await cmdBeta();
    break;
  case 'gen':
  case 'new':
  case 'create':
    await cmdGen();
    break;
  case 'list':
  case 'ls':
    await cmdList();
    break;
  case 'revoke':
  case 'del':
    await cmdRevoke();
    break;
  case 'reset-pin':
  case 'pin':
    await cmdResetPin();
    break;
  default:
    cmdHelp();
}
