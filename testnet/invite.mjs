#!/usr/bin/env node
// 管理官方测试网实例的邀请码（自动指向 testnet/data 与 5179 端口）
//
// 示例：
//   node testnet/invite.mjs gen 5 --note "testnet"
//   node testnet/invite.mjs list

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const TESTNET_DIR = fileURLToPath(new URL('.', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const port = process.env.PORT || '5179';

const child = spawn(process.execPath, [join(ROOT, 'scripts/invite.mjs'), ...process.argv.slice(2)], {
  cwd: ROOT,
  env: {
    ...process.env,
    PORT: String(port),
    CELLCAT_DATA_DIR: join(TESTNET_DIR, 'data'),
    CELLCAT_ADMIN_URL: process.env.CELLCAT_ADMIN_URL || `http://127.0.0.1:${port}`,
  },
  stdio: 'inherit',
});

child.on('exit', (code) => process.exit(code ?? 0));
