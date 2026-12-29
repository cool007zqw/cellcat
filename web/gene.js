// CellCat — 基因算法（JS 版，浏览器与 Node 共用）
//
// 本文件必须与 crates/gene/src/lib.rs 逐字节等价。
// 用 `node scripts/parity.mjs` 校验：会跑一组固定向量，
// 任何一边改动导致结果不同，都会立刻失败。

import { LOCI, weightOf, tierOf, locusLabel, alleleLabel } from './loci.js';

export const DNA_LEN = 32;

/* ------------------------------------------------------------------ *
 * 核心：基因交叉
 *   a, b  : 双亲 DNA
 *   seed  : 32 字节熵（链上 = blake2b("cellcat-hatch-v2" || 未来区块种子 || 蛋的 outpoint)）
 * 纯函数，无状态。相同输入必得相同输出。
 * ------------------------------------------------------------------ */
export function derive(a, b, seed) {
  const out = new Uint8Array(DNA_LEN);
  for (let i = 0; i < DNA_LEN; i++) {
    const pickB = ((seed[i] >> (i % 8)) & 1) === 1;
    const domSrc = pickB ? b : a;   // 显性等位基因来自这一方
    const recSrc = pickB ? a : b;   // 隐性等位基因来自另一方

    let dom = domSrc[i] >> 4;
    const rec = recSrc[i] & 0x0f;

    // 12.5%：显性位退让，直接继承对方的隐性基因（隐性显形）
    if ((seed[(i + 11) % DNA_LEN] & 0x07) === 0) dom = rec;
    // 1/256：变异
    if (seed[i] === 0x00) dom ^= seed[(i + 7) % DNA_LEN] & 0x0f;

    out[i] = ((dom & 0x0f) << 4) | rec;
  }
  return out;
}

/* 创世：从一个种子直接生出一只 Gen0 猫 */
export function genesis(seed) {
  const out = new Uint8Array(DNA_LEN);
  for (let i = 0; i < DNA_LEN; i++) {
    out[i] = ((seed[i] & 0x0f) << 4) | (seed[(i + 17) % DNA_LEN] >> 4);
  }
  return out;
}

/**
 * 创世种子 = blake2b_personalized("ckb-default-hash")("cellcat-genesis-v2" || outpoint[36] || blockSeed[32])。
 * 必须与 crates/cat-common::genesis_seed_hash 逐字节一致：
 * 用密码学哈希将 output_index 与区块头 PoW 熵扩散至全部 32 字节，杜绝同交易多输出半克隆。
 */
