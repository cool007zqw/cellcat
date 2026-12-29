// CellCat v6.5 — 配色表 + 环境层（bg / aura / sparkle）+ 毛发内裁切层（pattern / chest / socks）
// 所有 SVG ID 均带 uid 前缀，确保同屏多只猫零 ID 冲突。

/** 16 主毛色 [coat, shadow, outline]（严格对齐 build_v6_base.py 与 loci[1]） */
export const COAT_PALETTES = [
  ['#FFF2E0', '#F0CEB2', '#3F2A26'], // 00 奶油
  ['#F7AE63', '#DA813E', '#3E2620'], // 01 橘虎
  ['#3B3445', '#262030', '#181320'], // 02 玄猫
  ['#D0D6E0', '#A4AEC0', '#313644'], // 03 银灰
  ['#E9D8BE', '#C9B190', '#3E2E24'], // 04 锡兰
  ['#8B5A44', '#633C2C', '#2B1914'], // 05 巧克力
  ['#99A7BE', '#71819E', '#2A3244'], // 06 蓝灰
  ['#CFC2F0', '#A592D8', '#382640'], // 07 薰衣草
  ['#9BE5C9', '#6EC4A8', '#342426'], // 08 薄荷
  ['#FAD0DE', '#E59FB7', '#422632'], // 09 樱粉
  ['#F69984', '#D96D59', '#422320'], // 10 珊瑚
  ['#F7D576', '#D9AA44', '#402B1C'], // 11 金
  ['#88CFC9', '#5CA8A4', '#26383B'], // 12 青碧
  ['#FAFBFD', '#DCE2EE', '#3B3442'], // 13 雪白
  ['#3E4870', '#272F50', '#161A30'], // 14 午夜
  ['#CF9764', '#A66D3E', '#3A2318'], // 15 焦糖
];

export const COAT_HEX = COAT_PALETTES.map((p) => p[0]);

/** 16 腹色 / 点缀色（对齐 loci[3] belly） */
export const BELLY_HEX = [
  '#FFFDF9', '#FFF4E2', '#E8EEF6', '#FFE2C2',
  '#FDF0C2', '#D4F7EA', '#FFD8E6', '#D2EBFF',
  '#FFF3B8', '#FFDAC8', '#E9D9FF', '#E2ECBE',
  '#5A6270', '#EAEFF6', '#E1E6EE', '#7B5744',
];

/** 16 副色 / 花纹色（Highlight Color） */
export const HIGHLIGHT_HEX = [
  '#A67B5B', '#CC6E2E', '#5A6174', '#CC8A54',
  '#BE9848', '#42A88C', '#DF7498', '#5B8EC9',
  '#CFA93A', '#DF7B5E', '#8F6DC9', '#779A4A',
  '#4E5668', '#7C8CA0', '#6E7D98', '#744834',
];

/** 16 宝石瞳色 [top, mid, bottom]（对齐 loci[4] eyes；14=异瞳，15=星辉） */
export const IRIS_PALETTES = [
  ['#9E5A14', '#EC9E34', '#FFE89A'], // 00 琥珀
  ['#1B6A4A', '#3BC17B', '#B9F7CA'], // 01 翠绿
  ['#1D4A9C', '#4684F0', '#BCE6FF'], // 02 钴蓝
  ['#572A9A', '#9A63E8', '#E6CCFF'], // 03 紫罗兰
  ['#A67212', '#F3C842', '#FFF5B0'], // 04 金
  ['#8A1C3C', '#E4496A', '#FFB8CB'], // 05 石榴红
  ['#166B72', '#34C5BC', '#B8F9F2'], // 06 青
  ['#4B5668', '#8F9EB4', '#DCE4F0'], // 07 银灰
  ['#9B6418', '#E2A93E', '#FFEA9C'], // 08 蜜糖
  ['#3B6328', '#74A952', '#D2F0B4'], // 09 苔绿
  ['#7B1E4E', '#EB5E95', '#FFC2D9'], // 10 玫瑰
  ['#2A6BA8', '#74CEFF', '#DCF6FF'], // 11 冰蓝
  ['#A64416', '#F88A38', '#FFD79E'], // 12 橙
  ['#1D2230', '#485068', '#9BA6BE'], // 13 墨黑
  ['#A86214', '#F2B642', '#FFF0A6'], // 14 异瞳（左金，右冰蓝在 parts_face 处理）
  ['#3A3B9A', '#7E88FF', '#D4F4FF'], // 15 星辉
];

export const IRIS_HEX = IRIS_PALETTES.map((p) => p[1]);

