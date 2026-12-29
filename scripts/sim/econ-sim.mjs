#!/usr/bin/env node
// CellCat 纯内存 30 天经济仿真 CLI & 多参数敏感性横评工具
//
// 用法：
//   npm run sim                                   默认跑 100 人 × 30 天（当前实装参数）并落盘报告
//   npm run sim -- --days 60 --players 150        自定义周期与人数
//   npm run sim -- --sweep                        一键横向对比 6 套经典经济方案（同随机种子公平 PK）

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ECON_PARAMS, runEconomySim } from './engine.mjs';
import { liveEconParams } from '../lib/econ-params.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

function parseArgs(argv) {
  const LIVE = liveEconParams();
  const get = (flag, def) => {
    const i = argv.indexOf(flag);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
  };
  return {
    days: Math.max(5, Math.min(365, Number(get('--days', 30)) || 30)),
    players: Math.max(10, Math.min(1000, Number(get('--players', 100)) || 100)),
    breedFee: get('--breed-fee', null) !== null ? Number(get('--breed-fee', LIVE.breedFeeD)) : LIVE.breedFeeD,
    dailyReward: get('--daily-reward', null) !== null ? Number(get('--daily-reward', LIVE.dailyRewardD)) : LIVE.dailyRewardD,
    allowance: get('--allowance', null) !== null ? Number(get('--allowance', LIVE.allowanceD)) : LIVE.allowanceD,
    childRatio: get('--child-ratio', null) !== null ? Number(get('--child-ratio', 0)) : 0,
    seed: Number(get('--seed', DEFAULT_ECON_PARAMS.seed)) || DEFAULT_ECON_PARAMS.seed,
    sweep: argv.includes('--sweep'),
  };
}

function diagnoseHealth(res) {
  const f = res.final;
  const warnings = [];
  const highlights = [];

  if (f.bankruptPct >= 25) {
    warnings.push(`破产/资金紧张比例偏高（${f.bankruptPct}%），说明抽水过重或消费侧回血不足。`);
  } else if (f.bankruptPct <= 10) {
    highlights.push(`资金紧张率极低（${f.bankruptPct}%），玩家留存友好。`);
  }

  if (res.sinkToFaucetRatio < 0.35) {
    warnings.push(`通胀风险：协议抽水仅占日常放水的 ${(res.sinkToFaucetRatio * 100).toFixed(0)}%，长期流动钻石将持续累积贬值。`);
  } else if (res.sinkToFaucetRatio > 1.6) {
    warnings.push(`通缩风险：协议抽水是日常放水的 ${res.sinkToFaucetRatio} 倍，长期可能再次出现流动性枯竭。`);
  } else {
    highlights.push(`收支回收比健康（抽水 / 日常放水 = ${res.sinkToFaucetRatio}×），通胀与通缩处于可控平衡带。`);
  }

  if (f.gini > 0.42) {
    warnings.push(`贫富分化偏大（Gini = ${f.gini}），少数育种/套利玩家过度垄断流动性。`);
  } else {
    highlights.push(`财富分配均富健康（总资产 Gini = ${f.gini}）。`);
  }

  const totalTrades = res.ledger.totalTrades;
  const avgTradePrice = totalTrades ? Math.round((res.ledger.totalTradeVolumeD / totalTrades) * 100) / 100 : 0;
  if (totalTrades < res.params.days * 2) {
    warnings.push(`二级市场活跃度偏低（${res.params.days} 天仅成交 ${totalTrades} 笔）。`);
  } else {
    highlights.push(`二级市场活跃（${res.params.days} 天成交 ${totalTrades} 笔，均价 ${avgTradePrice}💎 = ${(avgTradePrice / res.params.catDepositD).toFixed(2)}× 地板价）。`);
  }

  const early = res.cohortSummary.find((c) => c.cohort === 'early');
  const late = res.cohortSummary.find((c) => c.cohort === 'late');
  if (early && late && early.avgTotalD > late.avgTotalD * 2.4) {
    warnings.push(`新老玩家鸿沟较大（早期均资产 ${early.avgTotalD}💎 vs 后期新玩家 ${late.avgTotalD}💎，倍率 ${(early.avgTotalD / late.avgTotalD).toFixed(2)}×）。`);
  }

  const farmer = res.roleSummary.find((r) => r.role === 'farmer');
  if (farmer && farmer.avgGamePnlD > 120) {
    warnings.push(`存在羊毛套利空间：脚本羊毛党扣除系统发钻后净套利 +${farmer.avgGamePnlD}💎/人。`);
  } else if (farmer) {
    highlights.push(`抗羊毛能力强：脚本羊毛党内循环净盈亏 ${farmer.avgGamePnlD >= 0 ? '+' : ''}${farmer.avgGamePnlD}💎/人，无无风险印钱漏洞。`);
  }

  return { warnings, highlights };
}

