// 猫舍装扮 UI 层:从 game.js 拆出,宿主能力通过依赖注入。
// 只负责弹窗与本地展示;主题/软装状态由 syncSocialPatch 写回服务端 social-state。
//
// 用法(在 game.js 里):
//   const { openWindowThemeSheet } = createDecorUI({ ...deps, getState: () => S });

import { isEn, pick } from './i18n.js';

export function createDecorUI(deps) {
  const {
    $, openSheet, sheetHead, render, toast, playTap, playChime,
    WINDOW_THEMES, renderDecorSvg, evaluateBonds, evaluateUnlockedDecor,
    ensureSocialLocal, syncSocialPatch, openAlbumSheet,
    getState,
  } = deps;

  function openWindowThemeSheet() {
    const S = getState();
    const soc = ensureSocialLocal();
    const bonds = evaluateBonds(soc.album, S.cats);
    const { list: decorList } = evaluateUnlockedDecor(soc, S.cats, bonds);
    const wd0 = soc.windowDecor || {};

    const renderSlot = (slotKey, title) => {
      const items = decorList.filter((d) => d.slot === slotKey);
      return `
        <div class="sec-mini"><h4>${title}</h4><button type="button" data-clear-slot="${slotKey}">${pick('留白不放', 'Clear')}</button></div>
        <div class="decor-grid">
          ${items.map((it) => {
            const on = wd0[slotKey] === it.id;
            return `<button type="button" class="decor-opt ${on ? 'on' : ''} ${it.unlocked ? '' : 'locked'}" data-dec="${it.id}" data-slot="${slotKey}">
              <span class="d-ico">${renderDecorSvg(it.id)}</span>
              <b>${it.name}</b>
              <small>${it.unlocked ? (on ? pick('摆放中', 'Placed') : pick('点击摆放', 'Tap to place')) : it.hint}</small>
            </button>`;
          }).join('')}
        </div>`;
    };

    openSheet(`
      ${sheetHead(pick('装扮暖暖窗台', 'Decorate Windowsill'))}
      <p class="tiny" style="margin:-4px 0 10px">${pick('自由搭配窗台光影主题与 3 处软装小物，打造专属于你的治愈一角。', 'Mix and match window lighting themes and 3 cozy decor items to style your corner.')}</p>
      <div class="sec-mini"><h4>${pick('窗台光影主题', 'Window Lighting Themes')}</h4></div>
      <div id="wt-list" style="margin-bottom:14px">
        ${WINDOW_THEMES.map((t) => {
          const unlocked = bonds.unlockedWindowThemes.includes(t.id);
          const on = soc.activeWindowTheme === t.id;
          const tName = isEn() ? t.nameEn : t.name;
          const tDesc = isEn() ? t.descEn : t.desc;
          return `<button class="neighbor-row ${on ? 'on' : ''}" type="button" data-wt="${t.id}" style="${unlocked ? '' : 'opacity:.6'}">
            <span class="neighbor-av"><svg class="ic"><use href="#${unlocked ? (on ? 'i-check' : 'i-window') : 'i-sparkle'}"/></svg></span>
            <span class="neighbor-info">
              <b>${tName}${on ? pick(' · 使用中', ' · Active') : ''}</b>
              <small>${unlocked ? pick('已解锁，点击立即布置到首页窗台', 'Unlocked — tap to apply to your windowsill') : tDesc}</small>
            </span>
          </button>`;
        }).join('')}
      </div>
      ${renderSlot('left', pick('软装 · 左窗角小物', 'Decor · Left Corner'))}
      ${renderSlot('center', pick('软装 · 台面中央摆件', 'Decor · Center Sill'))}
      ${renderSlot('right', pick('软装 · 右窗角 / 挂饰', 'Decor · Right Corner'))}
      <div class="sheet-actions">
        <button class="btn" id="wt-album">${pick('查看图鉴羁绊', 'View Album Bonds')}</button>
        <button class="btn primary" data-close>${pick('布置完成', 'Done')}</button>
      </div>`);

    const body = $('#sheet-body');
    const syncSheetState = () => {
      const curSoc = ensureSocialLocal();
      const curWd = curSoc.windowDecor || {};
      body.querySelectorAll('[data-wt]').forEach((b) => {
        const id = b.dataset.wt;
        const theme = WINDOW_THEMES.find((t) => t.id === id);
        const unlocked = bonds.unlockedWindowThemes.includes(id);
        const on = curSoc.activeWindowTheme === id;
        b.classList.toggle('on', on);
        const useEl = b.querySelector('.neighbor-av use');
        if (useEl) useEl.setAttribute('href', `#${unlocked ? (on ? 'i-check' : 'i-window') : 'i-sparkle'}`);
        const titleEl = b.querySelector('.neighbor-info b');
        if (titleEl && theme) titleEl.textContent = `${isEn() ? theme.nameEn : theme.name}${on ? pick(' · 使用中', ' · Active') : ''}`;
      });
      body.querySelectorAll('[data-dec]').forEach((b) => {
        const id = b.dataset.dec;
        const slot = b.dataset.slot;
        const meta = decorList.find((x) => x.id === id);
        const on = curWd[slot] === id;
        b.classList.toggle('on', on);
        const smallEl = b.querySelector('small');
        if (smallEl && meta?.unlocked) smallEl.textContent = on ? pick('摆放中', 'Placed') : pick('点击摆放', 'Tap to place');
      });
    };

    body.querySelectorAll('[data-wt]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.wt;
        if (!bonds.unlockedWindowThemes.includes(id)) {
          return toast(pick('先在「暖暖图鉴」完成对应主题羁绊就能免费解锁啦', 'Unlock this by completing its theme bond in the Album!'));
        }
        playChime();
        syncSocialPatch({ activeWindowTheme: id });
        syncSheetState();
        render();
        toast(pick('窗台主题已更换', 'Window theme updated'));
      };
    });
    body.querySelectorAll('[data-dec]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.dec;
        const slot = b.dataset.slot;
        const meta = decorList.find((x) => x.id === id);
        if (!meta?.unlocked) {
          return toast(pick(`解锁条件：${meta?.desc || '继续陪伴小猫即可免费解锁'}`, `Unlock: ${meta?.desc || 'Keep caring for your kitties'}`));
        }
        playTap();
        const curWd = ensureSocialLocal().windowDecor || {};
        const nextVal = curWd[slot] === id ? '' : id;
        syncSocialPatch({ windowDecor: { ...curWd, [slot]: nextVal } });
        syncSheetState();
        render();
        toast(nextVal ? pick(`已在窗台放上「${meta.name}」`, `Placed "${meta.name}" on windowsill`) : pick('已收起该处小物，留出呼吸空白', 'Cleared this spot'));
      };
    });
    body.querySelectorAll('[data-clear-slot]').forEach((b) => {
      b.onclick = () => {
        playTap();
        const curWd = ensureSocialLocal().windowDecor || {};
        syncSocialPatch({ windowDecor: { ...curWd, [b.dataset.clearSlot]: '' } });
        syncSheetState();
        render();
      };
    });
    body.querySelector('#wt-album').onclick = () => { playTap(); openAlbumSheet(); };
  }

  return { openWindowThemeSheet };
}