const GENESIS_DOMAIN_BYTES = new TextEncoder().encode('cellcat-genesis-v2');
export function genesisSeed(txHashHex, index, blockSeed, hashCkb) {
  if (typeof hashCkb !== 'function') {
    throw new Error('genesisSeed 需要传入 hashCkb (如 ccc.hashCkb)');
  }
  if (!blockSeed || blockSeed.length !== DNA_LEN) {
    throw new Error('genesisSeed 必须提供 32 字节已确认区块头种子 blockSeed');
  }
  const event = new Uint8Array(36);
  const s = String(txHashHex || '').replace(/^0x/i, '');
  for (let i = 0; i < 32; i++) {
    event[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  let v = BigInt(index ?? 0);
  for (let k = 0; k < 4; k++) {
    event[32 + k] = Number(v & 0xffn);
    v >>= 8n;
  }
  const payload = new Uint8Array(GENESIS_DOMAIN_BYTES.length + 36 + 32);
  payload.set(GENESIS_DOMAIN_BYTES, 0);
  payload.set(event, GENESIS_DOMAIN_BYTES.length);
  payload.set(blockSeed, GENESIS_DOMAIN_BYTES.length + 36);
  const digestHex = String(hashCkb(payload)).replace(/^0x/i, '');
  const out = new Uint8Array(DNA_LEN);
  for (let i = 0; i < DNA_LEN; i++) out[i] = parseInt(digestHex.slice(i * 2, i * 2 + 2), 16) || 0;
  return out;
}

/* ------------------------------------------------------------------ *
 * 表现型门控：翅膀（locus #18）需要隐性位落在允许槽位内才会显性长出
 *   - 23 / 256 ≈ 8.98%（严格 < 10%），且稀有度越高槽位越窄
 *   - rec = 0 对全部 1..15 翅型均生效（纯血有翅双亲繁育遗传率 ~87.5%）
 *   - 必须与 crates/gene/src/lib.rs 中的 expressed_allele 逐字节等价
 * ------------------------------------------------------------------ */
export const WING_LOCUS = 18;
export const WING_SLOTS = [0, 4, 2, 2, 2, 1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 1];

/** 第 locusIdx 个基因座由字节 byte 解码出的实际外显等位基因索引（0..15） */
export function expressedAllele(locusIdx, byte) {
  const dom = (byte >> 4) & 0x0f;
  if (locusIdx === WING_LOCUS && dom !== 0) {
    const rec = byte & 0x0f;
    return rec < WING_SLOTS[dom] ? dom : 0;
  }
  return dom;
}

/* ------------------------------------------------------------------ *
 * 解码：DNA -> 32 条属性
 * ------------------------------------------------------------------ */
export function traitsOf(dna) {
  const list = [];
  let score = 0;
  let rare = 0;
  for (let i = 0; i < DNA_LEN; i++) {
    const locus = LOCI[i];
    const dom = expressedAllele(i, dna[i]);
    const rec = dna[i] & 0x0f;
    const w = weightOf(locus, dom);
    score += 256 / w;
    if (w < 10) rare++;
    list.push({
      i,
      key: locus.k,
      zh: locus.zh,
      en: locus.en,
      label: locusLabel(locus),
      kind: locus.kind,
      domIdx: dom,
      dom: locus.v[dom],
      domLabel: alleleLabel(locus, dom),
      recIdx: rec,
      rec: locus.v[rec],
      recLabel: alleleLabel(locus, rec),
      weight: w,
      tier: tierOf(w),
    });
  }
  return { list, rarity: Math.round(score / 8), rareCount: rare };
}

/** 只取显性等位基因（渲染用） */
export function expressed(dna) {
  const out = new Array(DNA_LEN);
  for (let i = 0; i < DNA_LEN; i++) out[i] = expressedAllele(i, dna[i]);
  return out;
}

/** 按 key 取显性基因索引，例如 geneMap(dna).coat */
export function geneMap(dna) {
  const m = {};
  for (let i = 0; i < DNA_LEN; i++) m[LOCI[i].k] = expressedAllele(i, dna[i]);
  return m;
}

/* ------------------------------------------------------------------ *
 * 工具
 * ------------------------------------------------------------------ */
export function toHex(bytes) {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

export function fromHex(hex) {
  const s = hex.replace(/^0x/i, '').replace(/\s+/g, '');
  if (!/^[0-9a-fA-F]*$/.test(s)) throw new Error('非法十六进制');
  if (s.length !== DNA_LEN * 2) throw new Error(`DNA 必须是 ${DNA_LEN} 字节（${DNA_LEN * 2} 个 hex 字符），当前 ${s.length / 2}`);
  const out = new Uint8Array(DNA_LEN);
  for (let i = 0; i < DNA_LEN; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function randomBytes(n = DNA_LEN) {
  const out = new Uint8Array(n);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(out);
  else for (let i = 0; i < n; i++) out[i] = (Math.random() * 256) | 0;
  return out;
}

export function sameDna(a, b) {
  for (let i = 0; i < DNA_LEN; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** UI 预演用：派生第 k 个候选种子（非共识逻辑，只用于"假设熵不同"） */
export function shiftSeed(seed, k) {
  const out = new Uint8Array(DNA_LEN);
  for (let i = 0; i < DNA_LEN; i++) out[i] = (seed[(i + k) % DNA_LEN] + k * 31) & 0xff;
  return out;
}
