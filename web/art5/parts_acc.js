// CellCat v6.5 — 高精配饰引擎（wings / neck / headwear + horns + halo 自动错层防穿模）
// 所有配饰统一深咖/深梅描边、渐变体积光影与接触投影。

import { star4 } from './parts_env.js';

const CX = 488.6;

// 帽子与角空间分类（用于自动错层/去冲突）
const FULL_HATS = new Set([2, 3, 7, 8, 13, 14, 15]);
const TALL_HATS = new Set([7, 8, 15]);
const CENTER_HORNS = new Set([2, 5, 7, 9, 11, 12, 15]);

/** 15 种高精光影翅膀（统一从幼猫肩背 y=660..755 舒展，彻底避开下方尾巴穿模！） */
export function renderWings(uid, idx, outline) {
  if (!idx) return '';
  const sym = (leftSvg, extra = '') =>
    `<g ${extra} transform="translate(0 -14)"><g class="cat-wing-l">${leftSvg}</g><g class="cat-wing-r"><g transform="translate(${(CX * 2).toFixed(1)} 0) scale(-1 1)">${leftSvg}</g></g></g>`;

  const feathered = (c0, c1, c2, crease, scale = 1, glow = false) => `
    <defs><linearGradient id="${uid}_w" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${c0}"/><stop offset="65%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>
    </linearGradient></defs>
    ${sym(`
      <g transform="translate(396 710) scale(${scale}) translate(-396 -710)">
        <path d="M 396,684 C 342,610 236,552 158,578 C 146,614 176,646 216,656 C 168,672 168,712 218,720
                 C 188,740 200,774 252,772 C 244,796 284,810 328,788 Q 368,770 396,758 Z"
              fill="url(#${uid}_w)" stroke="${outline}" stroke-width="5.4" stroke-linejoin="round"/>
        <path d="M 344,662 Q 270,630 216,656 M 336,698 Q 274,692 218,720 M 330,734 Q 290,744 252,772"
              fill="none" stroke="${crease}" stroke-width="3.2" stroke-linecap="round"/>
      </g>`, glow ? `filter="url(#${uid}_glow)"` : '')}`;

  const batLike = (c0, c1, c2, rib, hi, starCol = '') => `
    <defs><linearGradient id="${uid}_w" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c0}"/><stop offset="52%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>
    </linearGradient></defs>
    ${sym(`
      <path d="M 398,678 C 342,630 268,592 196,584 C 208,632 180,674 152,702 Q 206,700 230,752 Q 276,736 306,776 Q 342,752 392,768 Z"
            fill="url(#${uid}_w)" stroke="${outline}" stroke-width="5.4" stroke-linejoin="round"/>
      <path d="M 385,688 C 324,642 264,610 208,596" fill="none" stroke="${hi}" stroke-width="3.2" stroke-linecap="round" opacity="0.65"/>
      <path d="M 378,708 Q 298,678 230,746 M 382,725 Q 328,720 306,772" fill="none" stroke="${rib}" stroke-width="3.2" stroke-linecap="round" opacity="0.58"/>
      ${starCol ? `<g fill="${starCol}" opacity="0.92">${star4(238, 672, 12)}</g>` : ''}`)}`;

  const crystalLike = (c0, c1, c2, c3) => `
    <defs>
      <linearGradient id="${uid}_w1" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c0}"/><stop offset="48%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
      <linearGradient id="${uid}_w2" x1="1" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c3}"/>
      </linearGradient>
    </defs>
    ${sym(`
      <polygon points="402,685 206,564 156,610 198,682 388,724" fill="url(#${uid}_w1)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
      <polygon points="402,685 206,564 244,642 388,724" fill="#FFFFFF" opacity="0.34"/>
      <polyline points="206,564 244,642 156,610" fill="none" stroke="#FFFFFF" stroke-width="2.5" opacity="0.75"/>
      <line x1="244" y1="642" x2="388" y2="710" stroke="#FFFFFF" stroke-width="2.2" opacity="0.65"/>
      <polygon points="384,724 214,714 184,760 238,794 382,766" fill="url(#${uid}_w2)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
      <polygon points="384,724 214,714 256,758 382,766" fill="#FFFFFF" opacity="0.28"/>`, `filter="url(#${uid}_glow)"`)}`;

  const fairy = (c0, c1, c2, spot = '#FFFFFF') => `
    <defs><linearGradient id="${uid}_w" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c0}"/><stop offset="55%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>
    </linearGradient></defs>
    ${sym(`
      <path d="M 396,698 C 334,602 212,562 178,616 C 154,654 202,718 390,726 Z" fill="url(#${uid}_w)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
      <path d="M 390,726 C 276,722 204,748 214,786 C 224,818 312,806 392,758 Z" fill="url(#${uid}_w)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
      <ellipse cx="244" cy="642" rx="22" ry="15" transform="rotate(-18 244 642)" fill="${spot}" opacity="0.58"/>
      <circle cx="272" cy="766" r="10" fill="${spot}" opacity="0.52"/>`)}`;

  switch (idx) {
    case 1: return feathered('#FFFFFF', '#FFF8F0', '#E8DDD0', '#D0C2B5', 0.78); // 小翅
    case 2: return fairy('#F8D4FF', '#C99BFF', '#9B7CF0', '#FFFFFF'); // 蝶翅
    case 3: return feathered('#FFFFFF', '#F5EEFF', '#DDD2F5', '#BFAEE0', 1.0); // 羽翼
    case 4: return batLike('#8B72BA', '#604A8E', '#43326B', '#362558', '#B6A0E2', '#FFF3C8'); // 蝠翼
    case 5: // 光翼（双层羽光 + 柔和星芒，与普通羽翼拉开辨识度）
      return `<defs><linearGradient id="${uid}_w" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FFFDF4"/><stop offset="55%" stop-color="#FFE68A"/><stop offset="100%" stop-color="#F2B442"/>
        </linearGradient></defs>
        ${sym(`
          <path d="M 396,684 C 342,608 232,548 156,576 C 144,614 176,646 216,656 C 168,672 168,712 218,720
                   C 188,740 200,774 252,772 C 244,796 284,810 328,788 Q 368,770 396,758 Z"
                fill="url(#${uid}_w)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
          <path d="M 378,694 C 330,636 250,596 196,612 C 204,644 238,664 268,674 C 236,690 242,718 282,724 Q 334,734 380,736 Z"
                fill="#FFFFFF" opacity="0.56"/>
          <g fill="#FFFFFF" opacity="0.92">${star4(232, 626, 11)}</g>`, `filter="url(#${uid}_glow)"`)}`;
    case 6: return crystalLike('#E6FBFF', '#9BE3FF', '#69B3F0', '#5B8CE0'); // 冰翼
    case 7: // 焰翼（柔弧火焰羽，告别棱角水晶块）
      return `<defs><linearGradient id="${uid}_w" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FFF6B8"/><stop offset="45%" stop-color="#FF9C46"/><stop offset="100%" stop-color="#E0443E"/>
        </linearGradient></defs>
        ${sym(`
          <path d="M 396,692 C 348,622 252,554 176,568 C 194,600 172,624 148,638 C 186,654 180,694 162,712
                   C 208,712 216,746 208,768 C 254,756 288,782 326,772 Q 366,762 394,748 Z"
                fill="url(#${uid}_w)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
          <path d="M 378,704 C 332,654 262,616 208,624 C 228,652 218,684 202,698 C 244,696 276,722 316,734 Q 354,742 378,736 Z"
                fill="#FFF4B0" opacity="0.62"/>`, `filter="url(#${uid}_glow)"`)}`;
    case 8: return fairy('#D8ECFF', '#8CB6FF', '#6A7AE8', '#FFF6C4'); // 星翼
    case 9: // 机械翼（流线型赛璐璐机甲羽翼 + 能量槽，告别3根灰色直尺）
      return `<defs><linearGradient id="${uid}_w" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#F2F7FC"/><stop offset="55%" stop-color="#BACCE0"/><stop offset="100%" stop-color="#7B92AE"/>
      </linearGradient></defs>${sym(`
        <path d="M 396,684 C 332,626 244,586 172,598 C 178,632 218,654 274,668 L 388,712 Z"
              fill="url(#${uid}_w)" stroke="${outline}" stroke-width="5.0" stroke-linejoin="round"/>
        <path d="M 390,710 C 318,676 234,664 180,686 C 194,716 240,728 296,730 L 386,742 Z"
              fill="url(#${uid}_w)" stroke="${outline}" stroke-width="4.8" stroke-linejoin="round"/>
        <path d="M 386,738 C 324,732 258,742 224,768 C 248,790 296,788 384,764 Z"
              fill="url(#${uid}_w)" stroke="${outline}" stroke-width="4.8" stroke-linejoin="round"/>
        <path d="M 208,618 Q 288,638 368,684" fill="none" stroke="#66E8FF" stroke-width="4.2" stroke-linecap="round"/>
        <path d="M 218,696 Q 290,702 362,720" fill="none" stroke="#66E8FF" stroke-width="3.2" stroke-linecap="round" opacity="0.82"/>
        <circle cx="372" cy="700" r="13" fill="#DDE8F4" stroke="${outline}" stroke-width="4.2"/>
        <circle cx="372" cy="700" r="5.5" fill="#66E8FF"/>`)}`;
    case 10: // 叶翼（真实尖叶轮廓 + 叶脉，与蝶翅彻底区分）
      return `<defs><linearGradient id="${uid}_w" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#E2FCD6"/><stop offset="55%" stop-color="#84DA92"/><stop offset="100%" stop-color="#45A66C"/>
        </linearGradient></defs>
        ${sym(`
          <path d="M 396,698 C 336,612 232,576 164,606 C 188,676 266,722 390,726 Z"
                fill="url(#${uid}_w)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
          <path d="M 390,726 C 296,724 224,746 196,784 C 248,808 326,796 392,756 Z"
                fill="url(#${uid}_w)" stroke="${outline}" stroke-width="5.0" stroke-linejoin="round"/>
          <path d="M 382,712 Q 282,664 188,616 M 322,684 L 296,642 M 272,660 L 248,628 M 378,742 Q 294,756 218,778"
                fill="none" stroke="#F4FFE8" stroke-width="3.0" stroke-linecap="round" opacity="0.72"/>`)}`;
    case 11: return crystalLike('#F5FEFF', '#C2F2FF', '#92C8FF', '#B2A2F8'); // 水晶翼
    case 12: return batLike('#C89264', '#9A633C', '#6B3E24', '#4E2A16', '#E8B88C'); // 龙翼
    case 13: return batLike('#54486E', '#382E50', '#231C36', '#181226', '#8474A8'); // 影翼
    case 14: return fairy('#FFB6CE', '#FFE48C', '#9EE8C8', '#FFFFFF'); // 彩虹翼
    case 15:
    default: return batLike('#7E5AC4', '#4B2F88', '#26174E', '#180E36', '#C8A8FF', '#D4F4FF'); // 虚空翼
  }
}

