// 终端实时看板（支持 TTY 清屏刷新 & 非 TTY 简洁摘要打印）

const pad = (s, len) => {
  const str = String(s ?? '');
  return str.length >= len ? str.slice(0, len) : str + ' '.repeat(len - str.length);
};

export function renderDashboard({ snap, auditor, plain = false, statusLine = '' }) {
  const ec = snap?.economy || {};
  const findings = auditor.sortedFindings();
  const lines = [];

  lines.push('======================================================================================');
  lines.push(
    ` CellCat 真环境 Bot 军团  |  运行 ${snap?.elapsedSec ?? 0}s  |  区块 #${snap?.tip ?? '-'}  |  ${statusLine || 'RUNNING'}`,
  );
  lines.push('======================================================================================');
  lines.push(
    ` [生态大盘] 猫:${ec.totalCats ?? 0} 蛋:${ec.totalEggs ?? 0} | 世代:${JSON.stringify(ec.genDist || {})} | 稀有均:${ec.avgRarity ?? 0} 最高:${ec.maxRarity ?? 0}`,
  );
  lines.push(
    ` [资金流动] Bot总资产:${ec.totalAssetsD ?? 0}💎 (钱包:${ec.totalWalletD ?? 0} 锁仓:${ec.totalLockedD ?? 0}) | 金库变化:${ec.treasuryDeltaD ?? '-'}💎 | 水龙头:${ec.faucetOutD ?? 0}💎`,
  );
  lines.push(
    ` [集市对账] 挂单:${ec.listingsAlive ?? 0}/${ec.listingsTotal ?? 0} 幽灵:${ec.ghostListings ?? 0} 价错:${ec.priceMismatch ?? 0} | 成交:${ec.tradeCount ?? 0}笔 均价:${ec.avgTradePriceD ?? 0}💎 | 破产:${ec.bankruptCount ?? 0}`,
  );
  lines.push('--------------------------------------------------------------------------------------');
  lines.push(' ID          角色   钱包💎   锁仓💎   盈亏💎    猫/蛋  成/败   最近动作');
  for (const b of snap?.bots || []) {
    const pnlStr = `${b.pnlD >= 0 ? '+' : ''}${b.pnlD}`;
    lines.push(
      ` ${pad(b.id, 11)} ${pad(b.label, 4)} ${pad(b.walletD, 8)} ${pad(b.lockedD, 8)} ${pad(pnlStr, 9)} ${pad(`${b.cats}/${b.eggs}`, 6)} ${pad(`${b.okCount}/${b.failCount}`, 7)} ${String(b.lastAction).slice(0, 32)}`,
    );
  }
  lines.push('--------------------------------------------------------------------------------------');
  lines.push(` [告警发现: ${findings.length} 项]  |  防线拦截通过: ${JSON.stringify(snap?.guardPassed || {})}`);
  if (!findings.length) {
    lines.push('   (暂无异常告警)');
  } else {
    for (const f of findings.slice(0, 6)) {
      lines.push(`   [${f.severity}] (${f.count}x) ${f.title}`);
    }
  }
  lines.push('--------------------------------------------------------------------------------------');
  lines.push(' [最新事件]');
  for (const ev of auditor.recentEvents.slice(0, 7)) {
    const mark = ev.expectedGuard ? '🛡' : ev.ok ? '✓' : '✗';
    const tm = new Date(ev.ts).toTimeString().slice(0, 8);
    const tail = ev.ok ? ev.detail || '' : `ERR: ${String(ev.error || '').slice(0, 68)}`;
    lines.push(`   ${tm} ${mark} [${pad(ev.botId, 10)}] ${pad(ev.kind, 22)} ${tail}`);
  }
  lines.push('======================================================================================');
  lines.push(` 报告实时落盘: ${auditor.reportFile}  (按 Ctrl+C 停止并输出终版体检报告)`);

  const out = lines.join('\n') + '\n';
  if (!plain && process.stdout.isTTY) {
    process.stdout.write('\x1b[2J\x1b[H' + out);
  } else {
    process.stdout.write('\n' + out);
  }
}
