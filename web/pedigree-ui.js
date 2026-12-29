// 三代家谱解析、家族画报与闺蜜双猫合影。从 game.js 拆出，
// 链上读取与宿主 UI 能力全部通过参数注入；openCat 由宿主反向注入以避免循环依赖。

import { isEn, pick } from './i18n.js';

export function createPedigreeUI({
  $, el, getState,
  rpc, decodeCat, decodeEgg, toHex,
  openSheet, sheetHead, closeSheet, playTap, playSuccess, toast,
  catArt, nameOf, genLong, sameCat, getWindowCats, render,
  defaultTraitFilter, DUO_SCENES,
  renderFamilyTreePostcardDataUrl, renderDuoPostcardDataUrl, triggerPngDownload,
  openCat,
}) {
  const S = getState();
  /* ------------------------------ 小猫档案 & 父母信息查询 ------------------------------ */
  
  const parentCache = new Map();        // 猫 DNA → 父母快照（缓存的是 Promise，顺带合并并发）
  const txCache = new Map();            // txHash → 原始交易 Promise
  const catListCache = new Map();       // txHash → 该交易中的猫 cell[]
  const eggDnaCache = new Map();        // 猫的创建交易 → [dnaA, dnaB] | null
  
  const nonZeroBytes = (b) => b && b.length > 0 && b.some((x) => x !== 0);
  const hasParents = (cat) => nonZeroBytes(cat?.parentA) || nonZeroBytes(cat?.parentB);
  
  /** 统一 txHash 形式：0x 小写；Uint8Array / hex 字符串都接受 */
  const txKey = (h) => {
    if (h == null) return '';
    if (h instanceof Uint8Array || Array.isArray(h)) return `0x${toHex(h)}`.toLowerCase();
    return String(h).replace(/^0x/i, '0x').toLowerCase();
  };
  
  /* ---------------------------- get_transaction 批量化 ---------------------------- *
   * 家谱解析会在同一步里查父母 + 四位祖辈的多笔交易，逐笔发 HTTP 是主要卡顿来源。
   * 代理（scripts/serve.mjs，MAX_RPC_BATCH=20，get_transaction 属轻量方法）支持
   * JSON-RPC batch：同一轮微任务里的查询合并成一次请求，并发请求天然去重。
   * 整棵三代树从 ~19 次往返降到 2~6 次；代理不支持 batch 时回退到逐笔并发。      */
  let _rpcId = 0;
  let pendingTxBatch = null;
  
  function fetchTxRaw(hash) {
    const key = txKey(hash);
    if (!key) return Promise.resolve(null);
    const hit = txCache.get(key);
    if (hit) return hit;
    if (!pendingTxBatch) {
      const batch = { resolvers: new Map() };
      pendingTxBatch = batch;
      queueMicrotask(() => { void flushTxBatch(batch); });
    }
    const p = new Promise((resolve) => pendingTxBatch.resolvers.set(key, resolve));
    txCache.set(key, p);
    return p;
  }
  
  async function flushTxBatch(batch) {
    pendingTxBatch = null;
    const keys = [...batch.resolvers.keys()];
    const settle = (results) => {
      for (const k of keys) {
        const tx = results.get(k) ?? null;
        // 未确认/查不到的交易不要永久缓存，下一次解析还能重试
        if (!tx) txCache.delete(k);
        batch.resolvers.get(k)(tx);
      }
    };
    const fetchOne = async (k) => {
      try {
        const res = await rpc(S.cfg.rpc, 'get_transaction', [k]);
        return [k, res?.transaction ?? null];
      } catch {
        return [k, null];
      }
    };
    if (!S.cfg?.rpc || typeof fetch !== 'function') {
      settle(new Map(await Promise.all(keys.map(fetchOne))));
      return;
    }
    const body = keys.map((h) => ({ id: ++_rpcId, jsonrpc: '2.0', method: 'get_transaction', params: [h] }));
    const idToKey = new Map(body.map((b, i) => [b.id, keys[i]]));
    const results = new Map();
    try {
      const res = await fetch(S.cfg.rpc, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const json = await res.json();
        for (const r of (Array.isArray(json) ? json : [json])) {
          const k = idToKey.get(r?.id);
          if (k && r.result) results.set(k, r.result.transaction ?? null);
        }
      }
    } catch { /* 下方回退 */ }
    if (!results.size) {
      for (const [k, v] of await Promise.all(keys.map(fetchOne))) results.set(k, v);
    }
    settle(results);
  }
  
  async function fetchCatsInTx(txHash) {
    const key = txKey(txHash);
    if (!key) return [];
    let p = catListCache.get(key);
    if (!p) {
      p = (async () => {
        try {
          const tx = await fetchTxRaw(key);
          if (!tx) return [];
          const out = [];
          const outputs = tx.outputs || [];
          const data = tx.outputs_data || [];
          for (let i = 0; i < outputs.length; i++) {
            const o = outputs[i];
            if (!o?.type || o.type.code_hash !== S.cfg.cat.codeHash) continue;
            const decoded = decodeCat(data[i]);
            if (!decoded) continue;
            out.push({
              ...decoded,
              typeArgs: o.type.args,
              capacity: BigInt(o.capacity || 0),
              outPoint: { txHash: key, index: BigInt(i) },
              blockNumber: 0,
            });
          }
          return out;
        } catch {
          return [];
        }
      })();
      catListCache.set(key, p);
    }
    return p;
  }
  
  /** 从孵化交易里找回蛋的 dnaA/dnaB，用来区分同一笔繁育里的父/母。并行 + 去重 + 缓存。 */
  async function fetchEggDnasFromHatch(catTxHash) {
    const key = txKey(catTxHash);
    if (!key) return null;
    let p = eggDnaCache.get(key);
    if (!p) {
      p = (async () => {
        try {
          const tx = await fetchTxRaw(key);
          const inputs = tx?.inputs || [];
          const hashes = [...new Set(inputs.map((inp) => txKey(inp?.previous_output?.tx_hash)).filter(Boolean))];
          const prevTxs = await Promise.all(hashes.map((h) => fetchTxRaw(h)));
          const byHash = new Map(hashes.map((h, i) => [h, prevTxs[i]]));
          for (const inp of inputs) {
            const prev = inp?.previous_output;
            const pk = txKey(prev?.tx_hash);
            if (!pk) continue;
            const pTx = byHash.get(pk);
            const idx = Number(prev.index || 0);
            const out = pTx?.outputs?.[idx];
            if (out?.type?.code_hash === S.cfg.egg.codeHash) {
              const egg = decodeEgg(pTx.outputs_data?.[idx]);
              if (egg) return [toHex(egg.dnaA), toHex(egg.dnaB)];
            }
          }
        } catch { /* 忽略 */ }
        return null;
      })();
      eggDnaCache.set(key, p);
    }
    return p;
  }
  
  function findLiveCat(snapshot) {
    if (!snapshot) return null;
    const wantDna = toHex(snapshot.dna);
    return (
      S.cats.find((c) => snapshot.typeArgs && c.typeArgs === snapshot.typeArgs) ||
      S.cats.find((c) => toHex(c.dna) === wantDna) ||
      null
    );
  }
  
  /** 根据 parentA/parentB 查出父母的真实档案（优先匹配猫舍中的当前最新状态） */
  async function resolveParents(cat) {
    if (!hasParents(cat)) return [];
    const cacheKey = toHex(cat.dna);
    let p = parentCache.get(cacheKey);
    if (!p) {
      // 缓存 Promise 而不是结果：祖辈解析会并发查同一只猫，避免重复 RPC
      p = (async () => {
        const hexA = nonZeroBytes(cat.parentA) ? `0x${toHex(cat.parentA)}` : null;
        const hexB = nonZeroBytes(cat.parentB) ? `0x${toHex(cat.parentB)}` : null;
        const [listA, listB] = await Promise.all([
          hexA ? fetchCatsInTx(hexA) : Promise.resolve([]),
          hexB && hexB !== hexA ? fetchCatsInTx(hexB) : Promise.resolve([]),
        ]);
  
        let pA = null;
        let pB = null;
        if (hexA && hexA === hexB) {
          pA = listA[0] || null;
          pB = listA[1] || null;
        } else {
          let eggDnas = null;
          if (listA.length > 1 || listB.length > 1) {
            eggDnas = await fetchEggDnasFromHatch(cat.outPoint?.txHash);
          }
          pA = (eggDnas && listA.find((c) => toHex(c.dna) === eggDnas[0])) || listA[0] || null;
          const pADna = pA ? toHex(pA.dna) : '';
          pB =
            (eggDnas && listB.find((c) => toHex(c.dna) === eggDnas[1])) ||
            listB.find((c) => toHex(c.dna) !== pADna) ||
            listB[0] ||
            null;
        }
        return [pA, pB].filter(Boolean);
      })();
      parentCache.set(cacheKey, p);
    }
    const snapshots = await p;
    return snapshots.map((snap) => {
      const live = findLiveCat(snap);
      return live ? { cat: live, readonly: false } : { cat: snap, readonly: true };
    });
  }
  
  /** 递归解析三代家谱（父母 + 祖父母，复用 parentCache 与 txCatCache） */
  async function resolvePedigree(cat) {
    const parents = await resolveParents(cat).catch(() => []);
    const pA = parents[0] || null;
    const pB = parents[1] || null;
    const [gpA, gpB] = await Promise.all([
      pA && hasParents(pA.cat) ? resolveParents(pA.cat).catch(() => []) : Promise.resolve([]),
      pB && hasParents(pB.cat) ? resolveParents(pB.cat).catch(() => []) : Promise.resolve([]),
    ]);
    return {
      parents: [pA, pB],
      grandparents: [
        [gpA[0] || null, gpA[1] || null],
        [gpB[0] || null, gpB[1] || null],
      ],
    };
  }
  
  /** 从基因芯片一键跳转到猫舍，按该性状/隐性基因检索同基因小猫 */
  function jumpToTraitSearch(locusKey, alleleIdx, scope = 'any', label = '') {
    S.denFilter = 'all';
    S.denColor = 'all';
    S.denTrait = { ...defaultTraitFilter(), locusKey, alleleIdx, scope };
    S.tab = 'den';
    closeSheet();
    render();
    if (label) toast(pick(`已在猫舍筛选携带「${label}」的小猫`, `Filtered cattery for "${label}"`));
  }
  
  /** 找出猫舍里属于某只猫的「孩子们」（用于三代族谱展示） */
  function findChildrenOf(cat) {
    const tx = cat?.outPoint?.txHash?.replace(/^0x/i, '').toLowerCase();
    if (!tx) return [];
    const res = [];
    for (const c of S.cats) {
      if (sameCat(c, cat)) continue;
      const pa = nonZeroBytes(c.parentA) ? toHex(c.parentA).toLowerCase() : '';
      const pb = nonZeroBytes(c.parentB) ? toHex(c.parentB).toLowerCase() : '';
      if (pa === tx || pb === tx) {
        res.push(c);
      }
    }
    return res;
  }
  
  async function openFamilyTreeSheet(cat) {
    openSheet(`
      ${sheetHead(pick('家族树手账画报', 'Family Tree Poster'))}
      <div class="postcard-preview-box" id="ft-preview">
        <div class="sk" style="width:260px;height:346px;border-radius:20px"></div>
      </div>
      <p class="tiny" style="text-align:center;margin:4px 0 0">${pick('将爸妈、主角小猫与宝宝们排成一页可珍藏的家族画报', 'A keepsake poster of parents, this kitty, and its kittens')}</p>
      <div class="sheet-actions">
        <button class="btn" id="ft-back">${pick('返回手账', 'Back')}</button>
        <button class="btn primary" id="ft-dl"><svg class="ic"><use href="#i-camera"/></svg>${pick('保存家族画报', 'Save Poster')}</button>
      </div>`);
    const body = $('#sheet-body');
    let latestUrl = '';
    body.querySelector('#ft-back').onclick = () => { playTap(); openCat(cat); };
  
    const parents = hasParents(cat)
      ? (await resolveParents(cat).catch(() => [])).map((x) => ({ dna: x.cat.dna, name: nameOf(x.cat) }))
      : [];
    const children = findChildrenOf(cat).map((c) => ({ dna: c.dna, name: nameOf(c), generation: c.generation }));
    try {
      latestUrl = await renderFamilyTreePostcardDataUrl({
        cat: { dna: cat.dna, name: nameOf(cat), genLabel: genLong(cat.generation || 0) },
        parents,
        children,
        houseName: S.account?.houseName || pick('暖暖猫舍', 'Warm Cattery'),
      });
      const host = body.querySelector('#ft-preview');
      if (host) host.innerHTML = `<img src="${latestUrl}" alt="${pick('家族树手账画报', 'Family Tree Poster')}">`;
    } catch {
      const host = body.querySelector('#ft-preview');
      if (host) host.innerHTML = `<p class="tiny">${pick('画报生成失败，请重试一下', 'Failed to generate poster, please retry')}</p>`;
    }
    body.querySelector('#ft-dl').onclick = () => {
      if (!latestUrl) return;
      playSuccess();
      triggerPngDownload(latestUrl, `${pick('暖暖猫舍-家族树', 'CellCat-FamilyTree')}-${nameOf(cat)}.png`);
      toast(pick('家族树手账画报已保存', 'Family tree poster saved'));
    };
  }
  
  async function openDuoPhotoSheet(neighborHouse, neighborCat) {
    if (!S.cats.length) return toast(pick('先领养一只属于你的小猫再来合拍吧', 'Adopt a kitty first before taking a duo photo!'), true);
    let myPick = getWindowCats()[0] || S.cats[0];
    let curScene = 'picnic';
    let latestUrl = '';
  
    const renderSheet = async () => {
      openSheet(`
        ${sheetHead(pick('闺蜜双猫合影拍立得', 'Duo Kitty Polaroid'))}
        <div class="postcard-preview-box" id="duo-preview">
          <div class="sk" style="width:260px;height:346px;border-radius:20px"></div>
        </div>
        <div class="sec-mini"><h4>${pick('选择合影场景', 'Choose Scene')}</h4></div>
        <div class="scene-grid" id="duo-scenes">
          ${DUO_SCENES.map((s) => `<button type="button" class="scene-opt ${curScene === s.id ? 'on' : ''}" data-sc="${s.id}">${isEn() ? s.nameEn : s.name}</button>`).join('')}
        </div>
        <div class="sec-mini"><h4>${pick('选择出镜的自家小猫', 'Choose Your Kitty')}</h4></div>
        <div class="pick-strip" id="duo-cats"></div>
        <div class="sheet-actions">
          <button class="btn" id="duo-copy">${pick('复制合影文案', 'Copy Caption')}</button>
          <button class="btn primary" id="duo-dl"><svg class="ic"><use href="#i-camera"/></svg>${pick('保存高清合影', 'Save Photo')}</button>
        </div>`);
      const body = $('#sheet-body');
      const strip = body.querySelector('#duo-cats');
      S.cats.slice(0, 16).forEach((c) => {
        const it = el(`<button class="pick ${sameCat(c, myPick) ? 'on' : ''}" type="button">${catArt(c.dna, 64)}<span>${nameOf(c)}</span></button>`);
        it.onclick = () => { playTap(); myPick = c; renderSheet(); };
        strip.appendChild(it);
      });
      body.querySelectorAll('[data-sc]').forEach((b) => {
        b.onclick = () => { playTap(); curScene = b.dataset.sc; renderSheet(); };
      });
  
      const host = body.querySelector('#duo-preview');
      try {
        latestUrl = await renderDuoPostcardDataUrl({
          catA: { dna: myPick.dna, name: nameOf(myPick) },
          catB: { dna: neighborCat.dna, name: nameOf(neighborCat) },
          houseA: S.account?.houseName || pick('我的小屋', 'My Cattery'),
          houseB: neighborHouse.houseName || pick('闺蜜小屋', 'Friend’s Cattery'),
          scene: curScene,
        });
        if (host) host.innerHTML = `<img src="${latestUrl}" alt="${pick('闺蜜双猫合影', 'Duo Kitty Polaroid')}">`;
      } catch {
        if (host) host.innerHTML = `<p class="tiny">${pick('生成合影失败，请重试一下', 'Failed to generate photo, please retry')}</p>`;
      }
  
      body.querySelector('#duo-dl').onclick = () => {
        if (!latestUrl) return;
        playSuccess();
        triggerPngDownload(latestUrl, `${pick('暖暖猫舍-合影', 'CellCat-Duo')}-${nameOf(myPick)}-${nameOf(neighborCat)}.png`);
        toast(pick('闺蜜双猫合影已保存，快发给好朋友吧', 'Duo photo saved! Share it with your friend'));
      };
      body.querySelector('#duo-copy').onclick = async () => {
        const txt = isEn()
          ? `Took "${nameOf(myPick)}" over to "${neighborHouse.houseName}" to hang out with "${nameOf(neighborCat)}"! The best afternoons are sunbathing with a friend's kitty.`
          : `今天带我家「${nameOf(myPick)}」去「${neighborHouse.houseName}」找「${nameOf(neighborCat)}」贴贴合影啦！最好的午后，就是和闺蜜的小猫一起晒太阳。`;
        try {
          await navigator.clipboard.writeText(txt);
          playSuccess();
          toast(pick('合影文案已复制', 'Caption copied'));
        } catch {
          toast(txt);
        }
      };
    };
    await renderSheet();
  }
  return {
    hasParents, nonZeroBytes,
    resolveParents, resolvePedigree, jumpToTraitSearch, findChildrenOf,
    openFamilyTreeSheet, openDuoPhotoSheet,
  };
}
