// 欢迎页与内测邀请码入住/回家流程。从 game.js 拆出，宿主能力全部注入，
// 便于在 Node 里做接线测试；S 通过 getState() 传入，避免在模块里复制状态定义。

import { expectedWaitSec } from './wait.js';
import { isEn, pick, toggleLang } from './i18n.js';
import { solvePowClient } from './pow-client.js';

const LAST_HOUSE_KEY = 'cellcat_last_house_v1';

function readLastHouse() {
  try {
    const raw = localStorage.getItem(LAST_HOUSE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (obj && typeof obj.code === 'string' && obj.code.trim()) {
      return { code: obj.code.trim(), houseName: String(obj.houseName || '').trim() };
    }
  } catch {
    // ignore
  }
  return null;
}

function saveLastHouse(code, houseName = '') {
  if (!code) return;
  try {
    localStorage.setItem(LAST_HOUSE_KEY, JSON.stringify({ code: String(code).trim(), houseName: String(houseName || '').trim() }));
  } catch {
    // ignore
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function createEntryUI({
  $, el, getState,
  catArt, bindPettable, shortHouseCode, escHtml,
  openSheet, closeSheet, bindPinToggle,
  apiJson, connectAccount, connectDevAccount, confetti, toast,
  freeAdoptLimitOf, paidAdoptTotalOf, adoptPriceText, fmtD,
  createSignersController, refreshCccWallets, isRealCccSigner, connectCccSigner, signCccMessage,
}) {
  const S = getState();

  // 迎新钻石在后台上链确认（服务端为避免反代 60s 超时不再阻塞 join/login 响应），
  // 所以这里等到真正到账再进主界面，避免玩家一进来就看到 0 钻石而困惑。
  const FUND_POLL_MS = 1500;
  const FUND_WAIT_MAX_MS = 180_000;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function waitForStarterFunded(token, { onTick } = {}) {
    const deadline = Date.now() + FUND_WAIT_MAX_MS;
    for (;;) {
      try {
        const st = await apiJson('/api/auth/fund-status', { token });
        if (st?.funded) return { funded: true };
        if (st?.rateLimited) {
          return { funded: false, rateLimited: true, retryAfterSec: Number(st.retryAfterSec) || 0 };
        }
      } catch (e) {
        // 会话失效就没必要干等了；网络抖动按“继续等”处理，超时后再提示玩家重新回家
        if (/登录已失效|expired|invalid/i.test(e?.message || '')) return { funded: false };
      }
      if (Date.now() >= deadline) return { funded: false };
      onTick?.();
      await sleep(FUND_POLL_MS);
    }
  }

  /* ------------------------------ 欢迎 / 公测自助入住与回家 ------------------------------ */

  function viewWelcome() {
    const pb = S.cfg?.publicBeta;
    const starterD = S.cfg?.beta?.starterDiamonds || 500;
    const publicOpen = !S.devMode && Boolean(pb?.enabled) && Number(pb?.remainingSlots || 0) > 0;
    const publicFull = !S.devMode && Boolean(pb?.enabled) && Number(pb?.remainingSlots || 0) <= 0;
    const lastHouse = !S.devMode ? readLastHouse() : null;

    const pillText = S.devMode
      ? pick('本地调试 · 体验猫舍', 'Local Dev · Demo Cattery')
      : publicOpen
        ? pick(`公测开放中 · 剩余 ${pb.remainingSlots}/${pb.maxSlots} 席 · 送 ${starterD} 钻`, `Open Beta · ${pb.remainingSlots}/${pb.maxSlots} slots left · ${starterD} 💎`)
        : publicFull
          ? pick(`本批公测名额已满（${pb.maxSlots}/${pb.maxSlots}）`, `Current beta batch full (${pb.maxSlots}/${pb.maxSlots})`)
          : pick('好友内测 · 赠送迎新钻石', 'Friends Beta · Free Starter Diamonds');

    const primaryBtnText = S.devMode
      ? pick(`选择体验小屋（${S.devAccounts.length} 个本地钱包）`, `Choose Demo House (${S.devAccounts.length} local wallets)`)
      : publicOpen
        ? pick('免费领一间猫舍入住', 'Claim a Free Cattery')
        : pick('输入邀请码 / 小屋码进入', 'Enter Invite / House Code');

    const returnCardHtml = lastHouse
      ? `<div class="beta-return-card">
          <div class="beta-return-text">
            <strong>${pick('这台设备已有猫舍啦', 'Cattery found on this device')}</strong>
            <small>${escHtml(lastHouse.houseName || pick('我的暖暖小屋', 'My Cattery'))} · <code>${escHtml(lastHouse.code)}</code></small>
          </div>
          <button type="button" class="btn sm primary js-return-home" data-code="${escHtml(lastHouse.code)}">${pick('直接回家', 'Sign In')}</button>
        </div>`
      : '';

    const wrap = el(`
      <div class="welcome">
        <div style="display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap">
          <span class="welcome-pill"><i></i>${pillText}</span>
          <button type="button" class="welcome-pill js-lang" style="cursor:pointer;background:var(--surface);color:var(--ink);border:1px solid var(--line)" aria-label="${pick('Switch to English', '切换中文')}">${isEn() ? '🌐 中文' : '🌐 EN'}</button>
        </div>
        <div class="welcome-art-wrap pet-stage">
          <div class="welcome-art" title="${pick('点一点摸摸我', 'Tap to pet me')}">
            ${catArt(S.heroDna, 182)}
          </div>
          <span class="pet-hint">${pick('点一点小猫，跟它打个招呼', 'Tap the kitty to say hi')}</span>
        </div>
        <h1>${pick('欢迎来到暖暖猫舍', 'Welcome to Warm Cattery')}</h1>
        <p class="lead">${pick('每一只小猫都有独一无二的花色与小脾气，<br>两只小伙伴还能孕育出意想不到的新宝宝。', 'Every kitty has unique traits and personality,<br>and any pair can breed surprising new kittens.')}</p>
        <div class="welcome-steps">
          <div class="wstep">
            <span class="b"><svg class="ic"><use href="#i-paw"/></svg></span>
            <span><b>${pick('领养小猫', 'Adopt a Kitty')}</b><small>${adoptPriceText ? adoptPriceText() : pick(`前 ${freeAdoptLimitOf()} 只免领养费，之后每只 ${fmtD(paidAdoptTotalOf())} 钻`, `First ${freeAdoptLimitOf()} fee-free, then ${fmtD(paidAdoptTotalOf())} 💎 each`)}</small></span>
          </div>
          <div class="wstep">
            <span class="b"><svg class="ic"><use href="#i-egg"/></svg></span>
            <span><b>${pick('暖窝繁育', 'Cozy Breeding')}</b><small>${pick('两只小猫结伴产蛋，静待破壳惊喜', 'Pair two kitties to lay an egg & hatch a surprise')}</small></span>
          </div>
          <div class="wstep">
            <span class="b"><svg class="ic"><use href="#i-store"/></svg></span>
            <span><b>${pick('逛逛集市', 'Browse Market')}</b><small>${pick('带走邻居家的心仪小猫，告别也能返还钻石', 'Adopt from neighbors, or send kitties traveling for a diamond refund')}</small></span>
          </div>
        </div>
        ${returnCardHtml}
        <details class="welcome-faq">
          <summary>${publicOpen ? pick('公测怎么玩？需要邀请码吗？', 'How to join the open beta?') : pick('没有邀请码？先看这里', 'No invite code? Read here')}</summary>
          <p>${publicOpen
            ? pick('公测期间无需邀请码，点下方按钮起个小屋名并设好暗号即可免费入住！入住后会生成你的专属 8 位门牌码，请记得复制保存，换手机时凭门牌码 + 暗号就能回家。', 'No invite code needed during open beta! Tap below to name your cattery and set a PIN. You will receive a personal 8-character house code to sign back in on any device.')
            : pick('邀请码由服主或好友发放，形如 7K4P-9X2M；拿到后点上方按钮输入即可开始。老朋友用原门牌码 + 暗号可以直接回家。', 'Invite codes (like 7K4P-9X2M) are shared by the host or friends. Returning players can enter their original code + PIN to come home.')}</p>
        </details>
        <button class="btn primary wide js-connect">${primaryBtnText}</button>
        ${publicOpen ? `<button class="btn ghost wide js-invite-code">${pick('已有小屋码 / 邀请码？点此回家或兑换', 'Have a house / invite code? Sign in')}</button>` : ''}
        <button class="btn ghost wide js-ccc-connect">${pick('连接 CCC 钱包（JoyID / MetaMask 等）', 'Connect CCC Wallet (JoyID / MetaMask)')}</button>
        <button class="btn ghost wide js-help">${pick('先翻翻 1 分钟玩法小册子', 'Read the 1-Min Guidebook')}</button>
        <p class="tiny">${S.devMode ? pick('本地调试模式：直接切换 20 个预置 devnet 钱包', 'Local dev mode: switch between 20 preset devnet wallets') : pick(`公测期间免费赠送 ${starterD} 迎新钻石，无任何真实花费`, `Includes ${starterD} free beta starter diamonds — no real cost`)}</p>
      </div>`);
    const langBtn = wrap.querySelector('.js-lang');
    if (langBtn) langBtn.onclick = () => toggleLang();
    bindPettable(wrap.querySelector('.welcome-art-wrap'), wrap.querySelector('.welcome-art'), S.heroDna);
    return wrap;
  }

  function openEntrySheet(prefillCode = '') {
    if (S.devMode) return openDevAccounts();
    if (prefillCode) return openInviteSheet(prefillCode);
    const pb = S.cfg?.publicBeta;
    if (pb?.enabled && Number(pb?.remainingSlots || 0) > 0) {
      return openPublicJoinSheet();
    }
    return openInviteSheet('');
  }

  function openPublicJoinSheet() {
    const starterD = S.cfg?.beta?.starterDiamonds || 500;
    const pb = S.cfg?.publicBeta || {};
    const lastHouse = readLastHouse();
    const etaLabel = () => pick(`约 ${expectedWaitSec} 秒`, `~${expectedWaitSec}s`);

    const returnBanner = lastHouse
      ? `<div class="beta-return-card compact">
          <div class="beta-return-text">
            <strong>${pick('你在这台设备已有小屋', 'Existing cattery on this device')}</strong>
            <small>${escHtml(lastHouse.houseName || pick('我的暖暖小屋', 'My Cattery'))} · <code>${escHtml(lastHouse.code)}</code></small>
          </div>
          <button type="button" class="btn sm ghost" id="pub-return-btn">${pick('去回家', 'Sign In')}</button>
        </div>`
      : '';

    const renderSuccessCard = (res, { rateLimited = false, retryAfterSec = 0 } = {}) => {
      const code = res.code || res.account?.code || '';
      const gift = res.starterDiamonds || starterD;
      const waitMin = Math.max(1, Math.ceil((retryAfterSec || 60) / 60));
      openSheet(`
        <div class="sheet-head">
          <h3>${pick('小屋已搭好啦！', 'Your Cattery Is Ready!')}</h3>
          <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
        </div>
        <div class="invite-pill"><svg class="ic"><use href="#i-sparkle"/></svg>${rateLimited
          ? pick(`小屋已保留 · 迎新钻石排队发放中（约 ${waitMin} 分钟内补发）`, `Cattery saved · Starter diamonds queued (~${waitMin} min)`)
          : pick(`欢迎入住「${escHtml(res.account.houseName)}」· 已到账 ${gift} 钻石`, `Welcome to "${escHtml(res.account.houseName)}" · ${gift} 💎 ready`)}</div>
        <div class="beta-code-box">
          <span class="beta-code-label">${pick('你的专属门牌码（请务必复制或截图保存）', 'Your Personal House Code (copy or screenshot to save)')}</span>
          <div class="beta-code-row">
            <code class="beta-code-val" id="pub-saved-code">${escHtml(code)}</code>
            <button type="button" class="btn sm primary" id="pub-copy-code">${pick('复制门牌码', 'Copy Code')}</button>
          </div>
          <small>${pick('换手机、清理微信缓存或退出登录后，凭「门牌码 + 你刚设的小屋暗号」即可找回全部小猫。', 'Use this code + your PIN to return from any device or after clearing browser cache.')}</small>
        </div>
        <div class="sheet-actions">
          <button class="btn primary wide" id="pub-enter-game">${pick('我已保存，推门见小猫', 'Saved — Enter Cattery')}</button>
        </div>`);

      const body = $('#sheet-body');
      const copyBtn = body.querySelector('#pub-copy-code');
      const enterBtn = body.querySelector('#pub-enter-game');
      copyBtn.onclick = async () => {
        const ok = await copyText(code);
        copyBtn.textContent = ok ? pick('已复制 ✓', 'Copied ✓') : pick('请手动长按复制', 'Copy manually');
        if (ok && toast) toast(pick(`已复制专属门牌码 ${code}`, `Copied house code ${code}`));
      };
      enterBtn.onclick = async () => {
        enterBtn.disabled = true;
        closeSheet(true);
        const ok = await connectAccount(res.account, res.sessionToken, {
          welcomeToast: rateLimited
            ? pick(`欢迎入住「${res.account.houseName}」！迎新钻石排队发放中，稍后刷新会自动到账`, `Welcome to "${res.account.houseName}"! Starter diamonds are queued and will arrive shortly.`)
            : pick(`欢迎入住「${res.account.houseName}」，已送上 ${gift} 钻石！点「领养小猫」开始吧`, `Welcome to "${res.account.houseName}"! Claimed ${gift} 💎. Tap Adopt to begin!`),
        });
        if (ok) confetti(32);
      };
    };

    openSheet(`
      <div class="sheet-head">
        <h3>${pick('公测免费领一间猫舍', 'Claim a Free Beta Cattery')}</h3>
        <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
      </div>
      <div class="invite-pill"><svg class="ic"><use href="#i-sparkle"/></svg>${pick(`本批剩余 ${pb.remainingSlots ?? '?'} / ${pb.maxSlots ?? 50} 席 · 入住即送 ${starterD} 钻石`, `${pb.remainingSlots ?? '?'} / ${pb.maxSlots ?? 50} slots left · ${starterD} Starter 💎`)}</div>
      ${returnBanner}
      <div class="field">
        <label for="pub-name">${pick('给你的小屋起个名字（集市里邻居会看到）', 'Name your cattery (visible to neighbors)')}</label>
        <input class="text-input" id="pub-name" type="text" maxlength="16" placeholder="${pick('例如 小明的猫窝', 'e.g. Mochi Haven')}" />
      </div>
      <div class="field">
        <label for="pub-pin">${pick('设置小屋暗号（4~6 位数字即可）', 'Set a house PIN (4–6 digits recommended)')}</label>
        <div class="pin-wrap">
          <input class="text-input" id="pub-pin" type="password" inputmode="numeric" maxlength="12" placeholder="${pick('换手机时凭专属门牌码 + 暗号回家', 'Used with your house code to sign back in')}" />
          <button class="pin-eye" type="button" data-pin-toggle="pub-pin">${pick('显示', 'Show')}</button>
        </div>
      </div>
      <div class="field">
        <label for="pub-pin2">${pick('再次确认小屋暗号', 'Confirm your house PIN')}</label>
        <div class="pin-wrap">
          <input class="text-input" id="pub-pin2" type="password" inputmode="numeric" maxlength="12" placeholder="${pick('再输入一次避免手误哦', 'Re-enter PIN to confirm')}" />
          <button class="pin-eye" type="button" data-pin-toggle="pub-pin2">${pick('显示', 'Show')}</button>
        </div>
      </div>
      <p class="invite-tip" id="pub-tip">${pick(`点击入住后会自动完成 1~2 秒防刷验证并在链上创建小屋（共约 <b>${etaLabel()}</b>），期间请勿刷新或关闭页面。`, `Tapping below runs a quick 1–2s anti-bot check and creates your cattery on-chain (~<b>${etaLabel()}</b>). Please keep this page open.`)}</p>
      <div class="invite-wait" id="pub-wait" hidden>
        <span class="invite-spin" aria-hidden="true"></span>
        <div class="invite-wait-body">
          <strong id="pub-wait-title">${pick('正在完成轻度安全验证（约 1~2 秒）…', 'Running quick anti-bot check (~1–2s)…')}</strong>
          <small id="pub-wait-sub">${pick('验证通过后会自动搭建小屋并发送迎新钻石', 'Your cattery and starter diamonds will be created right after')}</small>
        </div>
      </div>
      <div class="beta-code-box compact" id="pub-live-code" hidden>
        <span class="beta-code-label">${pick('你的专属门牌码已生成（可先复制保存）', 'Your house code is ready (copy to save)')}</span>
        <div class="beta-code-row">
          <code class="beta-code-val" id="pub-live-code-val"></code>
          <button type="button" class="btn sm ghost" id="pub-live-copy">${pick('复制', 'Copy')}</button>
        </div>
      </div>
      <div class="invite-err" id="pub-err" hidden></div>
      <div class="sheet-actions">
        <button class="btn primary wide" id="pub-ok">${pick(`推门入住并领取 ${starterD} 钻石`, `Move In & Claim ${starterD} 💎`)}</button>
      </div>
      <div style="text-align:center;margin-top:8px">
        <button type="button" class="btn ghost sm" id="pub-use-invite">${pick('已有小屋码或邀请码？点此登录 / 兑换', 'Already have a code? Sign in here')}</button>
      </div>`);

    const body = $('#sheet-body');
    bindPinToggle(body);
    const nameInp = body.querySelector('#pub-name');
    const pinInp = body.querySelector('#pub-pin');
    const pin2Inp = body.querySelector('#pub-pin2');
    const errEl = body.querySelector('#pub-err');
    const tipEl = body.querySelector('#pub-tip');
    const waitEl = body.querySelector('#pub-wait');
    const waitTitle = body.querySelector('#pub-wait-title');
    const waitSub = body.querySelector('#pub-wait-sub');
    const liveCodeBox = body.querySelector('#pub-live-code');
    const liveCodeVal = body.querySelector('#pub-live-code-val');
    const liveCopyBtn = body.querySelector('#pub-live-copy');
    const closeBtn = body.querySelector('[data-close]');
    const okBtn = body.querySelector('#pub-ok');
    const useInviteBtn = body.querySelector('#pub-use-invite');
    const returnBtn = body.querySelector('#pub-return-btn');

    if (returnBtn && lastHouse?.code) {
      returnBtn.onclick = () => openInviteSheet(lastHouse.code);
    }
    useInviteBtn.onclick = () => openInviteSheet('');
    setTimeout(() => nameInp.focus(), 60);

    const showErr = (msg) => {
      errEl.textContent = msg;
      errEl.hidden = !msg;
    };

    const setBusy = (busy) => {
      S.sheetLocked = busy;
      okBtn.disabled = busy;
      nameInp.disabled = busy;
      pinInp.disabled = busy;
      pin2Inp.disabled = busy;
      useInviteBtn.disabled = busy;
      if (returnBtn) returnBtn.disabled = busy;
      if (closeBtn) closeBtn.disabled = busy;
      tipEl.hidden = busy;
      waitEl.hidden = !busy;
    };

    const finishPublicJoin = async (res, onTick) => {
      const result = await waitForStarterFunded(res.sessionToken, { onTick });
      if (result.funded) {
        S.sheetLocked = false;
        renderSuccessCard(res, { rateLimited: false });
        return;
      }
      if (result.rateLimited) {
        S.sheetLocked = false;
        renderSuccessCard(res, { rateLimited: true, retryAfterSec: result.retryAfterSec });
        return;
      }
      S.sheetLocked = false;
      setBusy(false);
      okBtn.textContent = pick('重试等待钻石到账', 'Retry Diamond Check');
      okBtn.onclick = () => { setBusy(true); finishPublicJoin(res, onTick); };
      showErr(pick(`迎新钻石确认稍慢，小屋（${res.code}）已为你保留；请保存上方门牌码，稍后再点重试或用门牌码+暗号回家`, `Starter diamonds are still confirming. Your cattery (${res.code}) is saved—copy your code above and retry shortly.`));
    };

    const submit = async () => {
      const houseName = nameInp.value.trim();
      const pin = pinInp.value.trim();
      const pin2 = pin2Inp.value.trim();
      if (!houseName) return showErr(pick('给你的小屋起个好听的名字吧', 'Please enter a cattery name'));
      if (pin.length < 4) return showErr(pick('小屋暗号请设 4~12 位（推荐 4~6 位数字）', 'PIN must be 4–12 characters (4–6 digits recommended)'));
      if (pin !== pin2) return showErr(pick('两次输入的暗号不一致，请点「显示」核对一下哦', 'PINs do not match — tap Show to double-check'));
      showErr('');
      setBusy(true);

      let timer = null;
      try {
        // 第 1 步：拉取一次性轻量 PoW 挑战并在客户端求解
        okBtn.textContent = pick('安全验证中…', 'Verifying…');
        waitTitle.textContent = pick('正在完成轻度安全验证（约 1~2 秒）…', 'Running quick anti-bot check (~1–2s)…');
        waitSub.textContent = pick('无需手动操作，验证通过后自动创建小屋', 'Automatic check — creating your cattery next');
        const ch = await apiJson('/api/auth/pow-challenge', { method: 'POST', body: {}, token: '' });
        const nonce = await solvePowClient(ch.salt, ch.difficulty);

        // 第 2 步：提交公测自助入住
        const startedAt = Date.now();
        const updateWait = () => {
          const sec = Math.floor((Date.now() - startedAt) / 1000);
          okBtn.textContent = pick(`链上初始化中（已等待 ${sec}s）…`, `Initializing on-chain (${sec}s)…`);
          if (sec < Math.max(2, Math.round(expectedWaitSec * 0.2))) {
            waitTitle.textContent = pick('正在搭建专属小屋并发送迎新钻石…', 'Building your cattery & sending starter diamonds…');
          } else if (sec < Math.max(5, Math.round(expectedWaitSec * 0.7))) {
            waitTitle.textContent = pick('迎新钻石已上链，正在等待测试网区块确认…', 'Starter diamonds sent — waiting for block confirmation…');
          } else {
            waitTitle.textContent = pick('区块即将确认，马上就能推门进屋啦…', 'Block confirming soon — almost ready…');
          }
          waitSub.innerHTML = pick(`已等待 <b>${sec} 秒</b> · 预计${etaLabel()}，请勿刷新或关闭页面`, `Elapsed <b>${sec}s</b> · Est. ${etaLabel()}, please don’t refresh`);
        };
        updateWait();
        timer = setInterval(updateWait, 1000);

        const res = await apiJson('/api/auth/public-join', {
          method: 'POST',
          body: { houseName, pin, challengeId: ch.challengeId, nonce },
          token: '',
        });
        clearInterval(timer);
        timer = null;

        // 立即记录本机门牌码与最新公测余量
        if (res.code) {
          saveLastHouse(res.code, res.account?.houseName || houseName);
          liveCodeVal.textContent = res.code;
          liveCodeBox.hidden = false;
          liveCopyBtn.onclick = async () => {
            const copied = await copyText(res.code);
            liveCopyBtn.textContent = copied ? pick('已复制 ✓', 'Copied ✓') : pick('复制失败', 'Failed');
            if (copied && toast) toast(pick(`已复制专属门牌码 ${res.code}`, `Copied house code ${res.code}`));
          };
        }
        if (res.publicBeta && S.cfg) {
          S.cfg.publicBeta = { ...(S.cfg.publicBeta || {}), ...res.publicBeta };
        }

        await finishPublicJoin(res, updateWait);
      } catch (e) {
        if (timer) clearInterval(timer);
        setBusy(false);
        showErr(e.message || pick('入住失败，请稍后再试', 'Setup failed, please try again'));
        okBtn.textContent = pick(`推门入住并领取 ${starterD} 钻石`, `Move In & Claim ${starterD} 💎`);
      }
    };

    okBtn.onclick = submit;
    pinInp.onkeydown = (e) => { if (e.key === 'Enter') pin2Inp.focus(); };
    pin2Inp.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  }
  
  function openDevAccounts() {
    const current = S.info?.address;
    openSheet(`
      <div class="sheet-head"><h3>${pick('选择一间体验小屋', 'Choose a Demo House')}</h3>
        <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
      </div>
      <p class="tiny" style="margin:-4px 0 4px">${pick(`仅本机直连 ?dev=1 可用：自由切换 ${S.devAccounts.length} 个预置 devnet 钱包，互逛集市随时切回。`, `Local ?dev=1 mode: switch freely among ${S.devAccounts.length} preset devnet wallets.`)}</p>
    `);
    const body = $('#sheet-body');
    const list = el('<div class="acct-list"></div>');
    S.devAccounts.forEach((a, i) => {
      const on = current && a.address === current;
      const item = el(`<button class="acct ${on ? 'on' : ''}">
        <span class="av">${i + 1}</span>
        <span>${pick(`${i + 1} 号暖暖小屋`, `Cozy House #${i + 1}`)}${on ? pick(' · 当前', ' · Active') : ''}</span>
        <small>${shortHouseCode(a.address)}</small>
      </button>`);
      item.onclick = () => {
        closeSheet();
        connectDevAccount(i);
      };
      list.appendChild(item);
    });
    body.appendChild(list);
  }
  
  function openInviteSheet(prefillCode = '') {
    const starterD = S.cfg?.beta?.starterDiamonds || 500;
  
    const renderStepCode = (initial = '') => {
      openSheet(`
        <div class="sheet-head"><h3>${pick('凭邀请码进入猫舍', 'Enter with Invite Code')}</h3>
          <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
        </div>
        <p class="tiny" style="margin:-4px 0 6px">${pick('新朋友输入服主发给你的邀请码即可领一间小屋；换手机回家的老朋友输入原邀请码也能直接找回小猫。', 'New players: enter your invite code to claim a cattery. Returning players: use your original code to sign back in.')}</p>
        <div class="field">
          <label for="invite-code">${pick('专属邀请码', 'Invite Code')}</label>
          <input class="text-input code-input" id="invite-code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${pick('例如 7K4P-9X2M', 'e.g. 7K4P-9X2M')}" value="${escHtml(initial)}" />
        </div>
        <div class="invite-err" id="invite-err" hidden></div>
        <div class="sheet-actions">
          <button class="btn" data-close>${pick('先看看', 'Cancel')}</button>
          <button class="btn primary" id="invite-next">${pick('下一步', 'Next')}</button>
        </div>`);
  
      const body = $('#sheet-body');
      const inp = body.querySelector('#invite-code');
      const errEl = body.querySelector('#invite-err');
      const nextBtn = body.querySelector('#invite-next');
      setTimeout(() => inp.focus(), 60);
  
      const showErr = (msg) => {
        errEl.textContent = msg;
        errEl.hidden = !msg;
      };
  
      const goNext = async () => {
        const code = inp.value.trim();
        if (!code) return showErr(pick('请先输入你的邀请码哦', 'Please enter your invite code first'));
        showErr('');
        nextBtn.disabled = true;
        nextBtn.textContent = pick('核对中…', 'Checking…');
        try {
          const res = await apiJson('/api/auth/check', { method: 'POST', body: { code }, token: '' });
          if (res.status === 'new') {
            renderStepJoin(res);
          } else {
            renderStepLogin(res);
          }
        } catch (e) {
          showErr(e.message || pick('邀请码核对失败，请稍后再试', 'Failed to verify invite code, please try again'));
          nextBtn.disabled = false;
          nextBtn.textContent = pick('下一步', 'Next');
        }
      };
  
      nextBtn.onclick = goNext;
      inp.onkeydown = (e) => { if (e.key === 'Enter') goNext(); };
    };
  
    // 预计等待统一来自 wait.js（区块间隔 × 当前等待参数），不再写死 devnet / 测试网魔法数字
    const etaLabel = () => pick(`约 ${expectedWaitSec} 秒`, `~${expectedWaitSec}s`);
  
    const renderStepJoin = (info) => {
      const gift = info.starterDiamonds || starterD;
      openSheet(`
        <div class="sheet-head">
          <button class="sheet-back" id="inv-back" aria-label="${pick('返回', 'Back')}"><svg class="ic"><use href="#i-chevron"/></svg>${pick('重填码', 'Edit Code')}</button>
          <h3>${pick('布置你的暖暖小屋', 'Set Up Your Cattery')}</h3>
          <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
        </div>
        <div class="invite-pill"><svg class="ic"><use href="#i-sparkle"/></svg>${pick(`邀请码 ${escHtml(info.code)} · 入住即送 ${gift} 钻石`, `Code ${escHtml(info.code)} · ${gift} Starter 💎`)}</div>
        <div class="field">
          <label for="join-name">${pick('给你的小屋起个名字（集市里邻居会看到）', 'Name your cattery (visible to neighbors)')}</label>
          <input class="text-input" id="join-name" type="text" maxlength="16" placeholder="${pick('例如 小明的猫窝', 'e.g. Mochi Haven')}" value="${escHtml(info.suggestedName || '')}" />
        </div>
        <div class="field">
          <label for="join-pin">${pick('设置小屋暗号（4~6 位数字即可）', 'Set a house PIN (4–6 digits recommended)')}</label>
          <div class="pin-wrap">
            <input class="text-input" id="join-pin" type="password" inputmode="numeric" maxlength="12" placeholder="${pick('换手机时凭邀请码 + 暗号回家', 'Used with invite code to sign back in')}" />
            <button class="pin-eye" type="button" data-pin-toggle="join-pin">${pick('显示', 'Show')}</button>
          </div>
        </div>
        <div class="field">
          <label for="join-pin2">${pick('再次确认小屋暗号', 'Confirm your house PIN')}</label>
          <div class="pin-wrap">
            <input class="text-input" id="join-pin2" type="password" inputmode="numeric" maxlength="12" placeholder="${pick('再输入一次避免手误哦', 'Re-enter PIN to confirm')}" />
            <button class="pin-eye" type="button" data-pin-toggle="join-pin2">${pick('显示', 'Show')}</button>
          </div>
        </div>
        <p class="invite-tip" id="join-tip">${pick(`首次入住需在链上创建小屋并确认迎新钻石，预计等待 <b>${etaLabel()}</b>，期间请耐心稍候、勿刷新或关闭页面。`, `First-time setup creates your cattery on-chain and sends starter diamonds (~<b>${etaLabel()}</b>). Please keep this page open.`)}</p>
        <div class="invite-wait" id="join-wait" hidden>
          <span class="invite-spin" aria-hidden="true"></span>
          <div class="invite-wait-body">
            <strong id="join-wait-title">${pick('正在搭建专属小屋并发送迎新钻石…', 'Building your cattery & sending starter diamonds…')}</strong>
            <small id="join-wait-sub">${pick(`已等待 <b>0 秒</b> · 预计${etaLabel()}，请勿刷新或关闭页面`, `Elapsed <b>0s</b> · Est. ${etaLabel()}, please don’t refresh`)}</small>
          </div>
        </div>
        <div class="invite-err" id="invite-err" hidden></div>
        <div class="sheet-actions">
          <button class="btn primary wide" id="join-ok">${pick(`推门入住并领取 ${gift} 钻石`, `Move In & Claim ${gift} 💎`)}</button>
        </div>`);
  
      const body = $('#sheet-body');
      bindPinToggle(body);
      const nameInp = body.querySelector('#join-name');
      const pinInp = body.querySelector('#join-pin');
      const pin2Inp = body.querySelector('#join-pin2');
      const errEl = body.querySelector('#invite-err');
      const tipEl = body.querySelector('#join-tip');
      const waitEl = body.querySelector('#join-wait');
      const waitTitle = body.querySelector('#join-wait-title');
      const waitSub = body.querySelector('#join-wait-sub');
      const backBtn = body.querySelector('#inv-back');
      const closeBtn = body.querySelector('[data-close]');
      const okBtn = body.querySelector('#join-ok');
      backBtn.onclick = () => renderStepCode(info.code);
      setTimeout(() => (nameInp.value ? pinInp.focus() : nameInp.focus()), 60);
  
      const showErr = (msg) => {
        errEl.textContent = msg;
        errEl.hidden = !msg;
      };
  
      const setBusy = (busy) => {
        S.sheetLocked = busy;
        okBtn.disabled = busy;
        nameInp.disabled = busy;
        pinInp.disabled = busy;
        pin2Inp.disabled = busy;
        backBtn.disabled = busy;
        if (closeBtn) closeBtn.disabled = busy;
        tipEl.hidden = busy;
        waitEl.hidden = !busy;
      };

      // 到账前一直停留在入住等待态；只有确认拿到迎新钻石才关闭弹窗进主界面。
      const finishJoin = async (res, onTick) => {
        saveLastHouse(info.code, res.account?.houseName || '');
        const result = await waitForStarterFunded(res.sessionToken, { onTick });
        if (!result.funded) {
          S.sheetLocked = false;
          setBusy(false);
          okBtn.textContent = pick('重试等待钻石到账', 'Retry Diamond Check');
          okBtn.onclick = () => { setBusy(true); finishJoin(res, onTick); };
          showErr(result.rateLimited
            ? pick('当前入住人数较多，迎新钻石排队发放中，系统会自动补发；请稍后再点重试或用邀请码+暗号回家', 'Starter diamonds are queued due to high traffic and will be sent automatically. Please retry shortly.')
            : pick('迎新钻石确认稍慢，系统会自动补发；请稍后再点一次，或关闭后用邀请码+暗号回家', 'Starter diamonds are still confirming on-chain. Please retry in a moment or sign in again with your code + PIN.'));
          return;
        }
        S.sheetLocked = false;
        closeSheet(true);
        const ok = await connectAccount(res.account, res.sessionToken, {
          welcomeToast: pick(`欢迎入住「${res.account.houseName}」，已送上 ${res.starterDiamonds || gift} 钻石！点「领养小猫」开始吧`, `Welcome to "${res.account.houseName}"! Claimed ${res.starterDiamonds || gift} 💎. Tap Adopt to begin!`),
        });
        if (ok) {
          confetti(32);
          // 清理 URL 里的 ?code=，避免刷新重复带参
          if (location.search.includes('code=')) {
            history.replaceState(null, '', location.pathname);
          }
        }
      };

      const submit = async () => {
        const houseName = nameInp.value.trim();
        const pin = pinInp.value.trim();
        const pin2 = pin2Inp.value.trim();
        if (!houseName) return showErr(pick('给你的小屋起个好听的名字吧', 'Please enter a cattery name'));
        if (pin.length < 4) return showErr(pick('小屋暗号请设 4~12 位（推荐 4~6 位数字）', 'PIN must be 4–12 characters (4–6 digits recommended)'));
        if (pin !== pin2) return showErr(pick('两次输入的暗号不一致，请点「显示」核对一下哦', 'PINs do not match — tap Show to double-check'));
        showErr('');
        setBusy(true);
  
        const startedAt = Date.now();
        const updateWait = () => {
          const sec = Math.floor((Date.now() - startedAt) / 1000);
          okBtn.textContent = pick(`链上初始化中（已等待 ${sec}s）…`, `Initializing on-chain (${sec}s)…`);
          if (sec < Math.max(2, Math.round(expectedWaitSec * 0.2))) {
            waitTitle.textContent = pick('正在搭建专属小屋并发送迎新钻石…', 'Building your cattery & sending starter diamonds…');
          } else if (sec < Math.max(5, Math.round(expectedWaitSec * 0.7))) {
            waitTitle.textContent = pick('迎新钻石已上链，正在等待测试网区块确认…', 'Starter diamonds sent — waiting for block confirmation…');
          } else if (sec < Math.round(expectedWaitSec * 1.5)) {
            waitTitle.textContent = pick('区块即将确认，马上就能推门进屋啦…', 'Block confirming soon — almost ready…');
          } else {
            waitTitle.textContent = pick('测试网当前出块稍慢，仍在持续确认中…', 'Network is a bit slow right now — still confirming…');
          }
          waitSub.innerHTML = pick(`已等待 <b>${sec} 秒</b> · 预计${etaLabel()}，请勿刷新或关闭页面`, `Elapsed <b>${sec}s</b> · Est. ${etaLabel()}, please don’t refresh`);
        };
        updateWait();
        const timer = setInterval(updateWait, 1000);
  
        try {
          const res = await apiJson('/api/auth/join', {
            method: 'POST',
            body: { code: info.code, houseName, pin },
            token: '',
          });
          clearInterval(timer);
          // 入住已建好档案，但钻石在后台发放：等真正到账再进主界面
          await finishJoin(res, updateWait);
        } catch (e) {
          clearInterval(timer);
          setBusy(false);
          showErr(e.message || pick('入住失败，请稍后再试', 'Setup failed, please try again'));
          okBtn.textContent = pick(`推门入住并领取 ${gift} 钻石`, `Move In & Claim ${gift} 💎`);
        }
      };
  
      okBtn.onclick = submit;
      pinInp.onkeydown = (e) => { if (e.key === 'Enter') pin2Inp.focus(); };
      pin2Inp.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
    };
  
    const renderStepLogin = (info) => {
      openSheet(`
        <div class="sheet-head">
          <button class="sheet-back" id="inv-back" aria-label="${pick('返回', 'Back')}"><svg class="ic"><use href="#i-chevron"/></svg>${pick('重填码', 'Edit Code')}</button>
          <h3>${pick('欢迎回家', 'Welcome Home')}</h3>
          <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
        </div>
        <div class="invite-pill"><svg class="ic"><use href="#i-home"/></svg>${escHtml(info.houseName)} · ${escHtml(info.code)}</div>
        <div class="field">
          <label for="login-pin">${pick('输入你的小屋暗号', 'Enter your house PIN')}</label>
          <div class="pin-wrap">
            <input class="text-input" id="login-pin" type="password" inputmode="numeric" maxlength="12" placeholder="${pick('输入入住时设的小屋暗号', 'Enter the PIN you set on sign-up')}" />
            <button class="pin-eye" type="button" data-pin-toggle="login-pin">${pick('显示', 'Show')}</button>
          </div>
        </div>
        <div class="invite-wait" id="login-wait" hidden>
          <span class="invite-spin" aria-hidden="true"></span>
          <div class="invite-wait-body">
            <strong>${pick('正在补发并确认迎新钻石…', 'Confirming starter diamonds…')}</strong>
            <small id="login-wait-sub">${pick(`已等待 <b>2 秒</b> · 预计${etaLabel()}，请勿刷新或关闭页面`, `Elapsed <b>2s</b> · Est. ${etaLabel()}, please don’t refresh`)}</small>
          </div>
        </div>
        <div class="invite-err" id="invite-err" hidden></div>
        <p class="tiny">${pick('忘记暗号了？直接找服主帮你一键重置即可，小猫都在屋里好好的。', 'Forgot your PIN? Ask the host to reset it—your kitties are safe inside.')}</p>
        <div class="sheet-actions">
          <button class="btn primary wide" id="login-ok">${pick('推门回家', 'Enter Cattery')}</button>
        </div>`);
  
      const body = $('#sheet-body');
      bindPinToggle(body);
      const pinInp = body.querySelector('#login-pin');
      const errEl = body.querySelector('#invite-err');
      const waitEl = body.querySelector('#login-wait');
      const waitSub = body.querySelector('#login-wait-sub');
      const backBtn = body.querySelector('#inv-back');
      const closeBtn = body.querySelector('[data-close]');
      const okBtn = body.querySelector('#login-ok');
      backBtn.onclick = () => renderStepCode(info.code);
      setTimeout(() => pinInp.focus(), 60);
  
      const showErr = (msg) => {
        errEl.textContent = msg;
        errEl.hidden = !msg;
      };
  
      const submit = async () => {
        const pin = pinInp.value.trim();
        if (!pin) return showErr(pick('请输入你的小屋暗号哦', 'Please enter your house PIN'));
        showErr('');
        S.sheetLocked = true;
        okBtn.disabled = true;
        pinInp.disabled = true;
        backBtn.disabled = true;
        if (closeBtn) closeBtn.disabled = true;
        okBtn.textContent = pick('开门中…', 'Opening…');
  
        const startedAt = Date.now();
        const timer = setInterval(() => {
          const sec = Math.floor((Date.now() - startedAt) / 1000);
          if (sec >= 2) {
            waitEl.hidden = false;
            okBtn.textContent = pick(`链上初始化中（已等待 ${sec}s）…`, `Initializing on-chain (${sec}s)…`);
            waitSub.innerHTML = pick(`已等待 <b>${sec} 秒</b> · 预计${etaLabel()}，请勿刷新或关闭页面`, `Elapsed <b>${sec}s</b> · Est. ${etaLabel()}, please don’t refresh`);
          }
        }, 1000);
  
        try {
          const res = await apiJson('/api/auth/login', {
            method: 'POST',
            body: { code: info.code, pin },
            token: '',
          });
          clearInterval(timer);
          // 补发迎新钻石也等到账后再进主界面，别让老朋友进门看到 0 钻石
          saveLastHouse(info.code, res.account?.houseName || info.houseName || '');
          waitEl.hidden = false;
          const result = await waitForStarterFunded(res.sessionToken, {
            onTick: () => {
              const sec = Math.floor((Date.now() - startedAt) / 1000);
              okBtn.textContent = pick(`确认迎新钻石中（已等待 ${sec}s）…`, `Confirming starter diamonds (${sec}s)…`);
              waitSub.innerHTML = pick(`已等待 <b>${sec} 秒</b> · 预计${etaLabel()}，请勿刷新或关闭页面`, `Elapsed <b>${sec}s</b> · Est. ${etaLabel()}, please don’t refresh`);
            },
          });
          if (!result.funded) {
            S.sheetLocked = false;
            waitEl.hidden = true;
            showErr(result.rateLimited
              ? pick('当前入住人数较多，迎新钻石排队发放中，请稍后再点「推门回家」', 'Starter diamonds are queued due to high traffic. Please try again shortly.')
              : pick('迎新钻石确认稍慢，系统会自动补发；请稍后再点「推门回家」', 'Starter diamonds are still confirming. Please try again in a moment.'));
            okBtn.disabled = false;
            pinInp.disabled = false;
            backBtn.disabled = false;
            if (closeBtn) closeBtn.disabled = false;
            okBtn.textContent = pick('推门回家', 'Enter Cattery');
            return;
          }
          S.sheetLocked = false;
          closeSheet(true);
          await connectAccount(res.account, res.sessionToken);
          if (location.search.includes('code=')) {
            history.replaceState(null, '', location.pathname);
          }
        } catch (e) {
          clearInterval(timer);
          S.sheetLocked = false;
          waitEl.hidden = true;
          showErr(e.message || pick('回家失败，请稍后再试', 'Sign-in failed, please try again'));
          okBtn.disabled = false;
          pinInp.disabled = false;
          backBtn.disabled = false;
          if (closeBtn) closeBtn.disabled = false;
          okBtn.textContent = pick('推门回家', 'Enter Cattery');
        }
      };
  
      okBtn.onclick = submit;
      pinInp.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
    };
  
    renderStepCode(prefillCode);
  }
  async function openCccConnectSheet() {
    if (!createSignersController || !refreshCccWallets || !connectCccSigner || !signCccMessage) {
      toast(pick('当前环境未加载 CCC 钱包模块', 'CCC wallet module is unavailable'), true);
      return;
    }
    if (!S.client) {
      toast(pick('链节点尚未连接，请稍后重试', 'Chain client is not ready yet'), true);
      return;
    }

    const pb = S.cfg?.publicBeta;
    const starterD = S.cfg?.beta?.starterDiamonds || 500;
    const publicOpen = Boolean(pb?.enabled) && Number(pb?.remainingSlots || 0) > 0;

    openSheet(`
      <div class="sheet-head">
        <h3>${pick('连接 CCC 钱包', 'Connect CCC Wallet')}</h3>
        <button class="sheet-x" data-close aria-label="${pick('关闭', 'Close')}"><svg class="ic"><use href="#i-x"/></svg></button>
      </div>
      <div class="invite-pill"><svg class="ic"><use href="#i-sparkle"/></svg>${publicOpen
        ? pick(`公测开放中 · 首次连接送 ${starterD} 迎新钻石（剩余 ${pb.remainingSlots}/${pb.maxSlots} 席）`, `Open Beta · First connection claims ${starterD} 💎 (${pb.remainingSlots}/${pb.maxSlots} slots left)`)
        : pick('支持 JoyID、MetaMask、OKX、UniSat、UTXO Global 等多链钱包，与浏览器私钥模式完全共存', 'Supports JoyID, MetaMask, OKX, UniSat, UTXO Global & more — coexists with browser private-key accounts')}</div>
      <div class="field">
        <label for="ccc-house-name">${pick('小屋名字（仅首次入住使用，留空自动生成）', 'Cattery Name (first visit only, optional)')}</label>
        <input class="text-input" id="ccc-house-name" type="text" maxlength="16" placeholder="${pick('例如 CCC 小猫窝', 'e.g. CCC Haven')}" />
      </div>
      <div class="ccc-status" id="ccc-status" hidden></div>
      <div class="ccc-wallet-list" id="ccc-wallet-list">
        <div class="ccc-loading">${pick('正在扫描可用钱包…', 'Scanning available wallets…')}</div>
      </div>
      <details class="ccc-more-wallets" id="ccc-more-wallets" hidden>
        <summary>${pick('未检测到扩展？查看可安装钱包', 'Not installed? View supported wallets')}</summary>
        <div class="ccc-wallet-list compact" id="ccc-dummy-list"></div>
      </details>
    `);

    const body = $('#sheet-body');
    const listEl = body.querySelector('#ccc-wallet-list');
    const moreEl = body.querySelector('#ccc-more-wallets');
    const dummyEl = body.querySelector('#ccc-dummy-list');
    const statusEl = body.querySelector('#ccc-status');
    const nameInput = body.querySelector('#ccc-house-name');
    const controller = createSignersController();
    let busy = false;

    const setStatus = (msg, isErr = false) => {
      if (!statusEl) return;
      statusEl.hidden = !msg;
      statusEl.textContent = msg || '';
      statusEl.className = `ccc-status${isErr ? ' is-err' : ''}`;
    };

    const cleanup = () => {
      try { controller.disconnect(); } catch { /* ignore */ }
    };
    body.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', cleanup, { once: true });
    });

    const connectWithSigner = async (wallet, signerInfo) => {
      if (busy) return;
      busy = true;
      setStatus(pick(`正在连接 ${wallet.name} (${signerInfo.name})…`, `Connecting ${wallet.name} (${signerInfo.name})…`));
      listEl.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        const info = await connectCccSigner(signerInfo.signer);
        setStatus(pick('请在钱包中签名以验证小屋身份…', 'Please sign the login message in your wallet…'));
        const ch = await apiJson('/api/auth/ccc-challenge', { method: 'POST', body: {}, token: '' });
        const signature = await signCccMessage(signerInfo.signer, ch.message);

        let powChallengeId = '';
        let powNonce;
        if (publicOpen) {
          try {
            setStatus(pick('正在完成人机校验以领取迎新钻石…', 'Completing quick verification for starter diamonds…'));
            const powCh = await apiJson('/api/auth/pow-challenge', { method: 'POST', body: {}, token: '' });
            if (powCh?.challengeId) {
              powChallengeId = powCh.challengeId;
              powNonce = powCh.difficulty > 0 ? await solvePowClient(powCh.salt, powCh.difficulty) : '0';
            }
          } catch { /* 公测名额满或限流时仍允许正常 CCC 登录，只是不送迎新钻 */ }
        }

        const houseName = String(nameInput?.value || '').trim();
        const res = await apiJson('/api/auth/ccc-login', {
          method: 'POST',
          token: '',
          body: {
            challengeId: ch.challengeId,
            address: info.address,
            signature,
            houseName,
            ...(powChallengeId ? { powChallengeId, powNonce } : {}),
          },
        });
        try {
          localStorage.setItem('cellcat_ccc_wallet_v1', JSON.stringify({
            walletName: wallet.name,
            signerName: signerInfo.name,
            address: info.address,
          }));
        } catch { /* ignore */ }

        let fundedWaitResult = null;
        if (res.starterFundedQueued && res.sessionToken) {
          setStatus(pick(`小屋已建立！正在发放 ${res.starterDiamonds || starterD} 迎新钻石，请稍候…`, `Cattery ready! Sending ${res.starterDiamonds || starterD} starter diamonds…`));
          fundedWaitResult = await waitForStarterFunded(res.sessionToken);
        }

        cleanup();
        closeSheet(true);
        const gift = res.starterDiamonds || starterD;
        const ok = await connectAccount(res.account, res.sessionToken, {
          signer: signerInfo.signer,
          welcomeToast: res.isNew
            ? (res.starterFundedQueued
              ? (fundedWaitResult?.rateLimited
                ? pick(`欢迎使用 ${wallet.name} 入住「${res.account.houseName}」！迎新钻石排队发放中`, `Welcome "${res.account.houseName}" via ${wallet.name}! Starter diamonds queued.`)
                : pick(`欢迎使用 ${wallet.name} 入住「${res.account.houseName}」，已送上 ${gift} 迎新钻石！`, `Welcome "${res.account.houseName}" via ${wallet.name}! Claimed ${gift} 💎.`))
              : pick(`欢迎使用 ${wallet.name} 入住「${res.account.houseName}」！`, `Welcome "${res.account.houseName}" via ${wallet.name}!`))
            : pick(`欢迎回到「${res.account.houseName}」（${wallet.name}）`, `Welcome back to "${res.account.houseName}" (${wallet.name})`),
        });
        if (ok && res.isNew) confetti(24);
      } catch (e) {
        setStatus(e?.message || pick('连接或签名失败，请重试', 'Connection or signing failed'), true);
        listEl.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      } finally {
        busy = false;
      }
    };

    const renderWallets = (wallets) => {
      if (!listEl || !body.isConnected) return;
      const realItems = [];
      const dummyItems = [];
      for (const w of wallets || []) {
        const realSigners = (w.signers || []).filter((s) => isRealCccSigner(s.signer));
        const dummySigners = (w.signers || []).filter((s) => !isRealCccSigner(s.signer));
        if (realSigners.length) realItems.push({ wallet: w, signers: realSigners });
        else if (dummySigners.length) dummyItems.push({ wallet: w, signers: dummySigners });
      }

      listEl.innerHTML = '';
      if (!realItems.length) {
        listEl.innerHTML = `<div class="ccc-loading">${pick('暂未检测到本地钱包扩展，可使用 JoyID Passkey 或安装下方钱包。', 'No local wallet extension detected yet.')}</div>`;
      } else {
        for (const { wallet, signers } of realItems) {
          const card = el(`
            <div class="ccc-wallet-item">
              <div class="ccc-wallet-head">
                ${wallet.icon ? `<img class="ccc-wallet-icon" src="${escHtml(wallet.icon)}" alt="" />` : ''}
                <span class="ccc-wallet-name">${escHtml(wallet.name)}</span>
              </div>
              <div class="ccc-signer-badges"></div>
            </div>`);
          const badges = card.querySelector('.ccc-signer-badges');
          for (const s of signers) {
            const btn = el(`<button type="button" class="btn sm ghost ccc-signer-chip">${escHtml(s.name)}</button>`);
            btn.onclick = () => connectWithSigner(wallet, s);
            badges.appendChild(btn);
          }
          listEl.appendChild(card);
        }
      }

      if (dummyEl && moreEl) {
        dummyEl.innerHTML = '';
        moreEl.hidden = dummyItems.length === 0;
        for (const { wallet, signers } of dummyItems) {
          const card = el(`
            <div class="ccc-wallet-item is-dummy">
              <div class="ccc-wallet-head">
                ${wallet.icon ? `<img class="ccc-wallet-icon" src="${escHtml(wallet.icon)}" alt="" />` : ''}
                <span class="ccc-wallet-name">${escHtml(wallet.name)}</span>
              </div>
              <div class="ccc-signer-badges"></div>
            </div>`);
          const badges = card.querySelector('.ccc-signer-badges');
          for (const s of signers) {
            const btn = el(`<button type="button" class="btn sm ghost ccc-signer-chip">${escHtml(s.name)}</button>`);
            btn.onclick = () => s.signer.connect();
            badges.appendChild(btn);
          }
          dummyEl.appendChild(card);
        }
      }
    };

    try {
      await refreshCccWallets(controller, S.client, renderWallets);
    } catch (e) {
      setStatus(e?.message || pick('扫描钱包失败', 'Failed to scan wallets'), true);
    }
  }

  return { viewWelcome, openEntrySheet, openPublicJoinSheet, openDevAccounts, openInviteSheet, openCccConnectSheet };
}
