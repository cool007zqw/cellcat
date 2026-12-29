#!/usr/bin/env node
// 通过治理交易更新链上 ConfigCell 参数（不重部署合约，不影响已有猫/蛋）
//
//   node scripts/update-config.mjs --fee 70

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { connect } from './lib/cellcat.mjs';
import { encodeConfig } from './lib/config-layout.mjs';
import { ccc } from '@ckb-ccc/shell';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEP_PATH = join(ROOT, 'deployments.devnet.json');

function parseFeeCkb(argv) {
  const idx = argv.indexOf('--fee');
  if (idx === -1) return 200;
  const val = Number(argv[idx + 1]);
  if (!Number.isFinite(val) || val < 0) {
    throw new Error(`无效的 --fee 参数: ${argv[idx + 1]}`);
  }
  return val;
}

const feeCkb = parseFeeCkb(process.argv.slice(2));
const feeShannon = Math.round(feeCkb * 100_000_000);
const dep = JSON.parse(readFileSync(DEP_PATH, 'utf8'));

const { client, signer, dispose } = await connect(0);

try {
  const live = await client.getCellLive(
    { txHash: dep.config.cell.txHash, index: dep.config.cell.index },
    true,
  );
  if (!live) {
    throw new Error(`链上找不到活着的 ConfigCell: ${dep.config.cell.txHash}:${dep.config.cell.index}`);
  }

  const nextParams = {
    ...dep.config.params,
    fee: feeShannon,
  };

  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: live.outPoint, since: 0n }],
    outputs: [
      {
        lock: live.cellOutput.lock,
        capacity: live.cellOutput.capacity,
        type: live.cellOutput.type,
      },
    ],
    outputsData: [ccc.hexFrom(encodeConfig(nextParams))],
    cellDeps: [{ outPoint: dep.config.outPoint, depType: 'code' }],
  });

  await tx.completeFeeBy(signer, 1000);
  const txHash = await signer.sendTransaction(tx);
  await client.waitTransaction(txHash, 1, 120_000);

  dep.config.cell = { txHash, index: 0 };
  dep.config.params = nextParams;
  writeFileSync(DEP_PATH, JSON.stringify(dep, null, 2));

  console.log(`✓ ConfigCell 已更新：fee = ${feeCkb} CKB (${feeShannon} shannon)`);
  console.log(`  新 outPoint: ${txHash}:0`);
  console.log(`  scriptHash 保持不变: ${dep.config.scriptHash}`);
} finally {
  await dispose();
}
