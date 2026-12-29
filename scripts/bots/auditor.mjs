// 实时审计对账器 + JSONL 事件落盘 + Markdown 体检报告生成

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unhex } from '../../web/catdata.js';
import { evaluateCat } from './personas.mjs';
import { getBalance, getLiveCell, listCatsAndEggs, tipNumber, toDiamonds } from './chain-ops.mjs';

const SEV_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 };
// tipNumber() 等 RPC 返回 BigInt；落盘时必须转换，否则整条审计/报告序列化会失败
const bigintSafe = (_key, value) => (typeof value === 'bigint' ? value.toString() : value);

export function normalizeErrorSig(msg) {
  const s = String(msg || 'unknown')
    .replace(/0x[0-9a-fA-F]{12,}/g, '0x<HEX>')
    .replace(/\b\d{5,}\b/g, '<NUM>')
    .replace(/\s+/g, ' ')
    .trim();
  return s.slice(0, 140);
}

export class Auditor {
  constructor({ runDir, baseUrl, rpcUrl, cfg }) {
    this.runDir = runDir;
    this.baseUrl = baseUrl;
    this.rpcUrl = rpcUrl;
    this.cfg = cfg;
    this.startedAt = Date.now();

    mkdirSync(runDir, { recursive: true });
    this.eventsFile = join(runDir, 'events.jsonl');
    this.snapshotsFile = join(runDir, 'snapshots.jsonl');
    this.findingsFile = join(runDir, 'findings.json');
    this.reportFile = join(runDir, 'report.md');

    this.findings = new Map(); // id -> finding
    this.errorCounts = new Map(); // "kind | sig" -> { kind, sig, count, sample, lastAt }
    this.actionStats = new Map(); // kind -> { ok, fail, totalMs }
    this.guardPassed = new Map(); // probeKind -> count
    this.recentEvents = []; // 最新 30 条事件给看板滚动
    this.snapshots = [];
    this.marketTrades = []; // { at, buyer, seller, priceD, floorD, rarity, txHash }

    this.baseline = {
      treasuryBalance: null,
      tip: null,
      bots: new Map(), // botId -> { totalAssetsD, walletD }
    };
    this.faucetOutDiamonds = 0; // 低保资金 + 新入住迎新估计
  }

  logEvent(ev) {
    const row = { ts: Date.now(), iso: new Date().toISOString(), ...ev };
    appendFileSync(this.eventsFile, JSON.stringify(row, bigintSafe) + '\n', 'utf8');

    const stat = this.actionStats.get(ev.kind) || { ok: 0, fail: 0, totalMs: 0 };
    if (ev.ok) stat.ok++;
    else stat.fail++;
    stat.totalMs += Number(ev.ms || 0);
    this.actionStats.set(ev.kind, stat);

    if (!ev.ok && !ev.expectedGuard) {
      const sig = normalizeErrorSig(ev.error);
      const key = `${ev.kind} | ${sig}`;
      const cur = this.errorCounts.get(key) || { kind: ev.kind, sig, count: 0, sample: ev.error, lastAt: 0 };
      cur.count++;
      cur.lastAt = row.ts;
      cur.sample = String(ev.error || '').slice(0, 260);
      this.errorCounts.set(key, cur);
    }

    this.recentEvents.unshift(row);
    if (this.recentEvents.length > 40) this.recentEvents.length = 40;
  }

  recordGuardPass(probeKind, detail = '') {
    this.guardPassed.set(probeKind, (this.guardPassed.get(probeKind) || 0) + 1);
    this.logEvent({
      botId: 'guard',
      role: 'audit',
      kind: probeKind,
      ok: true,
      expectedGuard: true,
      detail: `防线拦截生效: ${detail}`,
    });
  }

  recordFinding({ id, severity = 'MEDIUM', category = 'bug', title, detail, evidence = {} }) {
    const now = Date.now();
    const cur = this.findings.get(id);
    if (cur) {
      cur.count++;
      cur.lastAt = now;
      if (cur.samples.length < 6) cur.samples.push({ at: new Date(now).toISOString(), ...evidence });
    } else {
      this.findings.set(id, {
        id,
        severity,
        category,
        title,
        detail,
        count: 1,
        firstAt: now,
        lastAt: now,
        samples: [{ at: new Date(now).toISOString(), ...evidence }],
      });
    }
  }