/** 15 种高精颈饰（贴合幼猫颈弧 (388,650) -> (488.6,686) -> (589,650) + 颈部投影） */
export function renderNeck(uid, idx, outline) {
  if (!idx) return '';
  const strap = (c0, c1) => `
    <defs><linearGradient id="${uid}_nk" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${c0}"/><stop offset="100%" stop-color="${c1}"/>
    </linearGradient></defs>
    <path d="M 386,658 Q 488.6,698 591,658" fill="none" stroke="#281822" stroke-width="15" stroke-linecap="round" opacity="0.18"/>
    <path d="M 386,648 Q 488.6,688 591,648 L 592,665 Q 488.6,705 385,665 Z" fill="url(#${uid}_nk)" stroke="${outline}" stroke-width="4.6" stroke-linejoin="round"/>`;

  switch (idx) {
    case 1: // 铃铛项圈
      return `${strap('#F2636F', '#BC3347')}
        <defs><radialGradient id="${uid}_bell" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stop-color="#FFF9C4"/><stop offset="52%" stop-color="#F8C644"/><stop offset="100%" stop-color="#C68218"/>
        </radialGradient></defs>
        <circle cx="${CX}" cy="700" r="20.5" fill="url(#${uid}_bell)" stroke="${outline}" stroke-width="4.6"/>
        <path d="M 471,701 Q ${CX},709 506,701" fill="none" stroke="${outline}" stroke-width="3.4"/>
        <circle cx="${CX}" cy="708.5" r="4" fill="${outline}"/>
        <line x1="${CX}" y1="708.5" x2="${CX}" y2="719" stroke="${outline}" stroke-width="3.4"/>
        <ellipse cx="481.5" cy="691" rx="6" ry="3.8" transform="rotate(-25 481.5 691)" fill="#FFFFFF" opacity="0.90"/>`;
    case 2: // 丝巾
      return `${strap('#8CD2FF', '#569CE0')}
        <path d="M 476,684 C 464,714 452,738 446,756 L 478,742 L 494,760 C 500,736 502,708 500,684 Z" fill="url(#${uid}_nk)" stroke="${outline}" stroke-width="4.4" stroke-linejoin="round"/>
        <circle cx="${CX}" cy="686" r="12" fill="#BCE4FF" stroke="${outline}" stroke-width="4"/>`;
    case 3: // 暖绒围巾
      return `
        <defs><linearGradient id="${uid}_sc" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FF96A4"/><stop offset="100%" stop-color="#D95D74"/>
        </linearGradient></defs>
        <path d="M 380,646 Q ${CX},686 597,646 L 600,676 Q ${CX},716 377,676 Z" fill="url(#${uid}_sc)" stroke="${outline}" stroke-width="4.8" stroke-linejoin="round"/>
        <path d="M 526,684 L 566,676 L 578,754 L 538,762 Z" fill="url(#${uid}_sc)" stroke="${outline}" stroke-width="4.6" stroke-linejoin="round"/>
        <path d="M 412,670 Q ${CX},702 564,670" fill="none" stroke="#FFE2E8" stroke-width="5" stroke-dasharray="14 12" opacity="0.65"/>`;
    case 4: // 丝绒蝴蝶结（如云球样本）
      return `
        <defs><linearGradient id="${uid}_rb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FF7F99"/><stop offset="52%" stop-color="#DF476B"/><stop offset="100%" stop-color="#A62A4C"/>
        </linearGradient></defs>
        <ellipse cx="${CX}" cy="680" rx="58" ry="17" fill="#120B1C" opacity="0.28"/>
        <path d="M 388,650 Q ${CX},684 589,650" fill="none" stroke="#C93F63" stroke-width="12" stroke-linecap="round"/>
        <path d="M 482,672 C 466,696 454,714 443,728 L 467,719 L 478,732 C 483,712 486,694 488,676 Z" fill="url(#${uid}_rb)" stroke="${outline}" stroke-width="4.4" stroke-linejoin="round"/>
        <path d="M 495,672 C 511,696 523,714 534,728 L 510,719 L 499,732 C 494,712 491,694 489,676 Z" fill="url(#${uid}_rb)" stroke="${outline}" stroke-width="4.4" stroke-linejoin="round"/>
        <path d="M 482,670 C 455,642 421,648 423,674 C 425,698 460,700 482,678 Z" fill="url(#${uid}_rb)" stroke="${outline}" stroke-width="4.6" stroke-linejoin="round"/>
        <path d="M 495,670 C 522,642 556,648 554,674 C 552,698 517,700 495,678 Z" fill="url(#${uid}_rb)" stroke="${outline}" stroke-width="4.6" stroke-linejoin="round"/>
        <circle cx="${CX}" cy="674" r="14.5" fill="url(#${uid}_rb)" stroke="${outline}" stroke-width="4.4"/>
        <circle cx="${CX}" cy="674" r="7" fill="#FFE898" stroke="${outline}" stroke-width="2.4"/>
        <circle cx="486.4" cy="671.8" r="2.4" fill="#FFFFFF"/>`;
    case 5: { // 3D 珠光珍珠项链（如豆布样本）
      const pearls = [];
      for (let i = 0; i < 11; i++) {
        const t = i / 10; const u = 1 - t;
        const x = u * u * 388 + 2 * u * t * CX + t * t * 589;
        const y = u * u * 652 + 2 * u * t * 694 + t * t * 652;
        const r = (i >= 4 && i <= 6) ? 11.2 : 9.8;
        pearls.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="url(#${uid}_pr)" stroke="${outline}" stroke-width="3.4"/>
          <circle cx="${(x - r * 0.28).toFixed(1)}" cy="${(y - r * 0.28).toFixed(1)}" r="${(r * 0.28).toFixed(1)}" fill="#FFFFFF" opacity="0.92"/>`);
      }
      return `<defs><radialGradient id="${uid}_pr" cx="35%" cy="32%" r="68%">
          <stop offset="0%" stop-color="#FFFFFF"/><stop offset="55%" stop-color="#FFF5EE"/><stop offset="100%" stop-color="#D4C2CC"/>
        </radialGradient></defs>
        <path d="M 388,660 Q ${CX},704 589,660" fill="none" stroke="#2D3A4C" stroke-width="12" stroke-linecap="round" opacity="0.18"/>
        <g>${pearls.join('')}</g>`;
    }
    case 6: // 萌系围兜
      return `<path d="M 404,654 Q ${CX},682 573,654 C 570,718 534,748 ${CX},748 C 443,748 407,718 404,654 Z" fill="#FFF8F0" stroke="${outline}" stroke-width="4.6" stroke-linejoin="round"/>
              <path d="M 432,684 Q ${CX},712 545,684" fill="none" stroke="#FFADC4" stroke-width="5" stroke-linecap="round"/>`;
    case 7: // 荣耀勋章
      return `${strap('#4C76C9', '#2E4C94')}
              <polygon points="${CX},686 498,708 520,710 503,724 508,746 ${CX},734 469,746 474,724 457,710 479,708" fill="#F8CA4D" stroke="${outline}" stroke-width="3.8" stroke-linejoin="round"/>`;
    case 8: // 精致金链
      return `<path d="M 390,652 Q ${CX},700 587,652" fill="none" stroke="${outline}" stroke-width="12" stroke-linecap="round"/>
              <path d="M 390,652 Q ${CX},700 587,652" fill="none" stroke="#F8CE56" stroke-width="6.5" stroke-dasharray="14 6" stroke-linecap="round"/>`;
    case 9: { // 蕾丝花边项圈
      const frills = [];
      for (let i = 0; i < 9; i++) {
        const t = i / 8; const u = 1 - t;
        const x = u * u * 396 + 2 * u * t * CX + t * t * 581;
        const y = u * u * 662 + 2 * u * t * 704 + t * t * 662;
        frills.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="13" fill="#FFFDFB" stroke="${outline}" stroke-width="3.2"/>`);
      }
      return `<g>${frills.join('')}</g>${strap('#FFC0D6', '#E58CAA')}`;
    }
    case 10: // 蓬松白毛领
      return `<path d="M 380,652 Q 408,704 438,688 Q 464,720 ${CX},702 Q 513,720 539,688 Q 569,704 597,652 Q ${CX},680 380,652 Z"
                    fill="#FFFBF5" stroke="${outline}" stroke-width="4.6" stroke-linejoin="round"/>`;
    case 11: // 宝石吊坠
      return `${strap('#7D5AC4', '#4F348C')}
              <polygon points="${CX},678 507,702 ${CX},726 470,702" fill="#70DCFF" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round"/>
              <polygon points="${CX},684 498,702 ${CX},714 480,702" fill="#D8F8FF" opacity="0.65"/>`;
    case 12: // 酷飒铆钉皮项圈
      return `${strap('#4A3D4C', '#29202B')}
              <g fill="#E6ECF4" stroke="${outline}" stroke-width="2.4">
                <circle cx="430" cy="672" r="5.5"/><circle cx="${CX}" cy="681" r="6.5"/><circle cx="547" cy="672" r="5.5"/>
              </g>`;
    case 13: // 编织祈福绳
      return `<path d="M 388,652 Q ${CX},690 589,652" fill="none" stroke="${outline}" stroke-width="12" stroke-linecap="round"/>
              <path d="M 388,652 Q ${CX},690 589,652" fill="none" stroke="#E06458" stroke-width="7" stroke-linecap="round"/>
              <circle cx="${CX}" cy="688" r="10" fill="#F8CC54" stroke="${outline}" stroke-width="3.2"/>`;
    case 14: // 温润玉环
      return `<path d="M 390,652 Q ${CX},692 587,652" fill="none" stroke="#C94E58" stroke-width="6" stroke-linecap="round"/>
              <circle cx="${CX}" cy="702" r="18" fill="none" stroke="${outline}" stroke-width="11"/>
              <circle cx="${CX}" cy="702" r="18" fill="none" stroke="#8CE8C8" stroke-width="6.5"/>`;
    case 15: // 星链
    default:
      return `<path d="M 390,652 Q ${CX},696 587,652" fill="none" stroke="#F8D264" stroke-width="5.5" stroke-linecap="round"/>
              <g fill="#FFF3B2" stroke="${outline}" stroke-width="2.4">${star4(CX, 696, 17)}${star4(436, 676, 10)}${star4(541, 676, 10)}</g>`;
  }
}

