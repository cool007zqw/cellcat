// 暖暖猫舍 — 拍立得晒猫卡 / 闺蜜双猫合影 / 家族树画报生成器
//
// 自动把 art5 SVG 里的外部 WebP <image> 内联为 Base64 DataURL，
// 确保 Canvas 绘制 100% 还原毛色/耳/尾且永不触发跨域 taint 报错。

import { renderCat } from './art5/cat.js';
import { traitsOf } from './gene.js';
import { personaOf } from './persona.js';
import { isEn, pick } from './i18n.js';

const imgDataCache = new Map();

const FONT_SERIF = '"Songti SC", "STSong", "Noto Serif SC", Georgia, "PingFang SC", serif';
const FONT_SANS = '"PingFang SC", "Hiragino Maru Gothic ProN", "Microsoft YaHei", system-ui, sans-serif';

async function fetchAsDataUrl(url) {
  if (imgDataCache.has(url)) return imgDataCache.get(url);
  const p = fetch(url)
    .then((r) => r.blob())
    .then(
      (blob) =>
        new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result || ''));
          fr.onerror = reject;
          fr.readAsDataURL(blob);
        }),
    )
    .catch(() => '');
  imgDataCache.set(url, p);
  return p;
}

/** 将 renderCat 输出的 SVG 内的 href 图片全部内联为 DataURL，再转为 Image 对象 */
async function renderCatToImage(dna, size = 760, opts = {}) {
  let svg = renderCat(dna, { size, ...opts });
  const urls = new Set();
  svg.replace(/href="([^"]+)"/g, (_m, u) => {
    if (!u.startsWith('#') && !u.startsWith('data:')) urls.add(u);
    return _m;
  });
  const pairs = await Promise.all([...urls].map(async (u) => [u, await fetchAsDataUrl(u)]));
  for (const [u, dataUrl] of pairs) {
    if (dataUrl) svg = svg.split(`href="${u}"`).join(`href="${dataUrl}"`);
  }
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const objUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = objUrl;
    });
    return img;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawWrappedText(ctx, text, x, y, maxW, lineH, maxLines = 3) {
  const chars = [...String(text || '')];
  let line = '';
  let curY = y;
  let count = 0;
  for (let i = 0; i < chars.length; i++) {
    const test = line + chars[i];
    if (ctx.measureText(test).width > maxW && line) {
      count += 1;
      if (count >= maxLines) {
        ctx.fillText(line.slice(0, -1) + '…', x, curY);
        return curY + lineH;
      }
      ctx.fillText(line, x, curY);
      line = chars[i];
      curY += lineH;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineH;
  }
  return curY;
}

function formatTodayDot(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

const FRAME_PALETTES = {
  polaroid: {
    bgTop: '#f6efe5', bgBot: '#eadfce',
    card: '#fffdf9', border: '#e3d5c3',
    accent: '#c97b63', soft: '#f9ece7',
    ink: '#3d2f28', sub: '#826e62',
    badge: 'POLAROID · 暖暖猫舍',
    badgeEn: 'POLAROID · Warm Cattery',
  },
  cream: {
    bgTop: '#faf3e6', bgBot: '#f0e1c9',
    card: '#fffdf7', border: '#dec8a6',
    accent: '#b88642', soft: '#f9f0de',
    ink: '#3f3023', sub: '#846f57',
    badge: 'JOURNAL · 暖暖手账',
    badgeEn: 'JOURNAL · Warm Scrapbook',
  },
  ribbon: {
    bgTop: '#f9edf1', bgBot: '#f1dce4',
    card: '#fffdfe', border: '#e6c4d1',
    accent: '#b96d84', soft: '#f8e9ef',
    ink: '#452b36', sub: '#8a6475',
    badge: 'RIBBON · 蔷薇丝带纪念',
    badgeEn: 'RIBBON · Rose Keepsake',
  },
  starlight: {
    bgTop: '#2c2940', bgBot: '#3d375a',
    card: '#fffdf9', border: '#cfb278',
    accent: '#8577b8', soft: '#efecf8',
    ink: '#342c42', sub: '#766b89',
    badge: 'STARLIGHT · 星月鎏金纪念',
    badgeEn: 'STARLIGHT · Gilded Edition',
  },
};

export async function renderPostcardDataUrl({
  dna,
  name,
  grade,
  genLabel,
  houseName = pick('暖暖猫舍', 'Warm Cattery'),
  inviteCode = '',
  frame = 'polaroid',
  parents = [],
  miracleText = '',
}) {
  const W = 1080;
  const H = 1440;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  const pal = FRAME_PALETTES[frame] || FRAME_PALETTES.polaroid;

  const gBg = ctx.createLinearGradient(0, 0, 0, H);
  gBg.addColorStop(0, pal.bgTop);
  gBg.addColorStop(1, pal.bgBot);
  ctx.fillStyle = gBg;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  for (let i = 0; i < 20; i++) {
    ctx.fillStyle = frame === 'starlight' ? 'rgba(255,236,184,0.2)' : 'rgba(255,255,255,0.42)';
    const rx = ((i * 197) % (W - 80)) + 40;
    const ry = ((i * 263) % (H - 80)) + 40;
    const rad = 4 + (i % 4) * 3.5;
    ctx.beginPath();
    ctx.arc(rx, ry, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.shadowColor = 'rgba(61, 44, 34, 0.14)';
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 18;
  roundRect(ctx, 68, 72, W - 136, H - 144, 44);
  ctx.fillStyle = pal.card;
  ctx.fill();
  ctx.restore();

  roundRect(ctx, 68, 72, W - 136, H - 144, 44);
  ctx.lineWidth = 3;
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  // 顶部和纸胶带
  ctx.save();
  ctx.translate(W / 2, 72);
  ctx.rotate(-0.025);
  roundRect(ctx, -108, -22, 216, 42, 10);
  ctx.fillStyle = pal.accent;
  ctx.globalAlpha = 0.2;
  ctx.fill();
  ctx.restore();

  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillStyle = pal.sub;
  ctx.fillText(isEn() ? pal.badgeEn : pal.badge, 120, 146);

  ctx.textAlign = 'right';
  ctx.fillText(formatTodayDot(), W - 120, 146);
  ctx.textAlign = 'left';

  const imgX = 120;
  const imgY = 178;
  const imgW = W - 240;
  const imgH = 740;
  ctx.save();
  roundRect(ctx, imgX, imgY, imgW, imgH, 32);
  ctx.clip();
  const catImg = await renderCatToImage(dna, 820);
  const s = Math.max(imgW / catImg.width, imgH / catImg.height);
  const dw = catImg.width * s;
  const dh = catImg.height * s;
  ctx.drawImage(catImg, imgX + (imgW - dw) / 2, imgY + (imgH - dh) / 2, dw, dh);
  ctx.restore();

  roundRect(ctx, imgX, imgY, imgW, imgH, 32);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  if (grade && grade.stars >= 3) {
    const gradeText = `${'★'.repeat(grade.stars)} ${isEn() ? grade.en : grade.zh}`;
    ctx.font = `700 24px ${FONT_SANS}`;
    const gw = ctx.measureText(gradeText).width + 40;
    roundRect(ctx, imgX + 24, imgY + 24, gw, 48, 24);
    ctx.fillStyle = 'rgba(255,253,249,0.92)';
    ctx.fill();
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = pal.accent;
    ctx.fillText(gradeText, imgX + 44, imgY + 56);
  }

  if (miracleText) {
    ctx.font = `700 22px ${FONT_SANS}`;
    const mw = ctx.measureText(miracleText).width + 36;
    roundRect(ctx, imgX + imgW - mw - 24, imgY + 24, mw, 46, 23);
    ctx.fillStyle = '#fff6de';
    ctx.fill();
    ctx.strokeStyle = '#c89a45';
    ctx.stroke();
    ctx.fillStyle = '#855a16';
    ctx.fillText(miracleText, imgX + imgW - mw - 6, imgY + 54);
  }

  const p = personaOf(dna);
  const t = traitsOf(dna);
  ctx.fillStyle = pal.ink;
  ctx.font = `700 56px ${FONT_SERIF}`;
  ctx.fillText(name, 124, 1000);

  const subLine = isEn()
    ? `${genLabel} · ${p.temper.name} (${p.temper.tag}) · "${p.voice}"`
    : `${genLabel} · ${p.temper.name}（${p.temper.tag}）· 叫声「${p.voice}」`;
  ctx.fillStyle = pal.sub;
  ctx.font = `600 25px ${FONT_SANS}`;
  ctx.fillText(subLine, 124, 1050);

  const topTraits = [...t.list]
    .filter((x) => x.dom !== '无' && x.key !== 'temper' && x.key !== 'voice')
    .sort((a, b) => a.weight - b.weight)
    .slice(0, 3);
  let chipX = 124;
  const chipY = 1084;
  ctx.font = `600 23px ${FONT_SANS}`;
  for (const x of topTraits) {
    const label = `${x.label} · ${x.domLabel}`;
    const cw = ctx.measureText(label).width + 36;
    if (chipX + cw > W - 120) break;
    roundRect(ctx, chipX, chipY, cw, 46, 23);
    ctx.fillStyle = pal.soft;
    ctx.fill();
    ctx.fillStyle = pal.accent;
    ctx.fillText(label, chipX + 18, chipY + 31);
    chipX += cw + 14;
  }

  ctx.fillStyle = pal.ink;
  ctx.font = `500 26px ${FONT_SERIF}`;
  ctx.fillText(`“${p.temper.lines[0]}”`, 124, 1188);

  if (parents && parents.length) {
    let px = W - 124 - parents.length * 74;
    ctx.fillStyle = pal.sub;
    ctx.font = `600 21px ${FONT_SANS}`;
    ctx.fillText(pick('爸妈', 'Parents'), px - (isEn() ? 84 : 56), 1184);
    for (const par of parents.slice(0, 2)) {
      try {
        const pim = await renderCatToImage(par.dna, 120);
        ctx.save();
        ctx.beginPath();
        ctx.arc(px + 30, 1175, 30, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(pim, px, 1145, 60, 60);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(px + 30, 1175, 30, 0, Math.PI * 2);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = pal.border;
        ctx.stroke();
      } catch { /* 忽略 */ }
      px += 74;
    }
  }

  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(120, 1244);
  ctx.lineTo(W - 120, 1244);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = pal.ink;
  ctx.font = `700 28px ${FONT_SERIF}`;
  ctx.fillText(isEn() ? `Keepsake card from "${houseName}"` : `来自「${houseName}」的暖暖纪念卡`, 124, 1300);

  ctx.fillStyle = pal.sub;
  ctx.font = `500 22px ${FONT_SANS}`;
  ctx.fillText(
    inviteCode
      ? pick(`小屋门牌 ${inviteCode} · 暖暖猫舍 CellCat`, `House #${inviteCode} · Warm Cattery CellCat`)
      : pick('暖暖猫舍 · CellCat 手账收藏', 'Warm Cattery · CellCat Keepsake'),
    124,
    1336,
  );

  return cv.toDataURL('image/png');
}

/* ------------------------------- 闺蜜双猫合影拍立得 ------------------------------- */

export const DUO_SCENES = [
  {
    id: 'picnic',
    name: '午后草坪野餐', nameEn: 'Afternoon Lawn Picnic',
    bgTop: '#f5efe2', bgBot: '#e3ecd9',
    skyTop: '#fcf4e3', skyBot: '#e7f1dc', ground: '#d2e2bf',
    accent: '#7a9a6e', card: '#fffdf9', border: '#d8cfb8', ink: '#3d332a', sub: '#7a6f62',
    tag: 'PICNIC · 闺蜜午后野餐', tagEn: 'PICNIC · Besties Lawn Picnic',
  },
  {
    id: 'sakura',
    name: '落樱下午茶', nameEn: 'Sakura Afternoon Tea',
    bgTop: '#f9edf1', bgBot: '#f0dae3',
    skyTop: '#fff3f7', skyBot: '#f8dce7', ground: '#edd0dc',
    accent: '#bd6f87', card: '#fffdfe', border: '#e5c5d1', ink: '#442b35', sub: '#876473',
    tag: 'TEA TIME · 落樱茶话会', tagEn: 'TEA TIME · Sakura Tea Party',
  },
  {
    id: 'starlight',
    name: '星夜露台晚风', nameEn: 'Starry Terrace Breeze',
    bgTop: '#2b2840', bgBot: '#3e375c',
    skyTop: '#2e2b4b', skyBot: '#4c4373', ground: '#62567c',
    accent: '#c9a66b', card: '#fffdf8', border: '#d3bb8d', ink: '#352c44', sub: '#766b89',
    tag: 'NIGHT BREEZE · 星夜露台合影', tagEn: 'NIGHT BREEZE · Starry Terrace',
  },
];

export async function renderDuoPostcardDataUrl({
  catA,
  catB,
  houseA = pick('我的小屋', 'My Cattery'),
  houseB = pick('闺蜜小屋', 'Friend’s Cattery'),
  scene = 'picnic',
  caption = '',
}) {
  const W = 1080;
  const H = 1440;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  const sc = DUO_SCENES.find((s) => s.id === scene) || DUO_SCENES[0];

  const gBg = ctx.createLinearGradient(0, 0, 0, H);
  gBg.addColorStop(0, sc.bgTop);
  gBg.addColorStop(1, sc.bgBot);
  ctx.fillStyle = gBg;
  ctx.fillRect(0, 0, W, H);

  // 主拍立得相纸
  ctx.save();
  ctx.shadowColor = 'rgba(54, 38, 28, 0.16)';
  ctx.shadowBlur = 46;
  ctx.shadowOffsetY = 20;
  roundRect(ctx, 64, 70, W - 128, H - 140, 44);
  ctx.fillStyle = sc.card;
  ctx.fill();
  ctx.restore();

  roundRect(ctx, 64, 70, W - 128, H - 140, 44);
  ctx.lineWidth = 3;
  ctx.strokeStyle = sc.border;
  ctx.stroke();

  // 顶部栏
  ctx.fillStyle = sc.sub;
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillText(isEn() ? sc.tagEn : sc.tag, 114, 140);
  ctx.textAlign = 'right';
  ctx.fillText(formatTodayDot(), W - 114, 140);
  ctx.textAlign = 'left';

  // 合影舞台
  const sx = 114;
  const sy = 172;
  const sw = W - 228;
  const sh = 770;
  ctx.save();
  roundRect(ctx, sx, sy, sw, sh, 32);
  ctx.clip();

  const skyG = ctx.createLinearGradient(0, sy, 0, sy + sh);
  skyG.addColorStop(0, sc.skyTop);
  skyG.addColorStop(0.66, sc.skyBot);
  skyG.addColorStop(0.665, sc.ground);
  skyG.addColorStop(1, sc.ground);
  ctx.fillStyle = skyG;
  ctx.fillRect(sx, sy, sw, sh);

  // 柔和氛围装饰
  if (scene === 'starlight') {
    ctx.fillStyle = 'rgba(255, 240, 194, 0.85)';
    ctx.beginPath();
    ctx.arc(sx + sw - 120, sy + 110, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = sc.skyTop;
    ctx.beginPath();
    ctx.arc(sx + sw - 102, sy + 98, 38, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = 'rgba(255, 244, 210, 0.65)';
      ctx.beginPath();
      ctx.arc(sx + 50 + ((i * 137) % (sw - 100)), sy + 45 + ((i * 89) % 340), 2.5 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (scene === 'sakura') {
    for (let i = 0; i < 18; i++) {
      ctx.save();
      ctx.translate(sx + 40 + ((i * 151) % (sw - 80)), sy + 40 + ((i * 97) % 360));
      ctx.rotate(i * 0.6);
      ctx.fillStyle = 'rgba(235, 165, 190, 0.45)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else {
    // 暖阳斜射光束
    const sunG = ctx.createRadialGradient(sx + 140, sy + 90, 10, sx + 140, sy + 90, 320);
    sunG.addColorStop(0, 'rgba(255, 250, 232, 0.72)');
    sunG.addColorStop(1, 'rgba(255, 250, 232, 0)');
    ctx.fillStyle = sunG;
    ctx.fillRect(sx, sy, sw, sh);
    // 野餐垫纹理
    roundRect(ctx, sx + 74, sy + 520, sw - 148, 210, 34);
    ctx.fillStyle = 'rgba(255, 250, 240, 0.56)';
    ctx.fill();
  }

  // 两只无背景小猫并排坐在一起
  const [imgA, imgB] = await Promise.all([
    renderCatToImage(catA.dna, 560, { bg: false, shadow: true, clean: true }),
    renderCatToImage(catB.dna, 560, { bg: false, shadow: true, clean: true }),
  ]);
  ctx.drawImage(imgA, sx + 12, sy + 245, 450, 450);
  ctx.drawImage(imgB, sx + sw - 462, sy + 245, 450, 450);

  // 中间小爱心漂浮
  ctx.fillStyle = sc.accent;
  ctx.font = `700 44px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText('♡', sx + sw / 2, sy + 320);
  ctx.textAlign = 'left';

  ctx.restore();

  roundRect(ctx, sx, sy, sw, sh, 32);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = sc.border;
  ctx.stroke();

  // 下方手写感标题与小屋署名
  ctx.textAlign = 'center';
  ctx.fillStyle = sc.ink;
  ctx.font = `700 50px ${FONT_SERIF}`;
  ctx.fillText(`${catA.name}  ♡  ${catB.name}`, W / 2, 1030);

  ctx.fillStyle = sc.sub;
  ctx.font = `600 25px ${FONT_SANS}`;
  ctx.fillText(`「${houseA}」×「${houseB}」`, W / 2, 1084);

  const line = caption || pick('最好的午后，是和好朋友的小猫一起晒太阳。', 'The best afternoons are sunbathing with a friend’s kitty.');
  ctx.fillStyle = sc.ink;
  ctx.font = `500 26px ${FONT_SERIF}`;
  ctx.fillText(`“${line}”`, W / 2, 1166);

  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = sc.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(120, 1236);
  ctx.lineTo(W - 120, 1236);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = sc.sub;
  ctx.font = `600 22px ${FONT_SANS}`;
  ctx.fillText(pick('暖暖猫舍 · 闺蜜双猫纪念拍立得', 'Warm Cattery · Duo Polaroid Keepsake'), W / 2, 1304);
  ctx.textAlign = 'left';

  return cv.toDataURL('image/png');
}

/* ------------------------------- 家族树手账画报 ------------------------------- */

export async function renderFamilyTreePostcardDataUrl({
  cat,
  parents = [],
  children = [],
  houseName = pick('暖暖猫舍', 'Warm Cattery'),
}) {
  const W = 1080;
  const H = 1440;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#f7f1e6');
  bg.addColorStop(1, '#ede2d0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.shadowColor = 'rgba(61, 44, 34, 0.12)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  roundRect(ctx, 64, 68, W - 128, H - 136, 44);
  ctx.fillStyle = '#fffdf8';
  ctx.fill();
  ctx.restore();

  roundRect(ctx, 64, 68, W - 128, H - 136, 44);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#e0d2be';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#8b735f';
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillText(pick('FAMILY TREE · 猫舍血脉手账', 'FAMILY TREE · Cattery Lineage'), W / 2, 138);

  ctx.fillStyle = '#3d2f28';
  ctx.font = `700 46px ${FONT_SERIF}`;
  ctx.fillText(isEn() ? `${cat.name}’s Family Album` : `「${cat.name}」的家族记忆`, W / 2, 198);

  // 绘制圆形头像助手
  const drawNode = async (dna, cx, cy, r, title, sub, ringColor = '#d8c5ae') => {
    const im = await renderCatToImage(dna, Math.round(r * 2.4));
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(im, cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = ringColor;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#3d2f28';
    ctx.font = `700 ${r > 110 ? 34 : 24}px ${FONT_SERIF}`;
    ctx.fillText(title, cx, cy + r + (r > 110 ? 44 : 34));
    if (sub) {
      ctx.fillStyle = '#8a7667';
      ctx.font = `600 20px ${FONT_SANS}`;
      ctx.fillText(sub, cx, cy + r + (r > 110 ? 76 : 62));
    }
  };

  // 1) 上层：爸爸 & 妈妈
  const parentY = 356;
  const centerY = 720;
  ctx.strokeStyle = '#d6c4ae';
  ctx.lineWidth = 3;
  ctx.setLineDash([7, 7]);

  if (parents.length >= 2) {
    const p1x = 340;
    const p2x = 740;
    ctx.beginPath();
    ctx.moveTo(p1x, parentY + 102);
    ctx.quadraticCurveTo(p1x, 535, W / 2, 558);
    ctx.moveTo(p2x, parentY + 102);
    ctx.quadraticCurveTo(p2x, 535, W / 2, 558);
    ctx.stroke();
    ctx.setLineDash([]);
    await drawNode(parents[0].dna, p1x, parentY, 92, parents[0].name, pick('爸爸', 'Sire'), '#d9b59d');
    await drawNode(parents[1].dna, p2x, parentY, 92, parents[1].name, pick('妈妈', 'Dam'), '#dfb3c2');
  } else {
    ctx.setLineDash([]);
    roundRect(ctx, W / 2 - 190, parentY - 38, 380, 76, 38);
    ctx.fillStyle = '#f8f0e4';
    ctx.fill();
    ctx.strokeStyle = '#e0cfb7';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#8a725c';
    ctx.font = `600 24px ${FONT_SERIF}`;
    ctx.fillText(pick('✦ 初代缘起 · 创世花色 ✦', '✦ Genesis Origin · Gen 0 ✦'), W / 2, parentY + 8);
  }

  // 2) 中层：主角小猫
  const p = personaOf(cat.dna);
  await drawNode(cat.dna, W / 2, centerY, 146, cat.name, isEn() ? `${cat.genLabel} · ${p.temper.name} (${p.temper.tag})` : `${cat.genLabel} · ${p.temper.name}（${p.temper.tag}）`, '#c97b63');

  // 3) 下层：宝宝们
  const shownChildren = children.slice(0, 4);
  const childY = 1126;
  if (shownChildren.length) {
    const spacing = shownChildren.length === 1 ? 0 : Math.min(210, 680 / (shownChildren.length - 1));
    const startX = W / 2 - (spacing * (shownChildren.length - 1)) / 2;
    ctx.strokeStyle = '#d6c4ae';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 7]);
    shownChildren.forEach((_ch, idx) => {
      const cx = startX + idx * spacing;
      ctx.beginPath();
      ctx.moveTo(W / 2, centerY + 236);
      ctx.quadraticCurveTo(W / 2, 1005, cx, childY - 76);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    for (let i = 0; i < shownChildren.length; i++) {
      const ch = shownChildren[i];
      await drawNode(ch.dna, startX + i * spacing, childY, 68, ch.name, isEn() ? `Gen ${ch.generation}` : `第 ${ch.generation} 代`, '#c8d6c2');
    }
    if (children.length > 4) {
      ctx.fillStyle = '#8a7667';
      ctx.font = `600 21px ${FONT_SANS}`;
      ctx.fillText(isEn() ? `+${children.length - 4} more kittens growing in the cattery` : `还有另外 ${children.length - 4} 只宝宝在猫舍长大中`, W / 2, 1280);
    }
  } else {
    ctx.fillStyle = '#9c8a7b';
    ctx.font = `500 24px ${FONT_SERIF}`;
    ctx.fillText(pick('未来小宝宝的家族故事，正等待书写', 'Future kittens’ family stories await'), W / 2, 1110);
  }

  ctx.fillStyle = '#8b735f';
  ctx.font = `600 22px ${FONT_SANS}`;
  ctx.fillText(`「${houseName}」· ${formatTodayDot()}`, W / 2, 1336);
  ctx.textAlign = 'left';

  return cv.toDataURL('image/png');
}

export function triggerPngDownload(dataUrl, filename = 'warm-cat-card.png') {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