  recordTrade(trade) {
    this.marketTrades.push({ at: Date.now(), ...trade });
  }

  recordFaucetOut(diamonds) {
    this.faucetOutDiamonds += Number(diamonds || 0);
  }

  async captureBaseline(client, bots) {
    try {
      const tLock = this.cfg?.config?.params?.treasuryLock;
      if (tLock) {
        this.baseline.treasuryBalance = await getBalance(client, tLock);
      }
      this.baseline.tip = Number(await tipNumber(this.rpcUrl));
    } catch {
      // ignore
    }
    for (const b of bots) {
      const walletD = toDiamonds(b.balance || 0n);
      const catsCapD = (b.cats || []).reduce((s, c) => s + toDiamonds(c.capacity), 0);
      const eggsCapD = (b.eggs || []).reduce((s, e) => s + toDiamonds(e.capacity), 0);
      this.baseline.bots.set(b.id, {
        walletD,
        totalAssetsD: walletD + catsCapD + eggsCapD,
      });
    }
  }

  /** 全量链上/链下对账 + 经济快照 */
  async runAuditSnapshot(client, bots, apiAnon) {
    const tip = Number(await tipNumber(this.rpcUrl).catch(() => 0n));
    let treasuryD = null;
    try {
      const tLock = this.cfg?.config?.params?.treasuryLock;
      if (tLock) treasuryD = toDiamonds(await getBalance(client, tLock));
    } catch {
      treasuryD = null;
    }

    // 1) 汇总所有 Bot 资产与猫群分布
    const botRows = [];
    const roleSummary = {};
    const genDist = {};
    let totalCats = 0;
    let totalEggs = 0;
    let totalWalletD = 0;
    let totalLockedD = 0;
    let raritySum = 0;
    let rarityMax = 0;
    let rareCatCount = 0;
    let hiddenSum = 0;
    let bankruptCount = 0;

    const p = this.cfg?.config?.params || {};
    const breedNeedD = toDiamonds(BigInt(p.fee || 0)) + 40;

    for (const b of bots) {
      let bal = b.balance || 0n;
      let cats = b.cats || [];
      let eggs = b.eggs || [];
      try {
        const [freshBal, res] = await Promise.all([
          getBalance(client, b.lock),
          listCatsAndEggs(this.rpcUrl, b.lockPlain, this.cfg.cat.codeHash, this.cfg.egg.codeHash, { cfgHash: this.cfg.config?.scriptHash }),
        ]);
        bal = freshBal;
        cats = res.cats;
        eggs = res.eggs;
        b.balance = bal;
        b.cats = cats;
        b.eggs = eggs;
      } catch {
        // 用最近缓存值
      }

      const walletD = toDiamonds(bal);
      const catsCapD = cats.reduce((s, c) => s + toDiamonds(c.capacity), 0);
      const eggsCapD = eggs.reduce((s, e) => s + toDiamonds(e.capacity), 0);
      const totalD = walletD + catsCapD + eggsCapD;
      const base = this.baseline.bots.get(b.id);
      const pnlD = base ? totalD - base.totalAssetsD : 0;

      totalCats += cats.length;
      totalEggs += eggs.length;
      totalWalletD += walletD;
      totalLockedD += catsCapD + eggsCapD;

      if (walletD < breedNeedD && eggs.length === 0) bankruptCount++;

      for (const c of cats) {
        const gKey = `Gen${c.generation}`;
        genDist[gKey] = (genDist[gKey] || 0) + 1;
        const ev = evaluateCat(c);
        raritySum += ev.rarity;
        if (ev.rarity > rarityMax) rarityMax = ev.rarity;
        if (ev.rareCount >= 2) rareCatCount++;
        hiddenSum += ev.hiddenCount;
      }

      botRows.push({
        id: b.id,
        role: b.role,
        label: b.label,
        houseName: b.houseName,
        walletD: round2(walletD),
        lockedD: round2(catsCapD + eggsCapD),
        totalD: round2(totalD),
        pnlD: round2(pnlD),
        cats: cats.length,
        eggs: eggs.length,
        lastAction: b.lastAction || '-',
        okCount: b.okCount || 0,
        failCount: b.failCount || 0,
      });

      const rs = roleSummary[b.role] || { count: 0, walletD: 0, totalD: 0, pnlD: 0, cats: 0, eggs: 0 };
      rs.count++;
      rs.walletD += walletD;
      rs.totalD += totalD;
      rs.pnlD += pnlD;
      rs.cats += cats.length;
      rs.eggs += eggs.length;
      roleSummary[b.role] = rs;
    }

    // 2) 集市 /listings 与链上 get_live_cell 逐条对账
    let listingsTotal = 0;
    let listingsAlive = 0;
    let ghostListings = 0;
    let priceMismatch = 0;
    let listedPriceSum = 0;

    try {
      const r = await apiAnon.getListings();
      const items = Array.isArray(r.data) ? r.data : [];
      listingsTotal = items.length;
      for (const l of items.slice(0, 60)) {
        if (!l?.outPoint?.txHash) continue;
        const live = await getLiveCell(this.rpcUrl, l.outPoint).catch(() => null);
        if (!live || live.status !== 'live') {
          // 广播到确认本机 devnet 实测约 37~45s；与服务端 60s 宽限期保持一致，
          // 避免把在途挂单误报成幽灵单
          if (l._addedAt && Date.now() - Number(l._addedAt) < 60_000) continue;
          // 跨过服务端 3s 活检节流窗口复查一次，确认是真滞留幽灵单才告警
          await new Promise((r) => setTimeout(r, 3200));
          const recheck = await apiAnon.getListings().catch(() => null);
          const stillOnBoard =
            Array.isArray(recheck?.data) &&
            recheck.data.some(
              (x) => x?.outPoint?.txHash === l.outPoint.txHash && Number(x.outPoint.index) === Number(l.outPoint.index),
            );
          if (!stillOnBoard) continue;
          ghostListings++;
          this.recordFinding({
            id: 'GHOST_LISTING_ON_BOARD',
            severity: 'MEDIUM',
            category: 'state-drift',
            title: '集市广播板存在幽灵挂单（链上 Cell 已失效但 /listings 未清理）',
            detail: '挂单在链上已不是 live 状态，且超过 60 秒广播宽限期后仍留在 /listings。服务端每次 GET 都会按 sale-lock 扫链对账并剔除失效条目，出现此项通常意味着扫链/节点异常或广播后长期未确认，请结合 txHash 复查。',
            evidence: { outPoint: `${l.outPoint.txHash}:${l.outPoint.index}`, priceD: toDiamonds(BigInt(l.price || 0)) },
          });
          continue;
        }
        listingsAlive++;
        const priceD = toDiamonds(BigInt(l.price || 0));
        listedPriceSum += priceD;

        // 核对链上 sale-lock args 里的价格（后 8 字节 LE u64）与 /listings 价格是否一致
        const lockOut = live.cell?.output?.lock;
        if (lockOut && lockOut.code_hash === this.cfg.sale?.codeHash && lockOut.args) {
          const bytes = unhex(lockOut.args);
          if (bytes.length === 40) {
            const chainPrice = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(32, true);
            if (chainPrice !== BigInt(l.price || 0)) {
              priceMismatch++;
              this.recordFinding({
                id: 'LISTING_PRICE_MISMATCH',
                severity: 'HIGH',
                category: 'state-drift',
                title: '集市挂单标价与链上 sale-lock 价格不一致',
                detail: '/listings 写入接口无鉴权且未校验链上 sale-lock args，导致标价可能与链上不一致。',
                evidence: {
                  txHash: l.outPoint.txHash,
                  boardPriceD: priceD,
                  chainPriceD: toDiamonds(chainPrice),
                },
              });
            }
          }
        }
      }
    } catch {
      // ignore
    }

    const baseTreasuryD =
      this.baseline.treasuryBalance !== null ? toDiamonds(this.baseline.treasuryBalance) : null;
    const treasuryDeltaD =
      treasuryD !== null && baseTreasuryD !== null ? round2(treasuryD - baseTreasuryD) : null;

    const avgPriceTrade =
      this.marketTrades.length > 0
        ? round2(this.marketTrades.reduce((s, t) => s + t.priceD, 0) / this.marketTrades.length)
        : 0;

    const snap = {
      ts: Date.now(),
      iso: new Date().toISOString(),
      elapsedSec: Math.round((Date.now() - this.startedAt) / 1000),
      tip,
      economy: {
        totalBots: bots.length,
        totalCats,
        totalEggs,
        genDist,
        avgRarity: totalCats ? round2(raritySum / totalCats) : 0,
        maxRarity: rarityMax,
        rareCatCount,
        avgHidden: totalCats ? round2(hiddenSum / totalCats) : 0,
        totalWalletD: round2(totalWalletD),
        totalLockedD: round2(totalLockedD),
        totalAssetsD: round2(totalWalletD + totalLockedD),
        bankruptCount,
        treasuryD: treasuryD !== null ? round2(treasuryD) : null,
        treasuryDeltaD,
        faucetOutD: round2(this.faucetOutDiamonds),
        listingsTotal,
        listingsAlive,
        ghostListings,
        priceMismatch,
        avgListingPriceD: listingsAlive ? round2(listedPriceSum / listingsAlive) : 0,
        tradeCount: this.marketTrades.length,
        avgTradePriceD: avgPriceTrade,
      },
      roleSummary: Object.fromEntries(
        Object.entries(roleSummary).map(([k, v]) => [
          k,
          {
            count: v.count,
            walletD: round2(v.walletD),
            totalD: round2(v.totalD),
            pnlD: round2(v.pnlD),
            cats: v.cats,
            eggs: v.eggs,
          },
        ]),
      ),
      bots: botRows,
      findingsCount: this.findings.size,
      guardPassed: Object.fromEntries(this.guardPassed.entries()),
    };

    this.snapshots.push(snap);
    appendFileSync(this.snapshotsFile, JSON.stringify(snap, bigintSafe) + '\n', 'utf8');
    this.flushReports(snap);
    return snap;
  }

