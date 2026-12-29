import { derive, genesis, traitsOf, toHex, fromHex, randomBytes, shiftSeed, sameDna } from './gene.js';
import { renderCat } from './art5/cat.js';
import { LOCI, lociChecksum } from './loci.js';
import { listCats, tipNumber, shortHex } from './chain.js';
import { ccc, createClient, signerFromPrivateKey, signerFromJoyId, walletInfo, mintCat } from './wallet.js';
import { meltCat, signListCat, sendListCat, cancelListing, buyListing, breed as chainBreed, hatch as chainHatch } from './actions.js';
import { effectiveCooldownEnd } from './tx-builder.js';
import { blocksToMs, fmtWait } from './wait.js';

const $ = (s) => document.querySelector(s);
const escHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const state = {
  dna: randomBytes(),
  a: randomBytes(),
  b: randomBytes(),
  c: null,
  seed: randomBytes(),
};

/* ------------------------------- 渲染 ------------------------------- */

function paint(el, dna, size = 200) {
  el.innerHTML = renderCat(dna, { size });
}

function paintTraits(dna) {
  const { list, rarity, rareCount } = traitsOf(dna);
  const grid = $('#trait-grid');
  grid.innerHTML = list.map((t) => {
    const isText = t.kind === 'text';
    return `<div class="trait ${isText ? 'text-only' : ''}">
      <div class="trait-name">${t.zh}</div>
      <div class="trait-val">
        <span class="dom">${t.dom}</span>
        <span class="rec" title="隐性基因">${t.rec}</span>
      </div>
      <span class="tier ${t.tier.cls}">${t.tier.zh}</span>
    </div>`;
  }).join('');

  $('#cat-meta').innerHTML = `
    <span>稀有度 <b>${rarity}</b></span>
    <span>非普通性状 <b>${rareCount}</b>/32</span>
    <span>DNA <b>${toHex(dna).slice(0, 10)}…</b></span>`;
}

function loadMain(dna) {
  state.dna = dna;
  paint($('#cat-main'), dna, 260);
  paintTraits(dna);
  $('#dna-input').value = '0x' + toHex(dna);
  location.hash = 'cat=' + toHex(dna);
}

/* ------------------------------- 繁育 ------------------------------- */

function breed() {
  state.c = derive(state.a, state.b, state.seed);
  paint($('#cat-a'), state.a, 150);
  paint($('#cat-b'), state.b, 150);
  paint($('#cat-c'), state.c, 150);
  $('#dna-a').value = '0x' + toHex(state.a);
  $('#dna-b').value = '0x' + toHex(state.b);
  $('#dna-c').value = '0x' + toHex(state.c);
  $('#seed-input').value = '0x' + toHex(state.seed);
}

function batch() {
  const n = 24;
  const box = $('#batch');
  box.innerHTML = '';
  const seen = new Map();
  for (let k = 0; k < n; k++) {
    const seed = shiftSeed(state.seed, k + 1);
    const dna = derive(state.a, state.b, seed);
    const t = traitsOf(dna);
    const dup = [...seen.values()].filter((d) => sameDna(d, dna)).length;
    seen.set(k, dna);
    const el = document.createElement('div');
    el.className = 'roll';
    el.innerHTML = `${renderCat(dna, { size: 96 })}
      <div class="roll-meta"><span>${t.rarity}</span><span>${t.rareCount}x</span></div>`;
    el.title = '0x' + toHex(dna);
    el.addEventListener('click', () => {
      state.seed = seed;
      loadMain(dna);
      breed();
    });
    box.appendChild(el);
  }
  $('#batch-note').textContent = `${n} 个不同熵下的后代分布 — 点任意一只把它载入上方猫舍`;
}

/* ------------------------------- 事件 ------------------------------- */

$('#btn-random').onclick = () => loadMain(genesis(randomBytes()));
$('#btn-apply').onclick = () => {
  try {
    loadMain(fromHex($('#dna-input').value));
  } catch (e) {
    $('#dna-input').classList.add('bad');
    $('#cat-meta').innerHTML = `<span class="err">${e.message}</span>`;
  }
};
$('#btn-copy').onclick = async () => {
  await navigator.clipboard.writeText('0x' + toHex(state.dna));
  $('#btn-copy').textContent = '已复制';
  setTimeout(() => ($('#btn-copy').textContent = '复制 DNA'), 1200);
};
$('#btn-sim-breed').onclick = () => {
  state.seed = fromHex($('#seed-input').value);
  breed();
};
$('#btn-reroll').onclick = () => {
  state.seed = randomBytes();
  breed();
};
$('#btn-batch').onclick = batch;

