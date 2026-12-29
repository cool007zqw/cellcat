// CellCat — art5 图层渲染 v7.0（软萌幼猫 + 赛璐璐统一光影 + 26基因联动 + Live2D-lite 微动画）
//
// 全量对齐 CryptoKitties Gen-0 的 10 大视觉维度 × 16 变体（共 26 项基因联动）：
//   - 底猫躯干：v6.5 修长软萌幼猫底版 + 16 套手调零灰边毛色（coat/00..15.webp）
//   - 毛发内裁切：fur_mask.webp 将花纹/胸毛/袜饰/印记/统一受光精准限制在深咖描边内侧
//   - 五官统一：16 种眼型 × 16 瞳色 × 16 瞳孔 × 16 睫毛 + 卧蚕高光 + 抚摸笑眼层
//   - 灵动微动画：尾巴/耳朵/眨眼/翅膀/光环/星尘分层锚点 + 按 DNA 错峰相位（明信片静态导出 100% 兼容）
//   - 智能防穿模：帽子 / 角 / 光环自动做错层、接触投影与高度抬升，绝不穿模打架

import { geneMap } from '../gene.js';
import { pick } from '../i18n.js';
import {
  COAT_PALETTES, COAT_HEX, BELLY_HEX, HIGHLIGHT_HEX, IRIS_HEX,
  contrastPatternHex, renderBg, renderAura, renderSparkle,
  renderPattern, renderChest, renderSocks, renderFurLighting, renderMarking,
} from './parts_env.js';
import {
  renderEyes, renderMouth, renderBrow, renderBlush,
  renderEars, renderTail, renderTailTip, renderFur,
} from './parts_face.js';
import {
  renderWings, renderNeck, renderHeadAccessories,
} from './parts_acc.js';

export { COAT_HEX, BELLY_HEX, HIGHLIGHT_HEX, IRIS_HEX };

const BASE = import.meta.url.includes('/dist/')
  ? new URL('../art5/', import.meta.url).href
  : new URL('./', import.meta.url).href;
const ASSET_V = '651';
const VIEW = 1024;
const idx = (i) => String(Math.max(0, Math.min(15, i | 0))).padStart(2, '0');

/** 16 体型柔和微比例 [sx, sy]（收紧横向幅度，绝不拉胖压扁，以底部爪基线为锚点） */
const BODY_SCALE = [
  [1.00, 1.00], [0.96, 1.03], [1.02, 0.99], [1.02, 0.98],
  [1.01, 1.00], [0.97, 1.02], [1.01, 0.97], [0.95, 1.04],
  [1.03, 0.98], [0.98, 1.01], [1.02, 1.01], [1.03, 0.97],
  [0.95, 1.03], [0.99, 0.99], [0.99, 1.02], [1.02, 0.99],
];

let _uid = 0;

/**
 * 渲染一只基因猫。
 * @param {Uint8Array|number[]} dna 32 字节 DNA
 * @param {{ size?: number, bg?: boolean }} [opts]
 * @returns {string} 完整 <svg>
 */
