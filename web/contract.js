// CellCat — 合约脚本构造（v2 安全版）
//
// args 布局：
//   cat-type = [event outpoint 36][egg code hash 32][config script hash 32]
//   egg-type = [双亲 outpoint 72][cat code hash 32][config script hash 32]
//
// event 由被消费的 input outpoint 决定，保证 outpoint 全局唯一 ->
// 同一枚蛋 / 同一次繁育 / 同一次创世只能产出一个输出。

import { ccc } from './vendor/ccc.js';
import { hex, outPointBytes } from './catdata.js';

export function outPointEvent(op) {
  return hex(outPointBytes(op));
}

export function breedEvent(opA, opB) {
  const a = outPointBytes(opA);
  const b = outPointBytes(opB);
  const cmp = (x, y) => {
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  };
  const [x, y] = cmp(a, b) <= 0 ? [a, b] : [b, a];
  const out = new Uint8Array(72);
  out.set(x, 0);
  out.set(y, 36);
  return hex(out);
}

const catArgs = (cfg, event) =>
  ccc.hexFrom(
    ccc.bytesConcat(
      ccc.bytesFrom(event),
      ccc.bytesFrom(cfg.egg.codeHash),
      ccc.bytesFrom(cfg.config.scriptHash)
    )
  );

const eggArgs = (cfg, event) =>
  ccc.hexFrom(
    ccc.bytesConcat(
      ccc.bytesFrom(event),
      ccc.bytesFrom(cfg.cat.codeHash),
      ccc.bytesFrom(cfg.config.scriptHash)
    )
  );

export const catScript = (cfg, event) =>
  ccc.Script.from({ codeHash: cfg.cat.codeHash, hashType: 'data1', args: catArgs(cfg, event) });

export const eggScript = (cfg, event) =>
  ccc.Script.from({ codeHash: cfg.egg.codeHash, hashType: 'data1', args: eggArgs(cfg, event) });

/** 所有脚本依赖：猫、蛋、挂单 lock、config 代码 + config cell */
export const cellDeps = (cfg) => {
  const deps = [
    { outPoint: cfg.cat.outPoint, depType: 'code' },
    { outPoint: cfg.egg.outPoint, depType: 'code' },
  ];
  if (cfg.sale) deps.push({ outPoint: cfg.sale.outPoint, depType: 'code' });
  if (cfg.config) {
    deps.push({ outPoint: cfg.config.outPoint, depType: 'code' });
    deps.push({ outPoint: cfg.config.cell, depType: 'code' });
  }
  return deps;
};
