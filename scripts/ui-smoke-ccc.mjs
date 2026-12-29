#!/usr/bin/env node
// CellCat CCC 钱包前端 E2E 冒烟测试（Playwright / 零外部链依赖）
//
// 在隔离的临时目录启动 serve.mjs + mock CKB RPC，在真实 Chromium 中验证：
//   1. 首页渲染 CCC 钱包入口按钮（.js-ccc-connect）
//   2. 点击后正确弹出 CCC 钱包连接面板（#ccc-wallet-list / #ccc-house-name / #ccc-more-wallets）
//   3. 通过 /api/auth/ccc-challenge -> SignerCkbPrivateKey 签名 -> /api/auth/ccc-login 完成登录与 /api/auth/me 校验
//   4. 全程无 console error 与未捕获 pageerror

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { ccc } from '@ckb-ccc/shell';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function startMockRpc() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const handleOne = (item) => {
          if (item.method === 'get_tip_block_number') {
            return { jsonrpc: '2.0', id: item.id ?? 1, result: '0x1234' };
          }
          if (item.method === 'get_tip_header') {
            return {
              jsonrpc: '2.0',
              id: item.id ?? 1,
              result: { number: '0x1234', hash: '0x' + '00'.repeat(32), timestamp: '0x19000000000' },
            };
          }
          if (item.method === 'get_cells_capacity') {
            return {
              jsonrpc: '2.0',
              id: item.id ?? 1,
              result: { capacity: '0x12a05f2000', block_hash: '0x' + '00'.repeat(32), block_number: '0x1234' },
            };
          }
          if (item.method === 'get_cells') {
            return { jsonrpc: '2.0', id: item.id ?? 1, result: { objects: [], last_cursor: '0x' } };
          }
          if (item.method === 'get_live_cell') {
            return { jsonrpc: '2.0', id: item.id ?? 1, result: { cell: null, status: 'unknown' } };
          }
          if (item.method === 'tx_pool_info') {
            return { jsonrpc: '2.0', id: item.id ?? 1, result: { pending: '0x0', proposed: '0x0' } };
          }
          return { jsonrpc: '2.0', id: item.id ?? 1, result: null };
        };
        const out = Array.isArray(parsed) ? parsed.map(handleOne) : handleOne(parsed);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(out));
      });
    });
    srv.listen(0, '127.0.0.1', () => {
      resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` });
    });
  });
}

async function waitReady(baseUrl, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${baseUrl}/api/config`);
      if (r.ok) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('serve.mjs 启动超时');
}

const tmpDir = mkdtempSync(join(tmpdir(), 'cellcat-ui-ccc-'));
let cfgFile = join(ROOT, 'web/devnet.json');
if (!existsSync(cfgFile)) {
  const baseCfg = JSON.parse(readFileSync(join(ROOT, 'testnet/config.json'), 'utf8'));
  baseCfg.accounts = [{ privateKey: '0x' + '11'.repeat(32) }];
  cfgFile = join(tmpDir, 'mock-devnet.json');
  writeFileSync(cfgFile, JSON.stringify(baseCfg));
}

const mockRpc = await startMockRpc();
const port = 16178 + Math.floor(Math.random() * 1000);
const baseUrl = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(port)], {
  cwd: ROOT,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    CKB_RPC: mockRpc.url,
    CELLCAT_DATA_DIR: tmpDir,
    CELLCAT_CONFIG_FILE: cfgFile,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let browser;
try {
  await waitReady(baseUrl);
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err?.message || String(err)));

  // 1. 首页渲染 & CCC 按钮存在
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  const cccBtn = page.locator('.welcome .js-ccc-connect');
  await cccBtn.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#tabs button[data-tab]').count(), 4, '底部应有 4 个页签');
  console.log('  ✓ 欢迎页渲染 CCC 钱包连接入口');

  // 2. 点击打开 CCC 钱包连接面板并等待扫描完成
  await cccBtn.click();
  await page.locator('#ccc-house-name').waitFor({ state: 'visible' });
  await page.locator('#ccc-wallet-list').waitFor({ state: 'visible' });
  await page.locator('#ccc-wallet-list .ccc-wallet-item, #ccc-more-wallets').first().waitFor({ state: 'visible', timeout: 15_000 });
  console.log('  ✓ CCC 钱包连接面板与扫描列表渲染正常');

  // 关闭面板
  await page.locator('#sheet-body [data-close]').first().click();
  await page.locator('#sheet[hidden]').waitFor({ state: 'attached' });

  // 3. 端到端 CCC 挑战签名登录 + /api/auth/me 身份核验
  const client = new ccc.ClientPublicTestnet({ url: mockRpc.url });
  const signer = new ccc.SignerCkbPrivateKey(client, '0x' + '22'.repeat(32));
  const address = await signer.getRecommendedAddress();

  const chRes = await fetch(`${baseUrl}/api/auth/ccc-challenge`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(chRes.status, 200);
  const ch = await chRes.json();
  const signature = await signer.signMessage(ch.message);

  const loginRes = await fetch(`${baseUrl}/api/auth/ccc-login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      challengeId: ch.challengeId,
      address,
      signature,
      houseName: 'CCC冒烟小屋',
    }),
  });
  assert.equal(loginRes.status, 200);
  const loginJson = await loginRes.json();
  assert.equal(loginJson.ok, true);
  assert.equal(loginJson.account?.authType, 'ccc');
  assert.ok(loginJson.sessionToken);

  const meRes = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { authorization: `Bearer ${loginJson.sessionToken}` },
  });
  assert.equal(meRes.status, 200);
  const meJson = await meRes.json();
  assert.equal(meJson.account?.address, address);
  console.log('  ✓ CCC 挑战签名登录与会话核验通过');

  assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
  assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
  console.log('✅ CCC 前端冒烟测试全部通过（0 console/page error）');
} finally {
  if (browser) await browser.close();
  child.kill('SIGTERM');
  mockRpc.srv.close();
  rmSync(tmpDir, { recursive: true, force: true });
}
