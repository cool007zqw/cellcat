#!/usr/bin/env node
// CellCat 前端 UI 冒烟测试（Playwright / 真实浏览器）
//
// 与 scripts/bots/* 互补：bots 只覆盖共享的链上构造 + HTTP API，
// 本脚本在真浏览器里加载 index.html/game.js，覆盖 DOM 事件、页签、弹窗、
// 移动端布局与 console 错误——这些是 bots 的结构性盲区。
//
// 用法：
//   npm run test:ui                             默认 http://127.0.0.1:5179，9 步快速门禁
//   npm run test:ui -- --deep                   追加挂单/撤单、繁育/孵化、断线恢复（约 5 分钟）
//   node scripts/ui-smoke.mjs --url http://127.0.0.1:5178 --headed
//
// 为避免与持续运行的 bots 争用账号，脚本通过本机管理接口临时生成一个新邀请码，
// 从页面完成入住（因此会真实发一笔链上交易，需要金库余额充足）。

import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function parseArgs(argv) {
  const get = (flag, def) => {
    const i = argv.indexOf(flag);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
  };
  return {
    baseUrl: String(get('--url', 'http://127.0.0.1:5179')).replace(/\/+$/, ''),
    headed: argv.includes('--headed'),
    deep: argv.includes('--deep'),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 用本机 admin token 生成一个专用邀请码 */
async function createInvite(baseUrl) {
  const isTestnet = baseUrl.includes(':5179');
  const dataDir = join(ROOT, isTestnet ? 'testnet/data' : 'data');
  const token = readFileSync(join(dataDir, '.admin-token'), 'utf8').trim();
  const res = await fetch(`${baseUrl}/api/admin/invite/gen`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-token': token },
    body: JSON.stringify({ count: 1, prefix: 'UI', note: 'ui-smoke' }),
  });
  const json = await res.json();
  if (!res.ok || !json.created?.length) throw new Error(`生成邀请码失败 ${res.status}: ${JSON.stringify(json)}`);
  return json.created[0];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = join(ROOT, 'data', 'ui-smoke');
  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  const code = await createInvite(opts.baseUrl);
  const houseName = `UI冒烟${Date.now().toString().slice(-5)}`;
  const pin = '2026';

  console.log(`[ui-smoke] 目标 ${opts.baseUrl} · 临时邀请码 ${code} · 小屋 ${houseName}`);

  const browser = await chromium.launch({ headless: !opts.headed });
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);

  const consoleErrors = [];
  const pageErrors = [];
  let muteConsole = false; // 断线步骤会主动 abort 请求，这类资源错误不算前端 bug
  page.on('console', (msg) => {
    if (!muteConsole && msg.type() === 'error') {
      consoleErrors.push(`${msg.text()} @ ${msg.location()?.url || 'unknown'}`);
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err?.message || String(err)));

  const results = [];
  async function step(name, fn) {
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail: detail || '' });
      console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
      return true;
    } catch (e) {
      results.push({ name, ok: false, detail: e?.message || String(e) });
      console.log(`  ✗ ${name} — ${e?.message || e}`);
      return false;
    }
  }

  const waitPending = async () => {
    // 先等进度条出现再等它消失，避免事务尚未启动时就误判为完成
    await page.locator('#pending:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    await page.locator('#pending[hidden]').waitFor({ state: 'attached', timeout: 180_000 });
  };
  const closeReveal = async () => {
    const ok = page.locator('.reveal [data-act="ok"]');
    if (await ok.isVisible().catch(() => false)) {
      await ok.click();
      await page.locator('.reveal').waitFor({ state: 'detached', timeout: 5_000 });
    }
  };

  try {
    await step('加载首页并渲染欢迎页', async () => {
      await page.goto(opts.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.locator('.welcome .js-connect').waitFor({ state: 'visible', timeout: 30_000 });
      const tabs = await page.locator('#tabs button[data-tab]').count();
      if (tabs !== 4) throw new Error(`底部页签数 ${tabs} != 4`);
      return `4 个页签`;
    });

    await step('通过邀请码从 UI 入住', async () => {
      await page.locator('.welcome .js-connect').click();
      await page.locator('#invite-code').fill(code);
      await page.locator('#invite-next').click();
      await page.locator('#join-name').waitFor({ state: 'visible' });
      await page.locator('#join-name').fill(houseName);
      await page.locator('#join-pin').fill(pin);
      await page.locator('#join-pin2').fill(pin);
      await page.locator('#join-ok').click();
      // 测试网入住要发链上交易，最多等 150 秒
      await page.locator('#sheet[hidden]').waitFor({ state: 'attached', timeout: 150_000 });
      const err = await page.locator('#invite-err').textContent().catch(() => '');
      if (err?.trim()) throw new Error(err.trim());
      await page.locator('#tabs button[data-tab="den"]').waitFor({ state: 'visible' });
      return houseName;
    });

    await step('四个页签可切换且都有内容', async () => {
      const names = {};
      for (const tab of ['den', 'breed', 'market', 'me']) {
        await page.locator(`#tabs button[data-tab="${tab}"]`).click();
        await sleep(350);
        names[tab] = (await page.locator('#view').innerText()).trim().length;
        if (names[tab] < 10) throw new Error(`页签 ${tab} 内容过少 (${names[tab]} 字)`);
      }
      return Object.entries(names).map(([k, v]) => `${k}:${v}`).join(' ');
    });

    await step('从 UI 领养一只小猫', async () => {
      await page.locator('#tabs button[data-tab="den"]').click();
      const adopt = page.locator('.js-adopt').first();
      // 测试网刷新慢时猫舍会短暂停在骨架屏，给足加载时间避免随机失败
      await adopt.waitFor({ state: 'visible', timeout: 30_000 });
      await adopt.click();
      // 若已超免费额度会弹确认页
      const paid = page.locator('#adopt-paid-ok');
      if (await paid.isVisible().catch(() => false)) await paid.click();
      await page.locator('#pending:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
      await page.locator('#pending[hidden]').waitFor({ state: 'attached', timeout: 150_000 });
      await page.locator('.cat-grid .card').first().waitFor({ state: 'visible', timeout: 30_000 });
      const cats = await page.locator('.cat-grid .card').count();
      return `${cats} 只猫`;
    });

    await step('出生演出弹窗可正常关闭', async () => {
      await page.locator('.reveal [data-act="ok"]').waitFor({ state: 'visible', timeout: 15_000 });
      await page.locator('.reveal [data-act="ok"]').click();
      await page.locator('.reveal').waitFor({ state: 'detached', timeout: 5_000 });
      return '先逛逛猫舍';
    });

    await step('点猫卡打开档案并执行陪伴', async () => {
      await page.locator('.cat-grid .card').first().click();
      // 「摸摸」是点猫画，面板里真正按钮是梳毛 / 小鱼干 / 逗猫棒
      await page.locator('#sheet:not([hidden]) [data-care="brush"]').waitFor({ state: 'visible' });
      await page.locator('[data-care="brush"]').click();
      await sleep(600);
      await page.keyboard.press('Escape');
      return '梳毛按钮可用';
    });

    await step('「我」页面回忆子面板可打开', async () => {
      await page.locator('#tabs button[data-tab="me"]').click();
      await sleep(300);
      for (const key of ['album', 'mood-cal', 'neighbors', 'paw-book', 'gifts']) {
        const tile = page.locator(`#view [data-${key}]`);
        await tile.waitFor({ state: 'visible', timeout: 10_000 });
        await tile.click();
        await page.locator('#sheet:not([hidden])').waitFor({ state: 'visible' });
        const text = (await page.locator('#sheet-body').innerText()).trim();
        if (text.length < 5) throw new Error(`子面板 ${key} 内容为空`);
        await page.keyboard.press('Escape');
        await page.locator('#sheet[hidden]').waitFor({ state: 'attached' });
      }
      return '图鉴 / 手账 / 邻居 / 爪印记录 / 礼盒记录';
    });

    if (opts.deep) {
      await step('深潜：再领一只并从 UI 发起繁育', async () => {
        await page.locator('#tabs button[data-tab="den"]').click();
        const adopt2 = page.locator('.js-adopt').first();
        await adopt2.waitFor({ state: 'visible', timeout: 30_000 });
        await adopt2.click();
        const paid = page.locator('#adopt-paid-ok');
        if (await paid.isVisible().catch(() => false)) await paid.click();
        await waitPending();
        await closeReveal();
        await page.locator('.cat-grid .card').nth(1).waitFor({ state: 'visible', timeout: 30_000 });

        await page.locator('#tabs button[data-tab="breed"]').click();
        for (let slot = 0; slot < 2; slot++) {
          await page.locator(`[data-slot="${slot}"]`).click();
          await page.locator('#pick-grid .card').nth(slot).click();
        }
        const go = page.locator('#breed-go');
        await go.waitFor({ state: 'visible' });
        if (await go.isDisabled()) throw new Error('两只猫选好后「去繁育小窝」仍禁用');
        await go.click();
        await waitPending();
        // 猫蛋卡片渲染在「繁育」页，不在猫舍
        await page.locator('.egg-card').first().waitFor({ state: 'visible', timeout: 30_000 });
        return '产下一枚蛋';
      });

      await step('深潜：等孵化窗口并点「迎接小猫」', async () => {
        const btn = page.locator('.egg-card.ready button').first();
        await btn.waitFor({ state: 'visible', timeout: 360_000 });
        if (await btn.isDisabled()) throw new Error('猫蛋已 ready 但按钮仍禁用');
        await btn.click();
        await waitPending();
        await closeReveal();
        await page.locator('#tabs button[data-tab="den"]').click();
        const cats = await page.locator('.cat-grid .card').count();
        if (cats < 3) throw new Error(`孵化后猫数 ${cats} < 3`);
        return `${cats} 只猫`;
      });

      await step('深潜：UI 挂单 → 撤单', async () => {
        await page.locator('#tabs button[data-tab="den"]').click();
        await page.locator('.cat-grid .card').first().click();
        await page.locator('#cat-more-btn').click();
        await page.locator('[data-list]').click();
        await page.locator('#price').waitFor({ state: 'visible' });
        await page.locator('[data-step="5"]').click(); // 步进器联动
        await page.locator('#sheet:not([hidden]) [data-ok]').click();
        await waitPending();
        await page.locator('#tabs button[data-tab="market"]').click();
        await page.locator('[data-f="mine"]').click();
        const mine = page.locator('.mcard.mine').first();
        await mine.waitFor({ state: 'visible', timeout: 20_000 });
        await mine.click();
        await page.locator('[data-mk-cancel]').waitFor({ state: 'visible' });
        await page.locator('[data-mk-cancel]').click();
        await page.locator('#sheet:not([hidden]) [data-ok]').click();
        await waitPending();
        return '挂单与撤单均完成';
      });

      await step('深潜：配置不可达降级页与恢复', async () => {
        const abort = (r) => r.abort();
        await page.route('**/api/config', abort);
        muteConsole = true;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#view .empty').waitFor({ state: 'visible', timeout: 20_000 });
        const text = await page.locator('#view .empty').innerText();
        if (!text.includes('猫舍正在打扫准备中')) throw new Error(`降级文案异常: ${text}`);
        await page.unroute('**/api/config', abort);
        await page.reload({ waitUntil: 'domcontentloaded' });
        // 会话可能自动恢复，直接进猫舍而不显示欢迎页；两种结果都算恢复成功
        await page.locator('#tabs button[data-tab="den"]').waitFor({ state: 'visible', timeout: 30_000 });
        await page.locator('#offline[hidden]').waitFor({ state: 'attached', timeout: 5_000 });
        muteConsole = false;
        return '降级页正常且可恢复';
      });
    }

    await step('移动端视口无横向溢出', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#tabs button[data-tab="den"]').waitFor({ state: 'visible' });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 2) throw new Error(`横向溢出 ${over}px`);
      await page.screenshot({ path: join(outDir, `${stamp}-mobile.png`) });
      return '390×844 正常';
    });

    await step('无 console.error / pageerror', async () => {
      const errs = [...consoleErrors, ...pageErrors];
      if (errs.length) throw new Error(errs.slice(0, 3).join(' | '));
      return '0 条浏览器错误';
    });
  } finally {
    muteConsole = false;
    const failed = results.filter((r) => !r.ok);
    console.log(`\n[ui-smoke] ${results.length - failed.length}/${results.length} 步通过`);
    if (failed.length) {
      console.log('失败步骤：');
      for (const f of failed) console.log(`  - ${f.name}: ${f.detail}`);
    }
    console.log(`[ui-smoke] 截图目录: ${outDir}`);
    await browser.close();
    if (failed.length) process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error('[ui-smoke] 致命异常:', e);
  process.exit(1);
});