export function hexLum(hex) {
  const s = hex.replace('#', '');
  const r = parseInt(s.slice(0, 2), 16) / 255;
  const g = parseInt(s.slice(2, 4), 16) / 255;
  const b = parseInt(s.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rgb2hex(r, g, b) {
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return `#${f(r)}${f(g)}${f(b)}`;
}

function hex2rgb(hex) {
  const s = hex.replace('#', '');
  return [
    parseInt(s.slice(0, 2), 16) / 255,
    parseInt(s.slice(2, 4), 16) / 255,
    parseInt(s.slice(4, 6), 16) / 255,
  ];
}

/** 在两色之间平滑混合，用于生成统一受光高光色与柔影色 */
export function mixHex(hexA, hexB, t = 0.5) {
  const a = hex2rgb(hexA);
  const b = hex2rgb(hexB);
  return rgb2hex(
    a[0] * (1 - t) + b[0] * t,
    a[1] * (1 - t) + b[1] * t,
    a[2] * (1 - t) + b[2] * t,
  );
}

/** 保证花纹色与主毛色有舒适柔和的可读对比度 */
export function contrastPatternHex(coatIdx, bellyIdx) {
  const coat = COAT_PALETTES[coatIdx]?.[0] || COAT_PALETTES[0][0];
  const pat = HIGHLIGHT_HEX[bellyIdx] || HIGHLIGHT_HEX[0];
  const lc = hexLum(coat);
  const lp = hexLum(pat);
  if (Math.abs(lc - lp) >= 0.22) return pat;
  const rgb = hex2rgb(pat);
  if (lc < 0.44) {
    return rgb2hex(rgb[0] * 0.45 + 0.50, rgb[1] * 0.45 + 0.48, rgb[2] * 0.45 + 0.46);
  }
  return rgb2hex(rgb[0] * 0.64, rgb[1] * 0.62, rgb[2] * 0.60);
}

/** 保证燕尾嘴周浅毛永远柔润自然，不会因深色或高饱和腹色变成“黑大嘴/绿胡子” */
function softMuzzleHex(bellyHex) {
  const lum = hexLum(bellyHex);
  const [r, g, b] = hex2rgb(bellyHex);
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  if (lum >= 0.78 && sat <= 0.14) return bellyHex;
  const t = lum < 0.55 ? 0.78 : 0.62;
  return rgb2hex(r * (1 - t) + 1.0 * t, g * (1 - t) + 0.975 * t, b * (1 - t) + 0.95 * t);
}

/** 4 角星辅助路径 */
export function star4(cx, cy, r) {
  const m = r * 0.28;
  return `<polygon points="${cx},${cy - r} ${cx + m},${cy - m} ${cx + r},${cy} ${cx + m},${cy + m} ${cx},${cy + r} ${cx - m},${cy + m} ${cx - r},${cy} ${cx - m},${cy - m}"/>`;
}

/** 16 套柔和商业级背景（对应 loci[20] bg） */
export function renderBg(uid, idx) {
  const g = (c0, c1, c2, shadowCol = '#9EB0C4', shadowOp = 0.22, deco = '') => `
    <defs>
      <radialGradient id="${uid}_bg" cx="50%" cy="46%" r="68%">
        <stop offset="0%" stop-color="${c0}"/>
        <stop offset="56%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </radialGradient>
      <radialGradient id="${uid}_spot" cx="50%" cy="56%" r="42%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="${shadowOp > 0.35 ? 0.24 : 0.68}"/>
        <stop offset="68%" stop-color="${c0}" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="${c0}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1024" height="1024" fill="url(#${uid}_bg)"/>
    <circle cx="500" cy="560" r="415" fill="url(#${uid}_spot)"/>
    <ellipse cx="494" cy="968" rx="220" ry="25" fill="${shadowCol}" opacity="${shadowOp}"/>
    ${deco}`;

  switch (idx) {
    case 0: // 晴空
      return g('#EBF7FF', '#CBE9FF', '#B2DCFF', '#7A9EC2', 0.22, `
        <g fill="#FFFFFF" opacity="0.80">
          <path d="M 96,232 Q 102,202 136,202 Q 158,176 194,194 Q 222,192 228,220 Q 245,228 238,244 L 100,244 Q 84,242 96,232 Z"/>
          <path d="M 766,286 Q 772,262 798,262 Q 818,240 848,255 Q 874,253 880,277 Q 894,284 886,298 L 768,298 Q 754,296 766,286 Z" opacity="0.86"/>
        </g>`);
    case 1: // 樱花
      return g('#FFF4F8', '#FFDCE9', '#F8BFD6', '#B87C95', 0.22, `
        <g fill="#FFA8C8" opacity="0.58">
          <ellipse cx="168" cy="220" rx="14" ry="8" transform="rotate(-28 168 220)"/>
          <ellipse cx="838" cy="240" rx="15" ry="8" transform="rotate(32 838 240)"/>
          <ellipse cx="145" cy="520" rx="12" ry="7" transform="rotate(18 145 520)"/>
          <ellipse cx="868" cy="490" rx="13" ry="7" transform="rotate(-22 868 490)"/>
          <ellipse cx="215" cy="765" rx="11" ry="6" transform="rotate(-35 215 765)"/>
          <ellipse cx="810" cy="740" rx="12" ry="7" transform="rotate(24 810 740)"/>
        </g>`);
    case 2: // 夜空
      return g('#353166', '#201E44', '#13122C', '#0A091A', 0.48, `
        <g transform="translate(842 158)" filter="url(#${uid}_glow)">
          <path d="M 10,-46 A 48,48 0 1,0 42,30 A 38,38 0 1,1 10,-46 Z" fill="#FFF3BD"/>
        </g>
        <g fill="#FFF5C8">
          ${star4(150, 224, 18)} ${star4(885, 376, 13)} ${star4(172, 690, 11)} ${star4(784, 260, 10)}
          <circle cx="216" cy="144" r="4.5" opacity="0.7"/>
          <circle cx="118" cy="435" r="3.5" opacity="0.55"/>
          <circle cx="894" cy="530" r="4" opacity="0.6"/>
        </g>`);
    case 3: // 薄荷
      return g('#F3FFF9', '#D6F7E8', '#B3EAD3', '#6EA892', 0.22, `
        <g fill="#FFFFFF" opacity="0.55">
          <circle cx="162" cy="236" r="18"/><circle cx="852" cy="220" r="22"/>
          <circle cx="886" cy="480" r="12"/><circle cx="140" cy="560" r="14"/>
        </g>`);
    case 4: // 奶油
      return g('#FFFDF5', '#FCECD0', '#F2D7AE', '#B59066', 0.22, `
        <g fill="#FFFFFF" opacity="0.52">
          <circle cx="164" cy="235" r="15"/><circle cx="852" cy="210" r="19"/>
          <circle cx="890" cy="455" r="11"/><circle cx="134" cy="535" r="12"/>
          ${star4(818, 316, 11)} ${star4(184, 374, 9)}
        </g>`);
    case 5: // 暮色
      return g('#FFE6CF', '#F9BFA6', '#D48EB6', '#855578', 0.28, `
        <circle cx="835" cy="175" r="48" fill="#FFF1C2" opacity="0.65"/>
        <g fill="#FFF6DC" opacity="0.6">${star4(165, 220, 13)}${star4(865, 380, 10)}</g>`);
    case 6: // 雪原
      return g('#FFFFFF', '#E7F2FD', '#C9E0F7', '#8BA5BF', 0.22, `
        <g fill="#FFFFFF" opacity="0.88">
          <circle cx="160" cy="180" r="8"/><circle cx="240" cy="340" r="6"/><circle cx="130" cy="510" r="9"/>
          <circle cx="845" cy="195" r="9"/><circle cx="890" cy="390" r="7"/><circle cx="820" cy="640" r="8"/>
          <circle cx="200" cy="760" r="7"/><circle cx="755" cy="145" r="5"/>
        </g>`);
    case 7: // 森林
      return g('#EFFAE4', '#CBE9BE', '#9FD19B', '#58825C', 0.24, `
        <g fill="#7BB87D" opacity="0.30">
          <ellipse cx="145" cy="215" rx="34" ry="14" transform="rotate(-32 145 215)"/>
          <ellipse cx="875" cy="225" rx="34" ry="14" transform="rotate(32 875 225)"/>
          <ellipse cx="120" cy="460" rx="26" ry="11" transform="rotate(16 120 460)"/>
          <ellipse cx="898" cy="495" rx="26" ry="11" transform="rotate(-18 898 495)"/>
        </g>`);
    case 8: // 海雾
      return g('#EDF9FB', '#C7EAEF', '#9AD4E2', '#5F93A6', 0.24, `
        <g fill="none" stroke="#FFFFFF" stroke-width="6" opacity="0.45">
          <path d="M 60,780 Q 170,745 280,780 T 500,780 T 720,780 T 964,780"/>
          <path d="M 40,840 Q 160,805 280,840 T 520,840 T 760,840 T 984,840" opacity="0.7"/>
        </g>`);
    case 9: // 糖果
      return g('#FFF3FA', '#FDE2F2', '#DCEAFF', '#9F8BB8', 0.22, `
        <g opacity="0.55">
          <circle cx="155" cy="225" r="22" fill="#FFD3E6"/>
          <circle cx="855" cy="235" r="26" fill="#CDE9FF"/>
          <circle cx="140" cy="560" r="18" fill="#FFF0B8"/>
          <circle cx="875" cy="540" r="20" fill="#D5F7E6"/>
        </g>`);
    case 10: // 极光
      return g('#2B3666', '#1C284D', '#121836', '#0A0F24', 0.46, `
        <defs>
          <linearGradient id="${uid}_aur" x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stop-color="#60F0D2" stop-opacity="0.42"/>
            <stop offset="50%" stop-color="#8FA8FF" stop-opacity="0.34"/>
            <stop offset="100%" stop-color="#E58CFF" stop-opacity="0.38"/>
          </linearGradient>
        </defs>
        <path d="M -20,260 Q 260,120 520,230 T 1044,170 L 1044,330 Q 760,410 500,320 T -20,380 Z" fill="url(#${uid}_aur)"/>
        <g fill="#FFFFFF" opacity="0.75">${star4(165, 165, 13)}${star4(850, 195, 14)}${star4(875, 420, 10)}</g>`);
    case 11: // 沙丘
      return g('#FFF7E6', '#F8DFB4', '#E6BC82', '#A87D4B', 0.24, `
        <path d="M 0,835 Q 280,780 560,825 T 1024,805 L 1024,1024 L 0,1024 Z" fill="#DFB072" opacity="0.35"/>`);
    case 12: // 霓虹
      return g('#2D1E4E', '#1E1538', '#120C26', '#090616', 0.48, `
        <circle cx="210" cy="230" r="120" fill="#FF5CC8" opacity="0.16"/>
        <circle cx="820" cy="260" r="130" fill="#4BE4FF" opacity="0.16"/>
        <g fill="#9AF4FF" opacity="0.8">${star4(165, 220, 14)}${star4(855, 250, 14)}</g>`);
    case 13: // 纸鸢
      return g('#FFF8EC', '#FBE6CA', '#EED0B0', '#A8896B', 0.22, `
        <g fill="#F08B7A" opacity="0.45">
          <polygon points="840,140 875,185 840,230 805,185"/>
          <path d="M 840,230 Q 852,265 832,298" fill="none" stroke="#F08B7A" stroke-width="4" stroke-linecap="round"/>
        </g>`);
    case 14: // 星辰
      return g('#FFF0FA', '#E6DAFF', '#C2C5F2', '#7E6FA8', 0.24, `
        <g fill="#FFFFFF">
          ${star4(170, 270, 18)} ${star4(848, 256, 15)} ${star4(824, 700, 11)}
          <circle cx="218" cy="178" r="8" opacity="0.5"/>
          <circle cx="884" cy="400" r="11" opacity="0.45"/>
          <circle cx="148" cy="610" r="9" opacity="0.5"/>
        </g>`);
    case 15: // 空白（柔和洁净展台）
    default:
      return `
        <defs>
          <radialGradient id="${uid}_bg" cx="50%" cy="50%" r="70%">
            <stop offset="0%" stop-color="#FFFFFF"/>
            <stop offset="100%" stop-color="#F2F4F8"/>
          </radialGradient>
        </defs>
        <rect width="1024" height="1024" fill="url(#${uid}_bg)"/>
        <ellipse cx="494" cy="968" rx="215" ry="24" fill="#99A5B8" opacity="0.22"/>`;
  }
}

/** 16 种气场（柔和背光，不脏画面） */
export function renderAura(uid, idx) {
  if (!idx) return '';
  const colors = [
    null, '#FFD882', '#9AE4FF', '#FFE47A', '#FF8E66', '#B8F0FF', '#B5C2D4', '#C89EFF',
    '#FFB89A', '#7E72A6', '#76E2B0', '#FFA8CE', '#FFB45A', '#5CE0C4', '#FFFFFF', '#9872FF',
  ];
  const col = colors[idx] || '#FFE47A';
  const ring = idx >= 12
    ? `<circle cx="494" cy="560" r="355" fill="none" stroke="${col}" stroke-width="4" stroke-dasharray="10 14" opacity="0.42"/>`
    : '';
  return `
    <defs>
      <radialGradient id="${uid}_au" cx="50%" cy="54%" r="48%">
        <stop offset="0%" stop-color="${col}" stop-opacity="0.34"/>
        <stop offset="55%" stop-color="${col}" stop-opacity="0.14"/>
        <stop offset="100%" stop-color="${col}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <circle cx="494" cy="560" r="390" fill="url(#${uid}_au)"/>
    ${ring}`;
}

/** 16 种星点粒子（精致克制，不抢主体） */
export function renderSparkle(uid, idx) {
  if (!idx) return '';
  const pts = [
    [168, 250, 12], [848, 240, 14], [148, 520, 10], [872, 505, 11],
    [206, 755, 9], [818, 745, 10], [260, 175, 8], [760, 170, 9],
  ];
  const count = idx <= 4 ? Math.min(8, idx * 2) : 6;
  const sub = pts.slice(0, count);
  if (idx === 10) {
    // 爱心
    return `<g fill="#FF98B8" opacity="0.72">${sub.map(([x, y, r]) =>
      `<path d="M ${x},${y + r * 0.7} C ${x - r},${y} ${x - r},${y - r * 0.8} ${x},${y - r * 0.25} C ${x + r},${y - r * 0.8} ${x + r},${y} ${x},${y + r * 0.7} Z"/>`
    ).join('')}</g>`;
  }
  if (idx === 11) {
    // 泡泡
    return `<g fill="#FFFFFF" fill-opacity="0.22" stroke="#FFFFFF" stroke-width="2.6" opacity="0.75">${sub.map(([x, y, r]) =>
      `<circle cx="${x}" cy="${y}" r="${r * 1.4}"/><circle cx="${x - r * 0.45}" cy="${y - r * 0.45}" r="${r * 0.35}" fill="#FFFFFF" stroke="none"/>`
    ).join('')}</g>`;
  }
  if (idx === 9) {
    // 雪花
    return `<g stroke="#FFFFFF" stroke-width="2.8" stroke-linecap="round" opacity="0.82">${sub.map(([x, y, r]) =>
      `<line x1="${x - r}" y1="${y}" x2="${x + r}" y2="${y}"/><line x1="${x}" y1="${y - r}" x2="${x}" y2="${y + r}"/><line x1="${x - r * 0.7}" y1="${y - r * 0.7}" x2="${x + r * 0.7}" y2="${y + r * 0.7}"/><line x1="${x + r * 0.7}" y1="${y - r * 0.7}" x2="${x - r * 0.7}" y2="${y + r * 0.7}"/>`
    ).join('')}</g>`;
  }
  if (idx === 14 || idx === 15) {
    // 流星 / 银河
    return `<g fill="#FFF7D4" opacity="0.85">
      <path d="M 120,210 L 235,148" stroke="#FFF6C4" stroke-width="4" stroke-linecap="round" opacity="0.65"/>
      <path d="M 790,265 L 892,208" stroke="#D2F0FF" stroke-width="3.5" stroke-linecap="round" opacity="0.6"/>
      ${sub.map(([x, y, r]) => star4(x, y, r * 1.15)).join('')}
    </g>`;
  }
  if (idx === 7 || idx === 12) {
    // 圆点 / 萤火
    const col = idx === 12 ? '#FFE985' : '#FFFFFF';
    return `<g fill="${col}" opacity="0.72">${sub.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r * 0.72}"/>`).join('')}</g>`;
  }
  return `<g fill="#FFF9DC" opacity="0.84">${sub.map(([x, y, r]) => star4(x, y, r)).join('')}</g>`;
}

/** 16 种花纹（全部在 fur_mask 内裁切，深色轮廓自动压在最上层！） */
export function renderPattern(uid, idx, patHex, bellyHex) {
  if (!idx) return '';
  switch (idx) {
    case 1: // 虎斑（柔光渐变额头 M 纹 + 脸颊纹 + 四肢虎斑，透出底毛明暗）
      return `<defs><linearGradient id="${uid}_tb" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${patHex}" stop-opacity="0.76"/>
        <stop offset="100%" stop-color="${patHex}" stop-opacity="0.46"/>
      </linearGradient></defs>
      <g fill="url(#${uid}_tb)">
        <path d="M 482,294 Q 488.6,342 488.6,374 Q 493,342 495,294 Z"/>
        <path d="M 448,298 Q 458,338 465,364 Q 469,336 463,298 Z"/>
        <path d="M 529,298 Q 519,338 512,364 Q 508,336 514,298 Z"/>
        <path d="M 278,508 Q 316,514 332,522 Q 316,528 278,524 Z"/>
        <path d="M 282,534 Q 318,539 330,545 Q 314,550 284,547 Z"/>
        <path d="M 699,508 Q 661,514 645,522 Q 661,528 699,524 Z"/>
        <path d="M 695,534 Q 659,539 647,545 Q 663,550 693,547 Z"/>
        <path d="M 364,772 Q 406,779 434,786 Q 406,794 364,788 Z"/>
        <path d="M 376,814 Q 412,820 436,826 Q 410,834 376,828 Z"/>
        <path d="M 614,772 Q 572,779 544,786 Q 572,794 614,788 Z"/>
        <path d="M 602,814 Q 566,820 542,826 Q 568,834 602,828 Z"/>
      </g>`;
    case 2: // 豹点（双层柔心玫瑰豹斑）
      return `<g fill="${patHex}" opacity="0.62">
        <ellipse cx="430" cy="348" rx="14" ry="10" transform="rotate(-14 430 348)"/>
        <ellipse cx="488" cy="336" rx="12" ry="9"/>
        <ellipse cx="546" cy="350" rx="14" ry="10" transform="rotate(14 546 350)"/>
        <ellipse cx="386" cy="744" rx="16" ry="12" transform="rotate(-18 386 744)"/>
        <ellipse cx="590" cy="748" rx="16" ry="12" transform="rotate(18 590 748)"/>
        <ellipse cx="404" cy="816" rx="14" ry="11"/>
        <ellipse cx="574" cy="818" rx="14" ry="11"/>
        <ellipse cx="488" cy="792" rx="13" ry="10"/>
      </g>
      <g fill="#FFF7EE" opacity="0.22">
        <ellipse cx="430" cy="348" rx="6" ry="4" transform="rotate(-14 430 348)"/>
        <ellipse cx="546" cy="350" rx="6" ry="4" transform="rotate(14 546 350)"/>
        <ellipse cx="386" cy="744" rx="7" ry="5" transform="rotate(-18 386 744)"/>
        <ellipse cx="590" cy="748" rx="7" ry="5" transform="rotate(18 590 748)"/>
      </g>`;
    case 3: // 奶牛（柔边渐变乳牛斑）
      return `<defs><radialGradient id="${uid}_cw" cx="45%" cy="42%" r="60%">
        <stop offset="0%" stop-color="${patHex}" stop-opacity="0.78"/>
        <stop offset="82%" stop-color="${patHex}" stop-opacity="0.68"/>
        <stop offset="100%" stop-color="${patHex}" stop-opacity="0.44"/>
      </radialGradient></defs>
      <g fill="url(#${uid}_cw)">
        <ellipse cx="382" cy="368" rx="68" ry="50" transform="rotate(-20 382 368)"/>
        <ellipse cx="594" cy="775" rx="64" ry="54" transform="rotate(18 594 775)"/>
        <ellipse cx="378" cy="836" rx="46" ry="38"/>
      </g>`;
    case 4: { // 燕尾（收束倒水滴柔毛胸腹 + 柔和奶嘴胡须垫，绝不形成嘴下硬边碗/胡子）
      const muz = softMuzzleHex(bellyHex);
      return `<defs>
        <radialGradient id="${uid}_mz" cx="50%" cy="46%" r="54%">
          <stop offset="0%" stop-color="${muz}" stop-opacity="0.82"/>
          <stop offset="62%" stop-color="${muz}" stop-opacity="0.56"/>
          <stop offset="100%" stop-color="${muz}" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <g>
        <path d="M 442,678 Q 488.6,696 535,678 C 538,722 526,762 510,784 Q 499,798 488.6,805 Q 478,798 467,784 C 451,762 439,722 442,678 Z"
              fill="${bellyHex}" opacity="0.88"/>
        <ellipse cx="469" cy="584" rx="26" ry="19" fill="url(#${uid}_mz)"/>
        <ellipse cx="508" cy="584" rx="26" ry="19" fill="url(#${uid}_mz)"/>
        <ellipse cx="488.6" cy="596" rx="28" ry="18" fill="url(#${uid}_mz)"/>
      </g>`;
    }
    case 5: // 云纹（柔和云絮，贴合额头/上胸/双肩，不跨腿缝）
      return `<g fill="#FFFFFF" opacity="0.68">
        <path d="M 454,352 Q 459,336 476,338 Q 488.6,326 503,338 Q 520,337 523,352 Z"/>
        <path d="M 462,740 Q 466,726 479,728 Q 488.6,718 499,728 Q 512,727 515,740 Z"/>
        <path d="M 380,762 Q 385,748 400,750 Q 410,740 422,750 Q 434,750 436,762 Z" opacity="0.72"/>
        <path d="M 541,762 Q 546,748 561,750 Q 571,740 583,750 Q 595,750 597,762 Z" opacity="0.72"/>
      </g>`;
    case 6: // 星点（柔和微光星斑）
      return `<g fill="#FFF5BE" opacity="0.90">
        ${star4(488.6, 348, 17)} ${star4(444, 374, 10)} ${star4(534, 374, 10)}
        ${star4(414, 756, 12)} ${star4(564, 756, 12)} ${star4(488.6, 742, 11)}
      </g>`;
    case 7: // 三花斑块
      return `<g opacity="0.80">
        <ellipse cx="386" cy="362" rx="64" ry="48" transform="rotate(-18 386 362)" fill="${patHex}"/>
        <ellipse cx="585" cy="768" rx="62" ry="50" transform="rotate(15 585 768)" fill="#E48B4E"/>
        <ellipse cx="388" cy="828" rx="44" ry="36" fill="${patHex}"/>
      </g>`;
    case 8: // 条纹袜
      return `<g opacity="0.90">
        <path d="M 398,884 Q 440,876 482,884 L 482,952 L 398,952 Z" fill="#FFF7F4"/>
        <path d="M 496,884 Q 538,876 580,884 L 580,952 L 496,952 Z" fill="#FFF7F4"/>
        <rect x="398" y="896" width="182" height="10" fill="${patHex}" opacity="0.72"/>
        <rect x="398" y="916" width="182" height="9" fill="${patHex}" opacity="0.56"/>
      </g>`;
    case 9: // 心形（上胸柔光小心，完全避开下方腿缝）
      return `<defs><linearGradient id="${uid}_ph" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#FF9BB8"/><stop offset="100%" stop-color="#FFC2D4"/>
      </linearGradient></defs>
      <path d="M 488.6,760 C 488.6,760 460,740 460,722 C 460,711 470,705 479,711 C 484,714 487,719 488.6,723
               C 490.2,719 493.2,714 498,711 C 507,705 517,711 517,722 C 517,740 488.6,760 488.6,760 Z"
            fill="url(#${uid}_ph)" opacity="0.82"/>`;
    case 10: // 水波（收束在胸口安全区与双臂侧缘的两端渐细柔波，绝不横切双腿）
      return `<g fill="${patHex}" opacity="0.60">
        <path d="M 454,344 Q 471,334 488.6,342 Q 506,350 523,340 Q 506,343 488.6,336 Q 471,329 454,344 Z"/>
        <path d="M 464,358 Q 476,351 488.6,356 Q 501,361 513,354 Q 501,356 488.6,352 Q 476,347 464,358 Z" opacity="0.78"/>
        <path d="M 450,724 Q 469,713 488.6,723 Q 508,733 527,721 Q 508,726 488.6,717 Q 469,708 450,724 Z"/>
        <path d="M 458,750 Q 473,741 488.6,749 Q 504,757 519,748 Q 504,751 488.6,744 Q 473,736 458,750 Z"/>
        <path d="M 388,788 Q 408,782 430,792 Q 408,790 388,788 Z" opacity="0.72"/>
        <path d="M 589,788 Q 569,782 547,792 Q 569,790 589,788 Z" opacity="0.72"/>
      </g>`;
    case 11: // 棋盘（严格裁切于胸口柔盾内的柔和菱格纹，不跨前腿）
      return `<defs>
        <clipPath id="${uid}_chk">
          <path d="M 450,698 Q 488.6,710 527,698 C 525,738 512,768 488.6,784 C 465,768 452,738 450,698 Z"/>
        </clipPath>
      </defs>
      <g clip-path="url(#${uid}_chk)" fill="${patHex}" opacity="0.46">
        ${[0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => ((r + c) % 2 === 0
          ? `<rect x="${446 + c * 22}" y="${700 + r * 20}" width="16" height="15" rx="4" transform="rotate(12 ${454 + c * 22} ${707 + r * 20})"/>` : '')).join('')).join('')}
      </g>`;
    case 12: // 火焰（圆润赛璐璐上胸焰羽，完全收束在两前腿之间）
      return `<defs><linearGradient id="${uid}_flm" x1="0" y1="1" x2="0" y2="0">
        <stop offset="0%" stop-color="${patHex}" stop-opacity="0.72"/>
        <stop offset="100%" stop-color="${patHex}" stop-opacity="0.42"/>
      </linearGradient></defs>
      <path d="M 460,776 C 455,748 466,728 474,712 C 478,726 483,720 488.6,702 C 494,720 499,726 503,712 C 511,728 522,748 517,776 Q 488.6,788 460,776 Z"
            fill="url(#${uid}_flm)"/>`;
    case 13: // 霜纹（纤细冰晶雪花，落在额头与双肩自然位置）
      return `<g stroke="#FFFFFF" stroke-width="3.6" stroke-linecap="round" opacity="0.78">
        <line x1="476" y1="346" x2="501" y2="346"/><line x1="488.6" y1="333" x2="488.6" y2="359"/>
        <line x1="479.5" y1="337" x2="497.5" y2="355"/><line x1="497.5" y1="337" x2="479.5" y2="355"/>
        <line x1="406" y1="748" x2="424" y2="748"/><line x1="415" y1="739" x2="415" y2="757"/>
        <line x1="409" y1="742" x2="421" y2="754"/><line x1="421" y1="742" x2="409" y2="754"/>
        <line x1="553" y1="748" x2="571" y2="748"/><line x1="562" y1="739" x2="562" y2="757"/>
        <line x1="556" y1="742" x2="568" y2="754"/><line x1="568" y1="742" x2="556" y2="754"/>
      </g>`;
    case 14: // 渐变（温柔重点色暹罗渐变）
      return `<defs>
        <linearGradient id="${uid}_omb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="52%" stop-color="${patHex}" stop-opacity="0"/>
          <stop offset="100%" stop-color="${patHex}" stop-opacity="0.72"/>
        </linearGradient>
      </defs>
      <rect x="300" y="640" width="380" height="320" fill="url(#${uid}_omb)"/>`;
    case 15: // 彩虹（贴合胸口倒水滴自然收窄的柔雾马卡龙虹羽，彻底告别硬矩形条）
    default:
      return `<defs>
        <linearGradient id="${uid}_rbw" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FF9EB5" stop-opacity="0.80"/>
          <stop offset="25%" stop-color="#FFD48C" stop-opacity="0.80"/>
          <stop offset="50%" stop-color="#9EE8C2" stop-opacity="0.80"/>
          <stop offset="75%" stop-color="#9CD8FF" stop-opacity="0.78"/>
          <stop offset="100%" stop-color="#CBAEFF" stop-opacity="0.62"/>
        </linearGradient>
      </defs>
      <path d="M 450,694 Q 488.6,708 527,694 C 525,736 513,766 488.6,784 C 464,766 452,736 450,694 Z"
            fill="url(#${uid}_rbw)"/>`;
  }
}

/** 16 种胸毛 / 胸前点缀（严格收束于胸口安全区 y=684..782、上宽≤86px 下收尖，自然融入毛色） */
export function renderChest(uid, idx, bellyHex) {
  if (!idx) return '';
  switch (idx) {
    case 1: // 小片柔毛
      return `<path d="M 464,698 Q 488.6,706 513,698 C 515,726 506,750 488.6,758 C 471,750 462,726 464,698 Z" fill="${bellyHex}" opacity="0.84"/>`;
    case 2: // 大片收腰胸毛
      return `<path d="M 446,684 Q 488.6,700 531,684 C 533,724 521,758 504,776 Q 488.6,788 473,776 C 456,758 444,724 446,684 Z" fill="${bellyHex}" opacity="0.82"/>`;
    case 3: // 心形柔毛
      return `<path d="M 488.6,758 C 488.6,758 461,739 461,722 C 461,711 471,705 479.5,711 C 484,714 487,719 488.6,723
               C 490.2,719 493.2,714 497.7,711 C 506.2,705 516.2,711 516.2,722 C 516.2,739 488.6,758 488.6,758 Z"
            fill="${bellyHex}" opacity="0.86"/>`;
    case 4: // 柔菱形
      return `<path d="M 488.6,702 Q 505,724 514,734 Q 505,746 488.6,766 Q 472,746 463,734 Q 472,724 488.6,702 Z" fill="${bellyHex}" opacity="0.84"/>`;
    case 5: // 狮鬃蓬松多尖胸毛
      return `<path d="M 438,682 Q 446,726 462,722 Q 470,754 480,748 Q 488.6,774 497,748 Q 507,754 515,722 Q 531,726 539,682 Q 488.6,704 438,682 Z"
            fill="${bellyHex}" opacity="0.88"/>`;
    case 6: // 围脖软绒毛（与狮鬃区分，圆润贴颈）
      return `<path d="M 438,680 Q 488.6,702 539,680 C 542,712 520,734 488.6,736 C 457,734 435,712 438,680 Z"
            fill="${bellyHex}" opacity="0.88"/>`;
    case 7: // 星形柔斑
      return `<polygon points="488.6,706 495.5,723 514,724.5 499.5,736 504.5,754 488.6,743.5 472.7,754 477.7,736 463.2,724.5 481.7,723"
            fill="${bellyHex}" opacity="0.84"/>`;
    case 8: // 月牙
      return `<path d="M 496,710 A 23,23 0 1,0 496,754 A 18,18 0 1,1 496,710 Z" fill="${bellyHex}" opacity="0.86"/>`;
    case 9: // 波浪柔带（收窄+两端渐细）
      return `<path d="M 454,726 Q 471,714 488.6,725 Q 506,736 523,724 Q 506,748 488.6,739 Q 471,730 454,740 Z" fill="${bellyHex}" opacity="0.80"/>`;
    case 10: // 斑点
      return `<g fill="${bellyHex}" opacity="0.82">
        <circle cx="472" cy="722" r="9"/><circle cx="505" cy="722" r="9"/><circle cx="488.6" cy="744" r="10"/>
      </g>`;
    case 11: // 条纹（随胸口自然收窄的柔弧细纹）
      return `<g fill="none" stroke="${bellyHex}" stroke-width="8.5" stroke-linecap="round" opacity="0.80">
        <path d="M 458,714 Q 488.6,722 519,714"/>
        <path d="M 464,734 Q 488.6,741 513,734"/>
        <path d="M 472,754 Q 488.6,760 505,754"/>
      </g>`;
    case 12: // 云朵（轻柔小云簇，绝不宽大突兀）
      return `<path d="M 458,744 Q 461,726 476,728 Q 488.6,714 503,727 Q 518,727 519,744 Q 488.6,750 458,744 Z" fill="${bellyHex}" opacity="0.80"/>`;
    case 13: // 羽毛簇
      return `<path d="M 448,684 Q 460,746 488.6,772 Q 517,746 529,684 Q 488.6,702 448,684 Z" fill="${bellyHex}" opacity="0.86"/>`;
    case 14: // 柔和 V 纹
      return `<path d="M 458,714 Q 473,732 488.6,744 Q 504,732 519,714 L 519,727 Q 504,746 488.6,758 Q 473,746 458,727 Z" fill="${bellyHex}" opacity="0.82"/>`;
    case 15: // 极光柔辉
    default:
      return `<defs>
        <linearGradient id="${uid}_cha" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#A8FFF0" stop-opacity="0.82"/>
          <stop offset="50%" stop-color="#C8B8FF" stop-opacity="0.82"/>
          <stop offset="100%" stop-color="#FFB8DC" stop-opacity="0.82"/>
        </linearGradient>
      </defs>
      <path d="M 448,684 Q 460,748 488.6,776 Q 517,748 529,684 Q 488.6,702 448,684 Z" fill="url(#${uid}_cha)"/>`;
  }
}

/** 16 种贴爪袜饰（在 fur_mask 内裁切，深色趾线自然留在上方！） */
export function renderSocks(uid, idx, bellyHex) {
  if (!idx) return '';
  const front = (col, op = 0.94) => `
    <path d="M 398,886 Q 439,877 480,886 L 480,955 L 398,955 Z" fill="${col}" opacity="${op}"/>
    <path d="M 496,886 Q 537,877 578,886 L 578,955 L 496,955 Z" fill="${col}" opacity="${op}"/>`;
  const all4 = (col, op = 0.94) =>
    `<path d="M 346,888 Q 488.6,880 632,888 L 632,955 L 346,955 Z" fill="${col}" opacity="${op}"/>`;

  switch (idx) {
    case 1: return front(bellyHex); // 前双
    case 2: // 后双
      return `<rect x="346" y="886" width="60" height="68" fill="${bellyHex}" opacity="0.92"/>
              <rect x="572" y="886" width="60" height="68" fill="${bellyHex}" opacity="0.92"/>`;
    case 3: return all4(bellyHex); // 四足
    case 4: return all4('#FFFDF9', 0.96); // 白袜
    case 5: // 黑袜（带柔和高光）
      return `${all4('#3C3547', 0.92)}
              <ellipse cx="438" cy="910" rx="22" ry="8" fill="#6E6480" opacity="0.38"/>
              <ellipse cx="538" cy="910" rx="22" ry="8" fill="#6E6480" opacity="0.38"/>`;
    case 6: // 渐变袜
      return `<defs><linearGradient id="${uid}_skg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${bellyHex}" stop-opacity="0"/>
        <stop offset="100%" stop-color="${bellyHex}" stop-opacity="0.95"/>
      </linearGradient></defs><rect x="346" y="845" width="286" height="110" fill="url(#${uid}_skg)"/>`;
    case 7: // 粉白针织条纹袜（如云球样本）
      return `${front('#FFF4F6', 0.96)}
        <path d="M 398,898 Q 439,890 480,898 L 480,909 Q 439,901 398,909 Z" fill="#F294AC" opacity="0.90"/>
        <path d="M 496,898 Q 537,890 578,898 L 578,909 Q 537,901 496,909 Z" fill="#F294AC" opacity="0.90"/>
        <path d="M 398,918 Q 439,912 480,918 L 480,927 Q 439,921 398,927 Z" fill="#F294AC" opacity="0.72"/>
        <path d="M 496,918 Q 537,912 578,918 L 578,927 Q 537,921 496,927 Z" fill="#F294AC" opacity="0.72"/>`;
    case 8: // 斑点袜
      return `${front('#FFFDF9', 0.94)}
        <g fill="#E89CB4" opacity="0.82">
          <circle cx="424" cy="906" r="6"/><circle cx="456" cy="916" r="6"/>
          <circle cx="520" cy="916" r="6"/><circle cx="552" cy="906" r="6"/>
        </g>`;
    case 9: // 蕾丝边白袜
      return `${front('#FFFDF9', 0.96)}
        <path d="M 398,886 Q 410,876 422,886 Q 434,876 446,886 Q 458,876 470,886 Q 478,878 482,886" fill="#FFFFFF" opacity="0.95"/>
        <path d="M 496,886 Q 508,876 520,886 Q 532,876 544,886 Q 556,876 568,886 Q 576,878 580,886" fill="#FFFFFF" opacity="0.95"/>`;
    case 10: // 毛边暖袜
      return `${all4('#FFF4E2', 0.94)}
        <rect x="398" y="880" width="84" height="14" rx="7" fill="#FFFFFF" opacity="0.9"/>
        <rect x="496" y="880" width="84" height="14" rx="7" fill="#FFFFFF" opacity="0.9"/>`;
    case 11: // 长袜
      return `<path d="M 396,842 Q 439,834 480,842 L 480,955 L 396,955 Z" fill="${bellyHex}" opacity="0.92"/>
              <path d="M 496,842 Q 537,834 580,842 L 580,955 L 496,955 Z" fill="${bellyHex}" opacity="0.92"/>`;
    case 12: // 短袜
      return `<path d="M 346,904 Q 488.6,898 632,904 L 632,955 L 346,955 Z" fill="#FFFDF9" opacity="0.95"/>`;
    case 13: // 不对称鸳鸯袜
      return `<path d="M 398,856 Q 439,848 480,856 L 480,955 L 398,955 Z" fill="#FFFDF9" opacity="0.94"/>
              <path d="M 496,898 Q 537,892 578,898 L 578,955 L 496,955 Z" fill="#FFE0EA" opacity="0.94"/>`;
    case 14: // 星星袜
      return `${front('#FFFDF8', 0.95)}<g fill="#F8C64E">${star4(440, 910, 11)}${star4(538, 910, 11)}</g>`;
    case 15: // 彩虹袜
    default:
      return `<defs><linearGradient id="${uid}_skr" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#FFA6C1"/><stop offset="35%" stop-color="#FFE18A"/>
        <stop offset="68%" stop-color="#9BEEC8"/><stop offset="100%" stop-color="#A8C8FF"/>
      </linearGradient></defs>${all4(`url(#${uid}_skr)`, 0.90)}`;
  }
}

/** 统一毛发受光罩层（在 fur_mask 内叠于花纹之上，让底猫与矢量花纹融为一体，增添商业赛璐璐通透感） */
export function renderFurLighting(uid, coatPal) {
  const isDark = hexLum(coatPal[0]) < 0.36;
  const hiOp = isDark ? 0.17 : 0.22;
  const rimOp = isDark ? 0.22 : 0.28;
  return `<defs>
    <radialGradient id="${uid}_fl_top" cx="46%" cy="32%" r="32%">
      <stop offset="0%" stop-color="#FFFDF5" stop-opacity="${hiOp}"/>
      <stop offset="65%" stop-color="#FFF9EE" stop-opacity="${(hiOp * 0.32).toFixed(2)}"/>
      <stop offset="100%" stop-color="#FFF9EE" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${uid}_fl_rim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FFF6E8" stop-opacity="${rimOp}"/>
      <stop offset="28%" stop-color="#FFF6E8" stop-opacity="0"/>
      <stop offset="76%" stop-color="#382238" stop-opacity="0"/>
      <stop offset="100%" stop-color="#382238" stop-opacity="0.11"/>
    </linearGradient>
  </defs>
  <rect x="240" y="270" width="520" height="690" fill="url(#${uid}_fl_rim)"/>
  <ellipse cx="476" cy="378" rx="178" ry="102" fill="url(#${uid}_fl_top)"/>
  <path d="M 416,322 Q 488.6,304 560,322" fill="none" stroke="#FFFFFF" stroke-width="5.2" stroke-linecap="round" opacity="${isDark ? 0.24 : 0.36}"/>`;
}

/** 16 种精致克制印记（激活 loci[22] marking：清透留白、宁缺毋滥，绝不把猫脸画花） */
export function renderMarking(uid, idx, coatPal, patHex) {
  if (!idx) return '';
  const isDark = hexLum(coatPal[0]) < 0.36;
  const softCol = isDark ? '#FFF2D6' : patHex;
  const accent = isDark ? '#FFE7A8' : '#E87A90';
  const gold = '#FFE28A';

  switch (idx) {
    case 1: // 额心（纤巧小菱花钿）
      return `<path d="M 488.6,368 L 497,382 L 488.6,396 L 480.2,382 Z" fill="${accent}" opacity="0.72"/>
              <circle cx="488.6" cy="382" r="2.6" fill="#FFFDF8" opacity="0.85"/>`;
    case 2: // 眼角（优雅单侧泪痣）
      return `<circle cx="628" cy="548" r="4.2" fill="${isDark ? '#FFE6C4' : coatPal[2]}" opacity="0.78"/>`;
    case 3: // 脸颊（双颊微雀斑点）
      return `<g fill="${softCol}" opacity="0.46">
        <circle cx="334" cy="552" r="3.2"/><circle cx="348" cy="558" r="2.6"/><circle cx="339" cy="566" r="2.4"/>
        <circle cx="643" cy="552" r="3.2"/><circle cx="629" cy="558" r="2.6"/><circle cx="638" cy="566" r="2.4"/>
      </g>`;
    case 4: // 耳后（双侧耳际柔和色晕）
      return `<g fill="${softCol}" opacity="0.34">
        <ellipse cx="326" cy="414" rx="22" ry="13" transform="rotate(-24 326 414)"/>
        <ellipse cx="651" cy="414" rx="22" ry="13" transform="rotate(24 651 414)"/>
      </g>`;
    case 5: // 爪心（前爪上方粉嫩梅花小印）
      return `<g fill="#FF9BB0" opacity="0.62">
        <circle cx="438" cy="898" r="5"/><circle cx="538" cy="898" r="5"/>
      </g>`;
    case 6: // 尾尖呼应（额顶小水滴轻点）
      return `<path d="M 488.6,364 Q 496,380 488.6,390 Q 481.2,380 488.6,364 Z" fill="${softCol}" opacity="0.58"/>`;
    case 7: // 背部肩羽（双肩极淡对称小弧）
      return `<g fill="${softCol}" opacity="0.34">
        <path d="M 382,704 Q 402,694 416,710 Q 398,714 382,704 Z"/>
        <path d="M 595,704 Q 575,694 561,710 Q 579,714 595,704 Z"/>
      </g>`;
    case 8: // 腰侧（侧身柔光小斑）
      return `<g fill="${softCol}" opacity="0.36">
        <ellipse cx="364" cy="804" rx="18" ry="11" transform="rotate(-14 364 804)"/>
        <ellipse cx="613" cy="804" rx="18" ry="11" transform="rotate(14 613 804)"/>
      </g>`;
    case 9: // 胸口（胸前迷你柔心小印）
      return `<path d="M 488.6,738 C 488.6,738 475,728 475,720 C 475,715 480,713 484.5,716 L 488.6,720 L 492.7,716 C 497.2,713 502.2,715 502.2,720 C 502.2,728 488.6,738 488.6,738 Z"
                    fill="${accent}" opacity="0.56"/>`;
    case 10: // 眉间（古风纤细三瓣小花钿）
      return `<g fill="${accent}" opacity="0.72">
        <ellipse cx="488.6" cy="426" rx="4.2" ry="9.5"/>
        <ellipse cx="477" cy="431" rx="3.2" ry="7.2" transform="rotate(-26 477 431)"/>
        <ellipse cx="500" cy="431" rx="3.2" ry="7.2" transform="rotate(26 500 431)"/>
      </g>`;
    case 11: // 鼻梁（柔亮鼻梁星光高光）
      return `<ellipse cx="488.6" cy="522" rx="6.5" ry="13" fill="#FFFDF8" opacity="${isDark ? 0.34 : 0.46}"/>`;
    case 12: // 三花（右侧额角暖橘小三花点）
      return `<ellipse cx="578" cy="392" rx="30" ry="20" transform="rotate(18 578 392)" fill="#EDA05C" opacity="0.56"/>`;
    case 13: // 虎纹（眉心细巧小川字）
      return `<g stroke="${softCol}" stroke-width="4.2" stroke-linecap="round" opacity="0.56">
        <line x1="488.6" y1="364" x2="488.6" y2="394"/>
        <line x1="474" y1="370" x2="476" y2="390"/>
        <line x1="503" y1="370" x2="501" y2="390"/>
      </g>`;
    case 14: // 星印（额心流光星芒，稀有辨识度）
      return `<g fill="${gold}" opacity="0.92" filter="url(#${uid}_glow)">${star4(488.6, 382, 16)}</g>
              <g fill="#FFFFFF" opacity="0.90">${star4(488.6, 382, 7.5)}</g>`;
    case 15: // 月印（额心弯弯金月，传说级美感）
    default:
      return `<path d="M 496,368 A 14,14 0 1,0 496,396 A 10.5,10.5 0 1,1 496,368 Z"
                    fill="${gold}" opacity="0.92" filter="url(#${uid}_glow)"/>`;
  }
}
