#!/usr/bin/env node
// CellCat 线上玩家数据实时看板（参考 scripts/bots/dashboard.mjs）
//
// 本机通过 SSH 隧道连接 VPS 上的 serve.mjs 管理接口，支持终端实时看板与本地 Web 看板：
//   1) 在本机开一条 SSH 隧道（以实际 VPS 端口为准，devnet 5178 / testnet 5179）：
//        ssh -N -L 5178:127.0.0.1:5178 user@your-vps-ip
//   2) 运行终端实时看板：
//        npm run dashboard -- --token <VPS_ADMIN_TOKEN>
//   3) 或启动本地浏览器 Web 看板（默认 http://127.0.0.1:5188）：
//        npm run dashboard -- --token <VPS_ADMIN_TOKEN> --web
//
// 常用参数：
//   --url <url>        服务端地址（默认 env CELLCAT_ADMIN_URL 或 http://127.0.0.1:5178）
//   --token <token>    管理员令牌（默认 env ADMIN_TOKEN 或读取本机 data/.admin-token）
//   --interval <sec>   刷新间隔秒数（默认 10）
//   --sort <field>     排序字段：recent|assets|wallet|cats|rarity|fish|joined（默认 recent）
//   --filter <kw>      按小屋名 / 邀请码 / 备注过滤
//   --limit <n>        终端最多显示多少名玩家（默认 25，0 表示全部）
//   --no-bots          排除机器人数据（BOT-*），仅看真实玩家
//   --plain            打印一次即退出（不刷屏）
//   --json             输出原始 JSON 快照后退出
//   --web [port]       启动本地 Web Dashboard（默认端口 5188）

import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);

function hasFlag(name) {
  return args.includes(name);
}

function readFlag(name, fallback = '') {
  const idx = args.indexOf(name);
  if (idx < 0 || idx + 1 >= args.length) return fallback;
  const val = args[idx + 1];
  if (val.startsWith('--')) return fallback;
  return val;
}

if (hasFlag('--help') || hasFlag('-h')) {
  console.log(`CellCat 线上玩家数据实时看板

用法:
  npm run dashboard -- [选项]

选项:
  --url <url>        服务端地址（默认 http://127.0.0.1:5178，也可用 CELLCAT_ADMIN_URL）
  --token <token>    ADMIN_TOKEN（也可用环境变量 ADMIN_TOKEN）
  --interval <sec>   终端自动刷新间隔秒数（默认 10）
  --sort <field>     排序：recent | assets | wallet | cats | rarity | fish | joined（默认 recent）
  --filter <kw>      按小屋名称 / 邀请码 / 小屋编号 / 备注过滤
  --limit <n>        终端最多显示行数（默认 25，0 表示全部）
  --no-bots          排除机器人账号（BOT-*），仅统计真实玩家
  --plain            单次打印不刷屏（适合管道/日志）
  --json             输出原始 JSON 后退出
  --web [port]       启动本地 Web Dashboard（默认 5188）

连接 VPS 示例:
  ssh -N -L 5178:127.0.0.1:5178 root@your-vps-ip
  npm run dashboard -- --token <你的_ADMIN_TOKEN>
  npm run dashboard -- --token <你的_ADMIN_TOKEN> --web`);
  process.exit(0);
}

function resolveAdminToken() {
  const fromArg = readFlag('--token', '').trim();
  if (fromArg) return fromArg;
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN.trim();
  const candidates = [
    fileURLToPath(new URL('../data/.admin-token', import.meta.url)),
    fileURLToPath(new URL('../testnet/data/.admin-token', import.meta.url)),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      try {
        const t = readFileSync(p, 'utf8').trim();
        if (t) return t;
      } catch { /* ignore */ }
    }
  }
  return '';
}

const BASE_URL = (readFlag('--url', '') || process.env.CELLCAT_ADMIN_URL || 'http://127.0.0.1:5178').replace(/\/+$/, '');
const ADMIN_TOKEN = resolveAdminToken();
const INTERVAL_SEC = Math.max(2, Number(readFlag('--interval', '10')) || 10);
const SORT_BY = readFlag('--sort', 'recent');
const FILTER_KW = readFlag('--filter', '').trim().toLowerCase();
const LIMIT = Math.max(0, Number(readFlag('--limit', '25')) || 25);
const NO_BOTS = hasFlag('--no-bots');
const PLAIN = hasFlag('--plain');
const JSON_MODE = hasFlag('--json');
const WEB_MODE = hasFlag('--web');
const WEB_PORT = Math.max(1024, Number(readFlag('--web', '5188')) || 5188);

