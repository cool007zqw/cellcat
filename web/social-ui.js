// 邻里串门 / 礼盒 UI 层:从 game.js 拆出,宿主能力通过依赖注入。
// 只负责弹窗与交互;链上送礼仍在 game.js 的 doGiftCat,社交状态在服务端 /api/social/*。
//
// 用法(在 game.js 里):
//   const { openNeighborsSheet, openVisitHouseSheet, openGiftSheet, openReceiveGiftSheet, openGiftHistorySheet } =
//     createSocialUI({ ...deps, getState: () => S });

import { isEn, pick } from './i18n.js';

export function createSocialUI(deps) {
  const {
    $, escHtml, openSheet, sheetHead, closeSheet, playTap, playSuccess, playGiftOpen,
    vibrate, confetti, toast, apiJson, catCard, catLine, catArt, openCat,
    fromHex, traitsFor, gradeOf, fmtTimeHM, syncChrome, refresh, render,
    doGiftCat, getState,
  } = deps;

  async function openNeighborsSheet() {
    openSheet(`
      ${sheetHead(pick('逛逛邻居小屋', 'Visit Neighbors'))}
      <p class="tiny" style="margin:-4px 0 10px">${pick('去闺蜜和邻居的猫舍串门撸猫、留下小爪印，还可以一起拍闺蜜合影哦！', 'Visit friends’ catteries, pet their kitties, leave pawprints, and take duo photos!')}</p>
      <div class="neighbor-search">
        <span class="nb-search-ic" aria-hidden="true">🔍</span>
        <input class="text-input" id="nb-search" type="search" placeholder="${pick('搜小屋名字或门牌号（如 #A1B2C3）', 'Search house name or ID (e.g. #A1B2C3)')}" autocomplete="off" />
      </div>
      <div id="nb-list"><div class="sk" style="height:62px"></div><div class="sk" style="height:62px;margin-top:8px"></div></div>
      <div class="sheet-actions"><button class="btn wide" data-close>${pick('先回自己家', 'Back Home')}</button></div>`);
    const body = $('#sheet-body');
    const host = body.querySelector('#nb-list');
    const search = body.querySelector('#nb-search');
    try {
      const res = await apiJson('/api/social/neighbors');
      const items = res.neighbors || [];
      if (!items.length) {
        body.querySelector('.neighbor-search').remove();
        host.innerHTML = `<p class="tiny" style="text-align:center;padding:16px 0">${pick('暂时还没有其他开放串门的邻居小屋，快发邀请码叫闺蜜一起入驻吧！', 'No neighbor catteries open for visits yet—invite your friends!')}</p>`;
        return;
      }
      const draw = () => {
        const q = String(search.value || '').trim().toLowerCase().replace(/^#/, '');
        const shown = items.filter((n) =>
          !q ||
          String(n.houseName || '').toLowerCase().includes(q) ||
          String(n.houseCode || n.code || '').toLowerCase().replace(/^#/, '').includes(q));
        host.innerHTML = shown.length
          ? shown.map((n) => {
              const cnt = n.catCount;
              const catLabel = cnt == null ? pick('小猫数统计中…', 'Counting kitties…') : pick(`${cnt} 只小猫`, `${cnt} kitties`);
              return `
                <button class="neighbor-row" type="button" data-visit-nb="${escHtml(n.lockArgs)}">
                  <span class="neighbor-av">🏡</span>
                  <span class="neighbor-info">
                    <b>${escHtml(n.houseName)}</b>
                    <small>${pick('门牌', 'House')} ${escHtml(n.houseCode || n.code || '')} · ${catLabel} · 🐾 ${n.pawCount || 0}</small>
                  </span>
                  <svg class="ic" style="color:var(--ink-3)"><use href="#i-chevron"/></svg>
                </button>`;
            }).join('')
          : `<p class="tiny" style="text-align:center;padding:16px 0">${pick('没找到这间小屋，换个名字或门牌号试试吧', 'No matching house found')}</p>`;
        host.querySelectorAll('[data-visit-nb]').forEach((b) => {
          b.onclick = () => { playTap(); openVisitHouseSheet(b.dataset.visitNb); };
        });
      };
      search.oninput = draw;
      draw();
    } catch (e) {
      host.innerHTML = `<p class="tiny" style="text-align:center">${escHtml(e.message || pick('加载邻居列表失败', 'Failed to load neighbors'))}</p>`;
    }
  }

  async function openVisitHouseSheet(targetLockArgs) {
    openSheet(`
      ${sheetHead(pick('正在敲邻居的门…', 'Knocking on neighbor’s door…'))}
      <div class="sk" style="height:120px;border-radius:18px"></div>
      <div class="sk-grid" style="margin-top:12px"><div class="sk sk-card"></div><div class="sk sk-card"></div></div>`);
    try {
      const res = await apiJson(`/api/social/house?lockArgs=${encodeURIComponent(targetLockArgs)}`);
      const h = res.house;
      const cats = (res.cats || []).map((c) => ({
        ...c,
        dna: Uint8Array.from(c.dna || []),
        parentA: Uint8Array.from(c.parentA || []),
        parentB: Uint8Array.from(c.parentB || []),
        capacity: BigInt(c.capacity || 0),
        cooldownEnd: BigInt(c.cooldownEnd || 0),
        birthHeight: BigInt(c.birthHeight || 0),
      }));
      openSheet(`
        ${sheetHead(`🏡 ${h.houseName}`)}
        <div class="persona-box" style="display:flex;align-items:center;justify-content:space-between;gap:10px">
          <div>
            <b style="font-size:14px">${pick(`${cats.length} 只小猫在屋里晒太阳`, `${cats.length} kitties sunbathing inside`)}</b>
            <p class="tiny" style="margin:3px 0 0">${pick(`已收获 <strong id="nb-paws">${h.pawCount || 0}</strong> 颗邻里小爪印 🐾`, `Received <strong id="nb-paws">${h.pawCount || 0}</strong> neighbor pawprints 🐾`)}</p>
          </div>
          <button class="btn primary sm" type="button" id="nb-paw-btn">🐾 ${pick('留爪印', 'Leave Paw')}</button>
        </div>
        <div class="field" style="margin:6px 0 12px">
          <div style="display:flex;gap:6px">
            <input class="text-input" id="nb-note-inp" style="height:40px;font-size:13px" maxlength="50" placeholder="${pick('给邻居留一句暖心夸夸…', 'Leave a sweet note for your neighbor…')}" />
            <button class="btn sm" type="button" id="nb-note-send">${pick('留言', 'Post')}</button>
          </div>
        </div>
        ${cats.length
          ? `<div class="sec-mini"><h4>${pick('点任意小猫可试撸或拍闺蜜合影 📸', 'Tap any kitty to pet or take a duo photo 📸')}</h4></div><div class="cat-grid" id="nb-cat-grid"></div>`
          : `<p class="tiny" style="text-align:center;padding:16px 0">${pick('邻居的小猫们刚好都出门散步啦～', 'The kitties are all out for a stroll~')}</p>`}
        ${(h.guestbook || []).length
          ? `<div class="sec-mini" style="margin-top:14px"><h4>${pick('小屋留言板', 'Guestbook')}</h4></div>
             ${h.guestbook.slice(0, 4).map((g) => `<div class="guest-entry"><div class="g-top"><b>${escHtml(g.fromName)}</b><span>${fmtTimeHM(g.at)}</span></div><div>${escHtml(g.note)}</div></div>`).join('')}`
          : ''}
        <div class="sheet-actions"><button class="btn wide" data-close>${pick('回家啦', 'Go Home')}</button></div>`);

      const body = $('#sheet-body');
      const leavePaw = async (note = '') => {
        try {
          const r = await apiJson('/api/social/visit', {
            method: 'POST',
            body: { targetLockArgs: h.lockArgs, note },
          });
          playSuccess();
          confetti(16);
          const pw = body.querySelector('#nb-paws');
          if (pw) pw.textContent = String(r.pawCount);
          toast(note ? pick('暖心留言已贴在邻居门上啦 💌', 'Sweet note pinned to neighbor’s door 💌') : pick('已帮邻居撸猫并留下一颗小爪印 🐾', 'Petted kitties and left a pawprint 🐾'));
        } catch (e) {
          toast(e.message || pick('留爪印失败', 'Failed to leave pawprint'), true);
        }
      };
      body.querySelector('#nb-paw-btn').onclick = () => leavePaw('');
      body.querySelector('#nb-note-send').onclick = () => {
        const inp = body.querySelector('#nb-note-inp');
        const v = inp.value.trim();
        if (!v) return toast(pick('先写一句夸夸再发送哦', 'Write a sweet note first'));
        inp.value = '';
        leavePaw(v);
      };

      const grid = body.querySelector('#nb-cat-grid');
      if (grid) {
        cats.forEach((c) => {
          const card = catCard(c, -1, { showFav: false });
          card.onclick = () => {
            playTap();
            openCat(c, { readonly: true, neighborHouse: h });
          };
          grid.appendChild(card);
        });
      }
    } catch (e) {
      toast(e.message || pick('暂时连不上这间小屋', 'Could not reach this cattery'), true);
      closeSheet();
    }
  }

  function openGiftSheet(cat) {
    let targetHouse = null;
    openSheet(`
      ${sheetHead(pick('🎁 装进蝴蝶结礼盒送给闺蜜', '🎁 Gift Wrap for a Friend'))}
      ${catLine(cat)}
      <p class="tiny" style="margin:8px 0 4px">${pick('输入好友的<strong>公开门牌号</strong>或<strong>小屋名字</strong>，零门槛把这只小猫装进惊喜礼盒送给 TA！', 'Enter your friend’s <strong>House ID</strong> or <strong>House Name</strong> to send this kitty in a surprise gift box!')}</p>
      <div class="field">
        <label for="gf-q">${pick('查找收礼好友的小屋', 'Find Recipient’s Cattery')}</label>
        <div style="display:flex;gap:8px">
          <input class="text-input" id="gf-q" placeholder="${pick('输入门牌号（如 #A1B2C3）或小屋名', 'House ID (e.g. #A1B2C3) or name')}" />
          <button class="btn" type="button" id="gf-find" style="flex:0 0 auto">${pick('查找', 'Find')}</button>
        </div>
      </div>
      <div id="gf-hit" class="invite-pill" hidden></div>
      <div class="field">
        <label for="gf-msg">${pick('手写礼盒祝福小卡片', 'Gift Card Message')}</label>
        <input class="text-input" id="gf-msg" maxlength="60" value="${pick('把这只超级可爱的小猫送给你，愿它每天陪你开心呀 ♡', 'Sending you this adorable kitty—may it brighten every day ♡')}" />
      </div>
      <div class="sheet-actions">
        <button class="btn" data-back>${pick('舍不得，先留着', 'Keep for Now')}</button>
        <button class="btn primary" id="gf-send" disabled>${pick('系上蝴蝶结送出', 'Send Gift Box')}</button>
      </div>`);
    const body = $('#sheet-body');
    const qInp = body.querySelector('#gf-q');
    const hitEl = body.querySelector('#gf-hit');
    const sendBtn = body.querySelector('#gf-send');

    body.querySelector('[data-back]').onclick = () => openCat(cat);
    const doFind = async () => {
      const q = qInp.value.trim();
      if (!q) return toast(pick('先输入好友的门牌号或小屋名字哦', 'Enter a friend’s House ID or name first'), true);
      try {
        const res = await apiJson(`/api/social/lookup?q=${encodeURIComponent(q)}`);
        if (res.house.lockArgs === getState().account?.lockArgs?.toLowerCase()) {
          return toast(pick('不能把礼盒送给自己哦，填闺蜜的小屋吧', 'You can’t gift to yourself—enter a friend’s house!'), true);
        }
        targetHouse = res.house;
        hitEl.hidden = false;
        hitEl.innerHTML = `<svg class="ic"><use href="#i-check"/></svg>${pick('已找到：', 'Found: ')}${escHtml(targetHouse.houseName)} (${escHtml(targetHouse.code)})`;
        sendBtn.disabled = false;
        playTap();
      } catch (e) {
        targetHouse = null;
        hitEl.hidden = true;
        sendBtn.disabled = true;
        toast(e.message || pick('没找到这间小屋', 'House not found'), true);
      }
    };
    body.querySelector('#gf-find').onclick = doFind;
    qInp.onkeydown = (e) => { if (e.key === 'Enter') doFind(); };
    sendBtn.onclick = () => {
      if (!targetHouse) return;
      const msg = body.querySelector('#gf-msg').value.trim();
      doGiftCat(cat, targetHouse, msg);
    };
  }

  function openReceiveGiftSheet(gift) {
    const dna = fromHex(gift.dnaHex);
    const g = gradeOf(traitsFor(dna).rarity);
    openSheet(`
      ${sheetHead(pick('🎁 收到一份暖暖猫礼盒！', '🎁 You Got a Kitty Gift Box!'))}
      <div class="gift-box-stage" id="gf-stage">
        <button class="gift-parcel" type="button" id="gf-open-btn" aria-label="${pick('拆开蝴蝶结礼盒', 'Unwrap gift box')}">
          <svg class="ic"><use href="#i-gift"/></svg>
        </button>
        <b>${pick(`来自「${escHtml(gift.fromName)}」的特别惊喜`, `A special surprise from "${escHtml(gift.fromName)}"`)}</b>
        <p class="tiny">${pick('轻点蝴蝶结礼盒，拆开看看是谁来找你啦！', 'Tap the gift box to see who came to meet you!')}</p>
      </div>
      <div id="gf-unwrapped" hidden>
        <div class="gift-box-stage ${g.cls === 'legend' ? 'is-legend' : ''}">
          <div class="detail-art ${g.cls}" style="width:168px;height:168px">${catArt(dna, 168)}</div>
          <b style="font-size:19px">${escHtml(gift.catName)} · <span class="g-${g.cls}">${isEn() ? g.en : g.zh}</span></b>
          <div class="gift-note">“${escHtml(gift.message)}”<div class="tiny" style="text-align:right;margin-top:4px">—— ${escHtml(gift.fromName)}</div></div>
        </div>
        <div class="sheet-actions">
          <button class="btn primary wide" id="gf-done">${pick('收下小猫去猫舍看看', 'Welcome Kitty to Cattery')}</button>
        </div>
      </div>`);
    const body = $('#sheet-body');
    body.querySelector('#gf-open-btn').onclick = async () => {
      playGiftOpen();
      confetti(g.cls === 'legend' ? 56 : 38, { gold: g.cls === 'legend' });
      vibrate([12, 40, 20]);
      body.querySelector('#gf-stage').hidden = true;
      body.querySelector('#gf-unwrapped').hidden = false;
      const S = getState();
      S.incomingGifts = S.incomingGifts.filter((x) => x.id !== gift.id);
      syncChrome();
      apiJson('/api/social/gift/open', { method: 'POST', body: { id: gift.id } }).catch(() => {});
    };
    body.querySelector('#gf-done').onclick = () => {
      closeSheet();
      refresh().then(render);
    };
  }

  function openGiftHistorySheet() {
    const S = getState();
    const items = S.giftHistory || [];
    openSheet(`
      ${sheetHead(pick('蝴蝶结礼盒记录', 'Gift Box History'))}
      ${items.length
        ? items.map((g) => {
            const mine = g.fromLockArgs === S.account?.lockArgs?.toLowerCase();
            return `<div class="postcard-item">
              <div class="art">${catArt(fromHex(g.dnaHex), 64)}</div>
              <div style="flex:1;min-width:0">
                <b>${escHtml(g.catName)} · ${mine ? pick(`送给「${escHtml(g.toName)}」`, `To "${escHtml(g.toName)}"`) : pick(`来自「${escHtml(g.fromName)}」`, `From "${escHtml(g.fromName)}"`)}</b>
                <small>${fmtTimeHM(g.createdAt)} · ${g.openedAt ? pick('已拆开', 'Opened') : pick('待拆开', 'Unopened')}</small>
                <p>“${escHtml(g.message)}”</p>
              </div>
            </div>`;
          }).join('')
        : `<p class="tiny" style="text-align:center;padding:18px 0">${pick('还没有礼盒记录。在小猫档案里点「礼盒送闺蜜」，可以把可爱小猫包成礼物送给好朋友哦 🎁', 'No gift history yet. Tap "Gift Wrap" on any kitty’s card to send a surprise to a friend 🎁')}</p>`}
      <div class="sheet-actions"><button class="btn primary wide" data-close>${pick('知道啦', 'Got It')}</button></div>`);
  }

  return {
    openNeighborsSheet,
    openVisitHouseSheet,
    openGiftSheet,
    openReceiveGiftSheet,
    openGiftHistorySheet,
  };
}
