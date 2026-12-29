#!/usr/bin/env node
// 跨进程状态存储回归测试：验证 beta-state / social-state 在多个进程同时
// 读-改-写时不丢更新（这是 withState / withSocialState 原来挡不住的情况）。
//
//   node scripts/test-state-store.mjs

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'cellcat-store-'));
const betaStoreUrl = pathToFileURL(join(ROOT, 'scripts/lib/beta-store.mjs')).href;
const socialStoreUrl = pathToFileURL(join(ROOT, 'scripts/lib/social-store.mjs')).href;
const N = 40;
const WORKERS = 3;

function runWorker(moduleUrl, kind, workerId) {
  const code = `
    import { ${kind === 'beta' ? 'withState' : 'withSocialState'} as withStore } from ${JSON.stringify(moduleUrl)};
    for (let i = 0; i < ${N}; i++) {
      await withStore((state, markDirty) => {
        const key = 'w${workerId}_' + i;
        ${kind === 'beta' ? "state.sessions[key] = { codeKey: key, createdAt: Date.now() };" : "state.players[key] = { joinedAt: Date.now(), fish: 1 };"}
        markDirty();
      });
    }
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      cwd: ROOT,
      env: { ...process.env, CELLCAT_DATA_DIR: dir },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let err = '';
    child.stderr.on('data', (d) => (err += d.toString('utf8')));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`worker ${workerId} 退出码 ${code}: ${err}`));
    });
  });
}

async function race(kind, moduleUrl, file) {
  const workers = Array.from({ length: WORKERS }, (_, i) => runWorker(moduleUrl, kind, i + 1));
  await Promise.all(workers);
  const state = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const got = Object.keys(kind === 'beta' ? state.sessions : state.players).filter((k) => k.startsWith('w'));
  assert.equal(got.length, N * WORKERS, `${kind} 跨进程写入丢失：期望 ${N * WORKERS} 条，实际 ${got.length} 条`);
  return got.length;
}

try {
  const betaCount = await race('beta', betaStoreUrl, 'beta-state.json');
  console.log(`✓ beta-state 跨进程读-改-写无丢失（${betaCount} 条）`);
  const socialCount = await race('social', socialStoreUrl, 'social-state.json');
  console.log(`✓ social-state 跨进程读-改-写无丢失（${socialCount} 条）`);

  // 文件锁本身：临界区内累加一个共享计数器，多进程同时跑也不能丢。
  const lockUrl = pathToFileURL(join(ROOT, 'scripts/lib/file-lock.mjs')).href;
  const counter = join(dir, 'counter.json');
  await Promise.all(
    Array.from({ length: WORKERS }, (_, i) => {
      const code = `
        import { withFileLock } from ${JSON.stringify(lockUrl)};
        import { readFileSync, writeFileSync, existsSync } from 'node:fs';
        for (let j = 0; j < ${N}; j++) {
          await withFileLock(${JSON.stringify(counter)}, () => {
            const v = existsSync(${JSON.stringify(counter)}) ? JSON.parse(readFileSync(${JSON.stringify(counter)}, 'utf8')) : 0;
            writeFileSync(${JSON.stringify(counter)}, JSON.stringify(v + 1));
          });
        }
      `;
      return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
          cwd: ROOT,
          stdio: ['ignore', 'ignore', 'pipe'],
        });
        let err = '';
        child.stderr.on('data', (d) => (err += d.toString('utf8')));
        child.on('error', reject);
        child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`lock worker ${i}: ${err}`))));
      });
    })
  );
  assert.equal(JSON.parse(readFileSync(counter, 'utf8')), N * WORKERS);
  console.log(`✓ file-lock 互斥有效（${N * WORKERS} 次累加无丢失）`);
  console.log('\n✅ 状态存储跨进程测试全部通过');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
