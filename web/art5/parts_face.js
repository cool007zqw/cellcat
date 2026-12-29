// CellCat v6.5 — 统一萌系五官与毛型（ears / tail / fur / eyes / mouth / brow / blush）
// 所有 16 种眼型均严格锁定同一套「大眼软萌幼猫」规范，彻底消灭割裂感。

import { IRIS_PALETTES, hexLum, mixHex, star4 } from './parts_env.js';

const CX = 488.6;
const EYE_L = [396, 515];
const EYE_R = [581, 515];

/** 辅助：绘制抚摸时短暂浮现的温柔笑眼（默认 opacity=0，静态导出与明信片永不显示） */
function renderHappyEyesOverlay(lashColor) {
  const arc = (cx, cy, flip) => `
    <path d="M ${cx - 41},${cy + 8} Q ${cx},${cy - 28} ${cx + 41},${cy + 8}" fill="none" stroke="${lashColor}" stroke-width="8.2" stroke-linecap="round"/>
    <path d="M ${cx + flip * 35},${cy + 3} Q ${cx + flip * 47},${cy - 5} ${cx + flip * 51},${cy - 12}" fill="none" stroke="${lashColor}" stroke-width="5.0" stroke-linecap="round"/>
    <path d="M ${cx - 28},${cy + 16} Q ${cx},${cy - 2} ${cx + 28},${cy + 16}" fill="none" stroke="#FF9DB0" stroke-width="3.2" stroke-linecap="round" opacity="0.52"/>`;
  return `<g class="cat-eyes-happy" opacity="0">${arc(EYE_L[0], EYE_L[1], -1)}${arc(EYE_R[0], EYE_R[1], 1)}</g>`;
}

/** 辅助：精致睫毛点缀（激活 loci[28] eyelash，克制优雅） */
function drawEyelashAccent(eyelashIdx, cx, cy, rx, ry, flip, lashColor) {
  if (!eyelashIdx) return '';
  const ox = cx + flip * (rx + 1);
  const oy = cy - 4;
  let col = lashColor;
  if (eyelashIdx === 6) col = '#DFAD42';       // 金睫
  else if (eyelashIdx === 7) col = '#221826';  // 墨黑睫
  else if (eyelashIdx === 8) col = '#FFF8F4';  // 雪白睫
  else if (eyelashIdx === 9) col = '#B684E8';  // 幻彩柔紫睫

  const outerStroke = (dx1, dy1, dx2, dy2, w = 4.2, c = col, op = 0.92) =>
    `<path d="M ${ox},${oy} Q ${ox + flip * dx1},${oy + dy1} ${ox + flip * dx2},${oy + dy2}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" opacity="${op}"/>`;

  switch (eyelashIdx) {
    case 1: // 短睫
      return outerStroke(7, -4, 11, -10, 3.8);
    case 2: // 长睫
      return `${outerStroke(11, -6, 19, -16, 4.2)}${outerStroke(9, 1, 16, -6, 3.2, col, 0.78)}`;
    case 3: // 卷翘睫
      return `${outerStroke(10, -4, 18, -19, 4.4)}${outerStroke(10, 3, 17, -7, 3.4, col, 0.82)}`;
    case 4: // 浓密双羽睫
      return `${outerStroke(11, -6, 18, -16, 5.2)}${outerStroke(10, 1, 16, -6, 4.0)}${outerStroke(7, 8, 12, 4, 3.0, col, 0.66)}`;
    case 5: // 稀疏纤睫
      return outerStroke(8, -5, 13, -12, 2.8, col, 0.76);
    case 6: // 金睫
    case 7: // 黑睫
    case 8: // 白睫
    case 9: // 彩睫
      return `${outerStroke(10, -5, 17, -15, 4.2, col, 0.94)}${outerStroke(8, 2, 14, -5, 3.2, col, 0.78)}`;
    case 10: // 星形睫（眼尾迷你金星）
      return `${outerStroke(9, -5, 15, -13, 3.8)}<g fill="#FFE48A" opacity="0.92">${star4(ox + flip * 16, oy - 15, 6.2)}</g>`;
    case 11: // 下垂温柔睫
      return `${outerStroke(8, 3, 14, 1, 3.8)}${outerStroke(6, 9, 12, 10, 3.0, col, 0.72)}`;
    case 12: // 上扬猫系睫
      return `${outerStroke(10, -8, 19, -20, 4.4)}${outerStroke(8, -2, 15, -12, 3.4, col, 0.82)}`;
    case 13: // 双层上下睫
      return `${outerStroke(10, -5, 17, -15, 4.0)}
        <path d="M ${cx + flip * (rx * 0.56)},${cy + ry - 4} Q ${cx + flip * (rx * 0.64)},${cy + ry + 3} ${cx + flip * (rx * 0.70)},${cy + ry + 5}" fill="none" stroke="${col}" stroke-width="2.6" stroke-linecap="round" opacity="0.62"/>
        <path d="M ${cx + flip * (rx * 0.34)},${cy + ry} Q ${cx + flip * (rx * 0.38)},${cy + ry + 6} ${cx + flip * (rx * 0.42)},${cy + ry + 8}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linecap="round" opacity="0.54"/>`;
    case 14: // 闪烁微光睫
      return `${outerStroke(10, -5, 17, -15, 4.0)}<circle cx="${ox + flip * 15}" cy="${oy - 14}" r="3.2" fill="#FFF8DC" opacity="0.92"/>`;
    case 15: // 泪滴珠光睫
    default:
      return `${outerStroke(9, -4, 15, -12, 3.8)}
        <path d="M ${cx + flip * (rx * 0.44)},${cy + ry + 1} Q ${cx + flip * (rx * 0.49)},${cy + ry + 9} ${cx + flip * (rx * 0.44)},${cy + ry + 12} Q ${cx + flip * (rx * 0.39)},${cy + ry + 9} ${cx + flip * (rx * 0.44)},${cy + ry + 1} Z"
              fill="#D4F2FF" stroke="#8AC6F2" stroke-width="1.2" opacity="0.88"/>`;
  }
}