function buildSingleReportMd(res, elapsedMs) {
  const { params, ledger, dailySnapshots, final: f } = res;
  const { warnings, highlights } = diagnoseHealth(res);
  const avgTradePrice = ledger.totalTrades ? (ledger.totalTradeVolumeD / ledger.totalTrades).toFixed(1) : '0';

  const lines = [];
  lines.push(`# CellCat 纯内存经济沙盒报告（${params.totalPlayers} 人 × ${params.days} 天）`);
  lines.push('');
  lines.push(`- **方案名称**：${params.name}`);
  lines.push(`- **核心参数**：繁殖费 \`${params.breedFeeD}💎\`（注入幼猫 \`${Math.round(params.breedFeeToChildRatio * 100)}%\`） · 每日暖心奖 \`${params.dailyRewardD}💎\` · 低保资金 \`<${params.allowanceThresholdD}💎 领 ${params.allowanceD}💎\` · 迎新 \`${params.starterD}💎\` · 押金 \`${params.catDepositD}💎\``);
  lines.push(`- **仿真耗时**：\`${elapsedMs} ms\`（随机种子 \`${params.seed}\`）`);
  lines.push('');

  lines.push(`## 1. 自动诊断与预警`);
  lines.push('');
  for (const h of highlights) lines.push(`- ✅ ${h}`);
  for (const w of warnings) lines.push(`- ⚠️ ${w}`);
  lines.push('');

  lines.push(`## 2. 30 天关键节点演化曲线`);
  lines.push('');
  lines.push('| 天数 | 玩家 | 活猫(在售) | 最高代 | 稀有均/P90/高 | >=2极稀缺% | 钱包/锁仓/总资产(💎) | 累计抽水/总发钻(💎) | 日成交@均价 | 资金紧张 | Gini |');
  lines.push('|---:|---:|---:|---:|---|---:|---|---|---|---:|---:|');
  const step = Math.max(1, Math.floor(params.days / 8));
  const pickedDays = new Set([1, params.days]);
  for (let d = step; d < params.days; d += step) pickedDays.add(d);
  for (const s of dailySnapshots) {
    if (!pickedDays.has(s.day)) continue;
    lines.push(
      `| Day ${s.day} | ${s.players} | ${s.catsTotal}(${s.catsListed}) | G${s.maxGen} | ${s.avgRarity}/${s.p90Rarity}/${s.maxRarity} | ${s.ultraRarePct}% | ${s.totalWalletD}/${s.totalLockedD}/${s.totalAssetsD} | ${s.treasuryTotalD}/${s.faucetTotalD} | ${s.dayTrades}@${s.dayAvgTradePriceD} | ${s.bankruptPct}% | ${s.gini} |`,
    );
  }
  lines.push('');

  lines.push(`## 3. 累计经济账本`);
  lines.push('');
  lines.push('| 指标 | 数值 |');
  lines.push('|---|---:|');
  lines.push(`| 免费领养 / 付费领养 | ${ledger.totalAdoptsFree} / ${ledger.totalAdoptsPaid} |`);
  lines.push(`| 总繁殖次数（自繁 / 邻里结亲） | ${ledger.totalBreedsSelf + ledger.totalBreedsCo}（${ledger.totalBreedsSelf} / ${ledger.totalBreedsCo}） |`);
  lines.push(`| 总熔猫次数 | ${ledger.totalMelts} |`);
  lines.push(`| 集市总成交笔数 / 成交额 / 均价 | ${ledger.totalTrades} 笔 / ${Math.round(ledger.totalTradeVolumeD)}💎 / ${avgTradePrice}💎 |`);
  lines.push(`| 金库累计抽水（繁殖费 + 付费领养） | ${Math.round(ledger.treasuryInBreedD + ledger.treasuryInAdoptD)}💎（${Math.round(ledger.treasuryInBreedD)} + ${Math.round(ledger.treasuryInAdoptD)}） |`);
  lines.push(`| 繁殖费注入幼猫容量累计 | ${Math.round(ledger.childBonusInjectedD)}💎 |`);
  lines.push(`| 系统放水明细（迎新 / 日常奖 / 低保资金） | ${Math.round(ledger.faucetStarterD)} / ${Math.round(ledger.faucetDailyRewardD)} / ${Math.round(ledger.faucetAllowanceD)}💎 |`);
  lines.push(`| 协议抽水 / 日常放水（不含迎新）比值 | **${res.sinkToFaucetRatio}×** |`);
  lines.push('');

  lines.push(`## 4. 玩家画像终盘对比（Day ${params.days}）`);
  lines.push('');
  lines.push('| 角色 | 人数 | 人均活猫 | 人均钱包💎 | 人均总资产💎 | 扣除发钻后博弈净盈亏💎 | 资金紧张率 |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const r of res.roleSummary) {
    lines.push(
      `| ${r.label} (\`${r.role}\`) | ${r.count} | ${r.avgCats} | ${r.avgWalletD} | ${r.avgTotalD} | ${r.avgGamePnlD >= 0 ? '+' : ''}${r.avgGamePnlD} | ${r.bankruptPct}% |`,
    );
  }
  lines.push('');

  lines.push(`## 5. 新老玩家梯队对比（Cohort）`);
  lines.push('');
  lines.push('| 入场梯队 | 人数 | 人均活猫 | 人均钱包💎 | 人均总资产💎 |');
  lines.push('|---|---:|---:|---:|---:|');
  const cohortName = { early: 'Day 1 创世老玩家', mid: 'Day 2–12 中期玩家', late: 'Day 13+ 后期新玩家' };
  for (const c of res.cohortSummary) {
    lines.push(`| ${cohortName[c.cohort] || c.cohort} | ${c.count} | ${c.avgCats} | ${c.avgWalletD} | ${c.avgTotalD} |`);
  }
  lines.push('');

  return lines.join('\n');
}

