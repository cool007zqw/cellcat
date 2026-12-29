#!/usr/bin/env node
// 内测上线前安全清档脚本：自动备份当前状态后重置 beta-state / social-state / listings
//
// 用法：
//   node scripts/reset-beta.mjs --confirm
//
// 注意：请在停止 scripts/serve.mjs 后再执行，避免内存状态回写覆盖。

import { copyFileSync, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, STATE_BACKUP_FILE, STATE_FILE } from './lib/beta-store.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOCIAL_FILE = join(DATA_DIR, 'social-state.json');
const LISTINGS_FILE = join(ROOT, 'listings.json');

if (!process.argv.includes('--confirm')) {
  console.log('⚠️  该操作会清空内测账号/邀请码、社交记录与集市挂单（重置前会自动备份）。');
  console.log('   请先停止 serve.mjs，然后执行：');
  console.log('   node scripts/reset-beta.mjs --confirm');
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = join(DATA_DIR, 'backups', `pre-reset-${stamp}`);
mkdirSync(backupDir, { recursive: true });

const filesToBackup = [
  ['beta-state.json', STATE_FILE],
  ['beta-state.json.bak', STATE_BACKUP_FILE],
  ['social-state.json', SOCIAL_FILE],
  ['listings.json', LISTINGS_FILE],
];

let backedUp = 0;
for (const [name, full] of filesToBackup) {
  if (existsSync(full)) {
    copyFileSync(full, join(backupDir, name));
    backedUp++;
  }
}

writeFileSync(STATE_FILE, JSON.stringify({ version: 1, invites: {}, sessions: {} }, null, 2), {
  encoding: 'utf8',
  mode: 0o600,
});
if (existsSync(STATE_BACKUP_FILE)) unlinkSync(STATE_BACKUP_FILE);

writeFileSync(SOCIAL_FILE, JSON.stringify({ version: 1, players: {}, gifts: [] }, null, 2), {
  encoding: 'utf8',
  mode: 0o600,
});
writeFileSync(LISTINGS_FILE, '[]\n', 'utf8');

console.log(`✅ 已备份 ${backedUp} 个旧状态文件至: ${backupDir}`);
console.log('✅ 已重置 beta-state.json / social-state.json / listings.json');
console.log('下一步：启动服务后运行 `npm run invite -- gen 20` 生成正式内测邀请码。');