/* ------------------------------ 格式化与排序工具 ------------------------------ */
function displayWidth(str) {
  let w = 0;
  for (const ch of String(str ?? '')) {
    const cp = ch.codePointAt(0) || 0;
    // 简单判断全角字符（CJK/全角符号）占 2 列
    w += cp >= 0x1100 && (cp <= 0x115f || cp === 0x2329 || cp === 0x232a || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe10 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || cp >= 0x1f300) ? 2 : 1;
  }
  return w;
}

function padW(s, targetW) {
  const raw = String(s ?? '');
  let out = '';
  let w = 0;
  for (const ch of raw) {
    const cw = displayWidth(ch);
    if (w + cw > targetW) break;
    out += ch;
    w += cw;
  }
  return out + ' '.repeat(Math.max(0, targetW - w));
}

function fmtDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d${h}h`;
  if (h > 0) return `${h}h${m}m`;
  return `${m}m${s % 60}s`;
}

function fmtAgo(ts, now = Date.now()) {
  if (!ts) return '-';
  const diff = Math.max(0, Math.floor((now - ts) / 1000));
  if (diff < 60) return `${diff}s前`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h前`;
  return `${Math.floor(diff / 86400)}d前`;
}

function sortPlayers(players, sortBy) {
  const list = [...(players || [])];
  list.sort((a, b) => {
    switch (sortBy) {
      case 'assets':
        return (b.totalD || 0) - (a.totalD || 0);
      case 'wallet':
        return (b.walletD || 0) - (a.walletD || 0);
      case 'cats':
        return (b.cats || 0) - (a.cats || 0) || (b.eggs || 0) - (a.eggs || 0);
      case 'rarity':
        return (b.maxRarity || 0) - (a.maxRarity || 0);
      case 'fish':
        return (b.fish || 0) - (a.fish || 0);
      case 'joined':
        return (b.joinedAt || 0) - (a.joinedAt || 0);
      case 'recent':
      default:
        return (b.lastSeenAt || 0) - (a.lastSeenAt || 0) || (b.totalD || 0) - (a.totalD || 0);
    }
  });
  return list;
}

function isBotPlayer(p) {
  const code = String(p?.code || '').toUpperCase();
  const note = String(p?.note || '').toLowerCase();
  return code.startsWith('BOT-') || note === 'bot' || note.includes('[bot]');
}

function summarizePlayers(players, fallbackEco = {}, now = Date.now()) {
  const list = players || [];
  let onlineCount = 0;
  let active24h = 0;
  let totalCats = 0;
  let totalEggs = 0;
  let maxRarity = 0;
  let rareCatCount = 0;
  let totalWalletD = 0;
  let totalLockedD = 0;
  let totalAllowanceCount = 0;
  let totalDailyRewardCount = 0;
  let totalAdoptCount = 0;
  let totalFish = 0;
  let totalPaws = 0;
  for (const p of list) {
    if (p.online) onlineCount++;
    if (p.lastSeenAt > 0 && now - p.lastSeenAt <= 24 * 3600_000) active24h++;
    totalCats += p.cats || 0;
    totalEggs += p.eggs || 0;
    if ((p.maxRarity || 0) > maxRarity) maxRarity = p.maxRarity || 0;
    rareCatCount += p.rareCount || 0;
    totalWalletD += p.walletD || 0;
    totalLockedD += p.lockedD || 0;
    totalAllowanceCount += p.allowanceCount || 0;
    totalDailyRewardCount += p.dailyRewardCount || 0;
    totalAdoptCount += p.adoptCount || 0;
    totalFish += p.fish || 0;
    totalPaws += p.pawCount || 0;
  }
  const round2 = (n) => Math.round(n * 100) / 100;
  return {
    totalPlayers: list.length,
    onlineCount,
    active24h,
    totalCats,
    totalEggs,
    maxRarity,
    rareCatCount,
    avgRarity: fallbackEco.avgRarity ?? 0,
    genDist: fallbackEco.genDist || {},
    totalWalletD: round2(totalWalletD),
    totalLockedD: round2(totalLockedD),
    totalAssetsD: round2(totalWalletD + totalLockedD),
    totalAllowanceCount,
    totalDailyRewardCount,
    totalAdoptCount,
    totalFish,
    totalPaws,
  };
}