function runSweep(opts) {
  const scenarios = [
    {
      name: 'S1 当前实装 (7💎繁育 + 40💎日奖 + 120💎兜底)',
      breedFeeD: 7,
      dailyRewardD: 40,
      allowanceD: 120,
      allowanceThresholdD: 100,
      breedFeeToChildRatio: 0,
    },
    {
      name: 'S2 旧版高抽水 (20💎繁育 + 0💎日奖 + 80💎兜底)',
      breedFeeD: 20,
      dailyRewardD: 0,
      allowanceD: 80,
      allowanceThresholdD: 60,
      breedFeeToChildRatio: 0,
    },
    {
      name: 'S3 中等抽水 (12💎繁育 + 40💎日奖 + 120💎兜底)',
      breedFeeD: 12,
      dailyRewardD: 40,
      allowanceD: 120,
      allowanceThresholdD: 100,
      breedFeeToChildRatio: 0,
    },
    {
      name: 'S4 轻度日常奖 (7💎繁育 + 20💎日奖 + 100💎兜底)',
      breedFeeD: 7,
      dailyRewardD: 20,
      allowanceD: 100,
      allowanceThresholdD: 80,
      breedFeeToChildRatio: 0,
    },
    {
      name: 'S5 温和紧缩 (10💎繁育 + 25💎日奖 + 100💎兜底)',
      breedFeeD: 10,
      dailyRewardD: 25,
      allowanceD: 100,
      allowanceThresholdD: 80,
      breedFeeToChildRatio: 0,
    },
    {
      name: 'S6 设计稿40%注幼猫 (12💎繁育40%入猫 + 25💎日奖)',
      breedFeeD: 12,
      dailyRewardD: 25,
      allowanceD: 100,
      allowanceThresholdD: 80,
      breedFeeToChildRatio: 0.4,
    },
  ];

  const t0 = Date.now();
  const results = scenarios.map((sc) =>
    runEconomySim({
      days: opts.days,
      totalPlayers: opts.players,
      seed: opts.seed,
      ...sc,
    }),
  );
  const elapsed = Date.now() - t0;

  const lines = [];
  lines.push(`# CellCat 经济参数敏感性横评（${opts.players} 人 × ${opts.days} 天 · 总耗时 ${elapsed}ms）`);
  lines.push('');
  lines.push('| 方案 | 终盘活猫 | 30天成交@均价(💎) | 稀有均/最高 | 抽水/日常放水 | 人均钱包💎 | 紧张率 | Gini | 佛系均资产 | 育种均资产 | 羊毛博弈净利 |');
  lines.push('|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|');

  for (const r of results) {
    const f = r.final;
    const avgP = r.ledger.totalTrades ? (r.ledger.totalTradeVolumeD / r.ledger.totalTrades).toFixed(1) : '0';
    const avgW = (f.totalWalletD / f.players).toFixed(0);
    const cozy = r.roleSummary.find((x) => x.role === 'cozy');
    const breeder = r.roleSummary.find((x) => x.role === 'breeder');
    const farmer = r.roleSummary.find((x) => x.role === 'farmer');
    lines.push(
      `| ${r.params.name} | ${f.catsTotal} | ${r.ledger.totalTrades}@${avgP} | ${f.avgRarity}/${f.maxRarity} | **${r.sinkToFaucetRatio}×** | ${avgW} | ${f.bankruptPct}% | ${f.gini} | ${cozy?.avgTotalD ?? '-'} | ${breeder?.avgTotalD ?? '-'} | ${farmer ? `${farmer.avgGamePnlD >= 0 ? '+' : ''}${farmer.avgGamePnlD}` : '-'} |`,
    );
  }
  lines.push('');

  lines.push(`## 各方案自动体检摘要`);
  lines.push('');
  for (const r of results) {
    const { warnings, highlights } = diagnoseHealth(r);
    lines.push(`### ${r.params.name}`);
    for (const h of highlights) lines.push(`- ✅ ${h}`);
    for (const w of warnings) lines.push(`- ⚠️ ${w}`);
    lines.push('');
  }

  const md = lines.join('\n');
  const outDir = join(ROOT, 'data', 'sim', `sweep-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`);
  mkdirSync(outDir, { recursive: true });
  const mdPath = join(outDir, 'sweep-report.md');
  writeFileSync(mdPath, md, 'utf8');
  writeFileSync(join(outDir, 'sweep-results.json'), JSON.stringify(results.map((r) => ({ params: r.params, final: r.final, sinkToFaucetRatio: r.sinkToFaucetRatio, ledger: r.ledger, roleSummary: r.roleSummary, cohortSummary: r.cohortSummary })), null, 2) + '\n', 'utf8');

  console.log(md);
  console.log(`\n报告已落盘: ${mdPath}`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.sweep) {
    runSweep(opts);
    return;
  }

  const t0 = Date.now();
  const res = runEconomySim({
    days: opts.days,
    totalPlayers: opts.players,
    breedFeeD: opts.breedFee,
    dailyRewardD: opts.dailyReward,
    allowanceD: opts.allowance,
    breedFeeToChildRatio: opts.childRatio,
    seed: opts.seed,
  });
  const elapsed = Date.now() - t0;

  const md = buildSingleReportMd(res, elapsed);
  const outDir = join(ROOT, 'data', 'sim', `sim-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`);
  mkdirSync(outDir, { recursive: true });
  const mdPath = join(outDir, 'report.md');
  writeFileSync(mdPath, md, 'utf8');
  writeFileSync(join(outDir, 'daily.json'), JSON.stringify(res, null, 2) + '\n', 'utf8');

  console.log(md);
  console.log(`\n报告已落盘: ${mdPath}`);
}

main();
