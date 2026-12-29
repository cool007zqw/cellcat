// 跨进程文件锁：用 mkdir 的原子性实现（Windows / Linux / SMB 均可用）。
//
// 背景：beta-state.json / social-state.json 可能同时被游戏服务、bots 与
// scripts/invite.mjs 读写。原来的 withState / withSocialState 只是「进程内」
// 的 Promise 串行锁，挡不住第二个进程，读-改-写仍会互相覆盖。
//
// 这里提供 sync / async 两个入口，调用方必须把「读文件 → 修改 → 写文件」
// 整段包在锁里。锁目录带 owner 时间戳，进程崩溃留下锁超过 STALE_MS 后
// 可被下一个调用方安全接管（rename 是原子的）。

import { mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';

const STALE_MS = 60_000;
const RETRY_MIN_MS = 8;
const RETRY_MAX_MS = 120;
export const DEFAULT_LOCK_TIMEOUT_MS = Number(process.env.CELLCAT_LOCK_TIMEOUT_MS || 60_000);

const lockDir = (target) => `${target}.lock`;
const staleDir = (target) => `${lockDir(target)}.stale.${process.pid}.${Date.now()}.${randomBytes(3).toString('hex')}`;
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ownerIsStale(dir) {
  try {
    const st = await stat(join(dir, 'owner'));
    return Date.now() - st.mtimeMs > STALE_MS;
  } catch {
    try {
      const st = await stat(dir);
      return Date.now() - st.mtimeMs > STALE_MS;
    } catch {
      return false;
    }
  }
}

function ownerIsStaleSync(dir) {
  try {
    const st = statSync(join(dir, 'owner'));
    return Date.now() - st.mtimeMs > STALE_MS;
  } catch {
    try {
      const st = statSync(dir);
      return Date.now() - st.mtimeMs > STALE_MS;
    } catch {
      return false;
    }
  }
}

function acquireSync(target, timeoutMs) {
  const dir = lockDir(target);
  mkdirSync(dirname(target), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  let delay = RETRY_MIN_MS;
  for (;;) {
    try {
      mkdirSync(dir);
      try {
        writeFileSync(join(dir, 'owner'), `${process.pid}:${Date.now()}\n`, 'utf8');
      } catch {
        // owner 文件只是给失效检测用的，写不进去不影响锁本身
      }
      return dir;
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      if (ownerIsStaleSync(dir)) {
        const stale = staleDir(target);
        try {
          renameSync(dir, stale);
          rmSync(stale, { recursive: true, force: true });
        } catch (e2) {
          if (e2?.code !== 'ENOENT' && e2?.code !== 'EEXIST') throw e2;
        }
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`获取文件锁超时 (${target})，可能另一进程长时间占用或锁目录已损坏`);
      }
      sleepSync(delay);
      delay = Math.min(RETRY_MAX_MS, delay * 2);
    }
  }
}

async function acquire(target, timeoutMs) {
  const dir = lockDir(target);
  await mkdir(dirname(target), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  let delay = RETRY_MIN_MS;
  for (;;) {
    try {
      await mkdir(dir);
      try {
        await writeFile(join(dir, 'owner'), `${process.pid}:${Date.now()}\n`, 'utf8');
      } catch {
        // 同上：owner 只是辅助信息
      }
      return dir;
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      if (await ownerIsStale(dir)) {
        const stale = staleDir(target);
        try {
          await rename(dir, stale);
          await rm(stale, { recursive: true, force: true });
        } catch (e2) {
          if (e2?.code !== 'ENOENT' && e2?.code !== 'EEXIST') throw e2;
        }
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`获取文件锁超时 (${target})，可能另一进程长时间占用或锁目录已损坏`);
      }
      await sleep(delay);
      delay = Math.min(RETRY_MAX_MS, delay * 2);
    }
  }
}

function releaseSync(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // 清理失败不影响业务；下次 acquire 会按 stale 规则接管
  }
}

async function release(dir) {
  try {
    await rm(dir, { recursive: true, force: true });
  } catch {
    // 同上
  }
}

/** 同步临界区（供 saveState / saveSocialState 这类同步写入使用） */
export function withFileLockSync(target, fn, { timeoutMs = DEFAULT_LOCK_TIMEOUT_MS } = {}) {
  const dir = acquireSync(target, timeoutMs);
  try {
    return fn();
  } finally {
    releaseSync(dir);
  }
}

/** 异步临界区（供 withState / withSocialState 的读-改-写使用） */
export async function withFileLock(target, fn, { timeoutMs = DEFAULT_LOCK_TIMEOUT_MS } = {}) {
  const dir = await acquire(target, timeoutMs);
  try {
    return await fn();
  } finally {
    await release(dir);
  }
}