/** 独立头饰绘制（15 种） */
function drawHeadwear(uid, idx, outline) {
  if (!idx) return '';
  const daisy = (cx, cy, r, rot, petal, center) => {
    let p = '';
    for (let k = 0; k < 5; k++) {
      p += `<ellipse cx="0" cy="${(-r * 0.58).toFixed(1)}" rx="${(r * 0.36).toFixed(1)}" ry="${(r * 0.52).toFixed(1)}" transform="rotate(${rot + k * 72})" fill="${petal}" stroke="${outline}" stroke-width="2.7"/>`;
    }
    return `<g transform="translate(${cx} ${cy})">${p}<circle r="${(r * 0.32).toFixed(1)}" fill="${center}" stroke="${outline}" stroke-width="2.5"/><circle cx="${(-r * 0.09).toFixed(1)}" cy="${(-r * 0.09).toFixed(1)}" r="${(r * 0.11).toFixed(1)}" fill="#FFF9DC"/></g>`;
  };

  switch (idx) {
    case 1: // 耳侧蝴蝶结
      return `<g transform="translate(362 320) rotate(-26)">
        <path d="M -6,0 C -36,-24 -52,6 -28,22 C -14,28 -4,14 -4,4 Z" fill="#FF84A6" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round"/>
        <path d="M 6,0 C 36,-24 52,6 28,22 C 14,28 4,14 4,4 Z" fill="#FF84A6" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round"/>
        <circle r="11" fill="#FFB2C8" stroke="${outline}" stroke-width="4"/>
      </g>`;
    case 2: // 法式贝雷帽
      return `<defs><linearGradient id="${uid}_hb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#F2728C"/><stop offset="100%" stop-color="#B83B5E"/>
        </linearGradient></defs>
        <ellipse cx="${CX}" cy="300" rx="88" ry="14" fill="#1E1020" opacity="0.24"/>
        <g transform="rotate(-7 ${CX} 292)">
          <path d="M 384,296 C 378,242 436,210 502,216 C 562,222 602,256 592,296 Q ${CX},314 384,296 Z" fill="url(#${uid}_hb)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
          <path d="M 494,216 Q 502,196 514,200" fill="none" stroke="${outline}" stroke-width="5.2" stroke-linecap="round"/>
          <path d="M 424,252 Q 486,232 544,250" fill="none" stroke="#FFB8C8" stroke-width="4" stroke-linecap="round" opacity="0.5"/>
        </g>`;
    case 3: // 宝石金皇冠（如星纱样本）
      return `<defs><linearGradient id="${uid}_tg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FFF7CA"/><stop offset="55%" stop-color="#F7C958"/><stop offset="100%" stop-color="#CC9028"/>
        </linearGradient></defs>
        <ellipse cx="${CX}" cy="298" rx="64" ry="9" fill="#463264" opacity="0.22"/>
        <path d="M 426,295 L 418,248 L 453,272 L ${CX},230 L 524,272 L 559,248 L 551,295 Q ${CX},307 426,295 Z" fill="url(#${uid}_tg)" stroke="${outline}" stroke-width="4.6" stroke-linejoin="round"/>
        <polygon points="${CX},256 496.5,271 ${CX},286 480.7,271" fill="#82D8FF" stroke="${outline}" stroke-width="2.5"/>
        <circle cx="453" cy="283" r="6" fill="#FF98C2" stroke="${outline}" stroke-width="2.4"/>
        <circle cx="524" cy="283" r="6" fill="#FF98C2" stroke="${outline}" stroke-width="2.4"/>
        <circle cx="${CX}" cy="225" r="6.5" fill="#FFF7CA" stroke="${outline}" stroke-width="2.8"/>`;
    case 4: // 雏菊花环（如豆布样本）
      return `<g>
        <ellipse cx="412" cy="322" rx="15" ry="7.5" transform="rotate(-24 412 322)" fill="#6EC98F" stroke="${outline}" stroke-width="2.7"/>
        <ellipse cx="565" cy="322" rx="15" ry="7.5" transform="rotate(24 565 322)" fill="#6EC98F" stroke="${outline}" stroke-width="2.7"/>
        <ellipse cx="460" cy="304" rx="14" ry="7" transform="rotate(-12 460 304)" fill="#7ED69C" stroke="${outline}" stroke-width="2.7"/>
        <ellipse cx="517" cy="304" rx="14" ry="7" transform="rotate(12 517 304)" fill="#7ED69C" stroke="${outline}" stroke-width="2.7"/>
        ${daisy(396, 334, 16.5, 12, '#FFFDF9', '#FFD062')}
        ${daisy(442, 312, 18.5, 25, '#FFE8F0', '#FFBF4D')}
        ${daisy(535, 312, 18.5, -20, '#FFE8F0', '#FFBF4D')}
        ${daisy(581, 334, 16.5, -12, '#FFFDF9', '#FFD062')}
        ${daisy(CX, 302, 20.5, 0, '#FFFDF9', '#FFC84A')}
      </g>`;
    case 5: // 萌系头戴耳机（贴合头顶弧度，耳罩上移至耳根/头侧上方，不再贴在脸颊）
      return `<defs><linearGradient id="${uid}_hp" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#A8DEFF"/><stop offset="100%" stop-color="#60A8EC"/>
        </linearGradient></defs>
        <path d="M 296,412 C 296,282 384,242 ${CX},242 C 593,242 681,282 681,412" fill="none" stroke="${outline}" stroke-width="22" stroke-linecap="round"/>
        <path d="M 296,412 C 296,282 384,242 ${CX},242 C 593,242 681,282 681,412" fill="none" stroke="#96D6FF" stroke-width="12.5" stroke-linecap="round"/>
        <g transform="rotate(14 294 416)">
          <rect x="274" y="382" width="38" height="68" rx="18" fill="url(#${uid}_hp)" stroke="${outline}" stroke-width="4.6"/>
          <rect x="298" y="390" width="14" height="52" rx="7" fill="#EAF6FF" stroke="${outline}" stroke-width="3.2"/>
          <ellipse cx="286" cy="404" rx="4.5" ry="12" fill="#FFFFFF" opacity="0.65"/>
        </g>
        <g transform="rotate(-14 683 416)">
          <rect x="665" y="382" width="38" height="68" rx="18" fill="url(#${uid}_hp)" stroke="${outline}" stroke-width="4.6"/>
          <rect x="665" y="390" width="14" height="52" rx="7" fill="#EAF6FF" stroke="${outline}" stroke-width="3.2"/>
          <ellipse cx="691" cy="404" rx="4.5" ry="12" fill="#FFFFFF" opacity="0.65"/>
        </g>`;
    case 6: // 丝带发带（贴合头顶柔弧 + 左侧小蝴蝶结）
      return `<path d="M 362,334 Q ${CX},282 615,334" fill="none" stroke="${outline}" stroke-width="20" stroke-linecap="round"/>
              <path d="M 362,334 Q ${CX},282 615,334" fill="none" stroke="#FF9AB8" stroke-width="11.5" stroke-linecap="round"/>
              <g transform="translate(402 312) rotate(-20)">
                <path d="M -4,0 C -22,-15 -32,4 -18,14 C -8,18 -2,8 -2,2 Z" fill="#FF84A6" stroke="${outline}" stroke-width="3.4" stroke-linejoin="round"/>
                <path d="M 4,0 C 22,-15 32,4 18,14 C 8,18 2,8 2,2 Z" fill="#FF84A6" stroke="${outline}" stroke-width="3.4" stroke-linejoin="round"/>
                <circle r="7.5" fill="#FFC2D4" stroke="${outline}" stroke-width="3.2"/>
              </g>`;
    case 7: // 绅士小礼帽
      return `<defs><linearGradient id="${uid}_th" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#585470"/><stop offset="100%" stop-color="#2A263C"/>
        </linearGradient></defs>
        <ellipse cx="${CX}" cy="298" rx="84" ry="13" fill="#120C1E" opacity="0.28"/>
        <g transform="rotate(6 ${CX} 290)">
          <ellipse cx="${CX}" cy="288" rx="92" ry="18" fill="#322D46" stroke="${outline}" stroke-width="5"/>
          <path d="M 430,284 L 442,190 Q ${CX},180 535,190 L 547,284 Q ${CX},294 430,284 Z" fill="url(#${uid}_th)" stroke="${outline}" stroke-width="5" stroke-linejoin="round"/>
          <path d="M 433,262 Q ${CX},274 544,262 L 546,280 Q ${CX},292 431,280 Z" fill="#D94B6E" stroke="${outline}" stroke-width="3.6"/>
        </g>`;
    case 8: // 丝绒巫师帽（如云球样本）
      return `<defs>
          <linearGradient id="${uid}_wh" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#8A6FD6"/><stop offset="55%" stop-color="#5B45A3"/><stop offset="100%" stop-color="#3C2B73"/></linearGradient>
          <linearGradient id="${uid}_wb" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#6B53B8"/><stop offset="100%" stop-color="#3F2E78"/></linearGradient>
        </defs>
        <ellipse cx="${CX}" cy="300" rx="96" ry="15" fill="#120C1E" opacity="0.32"/>
        <g transform="rotate(-5 ${CX} 290)">
          <path d="M 372,292 C 392,268 584,268 604,292 C 592,315 384,315 372,292 Z" fill="url(#${uid}_wb)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
          <path d="M 422,286 C 432,234 458,186 504,162 C 508,186 522,220 552,286 Q ${CX},298 422,286 Z" fill="url(#${uid}_wh)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
          <path d="M 440,270 C 450,234 468,198 494,178" fill="none" stroke="#B6A3F5" stroke-width="4" stroke-linecap="round" opacity="0.55"/>
          <path d="M 426,267 Q ${CX},282 549,267 L 552,284 Q ${CX},299 422,284 Z" fill="#C94B72" stroke="${outline}" stroke-width="3.8" stroke-linejoin="round"/>
          <polygon points="${CX},265 492.4,274.5 502.6,275 494.6,281.5 497.1,291.5 ${CX},285.8 480.1,291.5 482.6,281.5 474.6,275 484.8,274.5" fill="#F8CA4D" stroke="${outline}" stroke-width="2.6" stroke-linejoin="round"/>
        </g>`;
    case 9: return daisy(374, 316, 26, 10, '#FFD4E2', '#FFCE58'); // 樱花发夹
    case 10: // 元气大呆毛（有体量感的柔弧双线卷毛，告别细铁丝）
      return `<path d="M 484,296 C 464,254 486,216 524,228 C 504,238 498,258 504,296 Q 494,298 484,296 Z"
                    fill="#FFF2DC" stroke="${outline}" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 11: // 双星发夹（清晰萌系星夹 + 发夹底座）
      return `<g stroke="${outline}" stroke-width="3.4" stroke-linejoin="round">
        <rect x="352" y="320" width="42" height="12" rx="6" transform="rotate(-20 373 326)" fill="#FF9EB8"/>
        <rect x="584" y="320" width="42" height="12" rx="6" transform="rotate(20 605 326)" fill="#FF9EB8"/>
        <g fill="#FFE27A">${star4(372, 324, 24)} ${star4(606, 324, 24)}</g>
        <g fill="#FFFFFF" opacity="0.88"><circle cx="372" cy="324" r="4.5"/><circle cx="606" cy="324" r="4.5"/></g>
      </g>`;
    case 12: // 双毛球发饰（蓬松云朵毛球，告别孤立扁圆点）
      return `<g fill="#FFF2F6" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round">
        <path d="M 358,312 C 354,296 368,284 382,290 C 394,282 410,294 406,308 C 414,318 402,334 388,332 C 378,340 360,332 360,320 Z"/>
        <path d="M 572,308 C 568,294 584,282 596,290 C 610,284 624,296 620,312 C 622,324 606,338 592,332 C 578,336 566,320 572,308 Z"/>
      </g>
      <g fill="#FFD4E4" opacity="0.65"><circle cx="378" cy="306" r="8"/><circle cx="598" cy="306" r="8"/></g>`;
    case 13: // 针织猫耳毛线帽（真实带猫耳尖的暖绒针织帽！）
      return `<defs><linearGradient id="${uid}_bn" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#F8B6A4"/><stop offset="100%" stop-color="#E28474"/>
        </linearGradient></defs>
        <ellipse cx="${CX}" cy="310" rx="102" ry="12" fill="#2A1618" opacity="0.22"/>
        <path d="M 382,304 C 386,256 394,226 408,200 C 424,210 440,224 452,236 Q ${CX},226 525,236 C 537,224 553,210 569,200 C 583,226 591,256 595,304 Q ${CX},322 382,304 Z"
              fill="url(#${uid}_bn)" stroke="${outline}" stroke-width="5.2" stroke-linejoin="round"/>
        <path d="M 412,218 L 434,242 M 565,218 L 543,242" fill="none" stroke="#FFE0D6" stroke-width="4" stroke-linecap="round" opacity="0.65"/>
        <path d="M 376,294 Q ${CX},314 601,294 L 602,314 Q ${CX},334 375,314 Z" fill="#FFF4E6" stroke="${outline}" stroke-width="4.6" stroke-linejoin="round"/>
        <path d="M 414,304 L 414,318 M 446,308 L 446,323 M 488.6,310 L 488.6,325 M 531,308 L 531,323 M 563,304 L 563,318"
              fill="none" stroke="#E4C8AE" stroke-width="3.2" stroke-linecap="round"/>`;
    case 14: // 圣光星冠
      return `<defs><linearGradient id="${uid}_sg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FFFBE0"/><stop offset="100%" stop-color="#F6C84C"/>
        </linearGradient></defs>
        <path d="M 418,298 Q ${CX},278 559,298 L 542,262 L 512,282 L ${CX},232 L 465,282 L 435,262 Z" fill="url(#${uid}_sg)" stroke="${outline}" stroke-width="4.4" stroke-linejoin="round"/>
        <g fill="#FFFFFF" opacity="0.92">${star4(CX, 266, 12)}</g>`;
    case 15: // 龙焰王冠
    default:
      return `<defs><linearGradient id="${uid}_dg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FFE68C"/><stop offset="55%" stop-color="#E89A36"/><stop offset="100%" stop-color="#A84A26"/>
        </linearGradient></defs>
        <path d="M 416,296 L 402,226 L 448,266 L ${CX},194 L 529,266 L 575,226 L 561,296 Q ${CX},312 416,296 Z" fill="url(#${uid}_dg)" stroke="${outline}" stroke-width="4.8" stroke-linejoin="round"/>
        <polygon points="${CX},236 500,260 ${CX},284 477,260" fill="#FF5A7A" stroke="${outline}" stroke-width="2.8"/>`;
  }
}

/** 15 种角（带自动错层/去冲突模式：mode = 'normal' | 'hat_spread' | 'hat_crest'） */
function drawHorns(uid, idx, outline, mode = 'normal') {
  if (!idx) return '';
  const goldGrad = `<defs><linearGradient id="${uid}_hn" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#FFFBE0"/><stop offset="50%" stop-color="#F8D26E"/><stop offset="100%" stop-color="#D49A34"/>
  </linearGradient></defs>`;

  // 如果戴了整顶帽子且抽到居中单角 → 自动收束为精致的帽檐正面徽章宝石（绝不戳穿帽子！）
  if (mode === 'hat_crest') {
    const gemCols = { 2: '#FFE48A', 5: '#96E8FF', 7: '#FFE26A', 9: '#FFF4B8', 11: '#A8EEFF', 12: '#FF8A5C', 15: '#C494FF' };
    const col = gemCols[idx] || '#FFE48A';
    return `<g>
      <polygon points="${CX},262 500,278 ${CX},294 477,278" fill="${col}" stroke="${outline}" stroke-width="3.2" stroke-linejoin="round"/>
      <circle cx="485" cy="274" r="3.2" fill="#FFFFFF" opacity="0.9"/>
    </g>`;
  }

  // 如果戴了整顶帽子且抽到双角 → 自动外移错层贴合帽檐两侧，化作协调的帽檐双小角（如云球巫师帽样本！）
  const spread = mode === 'hat_spread' ? 28 : 0;
  const twin = (leftPath, fill, extra = '') => `
    ${goldGrad}<g>
      <g transform="translate(${-spread} ${mode === 'hat_spread' ? 8 : 0})">${leftPath(fill)}${extra}</g>
      <g transform="translate(${(CX * 2 + spread).toFixed(1)} ${mode === 'hat_spread' ? 8 : 0}) scale(-1 1)">${leftPath(fill)}${extra}</g>
    </g>`;

  const single = (c0, c1, c2, h = 92) => `
    <defs><linearGradient id="${uid}_h1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c0}"/><stop offset="50%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>
    </linearGradient></defs>
    <path d="M 472,298 C 474,${298 - h * 0.36} 481,${298 - h * 0.72} ${CX},${298 - h} C 496,${298 - h * 0.72} 503,${298 - h * 0.36} 505,298 Q ${CX},306 472,298 Z"
          fill="url(#${uid}_h1)" stroke="${outline}" stroke-width="4.6" stroke-linejoin="round"/>
    <path d="M 475,278 Q 489,284 502,275 M 478,257 Q 489,262 499,254" fill="none" stroke="${outline}" stroke-width="2.4" stroke-linecap="round" opacity="0.45"/>
    <path d="M 482,288 L 487,${306 - h * 0.8}" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" opacity="0.72"/>`;

  switch (idx) {
    case 1: // 萌系小恶魔双角
      return twin((f) => `<path d="M 426,298 C 414,274 416,252 430,242 C 436,262 446,278 452,296 Z" fill="${f}" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round"/>`, `url(#${uid}_hn)`);
    case 2: return single('#FFFBE0', '#F8D26E', '#D49A34', 94); // 独角兽角（如豆布样本）
    case 3: // 卷曲羊角
      return twin((f) => `<path d="M 432,298 C 402,278 394,244 418,232 C 436,224 446,246 432,256" fill="none" stroke="${outline}" stroke-width="17" stroke-linecap="round"/>
                          <path d="M 432,298 C 402,278 394,244 418,232 C 436,224 446,246 432,256" fill="none" stroke="${f}" stroke-width="9" stroke-linecap="round"/>`, '#E2BE84');
    case 4: // 森林小鹿角
      return twin((f) => `<path d="M 438,298 C 428,266 416,238 402,216 M 424,258 L 444,236 M 414,238 L 392,232" fill="none" stroke="${outline}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
                          <path d="M 438,298 C 428,266 416,238 402,216 M 424,258 L 444,236 M 414,238 L 392,232" fill="none" stroke="${f}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>`, '#B88454');
    case 5: return single('#ECFDFF', '#92E4FF', '#5898E8', 90); // 水晶角
    case 6: // 螺旋双角
      return twin((f) => `<path d="M 434,298 C 426,262 428,232 442,212 C 450,242 454,270 456,296 Z" fill="${f}" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round"/>`, '#F5C468');
    case 7: // 闪电角
      return `<path d="M 482,298 L 474,264 L 490,264 L 484,218 L 504,256 L 490,258 L 498,298 Z" fill="#FFE45E" stroke="${outline}" stroke-width="4" stroke-linejoin="round"/>`;
    case 8: // 月牙双角
      return twin((f) => `<path d="M 434,298 C 408,268 412,230 438,214 C 428,244 434,274 452,296 Z" fill="${f}" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round"/>`, '#FFEBA2');
    case 9: return `${single('#FFFBE0', '#FFE072', '#D89E2E', 84)}<g fill="#FFFFFF" opacity="0.92">${star4(CX, 212, 13)}</g>`; // 星角
    case 10: // 树枝花芽角
      return twin((f) => `<path d="M 438,298 C 426,268 414,242 406,222 M 422,256 L 440,240" fill="none" stroke="${outline}" stroke-width="11" stroke-linecap="round"/>
                          <path d="M 438,298 C 426,268 414,242 406,222 M 422,256 L 440,240" fill="none" stroke="${f}" stroke-width="5.5" stroke-linecap="round"/>
                          <ellipse cx="442" cy="236" rx="10" ry="5.5" transform="rotate(-25 442 236)" fill="#7AD896" stroke="${outline}" stroke-width="2.4"/>`, '#9A6E4A');
    case 11: return single('#F2FDFF', '#A4ECFF', '#62A8E8', 92); // 冰角
    case 12: return single('#FFF5B2', '#FF8E4E', '#D83B44', 92); // 火角
    case 13: // 龙角
      return twin((f) => `<path d="M 432,298 C 414,264 402,234 416,204 C 428,228 438,260 452,296 Z" fill="${f}" stroke="${outline}" stroke-width="4.4" stroke-linejoin="round"/>`, '#E69A42');
    case 14: // 王冠金角
      return twin((f) => `<path d="M 432,298 L 418,244 L 444,262 L 454,296 Z" fill="${f}" stroke="${outline}" stroke-width="4.2" stroke-linejoin="round"/>`, `url(#${uid}_hn)`);
    case 15:
    default: return single('#F4DCFF', '#A878F8', '#522C9E', 96); // 虚空角
  }
}

/** 15 种悬浮光环（动态高度 haloY 彻底避免与帽子/角穿模！） */
function drawHalo(uid, idx, haloY, outline) {
  if (!idx) return '';
  const ring = (c0, c1, glowCol, extra = '') => `
    <defs><linearGradient id="${uid}_hl" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${c0}"/><stop offset="50%" stop-color="${c1}"/><stop offset="100%" stop-color="${c0}"/>
    </linearGradient></defs>
    <g filter="url(#${uid}_glow)">
      <ellipse cx="${CX}" cy="${haloY}" rx="78" ry="18" fill="none" stroke="${glowCol}" stroke-width="9.5" opacity="0.48"/>
      <ellipse cx="${CX}" cy="${haloY}" rx="78" ry="18" fill="none" stroke="url(#${uid}_hl)" stroke-width="5.4"/>
      <ellipse cx="${CX}" cy="${haloY - 2}" rx="72" ry="14" fill="none" stroke="#FFFFFF" stroke-width="2" opacity="0.82"/>
      ${extra}
    </g>`;

  switch (idx) {
    case 1: return ring('#FFE68C', '#FFFBE0', '#FFE48A'); // 细金环
    case 2: return ring('#FFE68C', '#FFFBE0', '#FFE48A', `<ellipse cx="${CX}" cy="${haloY - 11}" rx="54" ry="11" fill="none" stroke="#FFF8DC" stroke-width="2.8" opacity="0.86"/>`); // 双环
    case 3: return ring('#FFE68C', '#FFFDF0', '#FFE99B', `<polygon points="${CX},${haloY + 5} 492.5,${haloY + 15} 502,${haloY + 16} 494.5,${haloY + 22.5} 496.5,${haloY + 32} ${CX},${haloY + 26.8} 480.7,${haloY + 32} 482.7,${haloY + 22.5} 475.2,${haloY + 16} 484.7,${haloY + 15}" fill="#FFF3B8" stroke="${outline}" stroke-width="2.4" stroke-linejoin="round"/>`); // 星光环
    case 4: return ring('#FF9A54', '#FFF09E', '#FF8448'); // 火焰环
    case 5: return ring('#92E6FF', '#ECFDFF', '#8EE6FF'); // 冰环
    case 6: return ring('#CFD8E6', '#FFFFFF', '#B8C8DC', `<ellipse cx="${CX}" cy="${haloY}" rx="78" ry="18" fill="none" stroke="#8C9BB0" stroke-width="8" stroke-dasharray="10 10" opacity="0.55"/>`); // 齿轮环
    case 7: return ring('#FFE694', '#FFFDF2', '#FFE8A0', `<path d="M ${CX + 4},${haloY - 12} A 14,14 0 1,0 ${CX + 14},${haloY + 10} A 11,11 0 1,1 ${CX + 4},${haloY - 12} Z" fill="#FFF7CA"/>`); // 月环
    case 8: return ring('#FFE68C', '#FFFFFF', '#FFE8A0', `<g fill="#FFFFFF" opacity="0.92">${star4(CX, haloY + 16, 12)}</g>`); // 十字星环
    case 9: // 破碎环
      return `<g filter="url(#${uid}_glow)">
        <ellipse cx="${CX}" cy="${haloY}" rx="78" ry="18" fill="none" stroke="#FFE48A" stroke-width="5.6" stroke-dasharray="48 16 32 14" stroke-linecap="round"/>
      </g>`;
    case 10: return ring('#7EECC2', '#E4FFF5', '#78E8BC'); // 翠光环
    case 11: // 彩虹环
      return `<defs><linearGradient id="${uid}_hlr" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#FF9EBE"/><stop offset="33%" stop-color="#FFE282"/>
        <stop offset="66%" stop-color="#8EECC8"/><stop offset="100%" stop-color="#A2C4FF"/>
      </linearGradient></defs>
      <g filter="url(#${uid}_glow)">
        <ellipse cx="${CX}" cy="${haloY}" rx="78" ry="18" fill="none" stroke="url(#${uid}_hlr)" stroke-width="6.4"/>
      </g>`;
    case 12: return ring('#F8C852', '#FFF4B8', '#F8CC5A'); // 蜂巢环
    case 13: return ring('#C4A0FF', '#F6EAFF', '#BE98FF', `<g fill="#FFFFFF">${star4(414, haloY, 8)}${star4(564, haloY, 8)}</g>`); // 符文环
    case 14: return ring('#FFD058', '#FFFBE0', '#FFD86A', `<circle cx="${CX}" cy="${haloY - 4}" r="11" fill="#FFF8D2"/>`); // 日环
    case 15:
    default: return ring('#B084FF', '#F0E4FF', '#9E72FF', `<ellipse cx="${CX}" cy="${haloY}" rx="86" ry="21" fill="none" stroke="#7AE8FF" stroke-width="2.4" stroke-dasharray="8 8" opacity="0.8"/>`); // 虚空环
  }
}

/** 统一调度头饰 + 角 + 光环：自动做错层与防穿模！ */
export function renderHeadAccessories(uid, headIdx, hornIdx, haloIdx, outline) {
  const hasFullHat = FULL_HATS.has(headIdx);
  const isCenterHorn = CENTER_HORNS.has(hornIdx);

  // 1) 角冲突消解策略
  let hornMode = 'normal';
  if (hornIdx && hasFullHat) {
    hornMode = isCenterHorn ? 'hat_crest' : 'hat_spread';
  }

  // 2) 光环动态抬高，确保永远悬浮在帽子/角正上方零穿模
  let haloY = 176;
  if (TALL_HATS.has(headIdx)) {
    haloY = 108;
  } else if (hasFullHat || (hornIdx && hornMode === 'normal')) {
    haloY = 144;
  } else if (headIdx) {
    haloY = 156;
  }

  // 3) 分层顺序：
  //    - 戴花环/发带时：先画角（从头顶长出），再画花环盖住角根（如豆布样本）
  //    - 戴整顶帽子时：先画帽子，再把外扩双角/帽檐宝石干净叠在帽檐处（如云球样本）
  const headShadow = hasFullHat
    ? `<ellipse cx="${CX}" cy="306" rx="92" ry="13" fill="#2A1822" opacity="0.14"/>`
    : (headIdx ? `<ellipse cx="${CX}" cy="302" rx="54" ry="8" fill="#2A1822" opacity="0.10"/>` : '');
  const headSvg = drawHeadwear(uid, headIdx, outline);
  const hornSvg = drawHorns(uid, hornIdx, outline, hornMode);
  const haloRaw = drawHalo(uid, haloIdx, haloY, outline);
  const haloSvg = haloRaw ? `<g class="cat-halo">${haloRaw}</g>` : '';

  const combined = hasFullHat
    ? `${headShadow}${headSvg}${hornSvg}${haloSvg}`
    : `${hornSvg}${headShadow}${headSvg}${haloSvg}`;

  return combined;
}