function filterPlayers(players, kw, excludeBots = false) {
  return (players || []).filter((p) => {
    if (excludeBots && isBotPlayer(p)) return false;
    if (!kw) return true;
    const hay = `${p.houseName || ''} ${p.code || ''} ${p.houseCode || ''} ${p.note || ''}`.toLowerCase();
    return hay.includes(kw);
  });
}

/* ------------------------------ 拉取服务端数据 ------------------------------ */
async function fetchSnapshot(forceRefresh = false) {
  if (!ADMIN_TOKEN) {
    throw new Error('缺少 ADMIN_TOKEN：请传入 --token <token> 或设置环境变量 ADMIN_TOKEN');
  }
  const url = `${BASE_URL}/api/admin/dashboard${forceRefresh ? '?refresh=1' : ''}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(url, {
      headers: { 'x-admin-token': ADMIN_TOKEN },
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => null);
    if (res.status === 403) {
      throw new Error(`鉴权失败 (403)：${data?.error || '请检查 ADMIN_TOKEN 是否与 VPS 一致，且通过 127.0.0.1 SSH 隧道访问'}`);
    }
    if (res.status === 404) {
      throw new Error('服务端返回 404：VPS 上的 scripts/serve.mjs 尚未更新 /api/admin/dashboard 接口，请部署最新代码后重启服务');
    }
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    return data;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`请求超时 (${url})`);
    }
    if (err?.cause?.code === 'ECONNREFUSED' || String(err?.message || '').includes('ECONNREFUSED')) {
      throw new Error(`无法连接到 ${BASE_URL}（如目标在 VPS，请先执行 ssh -N -L 5178:127.0.0.1:5178 user@vps）`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------ 终端看板渲染 ------------------------------ */
function renderTerminal(snap) {
  const sv = snap.server || {};
  const tr = sv.treasury || {};
  const bt = snap.beta || {};
  const inv = bt.invites || {};
  const ec = snap.economy || {};
  const mk = snap.market || {};
  const pb = bt.publicBeta || {};
  const guard = bt.starterFundGuard || {};
  const now = sv.now || Date.now();
  const basePlayers = NO_BOTS ? (snap.players || []).filter((p) => !isBotPlayer(p)) : (snap.players || []);
  const sum = NO_BOTS ? summarizePlayers(basePlayers, ec, now) : ec;

  const lines = [];
  const rule = '====================================================================================================';
  const dash = '----------------------------------------------------------------------------------------------------';

  lines.push(rule);
  lines.push(
    ` CellCat 线上玩家实时看板${NO_BOTS ? '(仅真实玩家)' : ''}  |  运行 ${fmtDuration(sv.uptimeSec)}  |  区块 #${sv.tipBlock ?? '-'}  |  在线 ${sum.onlineCount ?? 0}/${sum.totalPlayers ?? 0}人  |  聚合 ${snap.buildMs ?? 0}ms`,
  );
  lines.push(rule);
  lines.push(
    ` [生态大盘] 猫:${sum.totalCats ?? 0} 蛋:${sum.totalEggs ?? 0} | 世代:${NO_BOTS ? '(已过滤Bot)' : JSON.stringify(ec.genDist || {})} | ${NO_BOTS ? '' : `稀有均:${ec.avgRarity ?? 0} `}最高:${sum.maxRarity ?? 0} (稀有猫:${sum.rareCatCount ?? 0})`,
  );
  lines.push(
    ` [资金流动] 玩家总资产:${sum.totalAssetsD ?? 0}💎 (钱包:${sum.totalWalletD ?? 0} 锁仓:${sum.totalLockedD ?? 0}) | 金库:${tr.balanceDiamonds ?? '-'}💎(${tr.ok ? 'OK' : 'WARN'}) | 低保:${sum.totalAllowanceCount ?? 0}次 每日奖:${sum.totalDailyRewardCount ?? 0}次`,
  );
  lines.push(
    ` [集市社交] 挂单:${mk.listingsCount ?? 0}只 地板:${mk.floorPriceD ?? '-'}💎 总挂单:${mk.totalListedD ?? 0}💎 | 领养:${sum.totalAdoptCount ?? 0} 小鱼干:${sum.totalFish ?? 0} 爪印:${sum.totalPaws ?? 0}`,
  );
  lines.push(
    ` [内测防线] 邀请码:${inv.active ?? 0}活/${inv.unused ?? 0}闲/${inv.revoked ?? 0}废 | 公测:${pb.enabled ? `开启(${pb.slotsUsed ?? 0}/${pb.maxSlots ?? '∞'})` : '关闭'} PoW:${bt.powDifficulty ?? '-'} | 迎新熔断:${guard.tripped ? 'TRIPPED' : '正常'}`,
  );
  lines.push(dash);
  lines.push(' 状 小屋名称         邀请码     钱包💎    锁仓💎    总资产💎   猫/蛋  最高稀  鱼   陪/串  低/奖  最近活跃');

  const filtered = filterPlayers(basePlayers, FILTER_KW, false);
  const sorted = sortPlayers(filtered, SORT_BY);
  const shown = LIMIT > 0 ? sorted.slice(0, LIMIT) : sorted;

  if (!shown.length) {
    lines.push('   (暂无符合条件的已入住玩家)');
  } else {
    for (const p of shown) {
      const dot = p.online ? '●' : '○';
      const errTag = p.chainOk === false ? '!' : '';
      lines.push(
        ` ${dot}  ${padW(p.houseName, 16)} ${padW(p.code, 10)} ${padW(p.walletD + errTag, 9)} ${padW(p.lockedD, 9)} ${padW(p.totalD, 10)} ${padW(`${p.cats}/${p.eggs}`, 6)} ${padW(p.maxRarity || 0, 7)} ${padW(p.fish ?? 0, 4)} ${padW(`${p.careToday ?? 0}/${p.visitToday ?? 0}`, 6)} ${padW(`${p.allowanceCount ?? 0}/${p.dailyRewardCount ?? 0}`, 6)} ${fmtAgo(p.lastSeenAt, now)}`,
      );
    }
    if (sorted.length > shown.length) {
      lines.push(`   ... 还有 ${sorted.length - shown.length} 名玩家未显示（可用 --limit 0 查看全部）`);
    }
  }

  lines.push(dash);
  const topListings = mk.topListings || [];
  if (topListings.length) {
    const preview = topListings
      .slice(0, 5)
      .map((l) => `${l.houseName}(${l.nickname || `Gen${l.generation}`}:${l.priceD}💎/R${l.rarity})`)
      .join(' | ');
    lines.push(` [集市低价] ${preview}`);
  } else {
    lines.push(' [集市低价] (当前暂无挂单)');
  }
  lines.push(rule);
  lines.push(
    ` 目标: ${BASE_URL} | 排序: ${SORT_BY}${FILTER_KW ? ` | 过滤: "${FILTER_KW}"` : ''} | 更新: ${new Date(snap.generatedAt || now).toLocaleTimeString()} (Ctrl+C 退出)`,
  );

  const out = lines.join('\n') + '\n';
  if (!PLAIN && process.stdout.isTTY) {
    process.stdout.write('\x1b[2J\x1b[H' + out);
  } else {
    process.stdout.write('\n' + out);
  }
}

