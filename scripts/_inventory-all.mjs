#!/usr/bin/env node
// TEMP read-only inventory across every local private key (player + bot wallets).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ccc } from '@ckb-ccc/shell';

const ROOT = 'D:/vibeCoding/ckbKitty';
const RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';
const keys = new Map(); // key -> source label
function add(k, src) {
  if (typeof k === 'string' && k.startsWith('0x')) {
    const id = k.toLowerCase();
    if (!keys.has(id)) keys.set(id, src);
  }
}
for (const f of ['data/testnet-wallets.json', 'testnet-wallets-2.json', 'data/beta-state.json', 'testnet/data/beta-state.json']) {
  try {
    const j = JSON.parse(readFileSync(join(ROOT, f), 'utf8'));
    if (Array.isArray(j)) for (const w of j) add(w.privateKey, `${f}[${w.index ?? w.name ?? ''}]`);
    else if (j.wallets) for (const w of j.wallets) add(w.privateKey, `${f}[${w.name ?? ''}]`);
    else for (const [k, inv] of Object.entries(j.invites || {})) {
      add(inv.player?.privateKey, `${f}:${k}:${inv.player?.houseName ?? ''}`);
    }
    console.error(`loaded ${f}`);
  } catch (e) {
    console.error(`skip ${f}: ${e.message}`);
  }
}
console.error(`unique keys: ${keys.size}`);

const cfg = JSON.parse(readFileSync(join(ROOT, 'testnet/config.json'), 'utf8'));
const names = {
  [cfg.cat.codeHash.toLowerCase()]: 'cat',
  [cfg.egg.codeHash.toLowerCase()]: 'egg',
  [cfg.sale.codeHash.toLowerCase()]: 'sale',
  [cfg.config.codeHash.toLowerCase()]: 'config',
  [String(cfg.config.params.oldCatCodeHash || '').toLowerCase()]: 'oldCat',
  [String(cfg.config.params.oldEggCodeHash || '').toLowerCase()]: 'oldEgg',
};
const client = ccc.ClientPublicTestnet.open({ urls: [RPC] }).value;
let grand = 0n;
for (const [k, src] of keys) {
  let signer;
  try {
    signer = new ccc.SignerCkbPrivateKey(client, k);
    await signer.connect();
  } catch {
    console.log(`INVALID-KEY ${src}`);
    continue;
  }
  const { script: lock } = await signer.getRecommendedAddressObj();
  const groups = {};
  let total = 0n, count = 0;
  for await (const c of client.findCells({ script: lock, scriptType: 'lock', withData: true })) {
    const cap = BigInt(c.cellOutput.capacity);
    total += cap; count++;
    const t = c.cellOutput.type;
    const kind = !t ? 'plain' : (names[String(t.codeHash).toLowerCase()] || `type:${String(t.codeHash).slice(0, 10)}`);
    groups[kind] = (groups[kind] || 0) + 1;
  }
  grand += total;
  if (count) console.log(`${src} | ${String(lock.args).slice(0, 14)} | ${ccc.fixedPointToString(total)} CKB | ${count} cells | ${JSON.stringify(groups)}`);
}
console.log(`TOTAL ${ccc.fixedPointToString(grand)} CKB across ${keys.size} keys`);
await client.dispose?.();
