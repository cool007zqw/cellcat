#!/usr/bin/env node
// 生产内测安全防线与健康检查回归测试（不依赖真实 devnet 节点）
// 用法：node scripts/test-beta-security.mjs

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function startMockRpc() {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(raw);
        const handleOne = (item) => {
          if (item.method === 'get_tip_block_number') {
            return { jsonrpc: '2.0', id: item.id ?? 1, result: '0x1234' };
          }
          if (item.method === 'get_cells_capacity') {
            return {
              jsonrpc: '2.0',
              id: item.id ?? 1,
              result: { capacity: '0x2d79883d2000', block_hash: '0x' + '00'.repeat(32), block_number: '0x1234' },
            };
          }
          if (item.method === 'tx_pool_info') {
            return { jsonrpc: '2.0', id: item.id ?? 1, result: { pending: '0x0', proposed: '0x0' } };
          }
          if (item.method === 'get_live_cell') {
            return { jsonrpc: '2.0', id: item.id ?? 1, result: { cell: null, status: 'unknown' } };
          }
          if (item.method === 'get_transaction') {
            return {
              jsonrpc: '2.0',
              id: item.id ?? 1,
              result: {
                tx_status: { status: 'committed' },
                transaction: { outputs: [], outputs_data: [] },
              },
            };
          }
          return { jsonrpc: '2.0', id: item.id ?? 1, result: null };
        };
        const out = Array.isArray(parsed) ? parsed.map(handleOne) : handleOne(parsed);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(out));
      });
    });
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      resolve({ srv, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function waitReady(baseUrl, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${baseUrl}/api/config`);
      if (r.ok) return;
    } catch {
      // 等待启动
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('serve.mjs 启动超时');
}

const tmpDataDir = mkdtempSync(join(tmpdir(), 'cellcat-sec-test-'));
const devnetJsonPath = join(ROOT, 'web/devnet.json');
let testConfigFile = process.env.CELLCAT_CONFIG_FILE || '';
if (!testConfigFile && !existsSync(devnetJsonPath)) {
  const baseCfg = JSON.parse(readFileSync(join(ROOT, 'testnet/config.json'), 'utf8'));
  baseCfg.accounts = [{ privateKey: '0x' + '11'.repeat(32) }];
  if (baseCfg.config?.params) baseCfg.config.params.genesisFee = 0;
  testConfigFile = join(tmpDataDir, 'mock-devnet.json');
  writeFileSync(testConfigFile, JSON.stringify(baseCfg));
}
if (testConfigFile) process.env.CELLCAT_CONFIG_FILE = testConfigFile;
const mockRpc = await startMockRpc();
const port = 15178 + Math.floor(Math.random() * 1000);
const baseUrl = `http://127.0.0.1:${port}`;

const child = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(port)], {
  cwd: ROOT,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    CKB_RPC: mockRpc.url,
    CELLCAT_DATA_DIR: tmpDataDir,
    TRUST_PROXY: '0',
    AUTH_IP_LIMIT_CHECK: '5',
    ADMIN_TOKEN: 'test-fixed-admin-token-0123456789',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stderrLog = '';
child.stderr.on('data', (d) => {
  stderrLog += d.toString('utf8');
});

try {
  await waitReady(baseUrl);

  // 1. 禁止危险/非白名单 RPC 方法
  for (const badMethod of ['generate_block', 'clear_tx_pool', 'local_node_info', 'truncate']) {
    const r = await fetch(`${baseUrl}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: badMethod, params: [] }),
    });
    assert.equal(r.status, 403, `应拦截危险 RPC 方法 ${badMethod}`);
    const j = await r.json();
    assert.equal(j.error?.code, -32601);
  }

  // 2. 禁止在 JSON-RPC batch 中夹带 send_transaction（防绕过 Gen0 限额）
  {
    const r = await fetch(`${baseUrl}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'get_tip_block_number', params: [] },
        { jsonrpc: '2.0', id: 2, method: 'send_transaction', params: [{}] },
      ]),
    });
    assert.equal(r.status, 403, 'batch 中夹带 send_transaction 必须被拒绝');
    const j = await r.json();
    assert.equal(j.error?.code, -32601);
  }

  // 3. 拒绝非法 JSON
  {
    const r = await fetch(`${baseUrl}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad json',
    });
    assert.equal(r.status, 400);
    const j = await r.json();
    assert.equal(j.error?.code, -32700);
  }

  // 4. 允许白名单只读单请求和只读批量请求
  {
    const r = await fetch(`${baseUrl}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'get_tip_block_number', params: [] }),
    });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.result, '0x1234');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
  }
  {
    const r = await fetch(`${baseUrl}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'get_tip_block_number', params: [] },
        { jsonrpc: '2.0', id: 2, method: 'tx_pool_info', params: [] },
      ]),
    });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(Array.isArray(j), true);
    assert.equal(j.length, 2);
  }

  // 5. 生产模式下屏蔽内部调试 HTML 页面，但保留主入口与游戏静态资产
  for (const blocked of ['/dev.html', '/home-v2.html', '/art.html', '/art5/index.html']) {
    const r = await fetch(`${baseUrl}${blocked}`);
    assert.equal(r.status, 404, `生产模式应屏蔽 ${blocked}`);
  }
  {
    const home = await fetch(`${baseUrl}/`);
    assert.equal(home.status, 200);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    const js = await fetch(`${baseUrl}/art5/cat.js`);
    assert.equal(js.status, 200);
  }

  // 6. 生产模式下 /devnet.json（含 URL 编码 / 相对路径 / 大写变体）必须剥离预置私钥（F-04 回归）
  for (const variant of ['/devnet.json', '/%64evnet.json', '/./devnet.json', '//devnet.json', '/DEVNET.JSON']) {
    const r = await fetch(`${baseUrl}${variant}`);
    assert.equal(r.status, 200, `${variant} 应返回脱敏配置`);
    const text = await r.text();
    assert.equal(text.includes('privateKey'), false, `${variant} 不得暴露 privateKey`);
    const j = JSON.parse(text);
    assert.equal(j.accounts, undefined, `${variant} 不得包含 accounts`);
  }
  {
    const upperHtml = await fetch(`${baseUrl}/DEV.HTML`);
    assert.equal(upperHtml.status, 404, '大写 .HTML 不得绕过内部页屏蔽');
    // V-09 回归：Windows NTFS 尾部点/空格与 ADS 变体必须直接 404
    for (const ntfsPath of ['/devnet.json.', '/devnet.json%20', '/devnet.json::$DATA', '/dev.html.']) {
      const nr = await fetch(`${baseUrl}${ntfsPath}`);
      assert.equal(nr.status, 404, `V-09 NTFS 变体路径 ${ntfsPath} 必须返回 404`);
    }
  }

  // 7. /api/health 返回结构化链与金库状态
  {
    const r = await fetch(`${baseUrl}/api/health`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.status, 'ok');
    assert.equal(j.env?.production, true);
    assert.equal(j.env?.trustProxy, false);
    assert.equal(j.chain?.reachable, true);
    assert.equal(j.chain?.tipBlock, 0x1234);
    assert.equal(j.treasury?.ok, true);
    assert.equal(typeof j.treasury?.balanceDiamonds, 'number');
  }

  // 8. TRUST_PROXY=0 时忽略伪造 X-Forwarded-For，限流必须生效
  {
    let hit429 = false;
    for (let i = 0; i < 8; i++) {
      const r = await fetch(`${baseUrl}/api/auth/check`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': `203.0.113.${i + 10}`,
        },
        body: JSON.stringify({ code: 'AAAA-BBBB' }),
      });
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, 'TRUST_PROXY=0 时伪造 X-Forwarded-For 不应绕过 IP 限流');
  }

  // 9. dev 调试 key 只认 header,URL 查询参数不再放行；使用留审计日志
  const devDataDir = mkdtempSync(join(tmpdir(), 'cellcat-sec-dev-'));
  const devPort = port + 1;
  const devBase = `http://127.0.0.1:${devPort}`;
  const devChild = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(devPort)], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: String(devPort),
      CKB_RPC: mockRpc.url,
      CELLCAT_DATA_DIR: devDataDir,
      DEV_KEY: 'secret-dev-key-123',
      ALLOW_REMOTE_DEV: '0',
      TRUST_PROXY: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await waitReady(devBase);
    const remoteAsPublic = { 'x-forwarded-for': '203.0.113.9' };
    const viaQuery = await fetch(`${devBase}/devnet.json?key=secret-dev-key-123`, { headers: remoteAsPublic });
    const queryJson = await viaQuery.json();
    assert.equal(queryJson.accounts, undefined, 'URL 查询参数不得再作为 dev key');

    const viaHeader = await fetch(`${devBase}/devnet.json`, {
      headers: { ...remoteAsPublic, 'x-dev-key': 'secret-dev-key-123' },
    });
    const headerJson = await viaHeader.json();
    assert.ok(Array.isArray(headerJson.accounts) && headerJson.accounts.length > 0, 'header 中的正确 dev key 应生效');

    const auditText = readFileSync(join(devDataDir, 'audit.log'), 'utf8');
    assert.match(auditText, /"event":"dev_access"/);
    assert.equal(auditText.includes('secret-dev-key-123'), false, '审计日志不得记录 key 本身');
  } finally {
    devChild.kill('SIGTERM');
    rmSync(devDataDir, { recursive: true, force: true });
  }

  // 10. TRUST_PROXY=1 时取 X-Forwarded-For 最右侧（真实反代追加值），伪造首段不得绕过限流（F-08 回归）
  const proxyDataDir = mkdtempSync(join(tmpdir(), 'cellcat-sec-proxy-'));
  const proxyPort = port + 2;
  const proxyBase = `http://127.0.0.1:${proxyPort}`;
  const proxyChild = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(proxyPort)], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(proxyPort),
      CKB_RPC: mockRpc.url,
      CELLCAT_DATA_DIR: proxyDataDir,
      TRUST_PROXY: '1',
      AUTH_IP_LIMIT_CHECK: '5',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await waitReady(proxyBase);
    let hit429 = false;
    for (let i = 0; i < 8; i++) {
      const r = await fetch(`${proxyBase}/api/auth/check`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': `198.51.100.${i + 1}, 203.0.113.77`,
        },
        body: JSON.stringify({ code: 'AAAA-BBBB' }),
      });
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, 'TRUST_PROXY=1 时伪造 X-Forwarded-For 首段不得绕过 IP 限流');

    // 11. MED-2 回归：未开 TRUST_CLOUDFLARE=1 时，伪造 CF-Connecting-IP 不得绕过 IP 限流
    let hit429Cf = false;
    for (let i = 0; i < 8; i++) {
      const r = await fetch(`${proxyBase}/api/auth/check`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'cf-connecting-ip': `192.0.2.${i + 1}`,
          'x-real-ip': '203.0.113.88',
        },
        body: JSON.stringify({ code: 'AAAA-BBBB' }),
      });
      if (r.status === 429) {
        hit429Cf = true;
        break;
      }
    }
    assert.equal(hit429Cf, true, 'MED-2 未开 TRUST_CLOUDFLARE 时伪造 CF-Connecting-IP 不得绕过限流');
  } finally {
    proxyChild.kill('SIGTERM');
    rmSync(proxyDataDir, { recursive: true, force: true });
  }

  // 12. MED-1 回归：/rpc 拦截超过 64 个输入的创世领养交易（防止 inputs[64] 塞废蛋绕过）
  {
    const cfgRes = await fetch(`${baseUrl}/api/config`);
    const pubCfg = await cfgRes.json();
    const catCodeHash = pubCfg?.cat?.codeHash;
    if (catCodeHash) {
      const gen0Data = '0x01' + 'aa'.repeat(32) + '0000' + '00'.repeat(134 - 35);
      const inputs65 = Array.from({ length: 65 }, (_, i) => ({
        previous_output: { tx_hash: '0x' + String(i + 1).padStart(64, '0'), index: '0x0' },
        since: '0x0',
      }));
      const r = await fetch(`${baseUrl}/rpc`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 99,
          method: 'send_transaction',
          params: [{
            inputs: inputs65,
            outputs: [{
              capacity: '0x9502f9000',
              lock: { code_hash: '0x' + '9b'.repeat(32), hash_type: 'type', args: '0x' + '11'.repeat(20) },
              type: { code_hash: catCodeHash, hash_type: 'data1', args: '0x' + '00'.repeat(100) },
            }],
            outputs_data: [gen0Data],
          }],
        }),
      });
      const j = await r.json();
      assert.equal(j.error?.code, -32000, 'MED-1 超过 64 输入的创世交易必须被 /rpc 拦截');
      assert.match(String(j.error?.message || ''), /64/);
    }
  }

  // 13. AUD-09 回归：/rpc 批量请求不得夹带超过 5 条高开销 RPC（get_cells/estimate_cycles）
  {
    const heavyBatch = Array.from({ length: 6 }, (_, i) => ({
      jsonrpc: '2.0',
      id: i + 1,
      method: 'get_cells',
      params: [],
    }));
    const r = await fetch(`${baseUrl}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(heavyBatch),
    });
    assert.equal(r.status, 429, 'AUD-09 单次批量超过 5 条高开销 RPC 必须被拦截');
  }

  // 14. AUD-05 回归：/listings 对已消费 committed 历史交易或越界 outIndex 必须 Fail-Closed 拒绝
  {
    const devListingsDir = mkdtempSync(join(tmpdir(), 'cellcat-sec-list-'));
    const listPort = port + 3;
    const listBase = `http://127.0.0.1:${listPort}`;
    const listChild = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(listPort)], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        HOST: '127.0.0.1',
        PORT: String(listPort),
        CKB_RPC: mockRpc.url,
        CELLCAT_DATA_DIR: devListingsDir,
        CELLCAT_LISTINGS_FILE: join(devListingsDir, 'listings.json'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      await waitReady(listBase);
      const devCfg = await (await fetch(`${listBase}/devnet.json`)).json();
      const acct = devCfg?.accounts?.[0];
      if (acct?.lock?.args) {
        const r = await fetch(`${listBase}/listings`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-dev-lock': acct.lock.args },
          body: JSON.stringify({
            op: 'add',
            item: {
              outPoint: { txHash: '0x' + 'aa'.repeat(32), index: 500 },
              price: '50000000000',
              sellerLock: acct.lock,
              capacity: '40000000000',
              typeArgs: '0x' + '00'.repeat(100),
              raw: Array(134).fill(1),
            },
          }),
        });
        assert.equal(r.status, 400, 'AUD-05 越界 outIndex / 已消费 committed 交易不得写入挂单板');
      }
    } finally {
      listChild.kill('SIGTERM');
      rmSync(devListingsDir, { recursive: true, force: true });
    }
  }

  // 15. V-07 回归：/api/social/sync 过滤非白名单 albumPatch 键与非法 feastBadge dnaHex，防止 social-state.json 膨胀
  {
    const syncDataDir = mkdtempSync(join(tmpdir(), 'cellcat-sec-sync-'));
    const syncPort = port + 4;
    const syncBase = `http://127.0.0.1:${syncPort}`;
    const syncChild = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(syncPort)], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        HOST: '127.0.0.1',
        PORT: String(syncPort),
        CKB_RPC: mockRpc.url,
        CELLCAT_DATA_DIR: syncDataDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      await waitReady(syncBase);
      const devCfg = await (await fetch(`${syncBase}/devnet.json`)).json();
      const acct = devCfg?.accounts?.[0];
      if (acct?.lock?.args) {
        const r = await fetch(`${syncBase}/api/social/sync`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-dev-lock': acct.lock.args },
          body: JSON.stringify({
            albumPatch: { coat: [1, 2], __proto__: [0], evilArbitraryKey: [1, 2, 3] },
            addFeastBadge: { dnaHex: 'not-a-valid-dna-key', treatId: 'cake' },
            wishlist: ['x'.repeat(500)],
          }),
        });
        assert.equal(r.status, 200);
        const j = await r.json();
        assert.deepEqual(j.player?.album?.coat, [1, 2], '合法基因座应写入 album');
        assert.equal(j.player?.album?.evilArbitraryKey, undefined, 'V-07 非白名单 albumPatch 键必须被丢弃');
        assert.equal(Object.keys(j.player?.feastBadges || {}).length, 0, 'V-07 非法 dnaHex 不得写入 feastBadges');
        assert.ok((j.player?.wishlist?.[0] || '').length <= 64, 'V-07 wishlist 单条长度必须受限');
      }
    } finally {
      syncChild.kill('SIGTERM');
      rmSync(syncDataDir, { recursive: true, force: true });
    }
  }

  // 16. V-01 & V-04 回归：/api/allowance 并发 TOCTOU 只能放行 1 个在途请求；/rpc 拦截未注册一次性地址免费创世与未确认 inputs[1]
  {
    const slowRpcSrv = await new Promise((resolve) => {
      const srv = createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const handleOne = (item) => {
            if (item.method === 'get_tip_block_number') return { jsonrpc: '2.0', id: item.id ?? 1, result: '0x1234' };
            if (item.method === 'get_cells_capacity') {
              return { jsonrpc: '2.0', id: item.id ?? 1, result: { capacity: '0x0', block_hash: '0x' + '00'.repeat(32), block_number: '0x1234' } };
            }
            if (item.method === 'get_cells') return { jsonrpc: '2.0', id: item.id ?? 1, result: { objects: [], last_cursor: '0x' } };
            if (item.method === 'get_live_cell') {
              const txHash = String(item.params?.[0]?.tx_hash || '');
              if (txHash === '0x' + '11'.repeat(32)) {
                return {
                  jsonrpc: '2.0',
                  id: item.id ?? 1,
                  result: {
                    status: 'live',
                    cell: {
                      output: {
                        capacity: '0x9502f9000',
                        lock: { code_hash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8', hash_type: 'type', args: '0x' + 'fe'.repeat(20) },
                        type: null,
                      },
                    },
                  },
                };
              }
              return { jsonrpc: '2.0', id: item.id ?? 1, result: { cell: null, status: 'unknown' } };
            }
            return { jsonrpc: '2.0', id: item.id ?? 1, result: null };
          };
          const out = Array.isArray(parsed) ? parsed.map(handleOne) : handleOne(parsed);
          setTimeout(() => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify(out));
          }, 180);
        });
      });
      srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` }));
    });
    const raceDir = mkdtempSync(join(tmpdir(), 'cellcat-sec-race-'));
    const racePort = port + 5;
    const raceBase = `http://127.0.0.1:${racePort}`;
    const raceChild = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(racePort)], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: String(racePort),
        CKB_RPC: slowRpcSrv.url,
        CELLCAT_DATA_DIR: raceDir,
        ADMIN_TOKEN: 'race-admin-token-0123456789',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      await waitReady(raceBase);
      // 16a) V-04：未注册的一次性外部地址通过 /rpc 发起 0 费用创世猫蛋 Commit -> 必须被拒绝
      const pubCfg = await (await fetch(`${raceBase}/api/config`)).json();
      const eggCodeHash = pubCfg?.egg?.codeHash;
      if (eggCodeHash) {
        const genEggData = '0x01' + '00'.repeat(64) + 'c800000000000000' + '00'.repeat(72) + '0000';
        const sybilRes = await fetch(`${raceBase}/rpc`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 101,
            method: 'send_transaction',
            params: [{
              inputs: [{ previous_output: { tx_hash: '0x' + '11'.repeat(32), index: '0x0' }, since: '0x0' }],
              outputs: [{
                capacity: '0x9502f9000',
                lock: { code_hash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8', hash_type: 'type', args: '0x' + 'fe'.repeat(20) },
                type: { code_hash: eggCodeHash, hash_type: 'data1', args: '0x' + '00'.repeat(136) },
              }],
              outputs_data: [genEggData],
            }],
          }),
        });
        const sybilJson = await sybilRes.json();
        assert.equal(sybilJson.error?.code, -32000, 'V-04 未注册一次性外部地址不得白嫖免费创世蛋');

        // 16b) V-04：0-conf 极速模式下允许未确认 inputs[1]，但未注册外部地址仍须按付费领养拦截
        const unconfRes = await fetch(`${raceBase}/rpc`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 102,
            method: 'send_transaction',
            params: [{
              inputs: [
                { previous_output: { tx_hash: '0x' + '11'.repeat(32), index: '0x0' }, since: '0x0' },
                { previous_output: { tx_hash: '0x' + '22'.repeat(32), index: '0x0' }, since: '0x0' },
              ],
              outputs: [{
                capacity: '0x9502f9000',
                lock: { code_hash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8', hash_type: 'type', args: '0x' + 'fe'.repeat(20) },
                type: { code_hash: eggCodeHash, hash_type: 'data1', args: '0x' + '00'.repeat(136) },
              }],
              outputs_data: [genEggData],
            }],
          }),
        });
        const unconfJson = await unconfRes.json();
        assert.equal(unconfJson.error?.code, -32000, 'V-04 0-conf 下未注册外部地址仍必须被拦截');
        assert.match(String(unconfJson.error?.message || ''), /超出免费领养限额|尚未上链确认/);
      }

      // 16c) V-01：同一会话并发请求 /api/allowance，第二笔必须在第一个 await 期间立即被 429 拦截
      const { writeFileSync } = await import('node:fs');
      const fakeToken = 'test-race-session-token-123456';
      writeFileSync(
        join(raceDir, 'beta-state.json'),
        JSON.stringify({
          version: 1,
          invites: {
            RACE1234: {
              code: 'RACE-1234',
              status: 'active',
              createdAt: Date.now(),
              player: {
                houseName: '竞态测试小屋',
                address: 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg0000000000000000000000000000000000',
                lockArgs: '0x' + 'ab'.repeat(20),
                lock: { codeHash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8', hashType: 'type', args: '0x' + 'ab'.repeat(20) },
                privateKey: '0x' + '11'.repeat(32),
                joinedAt: Date.now(),
                fundedAt: Date.now(),
                allowanceCount: 0,
              },
            },
          },
          sessions: {
            [fakeToken]: { codeKey: 'RACE1234', createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 86400_000 },
          },
        }),
      );
      const [r1, r2] = await Promise.all([
        fetch(`${raceBase}/api/allowance`, { method: 'POST', headers: { authorization: `Bearer ${fakeToken}` } }),
        fetch(`${raceBase}/api/allowance`, { method: 'POST', headers: { authorization: `Bearer ${fakeToken}` } }),
      ]);
      const statuses = [r1.status, r2.status];
      assert.ok(statuses.includes(429), `V-01 并发 /api/allowance 必须立即拦截第二笔为 429，实际: ${statuses.join(',')}`);

      // 17. F-04 回归：夹带无关蛋输入不得绕过 /rpc 的 Gen0 创世限额校验
      const catCodeHash = pubCfg?.cat?.codeHash;
      if (catCodeHash && eggCodeHash) {
        const gen0CatData = '0x01' + 'aa'.repeat(32) + '0000' + '00'.repeat(134 - 35);
        // 0-conf 下只有 args[0..36] 匹配本次 input outpoint（txHash + u32le(index)）才视为新创世直出猫，
        // 核验新创世猫若输出到未注册外部地址，仍被 /rpc 领养费防线拦截
        const piggyRes = await fetch(`${raceBase}/rpc`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 103,
            method: 'send_transaction',
            params: [{
              inputs: [{ previous_output: { tx_hash: '0x' + '11'.repeat(32), index: '0x0' }, since: '0x0' }],
              outputs: [{
                capacity: '0x9502f9000',
                lock: { code_hash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8', hash_type: 'type', args: '0x' + 'fe'.repeat(20) },
                type: { code_hash: catCodeHash, hash_type: 'data1', args: '0x' + '11'.repeat(32) + '00000000' + '00'.repeat(64) },
              }],
              outputs_data: [gen0CatData],
            }],
          }),
        });
        const piggyJson = await piggyRes.json();
        assert.equal(piggyJson.error?.code, -32000, 'F-04 未绑定消费蛋 outpoint 的 Gen0 输出必须被 /rpc 拦截');
      }

      // 18. F-08 回归：/api/social/visit 单日对同一邻居小屋超过 2 次必须返回 429
      const peerArgs = '0x' + 'cd'.repeat(20);
      writeFileSync(
        join(raceDir, 'beta-state.json'),
        JSON.stringify({
          version: 1,
          invites: {
            RACE1234: {
              code: 'RACE-1234',
              status: 'active',
              createdAt: Date.now(),
              player: {
                houseName: '竞态测试小屋',
                address: 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg0000000000000000000000000000000000',
                lockArgs: '0x' + 'ab'.repeat(20),
                lock: { codeHash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8', hashType: 'type', args: '0x' + 'ab'.repeat(20) },
                privateKey: '0x' + '11'.repeat(32),
                joinedAt: Date.now(),
                fundedAt: Date.now(),
                allowanceCount: 0,
              },
            },
            PEER5678: {
              code: 'PEER-5678',
              status: 'active',
              createdAt: Date.now(),
              player: {
                houseName: '邻居测试小屋',
                address: 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg1111111111111111111111111111111111',
                lockArgs: peerArgs,
                lock: { codeHash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8', hashType: 'type', args: peerArgs },
                privateKey: '0x' + '22'.repeat(32),
                joinedAt: Date.now(),
                fundedAt: Date.now(),
                allowanceCount: 0,
              },
            },
          },
          sessions: {
            [fakeToken]: { codeKey: 'RACE1234', createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 86400_000 },
          },
        }),
      );
      await new Promise((r) => setTimeout(r, 1100));
      const v1 = await fetch(`${raceBase}/api/social/visit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${fakeToken}` },
        body: JSON.stringify({ targetLockArgs: peerArgs }),
      });
      const v2 = await fetch(`${raceBase}/api/social/visit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${fakeToken}` },
        body: JSON.stringify({ targetLockArgs: peerArgs, note: '你好' }),
      });
      const v3 = await fetch(`${raceBase}/api/social/visit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${fakeToken}` },
        body: JSON.stringify({ targetLockArgs: peerArgs, note: '刷屏' }),
      });
      assert.equal(v1.status, 200, 'F-08 第 1 次串门应成功');
      assert.equal(v2.status, 200, 'F-08 第 2 次串门留言应成功');
      assert.equal(v3.status, 429, 'F-08 单日同目标第 3 次串门必须被 429 拦截');
    } finally {
      raceChild.kill('SIGTERM');
      slowRpcSrv.srv.close();
      rmSync(raceDir, { recursive: true, force: true });
    }
  }

  // 19. F-03 回归：/api/allowance 当 get_cells_capacity 异常时必须 Fail-Closed 返回 503，且可用余额 ≥ 2000 CKB 时返回 400
  {
    let failCap = true;
    const capRpcSrv = await new Promise((resolve) => {
      const srv = createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const handleOne = (item) => {
            if (item.method === 'get_tip_block_number') return { jsonrpc: '2.0', id: item.id ?? 1, result: '0x1234' };
            if (item.method === 'get_cells_capacity') {
              if (failCap) return { jsonrpc: '2.0', id: item.id ?? 1, error: { code: -32000, message: 'indexer down' } };
              // 模拟玩家可用余额（裸 CKB）已有 2000 CKB（>= ALLOWANCE_THRESHOLD_CKB），不得再领低保
              const dataRange = item.params?.[0]?.filter?.output_data_len_range;
              const isPlainCkb = Array.isArray(dataRange) && dataRange[0] === '0x0';
              const capHex = isPlainCkb ? '0x' + (2000n * 100_000_000n).toString(16) : '0x0';
              return { jsonrpc: '2.0', id: item.id ?? 1, result: { capacity: capHex, block_hash: '0x' + '00'.repeat(32), block_number: '0x1234' } };
            }
            return { jsonrpc: '2.0', id: item.id ?? 1, result: null };
          };
          const out = Array.isArray(parsed) ? parsed.map(handleOne) : handleOne(parsed);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(out));
        });
      });
      srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` }));
    });
    const capDir = mkdtempSync(join(tmpdir(), 'cellcat-sec-cap-'));
    const capPort = port + 6;
    const capBase = `http://127.0.0.1:${capPort}`;
    const capToken = 'test-cap-session-token-123456';
    const { writeFileSync } = await import('node:fs');
    writeFileSync(
      join(capDir, 'beta-state.json'),
      JSON.stringify({
        version: 1,
        invites: {
          CAP12345: {
            code: 'CAP1-2345',
            status: 'active',
            createdAt: Date.now(),
            player: {
              houseName: '资产测试小屋',
              address: 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg2222222222222222222222222222222222',
              lockArgs: '0x' + 'ef'.repeat(20),
              lock: { codeHash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8', hashType: 'type', args: '0x' + 'ef'.repeat(20) },
              privateKey: '0x' + '33'.repeat(32),
              joinedAt: Date.now(),
              fundedAt: Date.now(),
              allowanceCount: 0,
            },
          },
        },
        sessions: {
          [capToken]: { codeKey: 'CAP12345', createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 86400_000 },
        },
      }),
    );
    const capChild = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(capPort)], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: String(capPort),
        CKB_RPC: capRpcSrv.url,
        CELLCAT_DATA_DIR: capDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      await waitReady(capBase);
      const r503 = await fetch(`${capBase}/api/allowance`, {
        method: 'POST',
        headers: { authorization: `Bearer ${capToken}` },
      });
      assert.equal(r503.status, 503, 'F-03 索引器异常时 /api/allowance 必须 Fail-Closed 返回 503');

      failCap = false;
      const r400 = await fetch(`${capBase}/api/allowance`, {
        method: 'POST',
        headers: { authorization: `Bearer ${capToken}` },
      });
      assert.equal(r400.status, 400, 'F-03 可用余额 ≥ 2000 CKB 时不得再领 /api/allowance');
    } finally {
      capChild.kill('SIGTERM');
      capRpcSrv.srv.close();
      rmSync(capDir, { recursive: true, force: true });
    }
  }

  // 20. HIGH-2 / HIGH-3 / MEDIUM-1 / LOW-4 回归：
  //   - HIGH-3: /rpc send_transaction 严禁 JSON-RPC 命名参数绕过核验，get_cells 禁止超限 limit
  //   - LOW-4: Windows 8.3 短文件名 /DEVNET~1.JSO 必须返回 404
  //   - HIGH-2: /api/allowance 分页扫描超出 10 笔自转后仍拦截第 2 页的大额外部转出，且 get_transactions 异常 Fail-Closed 返回 503
  //   - MEDIUM-1: /api/social/gift 拦截非发起方转出交易冒充送礼（403）、拦截重复 txHash 重放（409）、并用链上元数据覆盖客户端伪造值
  {
    const namedParamsRes = await fetch(`${baseUrl}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 201,
        method: 'send_transaction',
        params: { tx: { inputs: [], outputs: [], outputs_data: [] }, outputs_validator: 'passthrough' },
      }),
    });
    const namedParamsJson = await namedParamsRes.json();
    assert.equal(namedParamsJson.error?.code, -32602, 'HIGH-3 send_transaction 命名参数必须返回 -32602');

    const badLimitRes = await fetch(`${baseUrl}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 202,
        method: 'get_cells',
        params: [{ script: { code_hash: '0x' + '00'.repeat(32), hash_type: 'type', args: '0x' }, script_type: 'lock' }, 'asc', '0xffff'],
      }),
    });
    assert.equal(badLimitRes.status, 400, 'HIGH-3 get_cells 超限 limit 必须被拒绝');

    const sfnRes = await fetch(`${baseUrl}/DEVNET~1.JSO`);
    assert.equal(sfnRes.status, 404, 'LOW-4 含 ~ 的短文件名路径必须返回 404');

    // 独立模拟 RPC 测试 HIGH-2 分页防绕过 + MEDIUM-1 礼盒归属与去重
    const actorArgs = '0x' + 'a1'.repeat(20);
    const peerArgs = '0x' + 'b2'.repeat(20);
    const secpCode = '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8';
    const outboundTxHash = '0x' + '99'.repeat(32);
    const stolenGiftTxHash = '0x' + '77'.repeat(32);
    const realGiftTxHash = '0x' + '88'.repeat(32);
    const realPrevTxHash = '0x' + '66'.repeat(32);
    const pubCfg = await (await fetch(`${baseUrl}/api/config`)).json();
    const catCodeHash = pubCfg?.cat?.codeHash;
    const cfgHash = pubCfg?.config?.scriptHash;
    const giftCatTypeArgs = '0x' + '12'.repeat(36) + (pubCfg?.egg?.codeHash || '0x' + '00'.repeat(32)).slice(2) + (cfgHash || '0x' + '00'.repeat(32)).slice(2);
    // 134B CatData: version=1, dna=0x55*32, gen=3, nickname="OnChainCat"
    const giftCatBuf = Buffer.alloc(134, 0);
    giftCatBuf[0] = 1;
    giftCatBuf.fill(0x55, 1, 33);
    giftCatBuf.writeUInt16LE(3, 33);
    Buffer.from('OnChainCat', 'utf8').copy(giftCatBuf, 118);
    const giftCatHex = '0x' + giftCatBuf.toString('hex');

    let failGetTxs = true;
    const advRpcSrv = await new Promise((resolve) => {
      const srv = createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const handleOne = (item) => {
            if (item.method === 'get_tip_block_number') return { jsonrpc: '2.0', id: item.id ?? 1, result: '0x2710' }; // 10000
            if (item.method === 'get_cells_capacity') {
              return { jsonrpc: '2.0', id: item.id ?? 1, result: { capacity: '0x0', block_hash: '0x' + '00'.repeat(32), block_number: '0x2710' } };
            }
            if (item.method === 'get_transactions') {
              if (failGetTxs) return { jsonrpc: '2.0', id: item.id ?? 1, error: { code: -32000, message: 'tx indexer down' } };
              const cursor = item.params?.[3];
              if (!cursor) {
                // 第 1 页：100 笔极小额自转（企图把大额转出挤出第一页）
                const selfObjects = Array.from({ length: 100 }, (_, i) => ({
                  tx_hash: '0x' + (i + 1).toString(16).padStart(64, '0'),
                  block_number: '0x270f',
                  cells: [['input', '0x0'], ['output', '0x0']],
                }));
                return { jsonrpc: '2.0', id: item.id ?? 1, result: { objects: selfObjects, last_cursor: 'page2' } };
              }
              // 第 2 页：2500 CKB 转出至外部地址
              return {
                jsonrpc: '2.0',
                id: item.id ?? 1,
                result: {
                  objects: [{ tx_hash: outboundTxHash, block_number: '0x2700', cells: [['input', '0x0']] }],
                  last_cursor: '0x',
                },
              };
            }
            if (item.method === 'get_transaction') {
              const h = String(item.params?.[0] || '').toLowerCase();
              if (h === outboundTxHash) {
                return {
                  jsonrpc: '2.0',
                  id: item.id ?? 1,
                  result: {
                    tx_status: { status: 'committed' },
                    transaction: {
                      inputs: [{ previous_output: { tx_hash: '0x' + '01'.repeat(32), index: '0x0' } }],
                      outputs: [{ capacity: '0x' + (2500n * 100_000_000n).toString(16), lock: { code_hash: secpCode, hash_type: 'type', args: '0x' + 'ff'.repeat(20) } }],
                      outputs_data: ['0x'],
                    },
                  },
                };
              }
              if (h === stolenGiftTxHash) {
                // 受害者自己孵化/改名的交易（输入属于 peerArgs，而非 actorArgs）
                return {
                  jsonrpc: '2.0',
                  id: item.id ?? 1,
                  result: {
                    tx_status: { status: 'committed' },
                    transaction: {
                      inputs: [{ previous_output: { tx_hash: stolenGiftTxHash, index: '0x0' } }],
                      outputs: [{
                        capacity: '0x9502f9000',
                        lock: { code_hash: secpCode, hash_type: 'type', args: peerArgs },
                        type: { code_hash: catCodeHash, hash_type: 'data1', args: giftCatTypeArgs },
                      }],
                      outputs_data: [giftCatHex],
                    },
                  },
                };
              }
              if (h === realPrevTxHash) {
                return {
                  jsonrpc: '2.0',
                  id: item.id ?? 1,
                  result: {
                    tx_status: { status: 'committed' },
                    transaction: {
                      inputs: [],
                      outputs: [{
                        capacity: '0x9502f9000',
                        lock: { code_hash: secpCode, hash_type: 'type', args: actorArgs },
                        type: { code_hash: catCodeHash, hash_type: 'data1', args: giftCatTypeArgs },
                      }],
                      outputs_data: [giftCatHex],
                    },
                  },
                };
              }
              if (h === realGiftTxHash) {
                return {
                  jsonrpc: '2.0',
                  id: item.id ?? 1,
                  result: {
                    tx_status: { status: 'committed' },
                    transaction: {
                      inputs: [{ previous_output: { tx_hash: realPrevTxHash, index: '0x0' } }],
                      outputs: [{
                        capacity: '0x9502f9000',
                        lock: { code_hash: secpCode, hash_type: 'type', args: peerArgs },
                        type: { code_hash: catCodeHash, hash_type: 'data1', args: giftCatTypeArgs },
                      }],
                      outputs_data: [giftCatHex],
                    },
                  },
                };
              }
              // 其余 100 笔自转交易均转回 actorArgs
              return {
                jsonrpc: '2.0',
                id: item.id ?? 1,
                result: {
                  tx_status: { status: 'committed' },
                  transaction: {
                    inputs: [],
                    outputs: [{ capacity: '0x16b969d00', lock: { code_hash: secpCode, hash_type: 'type', args: actorArgs } }],
                    outputs_data: ['0x'],
                  },
                },
              };
            }
            return { jsonrpc: '2.0', id: item.id ?? 1, result: null };
          };
          const out = Array.isArray(parsed) ? parsed.map(handleOne) : handleOne(parsed);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(out));
        });
      });
      srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` }));
    });

    const advDir = mkdtempSync(join(tmpdir(), 'cellcat-sec-adv-'));
    const advPort = port + 7;
    const advBase = `http://127.0.0.1:${advPort}`;
    const advToken = 'test-adv-session-token-123456';
    const { writeFileSync } = await import('node:fs');
    writeFileSync(
      join(advDir, 'beta-state.json'),
      JSON.stringify({
        version: 1,
        invites: {
          ADV12345: {
            code: 'ADV1-2345',
            status: 'active',
            createdAt: Date.now(),
            player: {
              houseName: '攻防测试小屋',
              address: 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg3333333333333333333333333333333333',
              lockArgs: actorArgs,
              lock: { codeHash: secpCode, hashType: 'type', args: actorArgs },
              privateKey: '0x' + '11'.repeat(32),
              joinedAt: Date.now(),
              fundedAt: Date.now(),
              allowanceCount: 0,
            },
          },
          PEER9999: {
            code: 'PEER-9999',
            status: 'active',
            createdAt: Date.now(),
            player: {
              houseName: '收礼邻居小屋',
              address: 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg4444444444444444444444444444444444',
              lockArgs: peerArgs,
              lock: { codeHash: secpCode, hashType: 'type', args: peerArgs },
              privateKey: '0x' + '22'.repeat(32),
              joinedAt: Date.now(),
              fundedAt: Date.now(),
              allowanceCount: 0,
            },
          },
        },
        sessions: {
          [advToken]: { codeKey: 'ADV12345', createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 86400_000 },
        },
      }),
    );
    const advChild = spawn(process.execPath, [join(ROOT, 'scripts/serve.mjs'), String(advPort)], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: String(advPort),
        CKB_RPC: advRpcSrv.url,
        CELLCAT_DATA_DIR: advDir,
        STRICT_ALLOWANCE_AUDIT: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      await waitReady(advBase);

      // HIGH-2a：get_transactions 异常时必须 Fail-Closed 返回 503
      const a503 = await fetch(`${advBase}/api/allowance`, {
        method: 'POST',
        headers: { authorization: `Bearer ${advToken}` },
      });
      assert.equal(a503.status, 503, 'HIGH-2 get_transactions 异常时 /api/allowance 必须 Fail-Closed 返回 503');

      // HIGH-2b：100 笔自转把大额转出挤到第 2 页后仍必须拦截返回 400
      failGetTxs = false;
      const a400 = await fetch(`${advBase}/api/allowance`, {
        method: 'POST',
        headers: { authorization: `Bearer ${advToken}` },
      });
      assert.equal(a400.status, 400, 'HIGH-2 100 笔自转后第 2 页的 2500 CKB 转出必须仍被 /api/allowance 拦截');

      // MEDIUM-1a：拿受害者自己的猫交易冒充送礼必须返回 403
      const forgedGift = await fetch(`${advBase}/api/social/gift`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${advToken}` },
        body: JSON.stringify({
          toLockArgs: peerArgs,
          dnaHex: '0x' + '55'.repeat(32),
          txHash: stolenGiftTxHash,
          catName: 'FakeGen0',
          generation: 0,
        }),
      });
      assert.equal(forgedGift.status, 403, 'MEDIUM-1 非本人转出的送猫交易必须返回 403');

      // MEDIUM-1b：合法送猫交易应成功且以链上 nickname/generation 覆盖客户端假元数据
      const okGift = await fetch(`${advBase}/api/social/gift`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${advToken}` },
        body: JSON.stringify({
          toLockArgs: peerArgs,
          dnaHex: '0x' + '55'.repeat(32),
          txHash: realGiftTxHash,
          catName: 'SpoofedName',
          generation: 0,
        }),
      });
      assert.equal(okGift.status, 200, 'MEDIUM-1 合法送猫交易应成功寄出礼盒');
      const okGiftJson = await okGift.json();
      assert.equal(okGiftJson.gift?.catName, 'OnChainCat', 'MEDIUM-1 礼盒猫名必须取链上解码值');
      assert.equal(okGiftJson.gift?.generation, 3, 'MEDIUM-1 礼盒代数必须取链上解码值');

      // MEDIUM-1c：同一 txHash 二次提交必须返回 409 防重放
      const replayGift = await fetch(`${advBase}/api/social/gift`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${advToken}` },
        body: JSON.stringify({
          toLockArgs: peerArgs,
          dnaHex: '0x' + '55'.repeat(32),
          txHash: realGiftTxHash,
        }),
      });
      assert.equal(replayGift.status, 409, 'MEDIUM-1 同一送猫 txHash 不得重复提交礼盒');
    } finally {
      advChild.kill('SIGTERM');
      advRpcSrv.srv.close();
      rmSync(advDir, { recursive: true, force: true });
    }
  }

  console.log('✅ 所有生产内测安全防线、dev key、路径规范化、挂单、并发竞态、代理限流与审计修复回归测试通过（20/20）');
} catch (err) {
  console.error('❌ 安全回归测试失败:', err);
  if (stderrLog) console.error('--- serve.mjs stderr ---\n' + stderrLog);
  process.exitCode = 1;
} finally {
  child.kill('SIGTERM');
  mockRpc.srv.close();
  rmSync(tmpDataDir, { recursive: true, force: true });
}