export function renderCat(dna, opts = {}) {
  const g = geneMap(dna);
  const size = opts.size || 200;
  const showBg = opts.bg !== false;
  const showShadow = opts.shadow !== false;
  const uid = `a6_${++_uid}`;

  const coatPal = COAT_PALETTES[g.coat] || COAT_PALETTES[0];
  const outline = coatPal[2];
  const bellyHex = BELLY_HEX[g.belly] || BELLY_HEX[0];
  const patHex = contrastPatternHex(g.coat, g.belly);
  const code = idx(g.coat);

  // 1) 环境与背景层（不随体型缩放）
  const back = [];
  if (showBg) {
    back.push(renderBg(uid, g.bg));
    if (g.aura) back.push(`<g class="cat-aura">${renderAura(uid, g.aura)}</g>`);
    if (g.sparkle) back.push(`<g class="cat-sparkle">${renderSparkle(uid, g.sparkle)}</g>`);
  } else {
    if (showShadow) {
      back.push(`<ellipse cx="512" cy="924" rx="228" ry="34" fill="#5e402b" opacity=".16"/>`);
      back.push(`<ellipse cx="512" cy="924" rx="148" ry="18" fill="#4a301e" opacity=".14"/>`);
    }
    if (g.aura && !opts.clean) back.push(`<g class="cat-aura">${renderAura(uid, g.aura)}</g>`);
  }

  // 2) 猫体与所有部件（统一挂在 1.07× 主角构图 + 温柔体型微比例组内）
  const body = [];

  // 翅膀（背层，支持轻柔扇动）
  if (g.wings) body.push(`<g class="cat-wings">${renderWings(uid, g.wings, outline)}</g>`);

  // 尾巴 + 尾尖饰品（#00 用原 AI 精致弯尾，#04 无尾，其余用赛璐璐渐变矢量尾，统一随尾根摇摆）
  if (g.tail !== 4) {
    const tailBase = g.tail === 0
      ? `<image href="${BASE}tail00/${code}.webp?v=${ASSET_V}" x="0" y="0" width="${VIEW}" height="${VIEW}"/>`
      : renderTail(uid, g.tail, coatPal, bellyHex);
    const tailTip = g.tailTip ? renderTailTip(uid, g.tail, g.tailTip, coatPal, bellyHex) : '';
    body.push(`<g class="cat-tail">${tailBase}${tailTip}</g>`);
  }

  // 主躯干（无灰边手调毛色）
  body.push(`<image href="${BASE}coat/${code}.webp?v=${ASSET_V}" x="0" y="0" width="${VIEW}" height="${VIEW}"/>`);

  // 毛发内裁切层：胸毛 + 花纹 + 贴爪袜饰 + 精致印记 + 统一赛璐璐顶光逆光（深色轮廓与趾线自然留在最上层！）
  const chestDominant = g.pattern === 4 || g.pattern === 9 || g.pattern === 10 || g.pattern === 11 || g.pattern === 12 || g.pattern === 15;
  const chestSvg = g.chest
    ? (chestDominant
      ? (g.pattern === 4 ? '' : `<g opacity="0.34">${renderChest(uid, g.chest, bellyHex)}</g>`)
      : renderChest(uid, g.chest, bellyHex))
    : '';
  const furInterior = [
    chestSvg,
    g.pattern ? renderPattern(uid, g.pattern, patHex, bellyHex) : '',
    g.socks ? renderSocks(uid, g.socks, bellyHex) : '',
    g.marking ? renderMarking(uid, g.marking, coatPal, patHex) : '',
    renderFurLighting(uid, coatPal),
  ].join('');
  body.push(`<g mask="url(#${uid}_fm)">${furInterior}</g>`);

  // 毛量修饰（精准随主毛色与描边色）
  if (g.fur) body.push(renderFur(uid, g.fur, coatPal));

  // 耳型（#00 用原 AI 尖立耳，#01..#15 用赛璐璐渐变矢量耳）
  if (g.ears === 0) {
    body.push(`<g class="cat-ears"><image href="${BASE}ear00/${code}.webp?v=${ASSET_V}" x="0" y="0" width="${VIEW}" height="${VIEW}"/></g>`);
  } else {
    body.push(`<g class="cat-ears">${renderEars(uid, g.ears, coatPal)}</g>`);
  }

  // 五官：柔雾腮红 -> 宝石大眼(含瞳孔/睫毛/卧蚕/抚摸笑眼) -> 自适应眉毛 -> 统一线宽猫嘴
  if (g.blush) body.push(`<g class="cat-blush">${renderBlush(uid, g.blush)}</g>`);
  body.push(`<g class="cat-eyes">${renderEyes(uid, g.eyeShape, g.eyes, outline, g.pupil, g.eyelash)}</g>`);
  if (g.brow) body.push(renderBrow(g.brow, coatPal));
  body.push(renderMouth(g.mouth, outline));

  // 颈饰（贴合颈弧 + 投影）
  if (g.neck) body.push(renderNeck(uid, g.neck, outline));

  // 头饰 + 角 + 光环（自动错层、接触投影与防穿模调度！）
  if (g.headwear || g.horns || g.halo) {
    body.push(renderHeadAccessories(uid, g.headwear, g.horns, g.halo, outline));
  }

  const [bsx, bsy] = BODY_SCALE[g.body] || [1, 1];
  const sx = (1.07 * bsx).toFixed(4);
  const sy = (1.07 * bsy).toFixed(4);
  const tf = `translate(500 946) scale(${sx} ${sy}) translate(-500 -946)`;

  // 按 DNA 生成确定性相位错峰（0..3.5s），让多只猫同屏时自然错开眨眼与摇尾
  const d0 = dna && dna.length >= 5 ? (dna[0] * 31 + dna[1] * 17 + dna[4]) : 0;
  const phaseDelay = `${((d0 % 36) / 10).toFixed(1)}s`;

  const maskDef = `<mask id="${uid}_fm"><image href="${BASE}fur_mask.webp?v=${ASSET_V}" x="0" y="0" width="${VIEW}" height="${VIEW}"/></mask>`;

  return `<svg class="cat-art" style="--cat-d:${phaseDelay}" viewBox="0 0 ${VIEW} ${VIEW}" width="${size}" height="${size}" role="img" aria-label="${pick('基因猫', 'CellCat')}" xmlns="http://www.w3.org/2000/svg">`
    + `<defs>`
    + `<filter id="${uid}_glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
    + maskDef
    + `</defs>`
    + back.join('')
    + `<g transform="${tf}">${body.join('')}</g>`
    + `</svg>`;
}
