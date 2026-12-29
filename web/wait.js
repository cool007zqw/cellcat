// 暖暖猫舍 — 统一的等待时间口径
//
// 所有「预计等待」展示都来自同一个数字 expectedWaitSec：
//   区块间隔时间 × 当前等待参数（确认块数 / 冷却 / 孵化延迟）
// 区块间隔由链上最近 20 个块估算，等待参数来自当前 ConfigCell；
// 任一处更新都会重新计算这个变量，界面只读它，不再各写一套魔法数字。

import { pick } from './i18n.js';

export const DEFAULT_BLOCK_MS = 5000;
/** 一笔链上操作粗略需要的确认块数（0-conf 直出后仍留一点缓冲） */
export const CONFIRM_BLOCKS = 3;

let blockMs = DEFAULT_BLOCK_MS;
let waitParams = {};

function computeExpectedWaitSec() {
  const p = waitParams || {};
  const blocks = Math.max(
    CONFIRM_BLOCKS,
    Number(p.cooldownBase || 0),
    Number(p.hatchDelay || 0),
  );
  return Math.max(1, Math.round((blocks * blockMs) / 1000));
}

/** 全端唯一的预计等待秒数（区块间隔 × 当前各个等待参数） */
export let expectedWaitSec = computeExpectedWaitSec();

/** 更新区块间隔（毫秒），并重算预计等待秒数 */
export function setBlockInterval(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return;
  blockMs = n;
  expectedWaitSec = computeExpectedWaitSec();
}

/** 更新当前生效的等待参数（来自 ConfigCell.params），并重算预计等待秒数 */
export function setWaitParams(params) {
  waitParams = params && typeof params === 'object' ? params : {};
  expectedWaitSec = computeExpectedWaitSec();
}

export const getBlockInterval = () => blockMs;
/** 区块数 → 毫秒，全端只有这一份换算 */
export const blocksToMs = (blocks) => Math.max(0, Number(blocks) || 0) * blockMs;

/** 统一的时长格式化；style: long（中文长文案）/ clock（倒计时）/ nap（打盹） */
export function fmtWait(ms, style = 'long') {
  const value = Math.max(0, Number(ms) || 0);
  if (style === 'clock') {
    const s = Math.ceil(value / 1000);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}:${String(s % 60).padStart(2, '0')}`;
    return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
  }
  if (style === 'nap') {
    const s = Math.ceil(value / 1000);
    if (s <= 45) return pick('马上就要醒啦', 'Waking up soon');
    const m = Math.ceil(s / 60);
    if (m < 60) return pick(`约 ${m} 分钟后醒来`, `Wakes in ~${m}m`);
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return rm
      ? pick(`约 ${h} 小时 ${rm} 分后醒来`, `Wakes in ~${h}h ${rm}m`)
      : pick(`约 ${h} 小时后醒来`, `Wakes in ~${h}h`);
  }
  const s = Math.round(value / 1000);
  if (s < 60) return pick(`${s} 秒`, `${s}s`);
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? pick(`${m} 分 ${rest} 秒`, `${m}m ${rest}s`) : pick(`${m} 分钟`, `${m}m`);
  const h = Math.floor(m / 60);
  return pick(`${h} 小时 ${m % 60} 分`, `${h}h ${m % 60}m`);
}

/** 预计等待的可读文案，例如「约 30 秒」 */
export const expectedWaitText = (style = 'long') => fmtWait(expectedWaitSec * 1000, style);