/** 16 种统一萌系宝石大眼 × 16 瞳色 × 16 瞳孔 × 16 睫毛（含 14=异瞳、15=星辉） */
export function renderEyes(uid, shapeIdx, colorIdx, lashColor, pupilIdx = 0, eyelashIdx = 0) {
  const palL = IRIS_PALETTES[colorIdx] || IRIS_PALETTES[0];
  const palR = colorIdx === 14 ? ['#245C9E', '#65B8F8', '#D4F4FF'] : palL;
  const isStarColor = colorIdx === 15;

  // #05 月牙笑眼（软萌闭眼弯弧 ^ ^）
  if (shapeIdx === 5) {
    const drawArc = (cx, cy, flip) => `
      <path d="M ${cx - 42},${cy + 8} Q ${cx},${cy - 30} ${cx + 42},${cy + 8}" fill="none" stroke="${lashColor}" stroke-width="8.5" stroke-linecap="round"/>
      <path d="M ${cx + flip * 36},${cy + 3} Q ${cx + flip * 48},${cy - 5} ${cx + flip * 52},${cy - 13}" fill="none" stroke="${lashColor}" stroke-width="5.2" stroke-linecap="round"/>
      <path d="M ${cx - 32},${cy + 14} Q ${cx},${cy - 10} ${cx + 32},${cy + 14}" fill="none" stroke="${lashColor}" stroke-width="2.5" stroke-linecap="round" opacity="0.28"/>`;
    return `<g class="cat-eyes-open">${drawArc(EYE_L[0], EYE_L[1], -1)}${drawArc(EYE_R[0], EYE_R[1], 1)}</g>`;
  }

  const drawOne = (tag, cx, cy, pal, flip) => {
    const [top, mid, bot] = pal;
    // 全部眼型维持大眼软萌区间，只用弧度/神态/瞳孔/星芒区分
    let rx = 49.0;
    let ry = 46.5;
    let lidDrop = 0; // 半眯上睑高度（仅 #02 睡眼）
    let tilt = 0;
    let wingStyle = 'normal';

    if (shapeIdx === 1) { rx = 50.0; ry = 44.5; wingStyle = 'long'; }          // 柳叶（温柔翘睫）
    else if (shapeIdx === 2) { rx = 49.5; ry = 45.0; lidDrop = 26; }          // 睡眼（慵懒萌眯）
    else if (shapeIdx === 3) { rx = 49.0; ry = 46.5; }                         // 猫瞳（竖瞳）
    else if (shapeIdx === 4) { rx = 49.5; ry = 47.0; }                         // 星星眼
    else if (shapeIdx === 6) { rx = 52.0; ry = 49.5; }                         // 超大圆眼
    else if (shapeIdx === 7) { rx = 50.5; ry = 43.5; wingStyle = 'sweet'; }    // 甜笑微翘眼
    else if (shapeIdx === 8) { rx = 49.0; ry = 45.0; tilt = -7 * flip; wingStyle = 'long'; } // 上挑元气眼
    else if (shapeIdx === 9) { rx = 49.0; ry = 46.5; tilt = 7 * flip; wingStyle = 'droop'; } // 下垂无辜眼
    else if (shapeIdx === 10) { rx = 50.0; ry = 47.5; }                        // 闪烁双星眼
    else if (shapeIdx === 11) { rx = 50.5; ry = 48.0; }                        // 呆萌大瞳
    else if (shapeIdx === 12) { rx = 50.5; ry = 44.0; tilt = -6 * flip; wingStyle = 'long'; } // 萌系丹凤眼
    else if (shapeIdx === 13) { rx = 49.5; ry = 46.5; }                        // 雾眼（柔光大月牙）
    else if (shapeIdx === 14) { rx = 49.5; ry = 46.5; }                        // 双瞳光环
    else if (shapeIdx === 15) { rx = 50.0; ry = 47.0; }                        // 瞳术星环

    const ix = cx - flip * 2;
    const iy = cy + 2;

    // 瞳孔形态：优先融合眼型特征与 loci[23] pupil 基因座，保持清透萌系
    let pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.42}" ry="${ry * 0.46}" fill="#1E1324"/>`;
    if (shapeIdx === 3) {
      pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.20}" ry="${ry * 0.62}" fill="#1E1324"/>`;
    } else if (shapeIdx === 11) {
      pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.53}" ry="${ry * 0.55}" fill="#1E1324"/>`;
    } else if (shapeIdx === 13) {
      pupil = `
        <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.39}" ry="${ry * 0.43}" fill="#241A36" opacity="0.88"/>
        <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.56}" ry="${ry * 0.59}" fill="none" stroke="#FFFFFF" stroke-width="2.2" opacity="0.48"/>`;
    } else if (shapeIdx === 14) {
      pupil = `
        <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.45}" ry="${ry * 0.48}" fill="#1E1324"/>
        <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.58}" ry="${ry * 0.61}" fill="none" stroke="#FFFFFF" stroke-width="2.4" opacity="0.68"/>`;
    } else if (shapeIdx === 15) {
      pupil = `
        <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.41}" ry="${ry * 0.44}" fill="#1E1324"/>
        <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.62}" ry="${ry * 0.65}" fill="none" stroke="#FFF6C8" stroke-width="2.6" stroke-dasharray="6 5" opacity="0.88"/>
        <g fill="#FFF9DC" opacity="0.92">${star4(ix, iy, 11)}</g>`;
    } else if (pupilIdx) {
      switch (pupilIdx) {
        case 1: // 竖瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.24}" ry="${ry * 0.58}" fill="#1E1324"/>`;
          break;
        case 2: // 横瞳（柔化椭圆）
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.50}" ry="${ry * 0.30}" fill="#1E1324"/>`;
          break;
        case 3: // 星瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.40}" ry="${ry * 0.44}" fill="#1E1324"/>
                   <g fill="#FFF8D2" opacity="0.90">${star4(ix, iy, 11.5)}</g>`;
          break;
        case 4: // 十字星芒瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.40}" ry="${ry * 0.44}" fill="#1E1324"/>
                   <path d="M ${ix},${iy - 10} L ${ix},${iy + 10} M ${ix - 10},${iy} L ${ix + 10},${iy}" stroke="#FFF6D6" stroke-width="2.6" stroke-linecap="round" opacity="0.82"/>`;
          break;
        case 5: // 心形瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.41}" ry="${ry * 0.45}" fill="#1E1324"/>
                   <path d="M ${ix},${iy + 9} C ${ix},${iy + 9} ${ix - 10},${iy + 1} ${ix - 10},${iy - 4} C ${ix - 10},${iy - 8} ${ix - 6},${iy - 10} ${ix - 3},${iy - 7} L ${ix},${iy - 4} L ${ix + 3},${iy - 7} C ${ix + 6},${iy - 10} ${ix + 10},${iy - 8} ${ix + 10},${iy - 4} C ${ix + 10},${iy + 1} ${ix},${iy + 9} ${ix},${iy + 9} Z" fill="#FFB2C8" opacity="0.90"/>`;
          break;
        case 6: // 月牙瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.41}" ry="${ry * 0.45}" fill="#1E1324"/>
                   <path d="M ${ix + 4},${iy - 9} A 9.5,9.5 0 1,0 ${ix + 4},${iy + 9} A 7.2,7.2 0 1,1 ${ix + 4},${iy - 9} Z" fill="#FFF3B8" opacity="0.90"/>`;
          break;
        case 7: // 点瞳（清爽小巧）
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.32}" ry="${ry * 0.35}" fill="#1E1324"/>`;
          break;
        case 8: // 环瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.41}" ry="${ry * 0.45}" fill="#1E1324"/>
                   <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.56}" ry="${ry * 0.58}" fill="none" stroke="#FFFFFF" stroke-width="2.2" opacity="0.62"/>`;
          break;
        case 9: // 空洞柔瞳（空灵雾感）
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.40}" ry="${ry * 0.44}" fill="${top}" opacity="0.58"/>
                   <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.24}" ry="${ry * 0.26}" fill="#FFFDFC" opacity="0.48"/>`;
          break;
        case 10: // 发光瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.38}" ry="${ry * 0.42}" fill="#1E1324"/>
                   <circle cx="${ix}" cy="${iy}" r="7.5" fill="${bot}" opacity="0.82"/>`;
          break;
        case 11: // 双瞳光环
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.42}" ry="${ry * 0.46}" fill="#1E1324"/>
                   <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.58}" ry="${ry * 0.60}" fill="none" stroke="${bot}" stroke-width="2.6" opacity="0.80"/>`;
          break;
        case 12: // 漩涡柔瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.40}" ry="${ry * 0.44}" fill="#1E1324"/>
                   <path d="M ${ix},${iy} m -8,0 a 8,8 0 1,1 14,4 a 5,5 0 1,1 -9,-3" fill="none" stroke="#FFF4D4" stroke-width="2.0" stroke-linecap="round" opacity="0.72"/>`;
          break;
        case 13: // 雪花瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.40}" ry="${ry * 0.44}" fill="#1E1324"/>
                   <g stroke="#E6F8FF" stroke-width="2.0" stroke-linecap="round" opacity="0.88">
                     <line x1="${ix}" y1="${iy - 9}" x2="${ix}" y2="${iy + 9}"/>
                     <line x1="${ix - 8}" y1="${iy - 4.5}" x2="${ix + 8}" y2="${iy + 4.5}"/>
                     <line x1="${ix + 8}" y1="${iy - 4.5}" x2="${ix - 8}" y2="${iy + 4.5}"/>
                   </g>`;
          break;
        case 14: // 火焰暖瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.40}" ry="${ry * 0.44}" fill="#1E1324"/>
                   <path d="M ${ix},${iy - 10} Q ${ix + 8},${iy} ${ix},${iy + 8} Q ${ix - 8},${iy} ${ix},${iy - 10} Z" fill="#FFD27A" opacity="0.86"/>`;
          break;
        case 15: // 黑洞星环瞳
          pupil = `<ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.46}" ry="${ry * 0.49}" fill="#140C1C"/>
                   <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.59}" ry="${ry * 0.62}" fill="none" stroke="#C8A8FF" stroke-width="2.4" stroke-dasharray="5 4" opacity="0.85"/>`;
          break;
      }
    }

    // 高光与星芒（独立包裹 .cat-eye-sparkle 支持微弱灵动闪烁）
    let sparkles = `
      <ellipse cx="${cx - flip * 12.5}" cy="${cy - 14.5}" rx="12.2" ry="10.2" transform="rotate(${-18 * flip} ${cx - flip * 12.5} ${cy - 14.5})" fill="#FFFFFF" opacity="0.97"/>
      <circle cx="${cx - flip * 21.5}" cy="${cy + 6}" r="4.0" fill="#FFFFFF" opacity="0.86"/>`;
    if (shapeIdx === 4 || shapeIdx === 10 || isStarColor) {
      sparkles += `<g fill="#FFFFFF" opacity="0.96">${star4(cx + flip * 12, cy + 14, shapeIdx === 10 ? 11.5 : 10)}</g>`;
    } else {
      sparkles += `<circle cx="${cx + flip * 15}" cy="${cy + 16}" r="4.5" fill="#FFFFFF" opacity="0.90"/>`;
    }
    if (shapeIdx === 10 || isStarColor) {
      sparkles += `<g fill="#FFFFFF" opacity="0.92">${star4(cx - flip * 16, cy - 16, 8)}</g>`;
    }

    // 上眼睑睡眼遮罩（柔和慵懒弯弧，不生硬横切）
    const sleepyLid = lidDrop > 0
      ? `<path d="M ${cx - rx - 6},${cy - ry - 6} L ${cx + rx + 6},${cy - ry - 6} L ${cx + rx + 6},${cy - ry + lidDrop - 2} Q ${cx},${cy - ry + lidDrop + 12} ${cx - rx - 6},${cy - ry + lidDrop - 2} Z" fill="#3A2634" opacity="0.18"/>
         <path d="M ${cx - rx - 3},${cy - ry + lidDrop - 2} Q ${cx},${cy - ry + lidDrop + 12} ${cx + rx + 3},${cy - ry + lidDrop - 2}" fill="none" stroke="${lashColor}" stroke-width="5.6" stroke-linecap="round"/>`
      : '';

    const wx = cx + flip * (rx + (wingStyle === 'long' ? 14 : 10));
    const wy = cy - (wingStyle === 'droop' ? 2 : 14);
    const lx0 = cx - flip * (rx + 1.5);
    const lx1 = cx + flip * (rx + 2.5);
    const lowerY = shapeIdx === 7 ? cy + ry - 1 : cy + ry + 3.5;
    const lashAccent = drawEyelashAccent(eyelashIdx, cx, cy, rx, ry, flip, lashColor);

    return `
      <g class="cat-eye-${tag === 'el' ? 'l' : 'r'}" transform="${tilt ? `rotate(${tilt} ${cx} ${cy})` : ''}">
        <defs>
          <clipPath id="${uid}_${tag}_cl"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/></clipPath>
          <linearGradient id="${uid}_${tag}_ir" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${top}"/><stop offset="52%" stop-color="${mid}"/><stop offset="100%" stop-color="${bot}"/>
          </linearGradient>
          <radialGradient id="${uid}_${tag}_gl" cx="50%" cy="78%" r="55%">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="${shapeIdx === 13 ? 0.76 : 0.84}"/>
            <stop offset="55%" stop-color="${bot}" stop-opacity="0.44"/>
            <stop offset="100%" stop-color="${bot}" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="${uid}_${tag}_sh" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1A0E1C" stop-opacity="0.44"/>
            <stop offset="40%" stop-color="#1A0E1C" stop-opacity="0.06"/>
            <stop offset="100%" stop-color="#1A0E1C" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <ellipse cx="${cx}" cy="${cy + 3.5}" rx="${rx + 3}" ry="${ry + 2.5}" fill="#2B1A24" opacity="0.13"/>
        <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#FFFDFC"/>
        <g clip-path="url(#${uid}_${tag}_cl)">
          <path d="M ${cx - rx - 4},${cy - ry - 4} L ${cx + rx + 4},${cy - ry - 4} L ${cx + rx + 4},${cy - ry * 0.22} Q ${cx},${cy - ry * 0.44} ${cx - rx - 4},${cy - ry * 0.22} Z" fill="#D4C4DC" opacity="0.46"/>
          <ellipse cx="${ix}" cy="${iy}" rx="${rx * 0.81}" ry="${ry * 0.84}" fill="url(#${uid}_${tag}_ir)" stroke="${top}" stroke-width="2.4"/>
          <ellipse cx="${ix}" cy="${iy + 2}" rx="${rx * 0.68}" ry="${ry * 0.70}" fill="none" stroke="${bot}" stroke-width="1.6" opacity="0.34"/>
          <ellipse cx="${ix}" cy="${cy + 17}" rx="${rx * 0.65}" ry="${ry * 0.46}" fill="url(#${uid}_${tag}_gl)"/>
          <path d="M ${ix - rx * 0.42},${cy + 20} Q ${ix},${cy + 34} ${ix + rx * 0.42},${cy + 20}" fill="none" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" opacity="0.52"/>
          ${pupil}
          <ellipse cx="${cx}" cy="${cy - 5}" rx="${rx}" ry="${ry}" fill="url(#${uid}_${tag}_sh)"/>
          <g class="cat-eye-sparkle">${sparkles}</g>
          ${sleepyLid}
        </g>
        <path d="M ${cx - rx + 10},${cy + ry + 6.5} Q ${cx},${lowerY + 7.5} ${cx + rx - 10},${cy + ry + 6.5}" fill="none" stroke="#FFF4EC" stroke-width="3.2" stroke-linecap="round" opacity="0.48"/>
        <path d="M ${cx - rx + 5},${cy + 13} Q ${cx},${lowerY} ${cx + rx - 5},${cy + 13}" fill="none" stroke="${lashColor}" stroke-width="3.2" stroke-linecap="round" opacity="0.64"/>
        <path d="M ${lx0},${cy + 5}
                 C ${cx - flip * (rx * 0.86)},${cy - ry - 6} ${cx + flip * (rx * 0.72)},${cy - ry - 7} ${lx1},${cy - 2}
                 Q ${wx},${wy + 2.5} ${wx + flip * 3.5},${wy - 4}
                 Q ${lx1 + flip * 2.5},${cy - 12} ${cx + flip * (rx * 0.68)},${cy - ry + 3}
                 C ${cx + flip * (rx * 0.15)},${cy - ry + 1.5} ${cx - flip * (rx * 0.76)},${cy - ry + 5.5} ${lx0},${cy + 5} Z"
              fill="${lashColor}"/>
        ${lashAccent}
      </g>`;
  };

  return `<g class="cat-eyes-open">${drawOne('el', EYE_L[0], EYE_L[1], palL, -1)}${drawOne('er', EYE_R[0], EYE_R[1], palR, 1)}</g>${renderHappyEyesOverlay(lashColor)}`;
}