/* ------------------------------ 本地 Web Dashboard ------------------------------ */
const WEB_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>CellCat VPS 玩家实时看板</title>
<style>
  :root {
    --bg: #0f1117; --card: #171a23; --card2: #1e222e; --border: #2a2f3d;
    --text: #e8ecf4; --muted: #8b95ab; --accent: #f59e0b; --green: #22c55e;
    --red: #ef4444; --blue: #38bdf8; --purple: #a78bfa;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", sans-serif; background: var(--bg); color: var(--text); font-size: 14px; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--border); background: var(--card); position: sticky; top: 0; z-index: 10; }
  .title { font-size: 17px; font-weight: 700; display: flex; align-items: center; gap: 10px; }
  .badge { font-size: 12px; padding: 2px 8px; border-radius: 999px; background: var(--card2); border: 1px solid var(--border); color: var(--muted); }
  .badge.ok { color: var(--green); border-color: rgba(34,197,94,.35); }
  .badge.warn { color: var(--red); border-color: rgba(239,68,68,.35); }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  input, select, button { background: var(--card2); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 6px 10px; font-size: 13px; }
  button { cursor: pointer; font-weight: 600; }
  button:hover { border-color: var(--accent); }
  .toggle-label { display: inline-flex; align-items: center; gap: 6px; background: var(--card2); border: 1px solid var(--border); border-radius: 8px; padding: 5px 10px; font-size: 13px; cursor: pointer; user-select: none; }
  .toggle-label.active { border-color: var(--accent); color: var(--accent); }
  .toggle-label input { margin: 0; accent-color: var(--accent); cursor: pointer; }
  main { max-width: 1400px; margin: 0 auto; padding: 18px 20px 40px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 18px; }
  .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
  .kpi .label { color: var(--muted); font-size: 12px; margin-bottom: 6px; }
  .kpi .val { font-size: 22px; font-weight: 700; }
  .kpi .sub { color: var(--muted); font-size: 12px; margin-top: 6px; line-height: 1.4; }
  .panel { background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; margin-bottom: 18px; }
  .panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--border); }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); white-space: nowrap; }
  th { color: var(--muted); font-weight: 600; background: var(--card2); cursor: pointer; user-select: none; }
  tr:hover td { background: rgba(255,255,255,.03); }
  tr.selected td { background: rgba(245,158,11,.08); }
  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
  .dot.on { background: var(--green); box-shadow: 0 0 6px var(--green); }
  .dot.off { background: #4b5563; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; padding: 16px; }
  .cat-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 8px; background: var(--card2); border: 1px solid var(--border); margin: 4px 6px 0 0; font-size: 12px; }
  .err-banner { background: rgba(239,68,68,.12); border: 1px solid rgba(239,68,68,.4); color: #fecaca; padding: 10px 14px; border-radius: 10px; margin-bottom: 14px; display: none; }
</style>
</head>
<body>
<header>
  <div class="title">
    <span>🐱 CellCat VPS 玩家看板</span>
    <span id="statusBadge" class="badge">加载中...</span>
    <span id="metaBadge" class="badge mono">-</span>
  </div>
  <div class="controls">
    <input id="search" type="search" placeholder="搜索小屋名 / 邀请码 / 备注..." />
    <select id="sortSel">
      <option value="recent">按最近活跃</option>
      <option value="assets">按总资产 💎</option>
      <option value="wallet">按钱包余额 💎</option>
      <option value="cats">按猫数量</option>
      <option value="rarity">按最高稀有度</option>
      <option value="fish">按小鱼干 🐟</option>
      <option value="joined">按入住时间</option>
    </select>
    <label id="botToggleLabel" class="toggle-label" title="切换是否包含 BOT-* 机器人账号的统计与列表">
      <input id="includeBots" type="checkbox" checked />
      <span id="botToggleText">包含机器人</span>
    </label>
    <button id="refreshBtn">立即刷新</button>
  </div>
</header>
<main>
  <div id="errBox" class="err-banner"></div>
  <section class="grid" id="kpiGrid"></section>
  <section class="panel" id="detailPanel" style="display:none">
    <div class="panel-head">
      <strong id="detailTitle">玩家详情</strong>
      <button onclick="selectedCode=null;renderDetail()">关闭</button>
    </div>
    <div id="detailBody" class="detail-grid"></div>
  </section>
  <section class="panel">
    <div class="panel-head">
      <strong>玩家列表 (<span id="playerCount">0</span>)</strong>
      <span class="badge" id="marketLine">集市加载中...</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>状态</th><th>小屋名称</th><th>邀请码</th><th>钱包 💎</th><th>锁仓 💎</th><th>总资产 💎</th>
            <th>猫 / 蛋</th><th>最高稀有</th><th>小鱼干</th><th>今日陪/串</th><th>爪印</th><th>低保/每日奖</th><th>最近活跃</th>
          </tr>
        </thead>
        <tbody id="tbody"></tbody>
      </table>
    </div>
  </section>
</main>
<script>
let snap = null;
let selectedCode = null;
const fmtAgo = (ts, now) => {
  if (!ts) return '-';
  const d = Math.max(0, Math.floor((now - ts) / 1000));
  if (d < 60) return d + 's 前';
  if (d < 3600) return Math.floor(d / 60) + 'm 前';
  if (d < 86400) return Math.floor(d / 3600) + 'h 前';
  return Math.floor(d / 86400) + 'd 前';
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const isBot = (p) => {
  const c = String(p?.code || '').toUpperCase();
  const n = String(p?.note || '').toLowerCase();
  return c.startsWith('BOT-') || n === 'bot' || n.includes('[bot]');
};

function render() {
  if (!snap) return;
  const sv = snap.server || {}, tr = sv.treasury || {}, bt = snap.beta || {}, inv = bt.invites || {}, ec = snap.economy || {}, mk = snap.market || {}, pb = bt.publicBeta || {};
  const now = sv.now || Date.now();
  const includeBots = document.getElementById('includeBots').checked;
  const botCount = (snap.players || []).filter(isBot).length;
  const lbl = document.getElementById('botToggleLabel');
  lbl.className = 'toggle-label' + (includeBots ? '' : ' active');
  document.getElementById('botToggleText').textContent = includeBots ? '包含机器人 (' + botCount + ')' : '已排除机器人 (' + botCount + ')';

  const basePlayers = includeBots ? (snap.players || []) : (snap.players || []).filter((p) => !isBot(p));
  let sum = ec;
  let active24h = bt.activePlayers24h ?? 0;
  if (!includeBots) {
    let onlineCount = 0, totalCats = 0, totalEggs = 0, maxRarity = 0, rareCatCount = 0;
    let totalWalletD = 0, totalLockedD = 0, totalAllowanceCount = 0, totalDailyRewardCount = 0;
    active24h = 0;
    for (const p of basePlayers) {
      if (p.online) onlineCount++;
      if (p.lastSeenAt > 0 && now - p.lastSeenAt <= 24 * 3600_000) active24h++;
      totalCats += p.cats || 0;
      totalEggs += p.eggs || 0;
      if ((p.maxRarity || 0) > maxRarity) maxRarity = p.maxRarity || 0;
      rareCatCount += p.rareCount || 0;
      totalWalletD += p.walletD || 0;
      totalLockedD += p.lockedD || 0;
      totalAllowanceCount += p.allowanceCount || 0;
      totalDailyRewardCount += p.dailyRewardCount || 0;
    }
    const r2 = (n) => Math.round(n * 100) / 100;
    sum = {
      totalPlayers: basePlayers.length,
      onlineCount,
      totalCats,
      totalEggs,
      maxRarity,
      rareCatCount,
      totalWalletD: r2(totalWalletD),
      totalLockedD: r2(totalLockedD),
      totalAssetsD: r2(totalWalletD + totalLockedD),
      totalAllowanceCount,
      totalDailyRewardCount,
    };
  }

  const badge = document.getElementById('statusBadge');
  badge.textContent = sv.chainReachable && tr.ok ? '节点 & 金库正常' : '服务异常/告警';
  badge.className = 'badge ' + (sv.chainReachable && tr.ok ? 'ok' : 'warn');
  document.getElementById('metaBadge').textContent = '区块 #' + (sv.tipBlock ?? '-') + ' · 聚合 ' + (snap.buildMs ?? 0) + 'ms';

  const kpis = [
    { label: includeBots ? '在线 / 总玩家' : '在线 / 真实玩家', val: (sum.onlineCount ?? 0) + ' / ' + (sum.totalPlayers ?? 0), sub: '24h 活跃: ' + active24h + (includeBots ? ' · 有效会话: ' + (bt.activeSessions ?? 0) : ' · 已过滤机器人') },
    { label: '猫群与蛋', val: (sum.totalCats ?? 0) + ' 猫 / ' + (sum.totalEggs ?? 0) + ' 蛋', sub: (includeBots ? '稀有均 ' + (ec.avgRarity ?? 0) + ' · ' : '') + '最高 ' + (sum.maxRarity ?? 0) + ' · 稀有猫 ' + (sum.rareCatCount ?? 0) },
    { label: '玩家总资产', val: (sum.totalAssetsD ?? 0) + ' 💎', sub: '钱包 ' + (sum.totalWalletD ?? 0) + ' 💎 · 锁仓 ' + (sum.totalLockedD ?? 0) + ' 💎' },
    { label: '金库余额', val: (tr.balanceDiamonds ?? '-') + ' 💎', sub: '低保发放 ' + (sum.totalAllowanceCount ?? 0) + ' 次 · 每日奖 ' + (sum.totalDailyRewardCount ?? 0) + ' 次' },
    { label: '邀请码与公测', val: (inv.active ?? 0) + ' 活 / ' + (inv.unused ?? 0) + ' 闲', sub: '公测: ' + (pb.enabled ? '开(' + (pb.slotsUsed ?? 0) + '/' + (pb.maxSlots ?? '∞') + ')' : '关') + ' · PoW ' + (bt.powDifficulty ?? '-') },
  ];
  document.getElementById('kpiGrid').innerHTML = kpis.map((k) =>
    '<div class="kpi"><div class="label">' + esc(k.label) + '</div><div class="val">' + esc(k.val) + '</div><div class="sub">' + esc(k.sub) + '</div></div>'
  ).join('');

  document.getElementById('marketLine').textContent =
    '集市挂单: ' + (mk.listingsCount ?? 0) + ' 只 · 地板价: ' + (mk.floorPriceD ?? '-') + ' 💎 · 总挂单: ' + (mk.totalListedD ?? 0) + ' 💎';

  const kw = document.getElementById('search').value.trim().toLowerCase();
  const sortBy = document.getElementById('sortSel').value;
  let list = basePlayers.filter((p) => !kw || (p.houseName + ' ' + p.code + ' ' + p.houseCode + ' ' + (p.note || '')).toLowerCase().includes(kw));
  list.sort((a, b) => {
    if (sortBy === 'assets') return b.totalD - a.totalD;
    if (sortBy === 'wallet') return b.walletD - a.walletD;
    if (sortBy === 'cats') return b.cats - a.cats || b.eggs - a.eggs;
    if (sortBy === 'rarity') return b.maxRarity - a.maxRarity;
    if (sortBy === 'fish') return b.fish - a.fish;
    if (sortBy === 'joined') return b.joinedAt - a.joinedAt;
    return b.lastSeenAt - a.lastSeenAt || b.totalD - a.totalD;
  });
  document.getElementById('playerCount').textContent = list.length;

  document.getElementById('tbody').innerHTML = list.map((p) =>
    '<tr class="' + (selectedCode === p.code ? 'selected' : '') + '" data-code="' + esc(p.code) + '">' +
    '<td><span class="dot ' + (p.online ? 'on' : 'off') + '"></span>' + (p.online ? '在线' : '离线') + '</td>' +
    '<td><strong>' + esc(p.houseName) + '</strong>' + (p.note ? ' <span class="badge">' + esc(p.note) + '</span>' : '') + '</td>' +
    '<td class="mono">' + esc(p.code) + '</td>' +
    '<td class="mono">' + p.walletD + '</td>' +
    '<td class="mono">' + p.lockedD + '</td>' +
    '<td class="mono"><strong>' + p.totalD + '</strong></td>' +
    '<td class="mono">' + p.cats + ' / ' + p.eggs + '</td>' +
    '<td class="mono">' + (p.maxRarity || 0) + '</td>' +
    '<td class="mono">' + p.fish + '</td>' +
    '<td class="mono">' + p.careToday + ' / ' + p.visitToday + '</td>' +
    '<td class="mono">' + p.pawCount + '</td>' +
    '<td class="mono">' + p.allowanceCount + ' / ' + p.dailyRewardCount + '</td>' +
    '<td>' + fmtAgo(p.lastSeenAt, now) + '</td>' +
    '</tr>'
  ).join('');

  document.querySelectorAll('#tbody tr').forEach((trEl) => {
    trEl.onclick = () => { selectedCode = trEl.dataset.code; render(); renderDetail(); };
  });
  renderDetail();
}

function renderDetail() {
  const panel = document.getElementById('detailPanel');
  if (!selectedCode || !snap) { panel.style.display = 'none'; return; }
  const p = (snap.players || []).find((x) => x.code === selectedCode);
  if (!p) { panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  document.getElementById('detailTitle').textContent = p.houseName + ' (' + p.code + ' · 小屋编号 ' + p.houseCode + ')';
  const catsHtml = (p.topCats || []).length
    ? p.topCats.map((c) => '<span class="cat-pill">🐱 ' + esc(c.nickname || '未命名') + ' · Gen' + c.generation + ' · 稀有 ' + c.rarity + ' · 繁育 ' + c.breedCount + '/8</span>').join('')
    : '<span style="color:var(--muted)">暂无猫咪</span>';
  document.getElementById('detailBody').innerHTML =
    '<div><div class="kpi"><div class="label">资产与链上状态</div><div class="sub">钱包: ' + p.walletD + ' 💎<br>锁仓: ' + p.lockedD + ' 💎<br>总资产: ' + p.totalD + ' 💎<br>Gen0 猫: ' + p.gen0Count + ' · 最高世代: Gen' + p.maxGen + '</div></div></div>' +
    '<div><div class="kpi"><div class="label">社交与日常</div><div class="sub">领养次数: ' + p.adoptCount + '<br>图鉴解锁: ' + p.albumCount + ' · 留言板: ' + p.guestbookCount + '<br>窗景主题: ' + esc(p.windowTheme) + '<br>入住时间: ' + (p.joinedAt ? new Date(p.joinedAt).toLocaleString() : '-') + '</div></div></div>' +
    '<div style="grid-column: 1 / -1;"><div class="kpi"><div class="label">最高稀有度猫咪 (Top 5)</div><div>' + catsHtml + '</div></div></div>';
}

async function load(force = false) {
  const errBox = document.getElementById('errBox');
  try {
    const res = await fetch('/api/snapshot' + (force ? '?refresh=1' : ''));
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || '加载失败');
    errBox.style.display = 'none';
    snap = data;
    render();
  } catch (e) {
    errBox.textContent = '⚠ ' + (e.message || e);
    errBox.style.display = 'block';
  }
}

document.getElementById('search').oninput = render;
document.getElementById('sortSel').onchange = render;
document.getElementById('includeBots').onchange = render;
document.getElementById('refreshBtn').onclick = () => load(true);
load();
setInterval(() => load(false), ${INTERVAL_SEC * 1000});
</script>
</body>
</html>`;

async function startWebDashboard() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${WEB_PORT}`);
    if (url.pathname === '/api/snapshot') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const snap = await fetchSnapshot(force);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify(snap));
      } catch (e) {
        res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e?.message || '拉取失败' }));
      }
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(WEB_HTML);
  });

  server.listen(WEB_PORT, '127.0.0.1', () => {
    console.log(`✅ CellCat 本地 Web Dashboard 已启动: http://127.0.0.1:${WEB_PORT}`);
    console.log(`   数据源: ${BASE_URL}/api/admin/dashboard (每 ${INTERVAL_SEC}s 自动刷新)`);
  });
}

/* ------------------------------ 主入口 ------------------------------ */
async function main() {
  if (WEB_MODE) {
    await startWebDashboard();
    return;
  }

  if (JSON_MODE) {
    const snap = await fetchSnapshot(true);
    console.log(JSON.stringify(snap, null, 2));
    return;
  }

  const runOnce = async () => {
    try {
      const snap = await fetchSnapshot(false);
      renderTerminal(snap);
    } catch (e) {
      console.error(`[Dashboard 错误] ${e?.message || e}`);
      if (PLAIN) process.exitCode = 1;
    }
  };

  await runOnce();
  if (PLAIN) return;

  setInterval(runOnce, INTERVAL_SEC * 1000);
}

main().catch((e) => {
  console.error(e?.message || e);
  process.exit(1);
});
