#!/usr/bin/env node
// 启动基于 CKB 官方测试网（Pudge）的 CellCat 游戏服务
//
// 用法：
//   node testnet/start.mjs          # 默认监听 5179 端口（不与本地 devnet 5178 冲突）
//   PORT=8080 node testnet/start.mjs

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const TESTNET_DIR = fileURLToPath(new URL('.', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CFG_FILE = join(TESTNET_DIR, 'config.json');
const DATA_DIR = join(TESTNET_DIR, 'data');
const LISTINGS_FILE = join(DATA_DIR, 'listings.json');

if (!existsSync(CFG_FILE)) {
  console.error('找不到 testnet/config.json，请先运行：node testnet/deploy.mjs');
  process.exit(1);
}

let treasuryKey = process.env.TREASURY_PRIVATE_KEY || '';
if (!treasuryKey) {
  const walletFile = join(ROOT, 'data/testnet-wallets.json');
  if (existsSync(walletFile)) {
    const data = JSON.parse(readFileSync(walletFile, 'utf8'));
    const first = Array.isArray(data) ? data[0] : data.wallets?.[0];
    treasuryKey = first?.privateKey || '';
  }
}
if (!treasuryKey) {
  console.error('找不到金库私钥：请设置 TREASURY_PRIVATE_KEY 或确保 data/testnet-wallets.json 存在');
  process.exit(1);
}

mkdirSync(DATA_DIR, { recursive: true });

const port = process.argv[2] || process.env.PORT || '5179';
const rpc = process.env.CKB_RPC || 'https://testnet.ckb.dev';

const env = {
  ...process.env,
  PORT: String(port),
  HOST: process.env.HOST || '0.0.0.0',
  CKB_RPC: rpc,
  CELLCAT_CONFIG_FILE: CFG_FILE,
  CELLCAT_DATA_DIR: DATA_DIR,
  CELLCAT_LISTINGS_FILE: LISTINGS_FILE,
  TREASURY_PRIVATE_KEY: treasuryKey,
  DISABLE_DEV_ACCOUNTS: process.env.DISABLE_DEV_ACCOUNTS || '1',
  // 群控 Bot 与浏览器共用同一来源 IP；默认 300/min 会被 40 个 Bot 的 get_cells 打满，
  // 测试网内测环境放宽到 2000/min（仍可用环境变量覆盖）。
  RPC_IP_LIMIT_PER_MIN: process.env.RPC_IP_LIMIT_PER_MIN || '2000',
};

console.log(`▶ 启动 CellCat 官方测试网实例（Pudge）`);
console.log(`  RPC:      ${rpc}`);
console.log(`  配置:     ${CFG_FILE}`);
console.log(`  数据目录: ${DATA_DIR}`);
console.log(`  端口:     ${port}\n`);

const child = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(port)], {
  cwd: ROOT,
  env,
  stdio: 'inherit',
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => child.kill(sig));
}
child.on('exit', (code) => process.exit(code ?? 0));