/** 16 种统一线宽萌系猫嘴（坐标锁定鼻尖下 y=562..598） */
export function renderMouth(idx, outline) {
  const stem = `<path d="M ${CX},562 L ${CX},574" stroke="${outline}" stroke-width="4.5" stroke-linecap="round"/>`;
  switch (idx) {
    case 0: // 微笑 :3
      return `${stem}<path d="M 456,574 Q 472,590 488.6,574 Q 505,590 521,574" fill="none" stroke="${outline}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 1: // 张嘴大笑 :D（如豆布样本）
    case 11:
      return `${stem}
        <path d="M 462,573 Q 475,581 488.6,573 Q 502,581 515,573 C 513,602 464,602 462,573 Z" fill="#A63A56" stroke="${outline}" stroke-width="4.5" stroke-linejoin="round"/>
        <path d="M 472,588 Q 488.6,580 505,588 C 500,599 477,599 472,588 Z" fill="#FF8DA1"/>
        <ellipse cx="483" cy="589.5" rx="6" ry="2.8" fill="#FFC4D0" opacity="0.72"/>
        <path d="M 456,570 Q 473,584 488.6,573 Q 504,584 521,570" fill="none" stroke="${outline}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 2: // 吐舌 blep
      return `${stem}
        <path d="M 477,578 C 477,601 500,601 500,578 Z" fill="#FF8DA1" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round"/>
        <path d="M 488.6,581 L 488.6,591" stroke="#D9647C" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M 457,573 Q 472,588 488.6,574 Q 505,588 520,573" fill="none" stroke="${outline}" stroke-width="4.8" stroke-linecap="round"/>`;
    case 3: // 小撇嘴（贴近鼻尖，萌系委屈弧）
      return `<path d="M 471,580 Q 488.6,572 506,580" fill="none" stroke="${outline}" stroke-width="4.8" stroke-linecap="round"/>`;
    case 4: // 甜美大猫嘴 w
      return `${stem}<path d="M 450,572 Q 469,592 488.6,574 Q 508,592 527,572" fill="none" stroke="${outline}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 5: // 三角嘴 v（圆润小萌口）
      return `${stem}<path d="M 474,574 Q 488.6,577 503,574 Q 496,592 488.6,593 Q 481,592 474,574 Z" fill="#FF8CA0" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round"/>`;
    case 6: // 惊讶小圆嘴 O
      return `<ellipse cx="${CX}" cy="583" rx="11" ry="12.5" fill="#B84664" stroke="${outline}" stroke-width="4.4"/>
              <ellipse cx="${CX}" cy="588" rx="5.5" ry="4" fill="#FF98AC"/>`;
    case 7: // 露齿笑
      return `${stem}
        <path d="M 464,575 Q 488.6,579 513,575 C 510,596 467,596 464,575 Z" fill="#FFFFFF" stroke="${outline}" stroke-width="4.4" stroke-linejoin="round"/>`;
    case 8: // 嘟嘴（软萌嘟嘟唇）
      return `<path d="M 476,575 Q 488.6,570 501,575" fill="none" stroke="${outline}" stroke-width="4.6" stroke-linecap="round"/>
              <path d="M 480,586 Q 488.6,592 497,586" fill="none" stroke="${outline}" stroke-width="3.6" stroke-linecap="round" opacity="0.65"/>`;
    case 9: // 俏皮歪嘴笑（连接人中线，猫系坏笑）
      return `${stem}<path d="M 466,579 Q 478,586 488.6,574 Q 504,584 517,570" fill="none" stroke="${outline}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 10: // 无声喵（小巧粉嫩张口）
      return `${stem}<ellipse cx="${CX}" cy="583" rx="7.5" ry="8.5" fill="#FF8FA6" stroke="${outline}" stroke-width="4.0"/>
              <ellipse cx="486.5" cy="580.5" rx="2.5" ry="1.8" fill="#FFD6E0" opacity="0.85"/>`;
    case 12: // 乖巧抿嘴
      return `<path d="M 467,576 Q 488.6,586 510,576" fill="none" stroke="${outline}" stroke-width="4.8" stroke-linecap="round"/>`;
    case 13: // 小虎牙
      return `${stem}
        <polygon points="502,578 510,576 507,589" fill="#FFFFFF" stroke="${outline}" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M 456,574 Q 472,589 488.6,574 Q 505,589 521,574" fill="none" stroke="${outline}" stroke-width="4.8" stroke-linecap="round"/>`;
    case 14: // 波浪呆萌嘴（圆润猫系小波浪，告别生硬锯齿）
      return `${stem}<path d="M 461,577 Q 470,586 479,578 Q 484,573 488.6,577 Q 493,573 498,578 Q 507,586 516,577" fill="none" stroke="${outline}" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 15: // 心形嘴（带柔和嘴角的小巧萌唇，不再像第二个鼻子）
    default:
      return `${stem}
        <path d="M 466,575 Q 477,581 488.6,576 Q 500,581 511,575" fill="none" stroke="${outline}" stroke-width="4.2" stroke-linecap="round"/>
        <path d="M 488.6,593 C 488.6,593 477,585 477,579.5 C 477,575.5 482,574 485.5,577 L 488.6,579.5 L 491.7,577 C 495.2,574 500.2,575.5 500.2,579.5 C 500.2,585 488.6,593 488.6,593 Z"
              fill="#FF829E" stroke="${outline}" stroke-width="3.4" stroke-linejoin="round"/>`;
  }
}

/** 16 种自动明暗适配的精致眉毛 */
export function renderBrow(idx, coatPal) {
  if (!idx) return '';
  const isDark = hexLum(coatPal[0]) < 0.36;
  const col = idx === 10 || isDark ? '#F5ECE8' : coatPal[2];
  const op = idx === 10 || isDark ? 0.85 : 0.72;
  const pair = (dL, dR, w = 5.2) =>
    `<g fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" opacity="${op}"><path d="${dL}"/><path d="${dR}"/></g>`;

  switch (idx) {
    case 1: return pair('M 378,452 Q 396,443 414,450', 'M 563,450 Q 581,443 599,452', 4.6);
    case 2: return pair('M 374,452 Q 396,442 418,451', 'M 559,451 Q 581,442 603,452', 7.5);
    case 3: return pair('M 374,458 Q 395,448 416,444', 'M 561,444 Q 582,448 603,458', 5.2);
    case 4: return pair('M 376,444 Q 396,448 416,456', 'M 561,456 Q 581,448 601,444', 5.2);
    case 5: return pair('M 376,456 Q 398,448 418,444', 'M 559,444 Q 579,448 601,456', 5.4);
    case 6: return pair('M 378,450 L 414,450', 'M 563,450 L 599,450', 5.4);
    case 7: // 柴犬豆豆眉
      return `<g fill="${col}" opacity="${op}"><ellipse cx="396" cy="450" rx="10" ry="7"/><ellipse cx="581" cy="450" rx="10" ry="7"/></g>`;
    case 8: return pair('M 378,452 Q 388,444 398,449 Q 408,443 416,451', 'M 561,451 Q 569,443 579,449 Q 589,444 599,452', 5.0);
    case 9: return pair('M 376,451 L 392,447 M 401,447 L 416,450', 'M 561,450 L 576,447 M 585,447 L 601,451', 5.2);
    case 10: return pair('M 378,452 Q 396,443 414,452', 'M 563,452 Q 581,443 599,452', 5.4);
    case 11: return pair('M 368,454 Q 396,442 422,452', 'M 555,452 Q 581,442 609,454', 4.8);
    case 12: return pair('M 386,450 Q 396,446 406,450', 'M 571,450 Q 581,446 591,450', 5.6);
    case 13: return pair('M 376,454 Q 396,438 416,454', 'M 561,454 Q 581,438 601,454', 5.0);
    case 14: return pair('M 376,444 L 416,458', 'M 561,458 L 601,444', 5.8);
    case 15:
    default: return pair('M 376,452 Q 396,436 416,450', 'M 561,450 Q 581,436 601,452', 5.2);
  }
}

/** 16 种柔雾腮红与面部萌点 */
export function renderBlush(uid, idx) {
  if (!idx) return '';
  const pal = [
    null, '#FF8E9B', '#FFA28A', '#FF7C7C', '#C49BFF', '#FF8FB2', '#FF8E9B', '#FF8E9B',
    '#FF7C9C', '#FF8E9B', '#FF92B2', '#FFB0D0', '#FFA866', '#82C8FF', '#8CE0B4', '#FFD266',
  ];
  const col = pal[idx] || '#FF8E9B';
  const baseGlow = `
    <defs><radialGradient id="${uid}_bl">
      <stop offset="0%" stop-color="${col}" stop-opacity="0.50"/>
      <stop offset="65%" stop-color="${col}" stop-opacity="0.26"/>
      <stop offset="100%" stop-color="${col}" stop-opacity="0"/>
    </radialGradient></defs>
    <ellipse cx="348" cy="568" rx="40" ry="21" fill="url(#${uid}_bl)"/>
    <ellipse cx="629" cy="568" rx="40" ry="21" fill="url(#${uid}_bl)"/>`;

  if (idx === 5 || idx === 11) {
    return `${baseGlow}<g fill="#FFF8D8" opacity="0.88">${star4(344, 566, 8)}${star4(633, 566, 8)}</g>`;
  }
  if (idx === 6 || idx === 9) {
    return `${baseGlow}<g stroke="#FF6B85" stroke-width="3.2" stroke-linecap="round" opacity="0.55">
      <line x1="336" y1="572" x2="344" y2="562"/><line x1="348" y1="572" x2="356" y2="562"/>
      <line x1="620" y1="572" x2="628" y2="562"/><line x1="632" y1="572" x2="640" y2="562"/>
    </g>`;
  }
  if (idx === 7) {
    return `${baseGlow}<g fill="#FF6E88" opacity="0.52">
      <circle cx="338" cy="566" r="4"/><circle cx="354" cy="570" r="3.5"/>
      <circle cx="623" cy="570" r="3.5"/><circle cx="639" cy="566" r="4"/>
    </g>`;
  }
  if (idx === 8) {
    return `${baseGlow}<g fill="#FF6E92" opacity="0.72">
      <path d="M 346,574 C 346,574 336,567 336,562 C 336,559 340,557 343,560 L 346,563 L 349,560 C 352,557 356,559 356,562 C 356,567 346,574 346,574 Z"/>
      <path d="M 631,574 C 631,574 621,567 621,562 C 621,559 625,557 628,560 L 631,563 L 634,560 C 637,557 641,559 641,562 C 641,567 631,574 631,574 Z"/>
    </g>`;
  }
  return baseGlow;
}

/** 15 种高精赛璐璐光影矢量耳型（三段受光渐变 + 内耳绒毛 + 独立左右耳微动分组，100% 无断点） */
export function renderEars(uid, idx, coatPal) {
  if (idx === 0) return '';
  const [coat, shad, out] = coatPal;
  const hiCoat = mixHex(coat, '#FFFDF7', 0.24);
  const earDefs = `
    <defs>
      <linearGradient id="${uid}_ep" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#FF978B"/><stop offset="55%" stop-color="#FFBFB4"/><stop offset="100%" stop-color="#FFDDD5"/>
      </linearGradient>
      <linearGradient id="${uid}_ec" x1="0.2" y1="0" x2="0.8" y2="1">
        <stop offset="0%" stop-color="${hiCoat}"/><stop offset="56%" stop-color="${coat}"/><stop offset="100%" stop-color="${shad}"/>
      </linearGradient>
    </defs>`;
  const earFill = `url(#${uid}_ec)`;
  // 内耳柔绒小簇（让矢量耳拥有和 AI 栅格耳一致的软萌毛绒过渡）
  const innerFluff = `<path d="M 358,348 Q 344,342 334,352 Q 344,358 338,368 Q 352,366 364,356 Z" fill="${hiCoat}" opacity="0.72"/>`;

  // 先用耳底色顺势盖住头顶圆弧接缝，再描顺滑外耳廓并切线落到太阳穴轮廓 (285.5, 448) 处，彻底杜绝任何断点！
  const earShape = (openPath, fill = earFill) => `
    <path d="${openPath} L 348,430 Z" fill="${fill}"/>
    <path d="${openPath}" fill="none" stroke="${out}" stroke-width="6.2" stroke-linecap="round" stroke-linejoin="round"/>`;

  const sym = (leftSvg, withFluff = true) =>
    `${earDefs}<g><g class="cat-ear-l">${leftSvg}${withFluff ? innerFluff : ''}</g><g class="cat-ear-r"><g transform="translate(${(CX * 2).toFixed(1)} 0) scale(-1 1)">${leftSvg}${withFluff ? innerFluff : ''}</g></g></g>`;

  switch (idx) {
    case 1: // 折耳（苏格兰软折耳）
      return sym(`
        <path d="M 404,306 C 354,286 290,304 276,348 C 270,370 288,392 316,388 C 346,382 380,354 404,322 Z"
              fill="${earFill}" stroke="${out}" stroke-width="6.0" stroke-linejoin="round"/>
        <path d="M 284,354 Q 318,380 370,348" fill="none" stroke="${shad}" stroke-width="6" stroke-linecap="round" opacity="0.8"/>`, false);
    case 2: // 圆耳（熊耳）
      return sym(`
        ${earShape('M 402,306 C 362,250 278,274 282,352 C 283,388 286,420 285.5,448')}
        <ellipse cx="332" cy="346" rx="34" ry="38" transform="rotate(-24 332 346)" fill="url(#${uid}_ep)"/>`);
    case 3: // 长尖耳
      return sym(`
        ${earShape('M 408,304 C 366,248 308,210 274,200 C 266,264 276,368 285.5,448')}
        <path d="M 380,322 C 350,278 314,244 288,236 C 284,284 290,354 304,400 Z" fill="url(#${uid}_ep)"/>`);
    case 4: // 绒毛猞猁耳（柔和耳尖绒毛簇 + 软萌内耳绒毛，告别黑色Z字线）
      return sym(`
        ${earShape('M 408,306 C 366,258 312,232 280,226 C 276,214 274,204 282,202 C 288,208 292,216 294,224 C 276,274 276,368 285.5,448')}
        <path d="M 378,326 C 348,286 316,262 294,256 C 288,298 294,358 306,402 Z" fill="url(#${uid}_ep)"/>
        <path d="M 362,334 Q 344,332 332,344 Q 346,348 338,360 Q 354,358 368,348 Z" fill="${coat}" opacity="0.86"/>`);
    case 5: // 双折软耳（自然柔折 + 柔和双层折痕）
      return sym(`
        <path d="M 406,306 C 356,282 288,294 270,336 C 262,358 278,388 306,392 C 338,396 376,364 406,322 Z"
              fill="${earFill}" stroke="${out}" stroke-width="6.0" stroke-linejoin="round"/>
        <path d="M 284,336 Q 324,354 378,330" fill="none" stroke="${shad}" stroke-width="7" stroke-linecap="round" opacity="0.72"/>
        <path d="M 294,364 Q 328,376 364,356" fill="none" stroke="${out}" stroke-width="3.0" stroke-linecap="round" opacity="0.45"/>`, false);
    case 6: // 长兔耳
      return sym(`
        ${earShape('M 412,304 C 396,220 354,160 320,162 C 290,164 288,256 300,368 C 293,398 288,424 285.5,448')}
        <path d="M 386,306 C 374,240 348,192 328,194 C 310,196 310,256 328,338 Z" fill="url(#${uid}_ep)"/>`);
    case 7: // 狐狸大尖耳（深色耳尖柔过渡）
      return sym(`
        ${earShape('M 408,306 C 360,248 294,214 256,214 C 258,280 274,372 285.5,448')}
        <path d="M 304,232 Q 280,220 256,214 Q 258,242 264,268 Q 278,256 286,262 Q 294,246 304,232 Z" fill="${out}" opacity="0.72"/>
        <path d="M 380,324 C 346,282 308,256 280,252 C 282,298 290,358 306,400 Z" fill="url(#${uid}_ep)"/>`);
    case 8: // 短萌小耳
      return sym(`
        ${earShape('M 404,306 C 372,276 324,278 304,310 C 292,336 289,388 285.5,448')}
        <path d="M 378,324 C 358,302 332,302 320,320 C 312,340 314,370 322,394 Z" fill="url(#${uid}_ep)"/>`);
    case 9: // 三花双色耳（柔暖三花配色，消除黑灰硬贴纸感）
      return `${earDefs}
        <g class="cat-ear-l">
          ${earShape('M 408,306 C 364,260 310,234 276,240 C 266,288 274,374 285.5,448', '#ECA262')}
          <path d="M 378,326 C 348,288 314,264 292,268 C 286,304 292,360 306,400 Z" fill="url(#${uid}_ep)"/>
        </g>
        <g class="cat-ear-r"><g transform="translate(${(CX * 2).toFixed(1)} 0) scale(-1 1)">
          ${earShape('M 408,306 C 364,260 310,234 276,240 C 266,288 274,374 285.5,448', '#6B5A58')}
          <path d="M 378,326 C 348,288 314,264 292,268 C 286,304 292,360 306,400 Z" fill="url(#${uid}_ep)" opacity="0.88"/>
        </g></g>`;
    case 10: // 酷飒小缺口耳
      return `${earDefs}
        <g class="cat-ear-l">
          ${earShape('M 408,306 C 364,260 310,234 276,240 C 272,260 270,284 273,308 L 292,316 L 276,332 C 278,370 282,412 285.5,448')}
          <path d="M 378,326 C 348,288 314,264 292,268 C 286,304 292,360 306,400 Z" fill="url(#${uid}_ep)"/>
        </g>
        <g class="cat-ear-r"><g transform="translate(${(CX * 2).toFixed(1)} 0) scale(-1 1)">
          ${earShape('M 408,306 C 364,260 310,234 276,240 C 266,288 274,374 285.5,448')}
          <path d="M 378,326 C 348,288 314,264 292,268 C 286,304 292,360 306,400 Z" fill="url(#${uid}_ep)"/>
        </g></g>`;
    case 11: // 美短卷耳（柔和向后翻卷的圆润耳尖，不再像被剪平）
      return sym(`
        ${earShape('M 406,306 C 368,264 316,248 286,262 C 268,270 268,292 282,304 C 280,348 282,400 285.5,448')}
        <path d="M 282,296 Q 306,274 344,282" fill="none" stroke="${shad}" stroke-width="7.5" stroke-linecap="round" opacity="0.82"/>
        <path d="M 376,328 C 348,298 314,288 296,302 C 294,332 298,372 310,402 Z" fill="url(#${uid}_ep)"/>`);
    case 12: // 大精灵耳
      return sym(`
        ${earShape('M 404,308 C 350,258 276,242 238,262 C 254,324 272,392 285.5,448')}
        <path d="M 374,330 C 336,292 288,278 264,286 C 274,328 288,376 306,404 Z" fill="url(#${uid}_ep)"/>`);
    case 13: // 迷你仓鼠小耳
      return sym(`
        ${earShape('M 398,308 C 374,280 336,286 318,314 C 304,338 292,392 285.5,448')}
        <ellipse cx="350" cy="336" rx="18" ry="22" transform="rotate(-22 350 336)" fill="url(#${uid}_ep)"/>`);
    case 14: // 雪尖耳（柔绒雪尖过渡，告别硬切白三角）
      return sym(`
        ${earShape('M 408,306 C 364,260 310,234 276,240 C 266,288 274,374 285.5,448')}
        <path d="M 322,250 Q 294,238 276,240 Q 271,264 274,288 Q 286,274 296,280 Q 306,264 322,250 Z" fill="#FFFFFF" opacity="0.86"/>
        <path d="M 378,326 C 348,288 314,264 292,268 C 286,304 292,360 306,400 Z" fill="url(#${uid}_ep)"/>`);
    case 15: // 独角星绒耳（幻彩星辉内耳 + 柔和流光金边，传说级辨识度）
    default:
      return `<defs>
        <linearGradient id="${uid}_uep" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FFE0F5"/><stop offset="50%" stop-color="#C6E8FF"/><stop offset="100%" stop-color="#FFF4C8"/>
        </linearGradient>
      </defs>` + sym(`
        ${earShape('M 408,304 C 364,242 302,206 264,202 C 260,268 272,366 285.5,448')}
        <path d="M 318,236 Q 290,214 264,202 Q 262,232 266,260 Q 288,248 318,236 Z" fill="#FFF3B8" opacity="0.88"/>
        <path d="M 380,324 C 348,278 310,248 282,242 C 280,290 290,356 306,400 Z" fill="url(#${uid}_uep)"/>
        <g fill="#FFFFFF" opacity="0.96">${star4(324, 304, 15)}</g>`);
  }
}

/** 14 种高精赛璐璐矢量尾型（#00 使用原 AI 弯尾 tail00/XX.webp，#04 为无尾） */
export function renderTail(uid, idx, coatPal, bellyHex) {
  if (idx === 0 || idx === 4) return '';
  const [coat, shad, out] = coatPal;
  const hiCoat = mixHex(coat, '#FFFDF7', 0.28);
  const strokeTail = (d, w = 44) => `
    <path d="${d}" fill="none" stroke="${out}" stroke-width="${w + 11.5}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="${shad}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="${coat}" stroke-width="${w - 8}" stroke-linecap="round" stroke-linejoin="round" transform="translate(-3 -3)"/>
    <path d="${d}" fill="none" stroke="${hiCoat}" stroke-width="${Math.max(6, Math.round(w * 0.22))}" stroke-linecap="round" stroke-linejoin="round" transform="translate(-6 -7)" opacity="0.46"/>`;

  switch (idx) {
    case 1: return strokeTail('M 615,868 C 725,864 762,764 714,728 C 676,700 660,746 694,764', 42); // 卷曲
    case 2: // 蓬松大毛尾（云朵绒毛外轮廓，告别光滑香肠感）
      return `<path d="M 616,866 C 676,876 728,850 748,816 C 768,808 784,782 778,754 C 792,732 786,692 764,676 C 742,654 704,660 694,686 C 674,700 672,734 682,756 C 672,786 654,812 620,832 Z"
                    fill="${coat}" stroke="${out}" stroke-width="5.8" stroke-linejoin="round"/>
              <path d="M 632,858 C 698,864 762,812 762,728" fill="none" stroke="${shad}" stroke-width="13" stroke-linecap="round" opacity="0.58"/>
              <path d="M 718,684 Q 748,682 758,708" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" opacity="0.34"/>`;
    case 3: return strokeTail('M 615,864 Q 674,852 694,814', 40); // 短尾
    case 5: // 双尾（一高一低自然舒展 S 弧双尾，告别弹弓叉）
      return `${strokeTail('M 615,862 C 696,842 728,764 706,698 C 698,676 716,664 730,676', 32)}
              ${strokeTail('M 616,872 C 712,882 782,824 776,752 C 772,728 794,724 800,742', 30)}`;
    case 6: // 闪电尾
      return `<path d="M 616,866 L 690,842 L 672,796 L 752,764 L 730,726 L 788,700 L 758,748 L 774,778 L 698,816 L 714,856 L 620,886 Z"
                    fill="${coat}" stroke="${out}" stroke-width="5.4" stroke-linejoin="round"/>`;
    case 7: // 环纹尾
      return `${strokeTail('M 615,868 C 718,864 756,772 722,688', 42)}
              <g stroke="${out}" stroke-width="9" stroke-linecap="round" opacity="0.45">
                <line x1="686" y1="846" x2="714" y2="824"/>
                <line x1="712" y1="794" x2="744" y2="788"/>
                <line x1="716" y1="736" x2="746" y2="744"/>
              </g>`;
    case 8: // 绒球兔尾（蓬松云朵毛球，告别光滑圆珠）
      return `<path d="M 632,852 C 630,828 650,814 668,822 C 682,812 704,824 704,844 C 714,858 704,882 686,884 C 674,894 648,892 640,876 C 628,872 628,860 632,852 Z"
                    fill="${coat}" stroke="${out}" stroke-width="5.6" stroke-linejoin="round"/>
              <circle cx="662" cy="844" r="14" fill="#FFFFFF" opacity="0.26"/>`;
    case 9: // 人鱼分叉尾（真正萌系人鱼尾鳍，告别恶魔箭头细线）
      return `${strokeTail('M 615,868 C 698,864 736,804 728,740', 32)}
              <path d="M 728,744 C 708,720 688,704 684,680 C 708,688 724,704 732,724 C 742,704 762,690 786,690 C 776,716 756,736 732,748 Z"
                    fill="${bellyHex}" stroke="${out}" stroke-width="5.2" stroke-linejoin="round"/>
              <path d="M 728,738 Q 708,712 696,694 M 734,740 Q 754,716 772,702" fill="none" stroke="${out}" stroke-width="2.8" stroke-linecap="round" opacity="0.45"/>`;
    case 10: return strokeTail('M 615,868 C 722,866 756,784 720,710 C 696,668 658,696 678,728', 36); // 问号尾
    case 11: return strokeTail('M 615,868 C 722,866 764,798 730,750 C 698,712 666,756 694,782 C 714,798 730,776 716,764', 34); // 螺旋尾
    case 12: return strokeTail('M 615,876 C 698,894 786,882 828,844', 36); // 拖地长尾
    case 13: return strokeTail('M 615,868 C 694,864 722,786 718,704 C 716,672 732,654 748,662', 36); // 翘起长尾（柔和微卷尾尖）
    case 14: return strokeTail('M 615,868 Q 694,866 720,828 Q 736,802 710,778 Q 692,764 708,744', 35); // 折尾（柔和圆润折弯，告别PVC直角）
    case 15: // 九尾狐扇尾
    default:
      return `<g>
        ${[-28, -14, 0, 14, 28].map((ang, k) => `
          <g transform="rotate(${ang} 620 855)">
            <path d="M 618,864 C 700,858 774,786 786,700 C 756,704 710,746 618,838 Z"
                  fill="${k % 2 ? shad : coat}" stroke="${out}" stroke-width="5.2" stroke-linejoin="round"/>
            <path d="M 744,742 Q 768,722 784,704 Q 764,744 748,756 Z" fill="${bellyHex}" opacity="0.88"/>
          </g>`).join('')}
      </g>`;
  }
}

/** 各尾型的尾尖锚点 [x, y, rotDeg]（含 #00 AI 弯尾，跳过 #04 无尾） */
const TAIL_TIP_ANCHORS = {
  0: [744, 718, -18],
  1: [694, 764, 24],
  2: [754, 678, -14],
  3: [694, 814, -22],
  5: [730, 676, -12],
  6: [786, 702, -26],
  7: [722, 688, -18],
  8: [684, 838, 10],
  9: [732, 738, -8],
  10: [678, 728, 32],
  11: [716, 764, 20],
  12: [828, 844, 24],
  13: [748, 662, -16],
  14: [708, 744, -14],
  15: [782, 704, -12],
};

/** 16 种精致尾尖饰品与渐层（激活 loci[27] tailTip，挂在 .cat-tail 内随尾摆动） */
export function renderTailTip(uid, tailIdx, tipIdx, coatPal, bellyHex) {
  if (!tipIdx || tailIdx === 4) return '';
  const anchor = TAIL_TIP_ANCHORS[tailIdx];
  if (!anchor) return '';
  const [tx, ty, rot] = anchor;
  const [, , out] = coatPal;
  const wrap = (inner) => `<g transform="translate(${tx} ${ty}) rotate(${rot})">${inner}</g>`;

  switch (tipIdx) {
    case 1: // 白色柔尖
      return wrap(`<ellipse cx="0" cy="0" rx="17" ry="13" fill="#FFFDF9" opacity="0.92"/>`);
    case 2: // 黑色柔尖
      return wrap(`<ellipse cx="0" cy="0" rx="17" ry="13" fill="#2B2434" opacity="0.88"/>`);
    case 3: // 渐层腹色尖
      return wrap(`<defs><radialGradient id="${uid}_tt"><stop offset="0%" stop-color="${bellyHex}" stop-opacity="0.95"/><stop offset="100%" stop-color="${bellyHex}" stop-opacity="0"/></radialGradient></defs>
        <circle cx="0" cy="0" r="22" fill="url(#${uid}_tt)"/>`);
    case 4: // 星星尾尖
      return wrap(`<g fill="#FFE68C" stroke="${out}" stroke-width="2.4" stroke-linejoin="round">${star4(0, 0, 17)}</g>`);
    case 5: // 爱心尾尖
      return wrap(`<path d="M 0,13 C 0,13 -15,3 -15,-5 C -15,-11 -9,-14 -4,-10 L 0,-6 L 4,-10 C 9,-14 15,-11 15,-5 C 15,3 0,13 0,13 Z" fill="#FF92B0" stroke="${out}" stroke-width="3.0" stroke-linejoin="round"/>`);
    case 6: // 暖焰尾尖
      return wrap(`<path d="M 0,-20 C 12,-8 14,6 0,14 C -14,6 -12,-8 0,-20 Z" fill="#FF9C54" stroke="${out}" stroke-width="2.8" stroke-linejoin="round"/><path d="M 0,-10 C 6,-2 7,5 0,10 C -7,5 -6,-2 0,-10 Z" fill="#FFF3B0"/>`);
    case 7: // 冰晶尾尖
      return wrap(`<polygon points="0,-18 11,0 0,16 -11,0" fill="#B8F0FF" stroke="${out}" stroke-width="2.8" stroke-linejoin="round"/><polygon points="0,-14 5,0 0,10 -5,0" fill="#FFFFFF" opacity="0.7"/>`);
    case 8: // 小光环尾尖
      return wrap(`<ellipse cx="0" cy="-14" rx="18" ry="6" fill="none" stroke="#FFE68C" stroke-width="3.8" filter="url(#${uid}_glow)"/>`);
    case 9: // 樱花瓣尾尖
      return wrap(`<path d="M 0,12 C -12,4 -14,-10 -4,-14 L 0,-9 L 4,-14 C 14,-10 12,4 0,12 Z" fill="#FFB8CE" stroke="${out}" stroke-width="2.6" stroke-linejoin="round"/>`);
    case 10: // 精致小丝带蝴蝶结
      return wrap(`
        <path d="M -2,0 L -18,-10 C -22,-3 -20,7 -14,10 Z" fill="#FF98B4" stroke="${out}" stroke-width="2.8" stroke-linejoin="round"/>
        <path d="M 2,0 L 18,-10 C 22,-3 20,7 14,10 Z" fill="#FF98B4" stroke="${out}" stroke-width="2.8" stroke-linejoin="round"/>
        <circle cx="0" cy="0" r="5.2" fill="#FFD2DF" stroke="${out}" stroke-width="2.4"/>`);
    case 11: // 迷你金铃铛
      return wrap(`
        <circle cx="0" cy="4" r="11" fill="#FFD86B" stroke="${out}" stroke-width="3.0"/>
        <path d="M -7,7 Q 0,11 7,7" fill="none" stroke="${out}" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="-3.5" cy="0.5" r="2.6" fill="#FFFDF2" opacity="0.88"/>`);
    case 12: // 柔绒流苏
      return wrap(`
        <path d="M -6,0 L -11,18 M 0,0 L 0,21 M 6,0 L 11,18" stroke="#F4A4B8" stroke-width="3.8" stroke-linecap="round"/>
        <circle cx="0" cy="-2" r="6" fill="#FFE08C" stroke="${out}" stroke-width="2.4"/>`);
    case 13: // 宝石坠
      return wrap(`<polygon points="0,-14 11,-2 0,14 -11,-2" fill="#9CE2FF" stroke="${out}" stroke-width="2.8" stroke-linejoin="round"/><circle cx="-2" cy="-5" r="2.8" fill="#FFFFFF" opacity="0.9"/>`);
    case 14: // 彩虹柔尖
      return wrap(`<defs><linearGradient id="${uid}_ttr" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FFA4C2"/><stop offset="50%" stop-color="#FFE48A"/><stop offset="100%" stop-color="#9BEAC8"/></linearGradient></defs>
        <ellipse cx="0" cy="0" rx="18" ry="14" fill="url(#${uid}_ttr)" opacity="0.92"/>`);
    case 15: // 星辉闪光尾尖
    default:
      return wrap(`<g fill="#FFF7CC" filter="url(#${uid}_glow)">${star4(0, -4, 15)}${star4(14, -14, 7)}${star4(-14, 10, 6)}</g>`);
  }
}

/** 15 种毛量/光泽修饰（柔和下颌弯弧绒毛，避开胡须穿插，绝无生硬尖刺与嘴下硬碗！） */
export function renderFur(uid, idx, coatPal) {
  if (!idx) return '';
  const [coat, shad, out] = coatPal;
  // 圆润柔弧下颊绒毛簇（贴合下颌弧度 y=566..608，完全避开 y=525..565 胡须区）
  const cheekTuft = (scale = 1) => {
    const dx = Math.round(10 * scale);
    return `<g>
      <path d="M 284,568 Q ${264 - dx},576 ${268 - dx * 0.6},590 Q ${260 - dx * 0.8},600 288,604" fill="${coat}" stroke="${out}" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 694,568 Q ${714 + dx},576 ${710 + dx * 0.6},590 Q ${718 + dx * 0.8},600 690,604" fill="${coat}" stroke="${out}" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>
    </g>`;
  };
  const crownTuft = `<path d="M 466,296 Q 478,274 488.6,288 Q 499,270 510,296" fill="${coat}" stroke="${out}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  const sheen = `<path d="M 432,336 Q 488.6,320 546,336" fill="none" stroke="#FFFFFF" stroke-width="7.5" stroke-linecap="round" opacity="0.42"/>`;

  switch (idx) {
    case 1: return cheekTuft(0.6);
    case 2: return cheekTuft(1.0);
    case 3: return `${cheekTuft(1.1)}${crownTuft}`;
    case 4: return crownTuft;
    case 5: // 柔卷耳下小毛弧（告别僵硬正圆肿块）
      return `<g fill="${coat}" stroke="${out}" stroke-width="4.4" stroke-linecap="round">
        <path d="M 282,566 C 266,570 264,588 278,596 C 284,598 288,594 290,590"/>
        <path d="M 696,566 C 712,570 714,588 700,596 C 694,598 690,594 688,590"/>
      </g>`;
    case 6: return `${cheekTuft(1.3)}${crownTuft}`;
    case 7:
    case 10:
    case 12: return `${sheen}${idx === 12 ? `<g fill="#FFFFFF" opacity="0.88">${star4(544, 336, 10)}</g>` : ''}`;
    case 8: return `${cheekTuft(0.85)}${crownTuft}`;
    case 9: return ''; // 贴服光滑
    case 11: // 羊毛卷顶毛（一体云朵柔卷轮廓，告别3颗孤立圆球）
      return `<path d="M 454,298 C 450,278 468,270 478,278 C 483,265 495,265 500,278 C 510,270 528,278 524,298"
                    fill="${coat}" stroke="${out}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 13: // 呆毛两根
      return `<path d="M 484,294 Q 476,268 468,272 M 492,294 Q 502,266 512,272" fill="none" stroke="${out}" stroke-width="4.6" stroke-linecap="round"/>`;
    case 14: // 厚重柔毛（下颊双层柔毛 + 顶毛，移除僵硬嘴下领片）
      return `${cheekTuft(1.15)}${crownTuft}`;
    case 15: // 云朵柔毛
    default:
      return `${cheekTuft(0.85)}<path d="M 454,296 Q 468,276 488.6,282 Q 509,276 523,296" fill="${coat}" stroke="${out}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
}
