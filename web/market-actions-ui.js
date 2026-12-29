// 上架/购买/接回/熔猫确认页 + 链上异步操作（领养、繁育、孵化、买卖、改名、送礼等）。
// 从 game.js 拆出；宿主能力与链上动作全部注入，进度条/揭晓动画仍在宿主侧。

import { expectedWaitText } from './wait.js';
import { isEn, pick } from './i18n.js';
import { LISTING_NOTE_PRESETS_EN } from './persona.js';

export function createMarketActionsUI({
  $, el, getState,
  toDiamonds, fromDiamonds, fmtD, fmtGem, fmtDur, gemIcon,
  CAT_CAPACITY, EGG_CAPACITY, DIAMOND,
  openSheet, closeSheet, sheetHead, catLine, escHtml,
  playTap, playSuccess, playGiftOpen, confetti, toast,
  nameOf, genLong, gradeOf, traitsFor, catArt, neighborName,
  LISTING_NOTE_PRESETS, TRAVEL_LUGGAGE, pickTravelDestination,
  openCat, openEntrySheet, openPostcardSheet, openRenameCatSheet,
  reveal, applyOptimisticTx,
  runPending, recordActivity, clearActivity, refresh, render, go, waitUntil, boardRemove, markListingConsumedInternally,
  syncSocialPatch, ensureSocialLocal, persistSocialLocal, loadStore, saveStore,
  freeAdoptLimitOf, adoptCountOf, adoptFeeOf, adoptTotalOf, breedTotalOf, onChainGenesisFeeOf,
  opKey, sameCat, isEggReady, msLeft, toHex, apiJson,
  mintCat, mintDirect, commitGenesisEgg, breed, breedDirect, hatch, recycleEgg, meltCat, renameCat, feedCat, giftCat,
  buyListing, cancelListing, listCatBroadcast, repriceCatBroadcast, walletInfo,
  getWindowCats, usableCats, openPreviewKittenSheet, openFeastSheet,
  ccc, AFTERNOON_TEA_TREATS, decodeCat, unhex, catPendingState,
}) {
  const S = getState();
  /* ------------------------------ 上架 / 带回家 / 接回 / 送去喵星 ------------------------------ */
  
  function priceSheet(cat) {
    const floorD = Math.ceil(toDiamonds(cat.capacity || CAT_CAPACITY) * 10) / 10;
    const quickPrices = [45, 80, 120, 180];
    let price = Number(localStorage.getItem('cellcat.price') || 0);
    if (!(price >= floorD)) price = quickPrices.find((v) => v >= floorD) ?? floorD;
  
    openSheet(`
      ${sheetHead(pick('托付到猫咪橱窗', 'List Kitty in Market'))}
      ${catLine(cat)}
      <div class="field">
        <label for="list-note">${pick('托付寄语（可选）', 'Seller Note (optional)')}</label>
        <input class="text-input" id="list-note" maxlength="44" placeholder="${pick('写一句给新主人的话', 'Write a short note for the new owner')}" />
        <div class="note-presets">
          ${(isEn() ? LISTING_NOTE_PRESETS_EN : LISTING_NOTE_PRESETS).map((txt) => `<button type="button" class="note-preset" data-np="${escHtml(txt)}">${txt}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label>${pick(`出售价格（最低 ${floorD} 钻）`, `Asking Price (min ${floorD} 💎)`)}</label>
        <div class="stepper">
          <button type="button" data-step="-5" aria-label="${pick('减五', 'Decrease by 5')}">−</button>
          <input class="input" id="price" type="number" inputmode="decimal" min="${floorD}" step="1" value="${price}">
          <button type="button" data-step="5" aria-label="${pick('加五', 'Increase by 5')}">＋</button>
        </div>
        <div class="quick">
          ${quickPrices.map((v) => `<button type="button" data-q="${v}" class="${v === price ? 'on' : ''}">${gemIcon}${v}</button>`).join('')}
        </div>
      </div>
      <div class="paysum">
        <div><span>${pick('售出后你可得', 'You Receive')}</span><b id="recv">${gemIcon} ${price}</b></div>
        <div><span>${pick('含小猫底价', 'Includes Kitty Deposit')}</span><b>${fmtGem(cat.capacity)}</b></div>
        <div><span>${pick('上架手续费', 'Listing Fee')}</span><b>${pick('免费', 'Free')}</b></div>
      </div>
      <p class="tiny">${pick('售出前可随时下架接回猫舍。', 'You can unlist and bring this kitty home anytime before it sells.')}</p>
      <div class="sheet-actions">
        <button class="btn" data-back>${pick('先留着陪我', 'Keep with Me')}</button>
        <button class="btn primary" data-ok>${pick('温柔摆上橱窗', 'List in Market')}</button>
      </div>`);
  
    const body = $('#sheet-body');
    const input = body.querySelector('#price');
    const noteInp = body.querySelector('#list-note');
    const recv = body.querySelector('#recv');
    const sync = () => {
      const v = Number(input.value);
      recv.innerHTML = `${gemIcon} ${Number.isFinite(v) && v > 0 ? v : 0}`;
      body.querySelectorAll('[data-q]').forEach((b) => b.classList.toggle('on', Number(b.dataset.q) === v));
    };
    input.addEventListener('input', sync);
    body.querySelectorAll('[data-np]').forEach((b) => {
      b.onclick = () => { playTap(); noteInp.value = b.dataset.np; };
    });
    body.querySelectorAll('[data-step]').forEach((b) => {
      b.onclick = () => {
        const v = Math.max(floorD, (Number(input.value) || floorD) + Number(b.dataset.step));
        input.value = String(Math.round(v * 10) / 10);
        sync();
      };
    });
    body.querySelectorAll('[data-q]').forEach((b) => {
      b.onclick = () => { input.value = b.dataset.q; sync(); };
    });
    body.querySelector('[data-back]').onclick = () => closeSheet();
    const ok = body.querySelector('[data-ok]');
    ok.onclick = () => {
      const v = Number(input.value);
      if (!(v >= floorD)) return toast(pick(`售价不能低于小猫底价（${floorD} 钻）`, `Price cannot be below kitty deposit (${floorD} 💎)`), true, 3200);
      // P8：下架时 sale-lock 要求卖家拿一笔自己的空闲 CKB 签名，钱包空了就再也接不回小猫；上架前先拦住
      const isLastFreeCat = (S.cats || []).length <= 1;
      const reserve = isLastFreeCat ? 63n * 100_000_000n : 62n * 100_000_000n;
      if (S.info && BigInt(S.info.balance ?? 0n) < reserve) {
        return toast(pick(`上架前请先在钱包留至少 ${fmtD(reserve)} 钻零钱，以后想把小猫接回猫舍时要用它签名`, `Keep at least ${fmtD(reserve)} 💎 spare change in your wallet before listing (needed if you unlist later).`), true, 4200);
      }
      try { localStorage.setItem('cellcat.price', String(v)); } catch { /* 忽略 */ }
      doList(cat, v, noteInp.value.trim());
    };
  }
  
  function buySheet(l) {
    const dna = Uint8Array.from(l.dna || []);
    const price = BigInt(l.price);
    const after = S.info.balance - price;
    openSheet(`
      ${sheetHead(pick('带这只小猫回家', 'Adopt This Kitty'))}
      ${catLine({ dna, nickname: l.nickname, generation: l.generation })}
      <div class="paysum">
        <div><span>${pick('领回价格', 'Price')}</span><b>${fmtGem(price)}</b></div>
        <div><span>${pick('小猫保底价值', 'Keepsake Deposit')}</span><b>${fmtGem(l.capacity ?? 0)}</b></div>
        <div><span>${pick('当前钻石', 'Your Balance')}</span><b>${fmtGem(S.info.balance)}</b></div>
        <div class="total"><span>${pick('成交后剩余', 'Remaining')}</span><b>${fmtGem(after > 0n ? after : 0n)}</b></div>
      </div>
      ${after < 0n ? `<div class="notice bad" style="margin-top:10px"><svg class="ic"><use href="#i-help"/></svg>${pick(`钻石不太够啦，余额低于 ${S.cfg?.beta?.allowanceThresholdDiamonds || 200} 钻时可去「我」页面领一笔低保资金哦`, `Not enough diamonds — claim a beta allowance on the Me tab when below ${S.cfg?.beta?.allowanceThresholdDiamonds || 200} 💎`)}</div>` : ''}
      <p class="tiny">${pick('确认后会为你办理入住手续，完成后小猫就会立刻出现在你的猫舍里。', 'Once confirmed, this kitty will move straight into your cattery.')}</p>
      <div class="sheet-actions">
        <button class="btn" data-back>${pick('再看看', 'Back')}</button>
        <button class="btn primary" data-ok ${after < 0n ? 'disabled' : ''}>${pick('确认带回家', 'Adopt Home')}</button>
      </div>`);
    const body = $('#sheet-body');
    body.querySelector('[data-back]').onclick = () => closeSheet();
    body.querySelector('[data-ok]').onclick = () => doBuy(l);
  }
  
  function cancelSheet(l) {
    const dna = Uint8Array.from(l.dna || []);
    openSheet(`
      ${sheetHead(pick('把小猫接回猫舍', 'Bring Kitty Home'))}
      ${catLine({ dna, nickname: l.nickname, generation: l.generation })}
      <p class="confirm-text">${pick('下架后小猫会马上回到你的猫舍，以后想调整价格再上架也完全可以。', 'Unlisting returns this kitty to your cattery right away. You can always re-list later.')}</p>
      <div class="sheet-actions">
        <button class="btn" data-back>${pick('再等等', 'Wait')}</button>
        <button class="btn primary" data-ok>${pick('确认接回', 'Unlist & Bring Home')}</button>
      </div>`);
    const body = $('#sheet-body');
    body.querySelector('[data-back]').onclick = () => closeSheet();
    body.querySelector('[data-ok]').onclick = () => doCancel(l);
  }

  /** 在售改价面板：涨价在链上一笔完成；降价按合约规则先接回再重新上架 */
  function repriceSheet(l) {
    const dna = Uint8Array.from(l.dna || []);
    const floorD = Math.ceil(toDiamonds(BigInt(l.capacity || CAT_CAPACITY)) * 10) / 10;
    const oldD = Number(toDiamonds(BigInt(l.price || 0)));
    let price = oldD;
    openSheet(`
      ${sheetHead(pick('修改托付价格', 'Update Listing Price'))}
      ${catLine({ dna, nickname: l.nickname, generation: l.generation })}
      <p class="tiny" style="margin:-4px 0 8px">${pick(`当前价格 ${fmtGem(l.price)}，新价格不能低于小猫底价 ${floorD} 钻。`, `Current price ${fmtGem(l.price)}. Min price is ${floorD} 💎.`)}${oldD > floorD ? pick('降价会先接回猫舍，再按新价格重新上架。', ' Lowering price unlists and re-lists automatically.') : ''}</p>
      <div class="field">
        <label>${pick(`新的出售价格（最低 ${floorD} 钻）`, `New Price (min ${floorD} 💎)`)}</label>
        <div class="stepper">
          <button type="button" data-rstep="-5" aria-label="${pick('减五', 'Decrease by 5')}">−</button>
          <input class="input" id="reprice-input" type="number" inputmode="decimal" min="${floorD}" step="1" value="${price}">
          <button type="button" data-rstep="5" aria-label="${pick('加五', 'Increase by 5')}">＋</button>
        </div>
        <div class="quick">
          ${[45, 80, 120, 180].map((v) => `<button type="button" data-rq="${v}" class="${v === price ? 'on' : ''}">${gemIcon}${v}</button>`).join('')}
        </div>
      </div>
      <div class="paysum">
        <div><span>${pick('当前价格', 'Current Price')}</span><b>${fmtGem(l.price)}</b></div>
        <div><span>${pick('改价后可得', 'New Proceeds')}</span><b id="reprice-recv">${gemIcon} ${price}</b></div>
        <div><span>${pick('上架手续费', 'Fee')}</span><b>${pick('免费', 'Free')}</b></div>
      </div>
      <div class="sheet-actions">
        <button class="btn" data-back>${pick('先不改', 'Cancel')}</button>
        <button class="btn primary" data-ok>${pick('确认改价', 'Update Price')}</button>
      </div>`);

    const body = $('#sheet-body');
    const input = body.querySelector('#reprice-input');
    const recv = body.querySelector('#reprice-recv');
    const sync = () => {
      const v = Number(input.value);
      recv.innerHTML = `${gemIcon} ${Number.isFinite(v) && v > 0 ? v : 0}`;
      body.querySelectorAll('[data-rq]').forEach((b) => b.classList.toggle('on', Number(b.dataset.rq) === v));
    };
    input.addEventListener('input', sync);
    body.querySelectorAll('[data-rstep]').forEach((b) => {
      b.onclick = () => {
        const v = Math.max(floorD, (Number(input.value) || floorD) + Number(b.dataset.rstep));
        input.value = String(Math.round(v * 10) / 10);
        sync();
      };
    });
    body.querySelectorAll('[data-rq]').forEach((b) => {
      b.onclick = () => { playTap(); input.value = b.dataset.rq; sync(); };
    });
    body.querySelector('[data-back]').onclick = () => closeSheet();
    body.querySelector('[data-ok]').onclick = () => {
      const v = Number(input.value);
      if (!(v >= floorD)) return toast(pick(`价格不能低于小猫底价（${floorD} 钻）`, `Price cannot be below ${floorD} 💎`), true, 3200);
      if (v === oldD) return toast(pick('价格和现在一样哦', 'Price is unchanged'));
      doReprice(l, v);
    };
  }

  function meltSheet(cat) {
    const g = gradeOf(traitsFor(cat.dna).rarity);
    const travel = pickTravelDestination(cat.dna);
    const lugLabel = (lg) => (isEn() ? lg.labelEn : lg.label);
    const lugDesc = (lg) => (isEn() ? lg.descEn : lg.desc);
    let pickedLuggage = lugLabel(TRAVEL_LUGGAGE[0]);
  
    openSheet(`
      ${sheetHead(pick('为它整理毕业环游小书包', 'Pack Travel Backpack'))}
      <div class="confirm-cat">
        <div class="art">${catArt(cat.dna, 96)}</div>
        <div><b>${escHtml(nameOf(cat))}</b><small class="g-${g.cls}">${isEn() ? g.en : g.zh} · ${pick('第一站：', 'First Stop: ')}${travel.dest}</small></div>
      </div>
      <div class="sec-mini" style="margin-top:10px"><h4>${pick('选 1 件随身小物放进它的行囊', 'Pick 1 keepsake item to pack')}</h4></div>
      <div class="luggage-grid" id="lug-grid">
        ${TRAVEL_LUGGAGE.map((lg) => {
          const lbl = lugLabel(lg);
          return `
          <button type="button" class="luggage-opt ${lbl === pickedLuggage ? 'on' : ''}" data-lg="${escHtml(lbl)}">
            <b>${lbl}</b>
            <small>${lugDesc(lg)}</small>
          </button>`;
        }).join('')}
      </div>
      <p class="confirm-text">
        ${isEn()
          ? `"${escHtml(nameOf(cat))}" will travel freely to <strong>${travel.dest}</strong> with your packed bag, leaving its <strong>${fmtD(cat.capacity)} 💎</strong> keepsake fund safely in your cattery.`
          : `「${escHtml(nameOf(cat))}」将背着你准备的小书包前往 <strong>${travel.dest}</strong> 自由旅行，它随身存下的 <strong>${fmtD(cat.capacity)} 钻石</strong> 旅行基金也会完整留回小屋作念想。`}
      </p>
      <div class="sheet-actions">
        <button class="btn" data-back>${pick('再陪它多住会儿', 'Stay Longer')}</button>
        <button class="btn primary" data-ok>${pick('祝福它开启旅程', 'Bon Voyage')}</button>
      </div>`);
    const body = $('#sheet-body');
    body.querySelectorAll('[data-lg]').forEach((b) => {
      b.onclick = () => {
        playTap();
        pickedLuggage = b.dataset.lg;
        body.querySelectorAll('[data-lg]').forEach((x) => x.classList.toggle('on', x === b));
      };
    });
    body.querySelector('[data-back]').onclick = () => openCat(cat);
    body.querySelector('[data-ok]').onclick = () => doMelt(cat, travel, pickedLuggage);
  }
  
  /* ------------------------------- 异步操作（全流程明确进度 + 后台完成提醒） ------------------------------- */
  
  async function adopt({ confirmedPaid = false } = {}) {
    if (!S.signer) return openEntrySheet();
    const feeShannon = adoptFeeOf();
    const need = adoptTotalOf();
    if (S.info && need > (S.info.balance ?? 0n)) {
      const breakdown = feeShannon > 0n
        ? pick(`含 ${fmtD(CAT_CAPACITY)} 钻押金 + ${fmtD(feeShannon)} 钻领养费`, `includes ${fmtD(CAT_CAPACITY)} 💎 deposit + ${fmtD(feeShannon)} 💎 fee`)
        : pick('全额存入小猫小金库', '100% refundable kitty deposit');
      return toast(pick(`领养需要 ${fmtD(need)} 钻（${breakdown}），余额低于 ${S.cfg?.beta?.allowanceThresholdDiamonds || 200} 钻时可去「我」页面领低保资金，或去繁育/逛集市哦`, `Adoption needs ${fmtD(need)} 💎 (${breakdown}). Claim a beta allowance on the Me tab when below ${S.cfg?.beta?.allowanceThresholdDiamonds || 200} 💎.`), true, 4000);
    }
    if (feeShannon > 0n && !confirmedPaid) {
      openSheet(`
        ${sheetHead(pick('确认领养初代小猫', 'Confirm Gen-0 Adoption'))}
        <p class="confirm-text">
          ${onChainGenesisFeeOf && onChainGenesisFeeOf() > 0n
            ? pick('当前每只初代小猫都需要缴纳领养费。', 'Each Gen-0 kitty requires an adoption fee.')
            : pick(`每间小屋前 <strong>${freeAdoptLimitOf()} 只</strong>初代小猫免领养费（你已领养 ${adoptCountOf()} 只）。`, `First <strong>${freeAdoptLimitOf()}</strong> Gen-0 kitties per house are fee-free (you have ${adoptCountOf()}).`)}
          ${pick(`继续直接领养需要 <strong>${fmtD(need)} 钻石</strong>，其中 <strong>${fmtD(CAT_CAPACITY)} 钻</strong>存入小猫小金库（环游可退），<strong>${fmtD(feeShannon)} 钻</strong>为不可退领养费。`, `Adopting directly costs <strong>${fmtD(need)} 💎</strong>: <strong>${fmtD(CAT_CAPACITY)} 💎</strong> goes into the kitty’s refundable deposit, and <strong>${fmtD(feeShannon)} 💎</strong> is a non-refundable fee.`)}
        </p>
        <div class="paysum">
          <div><span>${pick('小猫小金库押金（环游可退）', 'Kitty Deposit (refundable)')}</span><b>${fmtGem(CAT_CAPACITY)}</b></div>
          <div><span>${pick('初代领养费（不可退）', 'Gen-0 Adoption Fee')}</span><b>${fmtGem(feeShannon)}</b></div>
          <div class="total"><span>${pick('本次合计', 'Total')}</span><b class="gold">${fmtGem(need)}</b></div>
        </div>
        <p class="tiny">${pick(`小贴士：用已有小猫「暖窝繁育」（共 ${fmtD(breedTotalOf())} 钻）或去「猫咪集市」挑邻居的小猫往往更划算哦～`, `Tip: Breeding two kitties (${fmtD(breedTotalOf())} 💎) or browsing the Market is often even cheaper!`)}</p>
        <div class="sheet-actions">
          <button class="btn" data-close>${pick('去繁育/逛逛', 'Cancel')}</button>
          <button class="btn primary" id="adopt-paid-ok">${pick(`确认领养（${fmtD(need)} 钻）`, `Adopt (${fmtD(need)} 💎)`)}</button>
        </div>`);
      $('#sheet-body').querySelector('#adopt-paid-ok').onclick = () => {
        closeSheet(true);
        adopt({ confirmedPaid: true });
      };
      return;
    }
  
    let minted = null;
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'adopt',
        kind: 'adopt',
        title: pick('正在迎接初代小猫', 'Welcoming Gen-0 Kitty'),
        doneTitle: pick('领养初代小猫', 'Adopt Gen-0 Kitty'),
        desc: pick('即将揭晓这只小猫的独一无二花色', 'About to reveal this kitty’s unique traits'),
        steps: isEn()
          ? ['Preparing cattery record', 'Broadcasting to chain', 'Welcoming kitty home']
          : ['准备初代猫舍档案', '广播入池同步中', '迎接小猫入住猫舍'],
      },
      async (setStage) => {
        minted = await mintDirect({
          client: S.client,
          signer: S.signer,
          cfg: S.cfg,
          feeShannon,
          onStage,
        });
        function onStage(st) { setStage(st); }
        const soc = ensureSocialLocal();
        soc.adoptCount = Math.max(soc.adoptCount || 0, adoptCountOf()) + 1;
        persistSocialLocal();
        apiJson('/api/social/adopt/record', { method: 'POST', body: { txHash: minted.txHash } })
          .then((res) => {
            if (typeof res?.adoptCount === 'number') {
              soc.adoptCount = Math.max(soc.adoptCount || 0, res.adoptCount);
              persistSocialLocal();
            }
          })
          .catch(() => {});
        setStage(2);
        applyOptimisticTx({
          addCats: [minted.cat],
          deltaShannon: -BigInt(need),
          txHash: minted.txHash,
        });
      },
    );
    if (!ok || !minted) return;

    clearActivity(entry.id);
    const want = toHex(minted.cat.dna);
    const catName = nameOf(minted.cat);
    const openAdoptedCat = () => {
      const c = S.cats.find((x) => toHex(x.dna) === want);
      if (c) openCat(c);
      else go('den');
    };
    reveal({
      dna: minted.cat.dna,
      eggHatch: !wasMinimized,
      kicker: pick('初代小猫入住猫舍啦！', 'A Gen-0 Kitty Joined Your Cattery!'),
      sub: `${genLong(0)} · ${pick('魅力值', 'Charm')} ${traitsFor(minted.cat.dna).rarity}`,
      quote: pick(`「${catName}」抖了抖毛茸茸的小耳朵，睁大眼睛看着你～`, `"${catName}" wiggled its fluffy ears and looked up at you with wide eyes~`),
      onView: openAdoptedCat,
      onClose: () => render(),
      onRename: () => {
        const c = S.cats.find((x) => toHex(x.dna) === want);
        if (c) openRenameCatSheet(c);
      },
      onShare: (miracleText) => {
        const c = S.cats.find((x) => toHex(x.dna) === want) || minted.cat;
        openPostcardSheet(c, { miracleText });
      },
    });
  }
  
  async function doBreed() {
    const [a, b] = S.pick;
    if (!a || !b || sameCat(a, b)) return;
    const pairLabel = `${nameOf(a)} × ${nameOf(b)}`;
    S.pick = [null, null];
    S.previewKey = '';
    const fee = BigInt(S.cfg?.config?.params?.fee || 0);
    const totalCost = CAT_CAPACITY + fee;
    let res = null;
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'breed',
        kind: 'breed',
        targets: { catKeys: [opKey(a.outPoint), opKey(b.outPoint)] },
        title: pick('暖窝繁育中', 'Cozy Breeding'),
        doneTitle: pick('暖窝繁育', 'Breed Kitties'),
        desc: pick(`${nameOf(a)} 和 ${nameOf(b)} 正依偎在一起准备惊喜`, `${nameOf(a)} & ${nameOf(b)} are snuggling up to welcome a kitten`),
        steps: isEn()
          ? ['Preparing a cozy nest', 'Welcoming the new kitten', 'Moving into the cattery']
          : ['铺好温暖的软垫', '等待小宝宝成形', '放进猫舍迎接破壳'],
      },
      async (setStage) => {
        res = await breedDirect({
          client: S.client,
          signer: S.signer,
          cfg: S.cfg,
          a,
          b,
          onStage: setStage,
        });
        setStage(2);
        applyOptimisticTx({
          spentCats: [a, b],
          addCats: [res.childCat, res.updatedParentA, res.updatedParentB],
          deltaShannon: -totalCost,
          txHash: res.txHash,
        });
      },
    );
    if (!ok || !res) return;

    clearActivity(entry.id);
    const want = toHex(res.childCat.dna);
    const childName = nameOf(res.childCat);
    const openChildCat = () => {
      const c = S.cats.find((x) => toHex(x.dna) === want);
      if (c) openCat(c);
      else go('den');
    };
    reveal({
      dna: res.childCat.dna,
      eggHatch: !wasMinimized,
      kicker: pick(`${pairLabel} 的宝宝破壳啦！`, `${pairLabel}’s Kitten Hatched!`),
      sub: `${genLong(res.childCat.generation)} · ${pick('魅力值', 'Charm')} ${traitsFor(res.childCat.dna).rarity}`,
      quote: pick(`「${childName}」从温暖的蛋壳里探出头来，软乎乎地朝你喵了一声～`, `"${childName}" peeked out of the warm shell and let out a soft meow~`),
      parentADna: a.dna,
      parentBDna: b.dna,
      onView: openChildCat,
      onClose: () => render(),
      onRename: () => {
        const c = S.cats.find((x) => toHex(x.dna) === want);
        if (c) openRenameCatSheet(c);
      },
      onShare: (miracleText) => {
        const c = S.cats.find((x) => toHex(x.dna) === want) || res.childCat;
        openPostcardSheet(c, { miracleText });
      },
    });
  }
  
  async function doHatch(egg) {
    if (!isEggReady(egg)) {
      await refresh();
      if (!isEggReady(egg)) {
        toast(pick(`还差最后一点点暖度，约 ${expectedWaitText()} 后就能破壳啦`, `Almost warm enough — hatches in ~${expectedWaitText()}`));
        render();
        return;
      }
    }
  
    let newDna = null;
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'hatch',
        kind: 'hatch',
        targets: { eggKey: opKey(egg.outPoint) },
        title: pick('正在迎接小猫破壳', 'Hatching Egg'),
        doneTitle: pick('猫蛋破壳', 'Egg Hatched'),
        desc: pick('蛋壳轻轻咔嚓作响，小宝宝马上要探头啦', 'The shell is cracking softly — a kitten is about to peek out!'),
        steps: isEn()
          ? ['Tapping the warm shell', 'Waiting for the kitten', 'Registering cattery card']
          : ['轻敲暖暖的蛋壳', '等待小宝宝伸展出来', '为它登记猫舍档案'],
      },
      async (setStage) => {
        const { dna } = await hatch({
          client: S.client,
          signer: S.signer,
          cfg: S.cfg,
          egg: {
            ...egg,
            outPoint: { txHash: egg.outPoint.txHash, index: BigInt(egg.outPoint.index) },
            dnaA: egg.dnaA instanceof Uint8Array ? egg.dnaA : Uint8Array.from(egg.dnaA || []),
            dnaB: egg.dnaB instanceof Uint8Array ? egg.dnaB : Uint8Array.from(egg.dnaB || []),
          },
          onStage: setStage,
        });
        newDna = dna;
        setStage(2);
        const want = toHex(dna);
        await waitUntil(() => S.cats.some((c) => toHex(c.dna) === want), 10, 1100);
        S.info = await walletInfo(S.signer);
      },
    );
    if (!ok || !newDna) return;
  
    const want = toHex(newDna);
    const catName = nameOf({ dna: newDna });
    const openHatchedCat = () => {
      const c = S.cats.find((x) => toHex(x.dna) === want);
      if (c) openCat(c);
      else toast(pick('小猫正蹦蹦跳跳跑向猫舍，稍等一下就能看到它', 'The kitten is hopping to your cattery — check back in a moment!'));
    };
    const isGenEgg = Boolean(egg.isGenesis);
    const hatchedGen = isGenEgg ? 0 : egg.generation + 1;
    const showHatchReveal = () =>
      reveal({
        dna: newDna,
        kicker: isGenEgg ? pick('初代小猫破壳入住猫舍啦！', 'Gen-0 Kitty Hatched!') : pick('小猫破壳出生啦！', 'A New Kitten Hatched!'),
        sub: `${genLong(hatchedGen)} · ${pick('魅力值', 'Charm')} ${traitsFor(newDna).rarity}`,
        quote: pick(`「${catName}」抖了抖毛茸茸的小耳朵，睁大眼睛看着你～`, `"${catName}" wiggled its fluffy ears and looked up at you~`),
        ...(isGenEgg
          ? {}
          : {
              parentADna: egg.dnaA instanceof Uint8Array ? egg.dnaA : Uint8Array.from(egg.dnaA || []),
              parentBDna: egg.dnaB instanceof Uint8Array ? egg.dnaB : Uint8Array.from(egg.dnaB || []),
            }),
        onView: openHatchedCat,
        // 揭晓动画关闭后才刷新猫舍列表，避免新猫在动画出现前就提前露脸
        onClose: () => render(),
        onRename: () => {
          const c = S.cats.find((x) => toHex(x.dna) === want);
          if (c) openRenameCatSheet(c);
        },
        onShare: (miracleText) => {
          const c = S.cats.find((x) => toHex(x.dna) === want) || { dna: newDna, generation: hatchedGen };
          openPostcardSheet(c, { miracleText });
        },
      });
  
    clearActivity(entry.id);
    showHatchReveal();
  }
  
  /** 回收孵化高度无效的废蛋，把 400 CKB 押金退回钱包（旧版本缓冲不足造成的坏蛋） */
  async function doRecycleEgg(egg, btn) {
    if (btn) btn.disabled = true;
    const { ok, wasMinimized } = await runPending(
      {
        scene: 'hatch',
        kind: 'recycle',
        targets: { eggKey: opKey(egg.outPoint) },
        title: pick('正在回收猫蛋', 'Recycling Egg'),
        doneTitle: pick('猫蛋已回收', 'Egg Recycled'),
        desc: pick('把没能孵化的猫蛋收回来，押金会退回你的小金库', 'Returning the deposit from this unhatched egg to your wallet'),
        steps: isEn()
          ? ['Collecting shell', 'Confirming on-chain', 'Refunding deposit']
          : ['收好蛋壳', '等待链上确认', '押金回到钱包'],
      },
      async (setStage) => {
        await recycleEgg({
          client: S.client,
          signer: S.signer,
          cfg: S.cfg,
          egg: {
            ...egg,
            outPoint: { txHash: egg.outPoint.txHash, index: BigInt(egg.outPoint.index) },
          },
          onStage: setStage,
        });
        S.info = await walletInfo(S.signer);
        await refresh();
      },
    );
    if (!ok) {
      render();
      return;
    }
    render();
    toast(wasMinimized ? pick('猫蛋已回收，押金稍后回到小金库', 'Egg recycled — deposit returning shortly') : pick('猫蛋已回收，押金退回啦，可以重新繁育', 'Egg recycled and deposit refunded!'), false, 3200);
  }
  
  async function doList(cat, priceDiamonds, sellerNote = '') {
    const catName = nameOf(cat);
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'shop',
        kind: 'list',
        targets: { catKeys: [opKey(cat.outPoint)] },
        title: pick(`正在把「${catName}」摆上橱窗`, `Listing "${catName}"`),
        doneTitle: pick('托付到橱窗', 'Listed in Market'),
        desc: pick(`心意价 ${priceDiamonds} 钻石，邻居们很快就能看见它`, `Listed at ${priceDiamonds} 💎 — neighbors can adopt it soon`),
        steps: isEn()
          ? ['Writing showcase tag', 'Confirming on-chain', 'Updating market board']
          : ['准备橱窗手写名牌', '等待集市登记确认', '同步橱窗最新展示'],
      },
      async (setStage) => {
        setStage(0);
        const priceShannon = fromDiamonds(priceDiamonds);
        let listTxHash = '';
        await listCatBroadcast({
          client: S.client,
          signer: S.signer,
          cfg: S.cfg,
          cat,
          priceShannon,
          onStage: (st) => {
            if (st === 'confirm') setStage(1);
          },
          onBroadcast: ({ txHash, raw, capacity }) => {
            listTxHash = txHash;
            const listings = loadStore('listings');
            listings.unshift({
              txHash,
              outPoint: { txHash, index: 0 },
              typeArgs: cat.typeArgs,
              raw: Array.isArray(raw) && raw.length === 134 ? raw : Array.from(cat.raw),
              capacity: capacity ?? String(cat.capacity),
              price: priceShannon.toString(),
              sellerLock: {
                codeHash: S.info.lock.codeHash,
                hashType: S.info.lock.hashType,
                args: S.info.lock.args,
              },
              dna: Array.from(cat.dna),
              generation: cat.generation,
              nickname: cat.nickname,
              sellerNote: sellerNote || '',
            });
            saveStore('listings', listings.slice(0, 50));
            apiJson('/listings', {
              method: 'POST',
              body: { op: 'add', item: listings[0] },
            }).catch(() => {});
          },
        });
        setStage(2);
        applyOptimisticTx({ spentCats: [cat], txHash: listTxHash });
      },
    );
    if (!ok) return;
  
    if (!wasMinimized) closeSheet(true);
    recordActivity(
      {
        id: entry.id,
        scene: entry.scene,
        title: entry.title,
        doneTitle: entry.doneTitle,
        status: 'done',
        summary: pick(`「${catName}」已摆上集市橱窗 · ${priceDiamonds} 钻石`, `"${catName}" listed in market · ${priceDiamonds} 💎`),
        actionLabel: pick('去集市看看', 'View Market'),
        finishedAt: Date.now(),
        onAction: () => {
          S.marketFilter = 'mine';
          go('market');
        },
      },
      { gentleGlow: wasMinimized, briefGlow: !wasMinimized },
    );
    render();
    toast(pick(`「${catName}」已上架集市 · ${priceDiamonds} 钻石`, `"${catName}" listed · ${priceDiamonds} 💎`), false, 3200);
  }
  
  function confirmBuyListing(l) {
    const dna = Uint8Array.from(l.dna || []);
    const catName = nameOf({ dna, nickname: l.nickname });
    const price = BigInt(l.price || 0);
    const poor = S.info ? S.info.balance < price + 200000000n : false;
    openSheet(`
      ${sheetHead(pick(`领养「${catName}」`, `Adopt "${catName}"`))}
      <div style="display:flex;align-items:center;gap:12px;margin:4px 0 12px">
        <div style="width:68px;height:68px;border-radius:16px;overflow:hidden;background:var(--surface-2);flex:0 0 68px">${catArt(dna, 68)}</div>
        <div style="min-width:0">
          <b style="display:block;font-size:15px;color:var(--ink)">${escHtml(catName)}</b>
          <span class="tiny">${pick('来自 ', 'From ')}${neighborName(l.sellerLock?.args)}</span>
        </div>
      </div>
      <div class="rows" style="margin-top:0">
        <div class="row"><span>${pick('领养花费', 'Price')}</span><b class="gold">${fmtGem(price)}</b></div>
        <div class="row"><span>${pick('当前余额', 'Balance')}</span><b>${fmtGem(S.info?.balance || 0n)}</b></div>
      </div>
      <div class="sheet-actions" style="margin-top:12px">
        <button class="btn" data-close>${pick('再看看', 'Cancel')}</button>
        <button class="btn primary" id="mk-buy-ok" ${poor ? 'disabled' : ''}>${poor ? pick('钻石不足', 'Insufficient 💎') : pick(`确认领养（${fmtD(price)} 钻）`, `Adopt (${fmtD(price)} 💎)`)}</button>
      </div>`);
    const okBtn = $('#sheet-body').querySelector('#mk-buy-ok');
    if (okBtn) {
      okBtn.onclick = () => {
        closeSheet(true);
        doBuy(l);
      };
    }
  }
  
  async function doBuy(l) {
    const dna = Uint8Array.from(l.dna || []);
    const catName = nameOf({ dna, nickname: l.nickname });
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'shop',
        kind: 'buy',
        targets: { listingKey: opKey(l.outPoint) },
        title: pick(`正在接「${catName}」回家`, `Adopting "${catName}"`),
        doneTitle: pick('集市带回家', 'Adopted from Market'),
        desc: pick('办理交接手续中，很快就会入住你的猫舍', 'Completing adoption paperwork — moving in soon'),
        steps: isEn()
          ? ['Checking diamonds', 'Confirming transfer', 'Welcoming kitty home']
          : ['确认钻石与交接单', '等待集市交接确认', '迎新伙伴入住猫舍'],
      },
      async (setStage) => {
        let sentOutCap = BigInt(l.capacity);
        let sentRawHex = null;
        const txHash = await buyListing({
          client: S.client,
          signer: S.signer,
          cfg: S.cfg,
          listing: {
            outPoint: { txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index) },
            typeArgs: l.typeArgs,
            raw: Uint8Array.from(l.raw),
            capacity: BigInt(l.capacity),
            sellerLock: ccc.Script.from(l.sellerLock),
          },
          priceShannon: BigInt(l.price),
          onStage: setStage,
          onSent: (draft) => {
            if (draft?.outputs?.[0]?.capacity != null) sentOutCap = BigInt(draft.outputs[0].capacity);
            if (draft?.outputsData?.[0]) sentRawHex = String(draft.outputsData[0]);
          },
        });
        const keep = loadStore('listings').filter((x) => x.txHash !== l.txHash);
        saveStore('listings', keep);
        boardRemove(l.outPoint.txHash, l.outPoint.index);
  
        setStage(2);
        const rawBytes = sentRawHex ? unhex(sentRawHex) : (() => {
          const b = Uint8Array.from(l.raw);
          b[117] = b[117] & ~1;
          return b;
        })();
        const decoded = decodeCat(rawBytes) || {};
        applyOptimisticTx({
          addCats: [{
            dna,
            generation: decoded.generation ?? Number(l.generation || 0),
            birthHeight: decoded.birthHeight ?? 0n,
            cooldownEnd: decoded.cooldownEnd ?? 0n,
            breedCount: decoded.breedCount ?? Number(l.breedCount || 0),
            parentA: decoded.parentA ?? new Uint8Array(32),
            parentB: decoded.parentB ?? new Uint8Array(32),
            flags: decoded.flags ?? rawBytes[117],
            nickname: decoded.nickname ?? (l.nickname || ''),
            raw: rawBytes,
            outPoint: { txHash, index: 0n },
            lock: S.info.lock,
            capacity: sentOutCap,
            typeArgs: l.typeArgs,
            blockNumber: Number(S.tip || 0),
            unconfirmed: true,
          }],
          deltaShannon: -BigInt(l.price),
          txHash,
        });
      },
    );
    if (!ok) return;
  
    if (!wasMinimized) closeSheet(true);
    const want = toHex(dna);
    const openBoughtCat = () => {
      const c = S.cats.find((x) => toHex(x.dna) === want);
      if (c) openCat(c);
      else go('den');
    };
    const showBuyReveal = () =>
      reveal({
        dna,
        kicker: pick('欢迎新伙伴入住！', 'Welcome Home, New Kitty!'),
        sub: `${genLong(l.generation || 0)} · ${pick('魅力值', 'Charm')} ${traitsFor(dna).rarity}`,
        quote: pick(`「${catName}」迈着轻快的小步子走进了你的猫舍～`, `"${catName}" trotted happily into your cattery~`),
        onView: openBoughtCat,
        onClose: () => render(),
      });
  
    clearActivity(entry.id);
    showBuyReveal();
  }
  
  async function doCancel(l) {
    const dna = Uint8Array.from(l.dna || []);
    const catName = nameOf({ dna, nickname: l.nickname });
    let cancelTxHash = '';
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'shop',
        kind: 'cancel',
        targets: { listingKey: opKey(l.outPoint) },
        title: pick(`正在接「${catName}」回猫舍`, `Bringing "${catName}" Home`),
        doneTitle: pick('接回猫舍', 'Unlisted'),
        desc: pick('马上把它从集市橱窗接回家', 'Removing from showcase and bringing home'),
        steps: isEn()
          ? ['Removing showcase tag', 'Confirming on-chain', 'Returning to cattery']
          : ['撤下橱窗名牌', '等待集市办理完成', '送小猫回到猫舍'],
      },
      async (setStage) => {
        const spareCat = (S.cats || []).find(
          (c) => BigInt(c.capacity || 0) >= 351n * 100_000_000n && (!catPendingState || !catPendingState(c)),
        ) || null;
        let cancelOutCap = BigInt(l.capacity);
        let cancelRawHex = null;
        let spareOutCap = null;
        let spareRawHex = null;
        const txHash = await cancelListing({
          client: S.client,
          signer: S.signer,
          cfg: S.cfg,
          listing: {
            outPoint: { txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index ?? 0) },
            typeArgs: l.typeArgs,
            raw: Uint8Array.from(l.raw),
            capacity: BigInt(l.capacity),
          },
          spareCat,
          onStage: setStage,
          onSent: (draft) => {
            if (draft?.outputs?.[0]?.capacity != null) cancelOutCap = BigInt(draft.outputs[0].capacity);
            if (draft?.outputsData?.[0]) cancelRawHex = String(draft.outputsData[0]);
            if (spareCat && draft?.inputs?.length >= 2 && draft?.outputs?.[1]?.capacity != null) {
              spareOutCap = BigInt(draft.outputs[1].capacity);
              spareRawHex = String(draft.outputsData?.[1] || '');
            }
          },
        });
        cancelTxHash = txHash;
        const keep = loadStore('listings').filter((x) => x.outPoint.txHash !== l.outPoint.txHash);
        saveStore('listings', keep);
        boardRemove(l.outPoint.txHash, l.outPoint.index);
  
        setStage(2);
        const rawBytes = cancelRawHex ? unhex(cancelRawHex) : (() => {
          const b = Uint8Array.from(l.raw);
          b[117] = b[117] & ~1;
          return b;
        })();
        const decoded = decodeCat(rawBytes) || {};
        const addCats = [{
          dna,
          generation: decoded.generation ?? Number(l.generation || 0),
          birthHeight: decoded.birthHeight ?? 0n,
          cooldownEnd: decoded.cooldownEnd ?? 0n,
          breedCount: decoded.breedCount ?? Number(l.breedCount || 0),
          parentA: decoded.parentA ?? new Uint8Array(32),
          parentB: decoded.parentB ?? new Uint8Array(32),
          flags: decoded.flags ?? rawBytes[117],
          nickname: decoded.nickname ?? (l.nickname || ''),
          raw: rawBytes,
          outPoint: { txHash, index: 0n },
          lock: S.info.lock,
          capacity: cancelOutCap,
          typeArgs: l.typeArgs,
          blockNumber: Number(S.tip || 0),
          unconfirmed: true,
        }];
        const spentCats = [];
        if (spareCat && spareOutCap !== null) {
          spentCats.push(spareCat);
          const sRaw = spareRawHex ? unhex(spareRawHex) : Uint8Array.from(spareCat.raw);
          const sDec = decodeCat(sRaw) || {};
          addCats.push({
            ...spareCat,
            ...sDec,
            raw: sRaw,
            capacity: spareOutCap,
            outPoint: { txHash, index: 1n },
            blockNumber: Number(S.tip || 0),
            unconfirmed: true,
          });
        }
        applyOptimisticTx({
          spentCats,
          addCats,
          txHash,
        });
      },
    );
    if (!ok) return null;

    if (!wasMinimized) closeSheet(true);
    recordActivity(
      {
        id: entry.id,
        scene: entry.scene,
        title: entry.title,
        doneTitle: entry.doneTitle,
        status: 'done',
        summary: pick(`「${catName}」已从集市接回猫舍`, `"${catName}" returned to your cattery`),
        actionLabel: pick('回猫舍看看', 'View Cattery'),
        finishedAt: Date.now(),
        onAction: () => go('den'),
      },
      { gentleGlow: wasMinimized, briefGlow: !wasMinimized },
    );
    render();
    toast(pick(`「${catName}」已经回到你的猫舍啦`, `"${catName}" is back home in your cattery!`));
    return cancelTxHash;
  }

  /** 在售改价：只有一个进度卡 + 一条「改价成功」通知；涨价一笔交易，降价内部接回再重挂 */
  async function doReprice(l, priceDiamonds) {
    const dna = Uint8Array.from(l.dna || []);
    const catName = nameOf({ dna, nickname: l.nickname });
    const oldPrice = BigInt(l.price || 0);
    const priceShannon = fromDiamonds(priceDiamonds);
    const lowering = priceShannon < oldPrice;
    const oldKey = opKey(l.outPoint);
    const listingForChain = {
      outPoint: { txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index ?? 0) },
      typeArgs: l.typeArgs,
      raw: Uint8Array.from(l.raw),
      capacity: BigInt(l.capacity),
      price: oldPrice,
    };

    // 新挂单写回本地与服务端；旧 sale-lock cell 由改价/接回交易消费，boardRemove 只清索引
    const writeNewListing = ({ txHash, raw, capacity }) => {
      const listings = loadStore('listings');
      const next = listings.filter((x) => x?.outPoint && opKey(x.outPoint) !== oldKey);
      next.unshift({
        ...l,
        txHash,
        outPoint: { txHash, index: 0 },
        raw: Array.isArray(raw) && raw.length === 134 ? raw : Array.from(l.raw),
        capacity: capacity ?? String(l.capacity),
        price: priceShannon.toString(),
        blockNumber: 0,
        _addedAt: l._addedAt || Date.now(),
      });
      saveStore('listings', next.slice(0, 50));
      apiJson('/listings', { method: 'POST', body: { op: 'add', item: next[0] } }).catch(() => {});
      boardRemove(l.outPoint.txHash, l.outPoint.index);
    };

    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'shop',
        kind: 'reprice',
        targets: { listingKey: oldKey },
        title: pick(`正在修改「${catName}」的托付价格`, `Updating "${catName}" Price`),
        doneTitle: pick('修改价格', 'Price Updated'),
        desc: pick(`新心意价 ${priceDiamonds} 钻石，橱窗展示马上更新`, `New price ${priceDiamonds} 💎 — updating showcase`),
        steps: isEn()
          ? (lowering
            ? ['Bringing kitty home', 'Re-listing at new price', 'Syncing market board']
            : ['Updating price tag', 'Confirming on-chain', 'Syncing market board'])
          : (lowering
            ? ['把小猫接回猫舍', '按新价格重新上架', '同步橱窗最新展示']
            : ['重写橱窗价签', '等待集市登记确认', '同步橱窗最新展示']),
      },
      async (setStage) => {
        setStage(0);
        const spareCat = (S.cats || []).find(
          (c) => BigInt(c.capacity || 0) >= 351n * 100_000_000n && (!catPendingState || !catPendingState(c)),
        ) || null;
        // 旧挂单是本次操作主动消费的，防止 loadBoard 刷新时误报「被邻居领养」
        markListingConsumedInternally(oldKey);

        if (lowering) {
          // sale-lock 合约禁止在售直接降价，内部先接回再重挂，全程只出这一个进度卡
          let cancelOutCap = BigInt(l.capacity);
          let cancelRawHex = null;
          let spareOutCap = null;
          let spareRawHex = null;
          const cancelHash = await cancelListing({
            client: S.client,
            signer: S.signer,
            cfg: S.cfg,
            listing: listingForChain,
            spareCat,
            onStage: (st) => { if (st === 'confirm') setStage(1); },
            onSent: (draft) => {
              if (draft?.outputs?.[0]?.capacity != null) cancelOutCap = BigInt(draft.outputs[0].capacity);
              if (draft?.outputsData?.[0]) cancelRawHex = String(draft.outputsData[0]);
              if (spareCat && draft?.inputs?.length >= 2 && draft?.outputs?.[1]?.capacity != null) {
                spareOutCap = BigInt(draft.outputs[1].capacity);
                spareRawHex = String(draft.outputsData?.[1] || '');
              }
            },
          });
          if (spareCat && spareOutCap !== null) {
            const sRaw = spareRawHex ? unhex(spareRawHex) : Uint8Array.from(spareCat.raw);
            const sDec = decodeCat(sRaw) || {};
            applyOptimisticTx({
              spentCats: [spareCat],
              addCats: [{
                ...spareCat,
                ...sDec,
                raw: sRaw,
                capacity: spareOutCap,
                outPoint: { txHash: cancelHash, index: 1n },
                blockNumber: Number(S.tip || 0),
                unconfirmed: true,
              }],
              txHash: cancelHash,
            });
          }
          const keep = loadStore('listings').filter((x) => opKey(x.outPoint) !== oldKey);
          saveStore('listings', keep);
          boardRemove(l.outPoint.txHash, l.outPoint.index);
          // 接回交易确认后，重新上架才能花到这个 cell
          await S.client.waitTransaction(cancelHash, 1, 120_000, 1000).catch(() => {});

          const rawBytes = cancelRawHex ? unhex(cancelRawHex) : (() => {
            const b = Uint8Array.from(l.raw);
            b[117] = b[117] & ~1;
            return b;
          })();
          const decoded = decodeCat(rawBytes) || {};
          const cat = {
            dna,
            generation: decoded.generation ?? Number(l.generation || 0),
            birthHeight: decoded.birthHeight ?? 0n,
            cooldownEnd: decoded.cooldownEnd ?? 0n,
            breedCount: decoded.breedCount ?? Number(l.breedCount || 0),
            parentA: decoded.parentA ?? new Uint8Array(32),
            parentB: decoded.parentB ?? new Uint8Array(32),
            flags: decoded.flags ?? rawBytes[117],
            nickname: decoded.nickname ?? (l.nickname || ''),
            raw: rawBytes,
            outPoint: { txHash: cancelHash, index: 0n },
            lock: S.info.lock,
            capacity: cancelOutCap,
            typeArgs: l.typeArgs,
            blockNumber: Number(S.tip || 0),
            unconfirmed: true,
          };
          setStage(2);
          await listCatBroadcast({
            client: S.client,
            signer: S.signer,
            cfg: S.cfg,
            cat,
            priceShannon,
            onBroadcast: writeNewListing,
          });
        } else {
          const signedInfo = await repriceCatBroadcast({
            client: S.client,
            signer: S.signer,
            cfg: S.cfg,
            listing: listingForChain,
            priceShannon,
            spareCat,
            onStage: (st) => { if (st === 'confirm') setStage(1); },
            onBroadcast: writeNewListing,
          });
          if (signedInfo?.usedSpareCat && spareCat) {
            const sRaw = signedInfo.spareRawHex ? unhex(signedInfo.spareRawHex) : Uint8Array.from(spareCat.raw);
            const sDec = decodeCat(sRaw) || {};
            applyOptimisticTx({
              spentCats: [spareCat],
              addCats: [{
                ...spareCat,
                ...sDec,
                raw: sRaw,
                capacity: BigInt(signedInfo.spareCapacity ?? spareCat.capacity),
                outPoint: { txHash: signedInfo.txHash, index: 1n },
                blockNumber: Number(S.tip || 0),
                unconfirmed: true,
              }],
              txHash: signedInfo.txHash,
            });
          }
        }
        await refresh({ light: true }).catch(() => {});
      },
    );
    if (!ok) {
      refresh().then(() => render()).catch(() => {});
      return;
    }

    if (!wasMinimized) closeSheet(true);
    recordActivity(
      {
        id: entry.id,
        scene: 'shop',
        kind: 'reprice',
        title: pick(`「${catName}」改价`, `Reprice "${catName}"`),
        doneTitle: pick('改价成功', 'Price Updated'),
        status: 'done',
        summary: pick(`「${catName}」托付价格已改为 ${priceDiamonds} 钻石`, `"${catName}" price updated to ${priceDiamonds} 💎`),
        actionLabel: pick('去集市看看', 'View Market'),
        finishedAt: Date.now(),
        onAction: () => {
          S.marketFilter = 'mine';
          go('market');
        },
      },
      { gentleGlow: wasMinimized, briefGlow: !wasMinimized },
    );
    render();
    toast(pick(`「${catName}」价格已改为 ${priceDiamonds} 钻石`, `"${catName}" price updated to ${priceDiamonds} 💎`));
  }

  async function doRenameCat(cat, requestedName) {
    // P6：与 catdata.encodeNickname16 同规则按 16 字节 UTF-8 截取，确认轮询与成功提示都用链上实际存的名字
    const enc = new TextEncoder();
    let newName = '';
    let used = 0;
    for (const ch of String(requestedName || '').trim()) {
      const n = enc.encode(ch).length;
      if (used + n > 16) break;
      newName += ch;
      used += n;
    }
    const oldName = nameOf(cat);
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'adopt',
        kind: 'rename',
        targets: { catKeys: [opKey(cat.outPoint)] },
        title: pick(`正在为小猫挂上新名牌「${newName}」`, `Making Name Tag "${newName}"`),
        doneTitle: pick('小猫改名', 'Renamed Kitty'),
        desc: pick(`「${oldName}」很快就要改叫「${newName}」啦`, `"${oldName}" will soon be called "${newName}"`),
        steps: isEn()
          ? ['Engraving name tag', 'Saving on-chain', 'Clipping onto collar']
          : ['手写新名字小铭牌', '等待猫舍永久存档', '挂在小猫脖子上'],
      },
      async (setStage) => {
        const txHash = await renameCat({ client: S.client, signer: S.signer, cfg: S.cfg, cat, nickname: newName, onStage: setStage });
        setStage(2);
        const nextRaw = Uint8Array.from(cat.raw);
        nextRaw.fill(0, 118, 134);
        nextRaw.set(enc.encode(newName).slice(0, 16), 118);
        nextRaw[117] = nextRaw[117] & ~1;
        applyOptimisticTx({
          spentCats: [cat],
          addCats: [{ ...cat, nickname: newName, flags: nextRaw[117], raw: nextRaw, outPoint: { txHash, index: 0n }, unconfirmed: true }],
          txHash,
        });
      },
    );
    if (!ok) return;
    if (!wasMinimized) closeSheet(true);
    playSuccess();
    recordActivity({
      id: entry.id,
      scene: entry.scene,
      title: entry.title,
      doneTitle: entry.doneTitle,
      status: 'done',
      summary: pick(`小猫已正式改名为「${newName}」`, `Kitty renamed to "${newName}"`),
      finishedAt: Date.now(),
    }, { gentleGlow: wasMinimized, briefGlow: !wasMinimized });
    render();
    toast(pick(`太好听啦！它现在正式叫「${newName}」了 ♡`, `Love it! Officially named "${newName}" now ♡`), false, 3200);
  }
  
  async function doFeedCat(cat, addDiamonds, treat = AFTERNOON_TEA_TREATS[1]) {
    const catName = nameOf(cat);
    const treatName = isEn() ? (treat.nameEn || treat.name) : treat.name;
    const addShannon = fromDiamonds(addDiamonds);
    const wantCap = BigInt(cat.capacity) + addShannon;
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'adopt',
        kind: 'feed',
        targets: { catKeys: [opKey(cat.outPoint)] },
        title: pick(`正在为「${catName}」摆上${treatName}`, `Serving ${treatName} to "${catName}"`),
        doneTitle: pick('定制下午茶', 'Afternoon Tea'),
        desc: pick(`将 ${addDiamonds} 钻石暖意存进它的随身旅行基金`, `Adding ${addDiamonds} 💎 into its keepsake travel fund`),
        steps: isEn()
          ? ['Setting porcelain plate', 'Adding to travel fund', 'Happy whisker licks']
          : ['摆好精致骨瓷茶碟', '存入随身旅行基金', '小猫满足地舔舔胡须'],
      },
      async (setStage) => {
        const txHash = await feedCat({ client: S.client, signer: S.signer, cfg: S.cfg, cat, addShannon, onStage: setStage });
        await syncSocialPatch({ addFeastBadge: { dnaHex: toHex(cat.dna), treatId: treat.id } });
        setStage(2);
        const nextRaw = Uint8Array.from(cat.raw);
        nextRaw[117] = nextRaw[117] & ~1;
        applyOptimisticTx({
          spentCats: [cat],
          addCats: [{ ...cat, capacity: wantCap, flags: nextRaw[117], raw: nextRaw, outPoint: { txHash, index: 0n }, unconfirmed: true }],
          deltaShannon: -addShannon,
          txHash,
        });
      },
    );
    if (!ok) return;
    if (!wasMinimized) closeSheet(true);
    playSuccess();
    confetti(24);
    recordActivity({
      id: entry.id,
      scene: entry.scene,
      title: entry.title,
      doneTitle: entry.doneTitle,
      status: 'done',
      summary: pick(`请「${catName}」享用了「${treatName}」`, `Treated "${catName}" to ${treatName}`),
      finishedAt: Date.now(),
    }, { gentleGlow: wasMinimized, briefGlow: !wasMinimized });
    render();
    toast(pick(`「${catName}」享用了${treatName}，手账已点亮甜品印章`, `"${catName}" enjoyed ${treatName}! Dessert stamp unlocked`), false, 3400);
  }
  
  async function doGiftCat(cat, targetHouse, message) {
    const catName = nameOf(cat);
    let txHash = '';
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'gift',
        kind: 'gift',
        targets: { catKeys: [opKey(cat.outPoint)] },
        title: pick(`正在为「${catName}」系上蝴蝶结礼盒`, `Gift-wrapping "${catName}"`),
        doneTitle: pick('礼盒送闺蜜', 'Send Gift Box'),
        desc: pick(`马上由邮差小猫送到「${targetHouse.houseName}」`, `Delivering to "${targetHouse.houseName}"`),
        steps: isEn()
          ? ['Tying ribbon bow', 'Sending to friend’s door', 'Attaching blessing card']
          : ['装进丝带蝴蝶结礼盒', '派送至好友小屋门口', '附上你的手写祝福卡'],
      },
      async (setStage) => {
        txHash = await giftCat({
          client: S.client,
          signer: S.signer,
          cfg: S.cfg,
          cat,
          recipientLock: targetHouse.lock,
          onStage: setStage,
        });
        await apiJson('/api/social/gift', {
          method: 'POST',
          body: {
            toLockArgs: targetHouse.lockArgs,
            toName: targetHouse.houseName,
            dnaHex: toHex(cat.dna),
            catName,
            generation: cat.generation,
            message,
            wrapStyle: 'sakura',
            txHash,
          },
        }).catch(() => {});
        S.pick = S.pick.map((p) => (sameCat(p, cat) ? null : p));
        setStage(2);
        applyOptimisticTx({ spentCats: [cat], txHash });
      },
    );
    if (!ok) return;
    if (!wasMinimized) closeSheet(true);
    playGiftOpen();
    confetti(28);
    recordActivity({
      id: entry.id,
      scene: entry.scene,
      title: entry.title,
      doneTitle: entry.doneTitle,
      status: 'done',
      summary: pick(`已把「${catName}」装进礼盒送给「${targetHouse.houseName}」`, `Sent "${catName}" as a gift to "${targetHouse.houseName}"`),
      finishedAt: Date.now(),
    }, { gentleGlow: wasMinimized, briefGlow: !wasMinimized });
    render();
    toast(pick(`🎁 礼盒已送达「${targetHouse.houseName}」！好友上线就能拆开惊喜啦`, `🎁 Gift delivered to "${targetHouse.houseName}"!`), false, 3800);
  }
  
  async function doMelt(cat, travel = pickTravelDestination(cat.dna), luggage = pick('复古胶片机', 'Vintage Film Camera')) {
    const catName = nameOf(cat);
    const { ok, wasMinimized, entry } = await runPending(
      {
        scene: 'cloud',
        kind: 'melt',
        targets: { catKeys: [opKey(cat.outPoint)] },
        title: pick(`送「${catName}」开启环游之旅`, `Sending "${catName}" Traveling`),
        doneTitle: pick('毕业环游世界', 'World Travel'),
        desc: pick(`它正带着「${luggage}」前往${travel.dest}`, `Heading to ${travel.dest} with ${luggage}`),
        steps: isEn()
          ? ['Packing tiny backpack', 'Waving goodbye', 'Setting off on adventure']
          : ['装好随身小书包', '挥手送它踏上旅途', '送它去自由生活'],
      },
      async (setStage) => {
        const txHash = await meltCat({
          client: S.client,
          signer: S.signer,
          cfg: S.cfg,
          cat,
          onStage: setStage,
        });
        S.pick = S.pick.map((p) => (sameCat(p, cat) ? null : p));
        setStage(2);
        applyOptimisticTx({
          spentCats: [cat],
          deltaShannon: BigInt(cat.capacity || 0),
          txHash,
        });
      },
    );
    if (!ok) return;
  
    if (!wasMinimized) closeSheet(true);
    playSuccess();
    recordActivity(
      {
        id: entry.id,
        scene: entry.scene,
        title: entry.title,
        doneTitle: entry.doneTitle,
        status: 'done',
        summary: pick(`「${catName}」带着${luggage}出发前往${travel.dest}，旅行基金已留回小屋`, `"${catName}" set off for ${travel.dest} with ${luggage}; keepsake fund refunded`),
        finishedAt: Date.now(),
      },
      { gentleGlow: wasMinimized, briefGlow: !wasMinimized },
    );
    render();
    toast(pick(`「${catName}」出发去${travel.dest}啦，旅行基金已留回小屋`, `"${catName}" left for ${travel.dest} — keepsake diamonds refunded!`), false, 3800);
  }
  return {
    priceSheet, buySheet, cancelSheet, repriceSheet, meltSheet,
    adopt, doBreed, doHatch, doRecycleEgg, doList, confirmBuyListing, doBuy,
    doCancel, doReprice, doRenameCat, doFeedCat, doGiftCat, doMelt,
  };
}
