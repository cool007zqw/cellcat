// 经济参数单一来源:链上 ConfigCell + 服务端 treasury 常量。
// 前端通过 /api/config 拿同一份数据;经济模拟器也必须从这里取默认值,避免模拟与实装漂移。
import { getPublicConfig, CKB, DIAMOND_CKB } from './treasury.mjs';
import { CAT_CAPACITY } from '../../web/catdata.js';

const shannonToD = (v) => Number(BigInt(v ?? 0) / (DIAMOND_CKB * CKB));

/** 返回当前部署的经济参数(钻石为单位),供模拟器 / 对账测试使用 */
export function liveEconParams() {
  const cfg = getPublicConfig();
  const p = cfg?.config?.params || {};
  const b = cfg?.beta || {};
  return {
    catDepositD: shannonToD(CAT_CAPACITY),
    maxBreed: Number(p.maxBreed ?? 8),
    cooldownBase: Number(p.cooldownBase ?? 60),
    cooldownStep: Number(p.step ?? 6),
    breedFeeD: shannonToD(p.fee),
    starterD: Number(b.starterDiamonds ?? 500),
    freeAdoptLimit: Number(b.freeAdoptLimit ?? 2),
    paidAdoptTotalD: Number(b.paidAdoptTotalDiamonds ?? 100),
    dailyRewardD: Number(b.dailyRewardDiamonds ?? 40),
    allowanceD: Number(b.allowanceDiamonds ?? 120),
    allowanceThresholdD: Number(b.allowanceThresholdDiamonds ?? 100),
  };
}

/** 对比模拟器默认值与当前实装参数,返回差异列表 */
export function econDrift(defaults = {}) {
  const live = liveEconParams();
  return Object.entries(live)
    .filter(([k, v]) => defaults[k] !== undefined && defaults[k] !== v)
    .map(([k, v]) => ({ key: k, simulated: defaults[k], live: v }));
}
