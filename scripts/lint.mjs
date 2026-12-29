#!/usr/bin/env node
// 轻量 lint：对仓库里所有 JS / MJS 做语法检查。
// 项目没有引入 eslint（原生 JS 无构建步骤），这条门禁至少拦住语法错误与漏提交的文件。

import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP_DIRS = new Set(['node_modules', 'target', '.git', 'vendor', 'dist', 'data', 'testnet-data']);
const files = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith('.')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full);
    else if (/\.(mjs|js)$/.test(name)) files.push(full);
  }
}

for (const top of ['web', 'scripts', 'testnet', 'tests-integration']) walk(join(ROOT, top));

let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (e) {
    failed++;
    const msg = String(e.stderr || e.message || e).trim();
    console.error(`✗ ${relative(ROOT, file)}\n${msg}`);
  }
}
JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

if (failed) {
  console.error(`\n✗ ${failed} 个文件语法检查失败`);
  process.exit(1);
}
console.log(`✅ 语法检查通过（${files.length} 个 JS/MJS 文件）`);
