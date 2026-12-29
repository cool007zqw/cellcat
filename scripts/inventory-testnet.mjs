#!/usr/bin/env node
// 只读盘点：列出 data/testnet-wallets.json 中所有钱包持有的 Cell。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ccc } from '@ckb-ccc/shell';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';
const data = JSON.parse(readFileSync(join(ROOT, 'data/testnet-wallets.json'), 'utf8'));
const wallets = Array.isArray(data) ? data : data.wallets;
const cfg = JSON.parse(readFileSync(join(ROOT, 'testnet/config.json'), 'utf8'));

const client = ccc.ClientPublicTestnet.open({ urls: [RPC] }).value;
const CODE_HASHES = {
  [cfg.cat.codeHash.toLowerCase()]: 'cat',
  [cfg.egg.codeHash.toLowerCase()]: 'egg',
  [cfg.sale.codeHash.toLowerCase()]: 'sale',
  [cfg.config.codeHash.toLowerCase()]: 'config',
};

let grand = 0n;
for (let wi = 0; wi < wallets.length; wi++) {
  const signer = new ccc.SignerCkbPrivateKey(client, wallets[wi].privateKey);
  await signer.connect();
  const { script } = await signer.getRecommendedAddressObj();
  const groups = {};
  let total = 0n, count = 0;
  for await (const c of client.findCells({ script, scriptType: 'lock', withData: true })) {
    const cap = BigInt(c.cellOutput.capacity);
    total += cap; count++;
    const dataLen = c.outputData ? ccc.bytesLen(ccc.bytesFrom(c.outputData)) : 0;
    const t = c.cellOutput.type;
    const kind = !t ? (dataLen > 1000 ? `code(${dataLen})` : dataLen ? `plain+data(${dataLen})` : 'plain')
      : (CODE_HASHES[String(t.codeHash).toLowerCase()] || `type(${String(t.codeHash).slice(0, 10)})`);
    const key = `${kind} lock=${String(c.cellOutput.lock.codeHash).slice(0, 10)}`;
    groups[key] = (groups[key] || 0) + 1;
  }
  grand += total;
  console.log(`\n[${wi}] ${ccc.fixedPointToString(total)} CKB, ${count} cells`);
  for (const [k, v] of Object.entries(groups)) console.log(`   ${v} x ${k}`);
}
console.log(`\nTOTAL ${ccc.fixedPointToString(grand)} CKB`);
await client.dispose?.();