  sortedFindings() {
    return [...this.findings.values()].sort(
      (a, b) => (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9) || b.count - a.count,
    );
  }

  flushReports(latestSnap) {
    const findings = this.sortedFindings();
    writeFileSync(
      this.findingsFile,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          elapsedSec: Math.round((Date.now() - this.startedAt) / 1000),
          findings,
          guardPassed: Object.fromEntries(this.guardPassed.entries()),
          topErrors: [...this.errorCounts.values()].sort((a, b) => b.count - a.count).slice(0, 30),
        },
        bigintSafe,
        2,
      ) + '\n',
      'utf8',
    );

    const md = this.buildMarkdownReport(latestSnap, findings);
    writeFileSync(this.reportFile, md, 'utf8');
  }

  buildMarkdownReport(snap, findings) {
    const ec = snap?.economy || {};
    const lines = [];
    lines.push(`# CellCat 真环境 Bot 模拟与体检报告`);
    lines.push('');
    lines.push(`- **目标服务**：\`${this.baseUrl}\`（RPC: \`${this.rpcUrl}\`）`);
    lines.push(`- **生成时间**：${new Date().toISOString()}`);
    lines.push(`- **运行时长**：${snap?.elapsedSec || 0} 秒 · 当前区块高度 \`#${snap?.tip || '-'}\``);
    lines.push(`- **日志目录**：\`${this.runDir}\``);
    lines.push('');

    lines.push(`## 1. 发现的问题与安全/经济告警（${findings.length} 项）`);
    lines.push('');
    if (!findings.length) {
      lines.push('> 暂未触发严重告警。');
    } else {
      for (const f of findings) {
        lines.push(`### [${f.severity}] ${f.title}（触发 ${f.count} 次 · \`${f.id}\`）`);
        lines.push(`- **分类**：\`${f.category}\``);
        lines.push(`- **说明**：${f.detail}`);
        if (f.samples?.length) {
          lines.push(`- **样本证据**：`);
          for (const s of f.samples.slice(0, 4)) {
            lines.push(`  - \`${JSON.stringify(s, bigintSafe)}\``);
          }
        }
        lines.push('');
      }
    }

    lines.push(`## 2. 防线验证通过统计（对抗探针被正确拦截）`);
    lines.push('');
    const guards = [...this.guardPassed.entries()];
    if (!guards.length) {
      lines.push('- 尚未触发对抗防线测试。');
    } else {
      lines.push('| 探针类型 | 正确拦截次数 |');
      lines.push('|---|---:|');
      for (const [k, v] of guards) lines.push(`| \`${k}\` | ${v} |`);
    }
    lines.push('');

    lines.push(`## 3. 经济与生态大盘`);
    lines.push('');
    lines.push('| 指标 | 数值 |');
    lines.push('|---|---:|');
    lines.push(`| 活跃 Bot 数 | ${ec.totalBots ?? 0} |`);
    lines.push(`| 总活猫数 / 孵化中猫蛋 | ${ec.totalCats ?? 0} / ${ec.totalEggs ?? 0} |`);
    lines.push(`| 世代分布 | ${JSON.stringify(ec.genDist || {}, bigintSafe)} |`);
    lines.push(`| 显性稀有度均值 / 最高 / 高稀缺猫(>=2稀缺位) | ${ec.avgRarity ?? 0} / ${ec.maxRarity ?? 0} / ${ec.rareCatCount ?? 0} |`);
    lines.push(`| 平均隐性稀有位 | ${ec.avgHidden ?? 0} |`);
    lines.push(`| Bot 总流动钱包 / 锁仓容量 / 总资产 (💎) | ${ec.totalWalletD ?? 0} / ${ec.totalLockedD ?? 0} / ${ec.totalAssetsD ?? 0} |`);
    lines.push(`| 破产/资金紧张 Bot 数 | ${ec.bankruptCount ?? 0} |`);
    lines.push(`| 金库当前余额 / 较基准净变化 (💎) | ${ec.treasuryD ?? '-'} / ${ec.treasuryDeltaD ?? '-'} |`);
    lines.push(`| 模拟期水龙头累计发钻估计 (💎) | ${ec.faucetOutD ?? 0} |`);
    lines.push(`| 集市挂单（总/存活/幽灵/价差错配） | ${ec.listingsTotal ?? 0} / ${ec.listingsAlive ?? 0} / ${ec.ghostListings ?? 0} / ${ec.priceMismatch ?? 0} |`);
    lines.push(`| 集市挂单均价 / 成交笔数 / 成交均价 (💎) | ${ec.avgListingPriceD ?? 0} / ${ec.tradeCount ?? 0} / ${ec.avgTradePriceD ?? 0} |`);
    lines.push('');

    lines.push(`## 4. 各玩家画像表现对比`);
    lines.push('');
    lines.push('| 角色 | 人数 | 活猫 | 猫蛋 | 钱包💎 | 总资产💎 | 较启动净盈亏💎 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|');
    for (const [role, rs] of Object.entries(snap?.roleSummary || {})) {
      lines.push(`| \`${role}\` | ${rs.count} | ${rs.cats} | ${rs.eggs} | ${rs.walletD} | ${rs.totalD} | ${rs.pnlD >= 0 ? '+' : ''}${rs.pnlD} |`);
    }
    lines.push('');

    lines.push(`## 5. 动作成功率与耗时`);
    lines.push('');
    lines.push('| 动作 | 成功 | 失败 | 成功率 | 平均耗时(ms) |');
    lines.push('|---|---:|---:|---:|---:|');
    for (const [kind, st] of [...this.actionStats.entries()].sort((a, b) => b[1].ok + b[1].fail - (a[1].ok + a[1].fail))) {
      const tot = st.ok + st.fail;
      const rate = tot ? `${((st.ok / tot) * 100).toFixed(1)}%` : '-';
      const avgMs = tot ? Math.round(st.totalMs / tot) : 0;
      lines.push(`| \`${kind}\` | ${st.ok} | ${st.fail} | ${rate} | ${avgMs} |`);
    }
    lines.push('');

    lines.push(`## 6. 非预期报错 Top 汇总`);
    lines.push('');
    const errs = [...this.errorCounts.values()].sort((a, b) => b.count - a.count).slice(0, 15);
    if (!errs.length) {
      lines.push('- 暂无非预期报错。');
    } else {
      lines.push('| 次数 | 动作 | 报错摘要 |');
      lines.push('|---:|---|---|');
      for (const e of errs) {
        lines.push(`| ${e.count} | \`${e.kind}\` | \`${e.sig.replace(/\|/g, '/')}\` |`);
      }
    }
    lines.push('');

    return lines.join('\n');
  }
}

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
