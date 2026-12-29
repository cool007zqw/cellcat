// 暖暖图鉴手账 UI 层:从 game.js 拆出,宿主能力通过依赖注入。
// 只负责图鉴弹窗;羁绊计算在 persona.js,窗台跳转由 getOpenWindowThemeSheet 惰性注入(避免初始化顺序耦合)。
//
// 用法(在 game.js 里):
//   const { openAlbumSheet } = createAlbumUI({ ...deps, getState: () => S, openWindowThemeSheet: () => openWindowThemeSheet() });

import { isEn, pick } from './i18n.js';
import { alleleLabel } from './loci.js';

export function createAlbumUI(deps) {
  const {
    $, openSheet, sheetHead, playPageTurn, playTap,
    ALBUM_AXES, LOCI, evaluateBonds, ensureSocialLocal,
    getState, openWindowThemeSheet,
  } = deps;

  function openAlbumSheet() {
    const S = getState();
    const soc = ensureSocialLocal();
    const bonds = evaluateBonds(soc.album, S.cats);

    const renderAlbumBody = () => {
      const curAxis = ALBUM_AXES.find((a) => a.key === S.albumAxis) || ALBUM_AXES[0];
      const locus = LOCI[curAxis.locusIdx];
      const unlockedSet = new Set(soc.album?.[curAxis.key] || []);

      openSheet(`
        ${sheetHead(pick('暖暖图鉴与主题羁绊', 'Album & Theme Bonds'))}
        <div class="album-stats">
          <div class="album-stat"><b>${bonds.totalStamps} / ${bonds.maxStamps}</b><small>${pick('已点亮特征邮戳', 'Trait Stamps Collected')}</small></div>
          <div class="album-stat"><b>${bonds.doneCount} / ${bonds.list.length}</b><small>${pick('已达成美学羁绊', 'Theme Bonds Unlocked')}</small></div>
        </div>
        <div class="chip-scroll" id="al-tabs">
          ${ALBUM_AXES.map((ax) => {
            const cnt = (soc.album?.[ax.key] || []).length;
            return `<button class="pill-btn ${S.albumAxis === ax.key ? 'on' : ''}" type="button" data-ax="${ax.key}"><svg class="ic" style="width:12px;height:12px;margin-right:3px"><use href="#${ax.icon}"/></svg>${isEn() ? ax.en : ax.zh} ${cnt}/16</button>`;
          }).join('')}
        </div>
        <div class="stamp-grid">
          ${locus.v.map((_label, idx) => {
            const on = unlockedSet.has(idx);
            const w = locus.w?.[idx] ?? 10;
            const cls = w === 1 ? 'legend' : w <= 4 ? 'rare' : '';
            const disp = alleleLabel(locus, idx);
            return `<div class="stamp ${on ? `on ${cls}` : ''}">
              ${on ? disp : '?'}
              <small>${on ? (w === 1 ? pick('传说', 'Legend') : w <= 4 ? pick('稀有', 'Rare') : pick('已收集', 'Owned')) : pick('未遇见', 'Locked')}</small>
            </div>`;
          }).join('')}
        </div>
        <div class="sec-mini"><h4>${pick('美学主题羁绊（免费解锁窗台皮肤、软装与相框）', 'Theme Bonds (Unlock window skins, decor & frames free)')}</h4></div>
        ${bonds.list.map((b) => `
          <div class="bond-card ${b.done ? 'done' : ''}">
            <div class="bond-main">
              <b>${b.name}</b>
              <small>${b.desc}</small>
              <span class="bond-reward">${pick('奖励：', 'Reward: ')}${b.reward}</span>
            </div>
            <span class="bond-prog">${b.done ? pick('已达成', 'Done') : `${b.cur}/${b.target}`}</span>
          </div>`).join('')}
        <div class="sheet-actions">
          <button class="btn primary wide" id="al-go-theme">${pick('去装扮暖暖窗台', 'Decorate Windowsill')}</button>
        </div>`);

      const body = $('#sheet-body');
      body.querySelectorAll('[data-ax]').forEach((b) => {
        b.onclick = () => { playPageTurn(); S.albumAxis = b.dataset.ax; renderAlbumBody(); };
      });
      body.querySelector('#al-go-theme').onclick = () => { playTap(); openWindowThemeSheet(); };
    };
    renderAlbumBody();
  }

  return { openAlbumSheet };
}