for (const [id, key] of [['#dna-a', 'a'], ['#dna-b', 'b']]) {
  $(id).addEventListener('change', (e) => {
    try {
      state[key] = fromHex(e.target.value);
      e.target.classList.remove('bad');
      breed();
    } catch (err) {
      e.target.classList.add('bad');
    }
  });
}

document.addEventListener('input', (e) => {
  if (e.target.id === 'dna-input') e.target.classList.remove('bad');
});

/* ------------------------------- 链上猫舍 ------------------------------- */

let devCfg = null;

/* 本地记录按地址隔离：同一个浏览器切账户时，不能看到别人的蛋和挂单 */
const storeKey = (name) => `cellcat.${name}.${wallet?.info?.address ?? 'anon'}`;
const loadStore = (name) => {
  try {
    let v = JSON.parse(localStorage.getItem(storeKey(name)) || '[]');
    if (typeof v === 'string') v = JSON.parse(v); // 兼容早期被双编码的数据
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const saveStore = (name, v) =>
  localStorage.setItem(storeKey(name), typeof v === 'string' ? v : JSON.stringify(v));

async function initChain() {
  const panel = $('#chain');
  try {
    const res = await fetch('./devnet.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('no config');
    devCfg = await res.json();
  } catch {
    panel.hidden = true; // 没有部署信息就整个面板不显示
    return;
  }

  panel.hidden = false;
  const sel = $('#chain-account');
  sel.innerHTML = devCfg.accounts
    .map((a, i) => `<option value="${i}">${a.label} · ${a.address.slice(-6)}</option>`)
    .join('');
  sel.onchange = loadChain;
  $('#btn-chain-refresh').onclick = loadChain;
  initWallet();
  loadChain();
  renderListings();
  loadMarket();
}

let chainCats = [];
let chainTip = 0n;

async function loadChain() {
  const status = $('#chain-status');
  const grid = $('#chain-grid');
  const acct = devCfg.accounts[Number($('#chain-account').value)] ?? devCfg.accounts[0];

  status.textContent = '读取中…';
  status.className = 'chain-status';
  try {
    const [cats, tip] = await Promise.all([
      listCats(devCfg.rpc, acct.lock, devCfg.cat.codeHash, { cfgHash: devCfg.config?.scriptHash }),
      tipNumber(devCfg.rpc),
    ]);

    status.innerHTML = `<span class="ok">${cats.length} 只</span> · tip ${tip} · ${devCfg.network}`;
    grid.innerHTML = '';
    chainCats = cats;
    chainTip = BigInt(tip);

    if (!cats.length) {
      grid.innerHTML = `<div class="hint">这个地址名下还没有猫。跑一次 <code>node scripts/devnet.mjs</code> 就有了。</div>`;
      renderBreedBar();
      return;
    }

    for (const cat of cats) {
      const el = document.createElement('div');
      el.className = 'chain-card';
      const cdEnd = effectiveCooldownEnd(cat, devCfg?.config?.params || {});
      const cooling = tip < cdEnd;
      const ready = !cooling && cat.breedCount < 8;
      el.innerHTML = `
        ${renderCat(cat.dna, { size: 150 })}
        <div class="chain-meta">
          <b>${escHtml(cat.nickname || '无名')}</b>
          <span>Gen ${cat.generation} · ${cat.breedCount}/8 次</span>
          <span>DNA ${shortHex(toHex(cat.dna), 8)}</span>
          <span class="${ready ? 'ready' : cooling ? 'cooling' : ''}">
            ${cooling ? `冷却到 #${cdEnd}` : ready ? '可繁殖' : '已达上限'}
          </span>
        </div>
        <div class="card-actions">
          <button data-act="list">挂单</button>
          <button data-act="melt" class="danger">熔猫</button>
        </div>`;
      el.title = '0x' + toHex(cat.dna);
      el.querySelector('[data-act="list"]').onclick = (e) => {
        e.stopPropagation();
        onList(cat);
      };
      el.querySelector('[data-act="melt"]').onclick = (e) => {
        e.stopPropagation();
        onMelt(cat);
      };
      el.onclick = () => loadMain(cat.dna);
      grid.appendChild(el);
    }

    renderBreedBar();
    renderListings();
  } catch (e) {
    status.innerHTML = `<span class="bad">✗ ${escHtml(e.message)}</span>`;
    grid.innerHTML = '';
  }
}

/* ------------------------------ 猫的链上操作 ------------------------------ */

const needWallet = () => {
  if (!wallet) {
    $('#chain-status').innerHTML = '<span class="bad">先选一个签名器</span>';
    return false;
  }
  return true;
};

async function onMelt(cat) {
  if (!needWallet()) return;
  if (!confirm(`熔掉「${cat.nickname || '这只猫'}」？\nDNA 会永久消失，capacity 退回你的地址。`)) return;
  $('#chain-status').textContent = '熔猫中…';
  try {
    const tx = await meltCat({ client: walletClient.client, signer: wallet.signer, cfg: devCfg, cat });
    $('#chain-status').innerHTML = `<span class="ok">已熔掉</span> ${shortHex(tx, 8)}`;
    loadChain();
    refreshWallet();
  } catch (e) {
    $('#chain-status').innerHTML = `<span class="bad">✗ ${e.message}</span>`;
  }
}

async function onList(cat) {
  if (!needWallet()) return;
  const input = prompt('挂单价格（CKB）：', '100');
  if (!input) return;
  const ckb = Number(input);
  if (!(ckb > 0)) return;

  $('#chain-status').textContent = '挂单中…';
  try {
    const priceShannon = BigInt(Math.round(ckb * 1e8));
    const { tx, txHash } = await signListCat({
      client: walletClient.client,
      signer: wallet.signer,
      cfg: devCfg,
      cat,
      priceShannon,
    });

    // 先落盘再广播：这样即使广播失败/页面刷新，挂单记录也还在
    const listings = loadStore('listings');
    listings.unshift({
      txHash,
      outPoint: { txHash, index: 0 },
      typeArgs: cat.typeArgs,
      raw: Array.from(cat.raw),
      capacity: String(cat.capacity),
      price: priceShannon.toString(),
      sellerLock: {
        codeHash: wallet.info.lock.codeHash,
        hashType: wallet.info.lock.hashType,
        args: wallet.info.lock.args,
      },
      dna: Array.from(cat.dna),
      nickname: cat.nickname,
    });
    saveStore('listings', JSON.stringify(listings.slice(0, 50)));
    // 广播到共享挂单板，别的浏览器才看得见
    fetch('/listings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'add', item: listings[0] }),
    }).catch(() => {});

    await sendListCat({ client: walletClient.client, tx });
    $('#chain-status').innerHTML = `<span class="ok">已挂单 ${ckb} CKB</span> ${shortHex(txHash, 8)}`;
    loadChain();
    renderListings();
  } catch (e) {
    $('#chain-status').innerHTML = `<span class="bad">✗ ${e.message}</span>`;
    renderListings();
  }
}

/* -------------------------------- 挂单列表 -------------------------------- */

async function renderListings() {
  const box = $('#listings');
  if (!box) return;
  let items = loadStore('listings');

  // 自愈：猫可能已经被别人买走了，本地记录要能发现并清掉
  if (walletClient && wallet && items.length) {
    try {
      const alive = [];
      for (const l of items) {
        const cell = await walletClient.client
          .getCellLive({ txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index) }, false)
          .catch(() => undefined);
        if (cell) alive.push(l);
      }
      if (alive.length !== items.length) {
        items = alive;
        saveStore('listings', items);
      }
    } catch {
      /* 查询失败就不剪枝 */
    }
  }

  if (!items.length) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = items
    .map(
      (l, i) => `<div class="egg">
        <div>
          <b>${escHtml(l.nickname || '无名')}</b>
          <span>${(Number(l.price) / 1e8).toFixed(0)} CKB · ${shortHex(ccc.hexFrom(Uint8Array.from(l.dna)), 8)}</span>
        </div>
        <button class="btn small" data-cancel="${i}">撤单</button>
      </div>`
    )
    .join('');
  box.querySelectorAll('[data-cancel]').forEach((btn) => {
    btn.onclick = () => onCancel(items[Number(btn.dataset.cancel)]);
  });
}

async function onCancel(l) {
  if (!needWallet()) return;
  $('#chain-status').textContent = '撤单中…';
  try {
    const listing = {
      outPoint: { txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index ?? 0) },
      typeArgs: l.typeArgs,
      raw: Uint8Array.from(l.raw),
      capacity: BigInt(l.capacity),
    };
    await cancelListing({ client: walletClient.client, signer: wallet.signer, cfg: devCfg, listing });
    const items = loadStore('listings').filter((x) => x.txHash !== l.txHash);
    saveStore('listings', JSON.stringify(items));
    fetch('/listings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'remove', key: `${l.outPoint.txHash}:${l.outPoint.index}` }),
    }).catch(() => {});
    $('#chain-status').innerHTML = '<span class="ok">已撤单</span>';
    loadChain();
    renderListings();
  } catch (e) {
    $('#chain-status').innerHTML = `<span class="bad">✗ ${e.message}</span>`;
  }
}

/* ---------------------------------- 市场 ---------------------------------- */

async function loadMarket() {
  const panel = $('#market');
  const status = $('#market-status');
  const grid = $('#market-grid');
  panel.hidden = false;
  status.textContent = '读取中…';
  try {
    const res = await fetch('/listings', { cache: 'no-store' });
    const items = await res.json();
    status.innerHTML = `<span class="ok">${items.length} 条挂单</span>`;
    grid.innerHTML = '';

    if (!items.length) {
      grid.innerHTML = '<div class="hint">还没有人挂单。在你的猫上点「挂单」试试。</div>';
      return;
    }

    for (const l of items) {
      const el = document.createElement('div');
      el.className = 'chain-card';
      const dna = Uint8Array.from(l.dna);
      const price = (Number(l.price) / 1e8).toFixed(0);
      el.innerHTML = `
        ${renderCat(dna, { size: 150 })}
        <div class="chain-meta">
          <b>${escHtml(l.nickname || '无名')}</b>
          <span>${price} CKB</span>
          <span>DNA ${shortHex(toHex(dna), 8)}</span>
          <span>卖家 ${escHtml(String(l.sellerLock?.args || '').slice(0, 10))}…</span>
        </div>
        <div class="card-actions"><button data-act="buy">买</button></div>`;
      el.querySelector('[data-act="buy"]').onclick = (e) => {
        e.stopPropagation();
        onBuy(l);
      };
      grid.appendChild(el);
    }
  } catch (e) {
    status.innerHTML = `<span class="bad">✗ ${escHtml(e.message)}</span>`;
  }
}

async function onBuy(l) {
  if (!needWallet()) {
    $('#market-status').innerHTML = '<span class="bad">先在猫舍里选一个签名器</span>';
    return;
  }
  const price = (Number(l.price) / 1e8).toFixed(0);
  if (!confirm(`花 ${price} CKB 买下「${l.nickname || '这只猫'}」？`)) return;

  $('#market-status').textContent = '购买中…';
  try {
    const listing = {
      outPoint: { txHash: l.outPoint.txHash, index: BigInt(l.outPoint.index) },
      typeArgs: l.typeArgs,
      raw: Uint8Array.from(l.raw),
      capacity: BigInt(l.capacity),
      sellerLock: ccc.Script.from(l.sellerLock),
    };
    await buyListing({
      client: walletClient.client,
      signer: wallet.signer,
      cfg: devCfg,
      listing,
      priceShannon: BigInt(l.price),
    });

    await fetch('/listings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'remove', key: `${l.outPoint.txHash}:${l.outPoint.index}` }),
    }).catch(() => {});

    // 本地挂单记录也清掉（同一个浏览器里挂的）
    const local = loadStore('listings').filter(
      (x) => !(x.outPoint.txHash === l.outPoint.txHash && String(x.outPoint.index) === String(l.outPoint.index))
    );
    saveStore('listings', JSON.stringify(local));
    renderListings();
    refreshWallet();

    $('#market-status').innerHTML = `<span class="ok">买到了</span> ${shortHex(l.outPoint.txHash, 8)}`;
    loadMain(Uint8Array.from(l.dna));
    loadChain();
    loadMarket();
  } catch (e) {
    $('#market-status').innerHTML = `<span class="bad">✗ ${e.message}</span>`;
  }
}

/* ---------------------------------- 繁育 ---------------------------------- */

const opKey = (op) => `${op.txHash}:${op.index}`;

function renderBreedBar() {
  const bar = $('#breed-bar');
  if (!bar) return;
  const usable = chainCats.filter((c) => chainTip >= effectiveCooldownEnd(c, devCfg?.config?.params || {}) && c.breedCount < 8);
  bar.hidden = !wallet || usable.length < 2;

  const fill = (sel) => {
    const keep = sel.value;
    sel.innerHTML = usable
      .map((c, i) => `<option value="${i}">${escHtml(c.nickname || '无名')} · Gen${c.generation}</option>`)
      .join('');
    if (keep && Number(keep) < usable.length) sel.value = keep;
  };
  if (!bar.hidden) {
    fill($('#breed-a'));
    fill($('#breed-b'));
    if ($('#breed-b').value === $('#breed-a').value && usable.length > 1) $('#breed-b').value = '1';
  }
  renderEggs();
}

async function onBreed() {
  if (!needWallet()) return;
  const usable = chainCats.filter((c) => chainTip >= effectiveCooldownEnd(c, devCfg?.config?.params || {}) && c.breedCount < 8);
  const a = usable[Number($('#breed-a').value)];
  const b = usable[Number($('#breed-b').value)];
  if (!a || !b || opKey(a.outPoint) === opKey(b.outPoint)) {
    $('#breed-status').innerHTML = '<span class="bad">选两只不同的猫</span>';
    return;
  }

  $('#breed-status').textContent = '繁育中…';
  try {
    const egg = await chainBreed({ client: walletClient.client, signer: wallet.signer, cfg: devCfg, a, b });
    const eggs = loadStore('eggs');
    eggs.unshift({
      txHash: egg.txHash,
      outPoint: { txHash: egg.outPoint.txHash, index: String(egg.outPoint.index) },
      hatchHeight: egg.hatchHeight,
      dnaA: Array.from(egg.dnaA),
      dnaB: Array.from(egg.dnaB),
      parentA: { txHash: egg.parentA.txHash },
      parentB: { txHash: egg.parentB.txHash },
      generation: egg.generation,
    });
    saveStore('eggs', JSON.stringify(eggs.slice(0, 20)));
    $('#breed-status').innerHTML = `<span class="ok">产蛋 #${egg.hatchHeight}</span>`;
    loadChain();
    renderEggs();
  } catch (e) {
    $('#breed-status').innerHTML = `<span class="bad">✗ ${e.message}</span>`;
  }
}

function renderEggs() {
  const box = $('#eggs');
  if (!box) return;
  const eggs = loadStore('eggs');
  if (!eggs.length) {
    box.innerHTML = '';
    return;
  }
  const tip = Number(chainTip);
  box.innerHTML = eggs
    .map((e, i) => {
      const ready = tip >= e.hatchHeight;
      const left = Math.max(0, e.hatchHeight - tip);
      return `<div class="egg ${ready ? 'ready' : ''}">
        <div>
          <b>猫蛋 #${e.hatchHeight}</b>
          <span>${ready ? '可以孵化了' : `还要 ${left} 个块（约 ${fmtWait(blocksToMs(left))}）`} · ${shortHex(e.txHash, 8)}</span>
        </div>
        <button class="btn small" data-hatch="${i}" ${ready ? '' : 'disabled'}>孵化</button>
      </div>`;
    })
    .join('');
  box.querySelectorAll('[data-hatch]').forEach((btn) => {
    btn.onclick = () => onHatch(eggs[Number(btn.dataset.hatch)]);
  });
}

async function onHatch(egg) {
  if (!needWallet()) return;
  $('#breed-status').textContent = '孵化中…';
  try {
    const { txHash, dna } = await chainHatch({
      client: walletClient.client,
      signer: wallet.signer,
      cfg: devCfg,
      egg: {
        ...egg,
        outPoint: { txHash: egg.outPoint.txHash, index: BigInt(egg.outPoint.index) },
        dnaA: Uint8Array.from(egg.dnaA),
        dnaB: Uint8Array.from(egg.dnaB),
      },
    });
    const eggs = loadStore('eggs').filter((x) => x.txHash !== egg.txHash);
    saveStore('eggs', JSON.stringify(eggs));
    $('#breed-status').innerHTML = `<span class="ok">孵出来了</span> ${shortHex(txHash, 8)} · DNA ${shortHex(toHex(dna), 8)}`;
    loadMain(dna);
    loadChain();
    renderEggs();
  } catch (e) {
    $('#breed-status').innerHTML = `<span class="bad">✗ ${e.message}</span>`;
  }
}

/* ------------------------------- 钱包 ------------------------------- */

let wallet = null; // { signer, info }

async function initWallet() {
  const sel = $('#wallet-key');
  sel.innerHTML =
    '<option value="">选一个 devnet 账户…</option>' +
    devCfg.accounts.map((a, i) => `<option value="${i}">${a.label}</option>`).join('');

  sel.onchange = async () => {
    const i = sel.value;
    if (i === '') return;
    await connectWith(async (client) => signerFromPrivateKey(client, devCfg.accounts[Number(i)].privateKey));
  };

  $('#btn-joyid').onclick = () =>
    connectWith((client) => signerFromJoyId(client)).catch((e) => {
      $('#wallet-status').innerHTML = `<span class="bad">JoyID 失败：${e.message}</span>`;
    });

  $('#btn-mint').onclick = mint;
  $('#btn-breed').onclick = onBreed;
  $('#btn-market-refresh').onclick = loadMarket;
}

async function connectWith(makeSigner) {
  const status = $('#wallet-status');
  status.textContent = '连接中…';
  try {
    if (!walletClient) walletClient = await createClient(devCfg);
    const signer = await makeSigner(walletClient.client);
    const info = await walletInfo(signer);
    wallet = { signer, info };
    status.innerHTML = `<span class="ok">${info.address.slice(0, 10)}…${info.address.slice(-4)}</span> · ${ccc.fixedPointToString(info.balance)} CKB`;
    $('#btn-mint').disabled = false;
    // 换账户后，蛋和挂单都是另一套
    renderListings();
    renderEggs();
    // 钱包地址就是"我的猫舍"，顺手同步一下列表
    const idx = devCfg.accounts.findIndex((a) => a.address === info.address);
    if (idx >= 0) {
      $('#chain-account').value = String(idx);
      loadChain();
    }
  } catch (e) {
    status.innerHTML = `<span class="bad">✗ ${e.message}</span>`;
    $('#btn-mint').disabled = true;
  }
}

let walletClient = null;

/** 交易之后刷新一下余额 */
async function refreshWallet() {
  if (!wallet) return;
  try {
    const info = await walletInfo(wallet.signer);
    wallet.info = info;
    $('#wallet-status').innerHTML = `<span class="ok">${info.address.slice(0, 10)}…${info.address.slice(-4)}</span> · ${ccc.fixedPointToString(info.balance)} CKB`;
  } catch {
    /* 忽略 */
  }
}

async function mint() {
  const btn = $('#btn-mint');
  const status = $('#wallet-status');
  if (!wallet) return;
  btn.disabled = true;
  status.textContent = '领养中…（等出块）';
  try {
    const { txHash, dna } = await mintCat({ signer: wallet.signer, cfg: devCfg, nickname: 'Adopted' });
    status.innerHTML = `<span class="ok">领养成功</span> ${shortHex(txHash, 8)} · DNA ${shortHex(toHex(dna), 8)}`;
    loadMain(dna);
    loadChain();
    refreshWallet();
  } catch (e) {
    status.innerHTML = `<span class="bad">✗ ${e.message}</span>`;
  } finally {
    btn.disabled = !wallet;
  }
}

/* ------------------------------- 启动 ------------------------------- */

const fromHash = location.hash.match(/cat=([0-9a-fA-F]{64})/);
loadMain(fromHash ? fromHex(fromHash[1]) : genesis(randomBytes()));
breed();
$('#checksum').textContent = 'loci ' + lociChecksum() + ' · ' + LOCI.length + ' loci';
initChain();
