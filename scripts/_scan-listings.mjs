#!/usr/bin/env node
// TEMP read-only: scan sale-lock cells and map owner lock hashes to local keys.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ccc } from '@ckb-ccc/shell';

const ROOT = 'D:/vibeCoding/ckbKitty';
const RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';
const SALES = {
  new: '0xc962bad647bd50207e888dda81e04370d0829a58657d0d78cd84f1f01bdfa731',
  old: '0xdd250e45d3bef0f2b6a00413dec90bf4d47436a84f8088b2f45140f073e95f30',
};
const keys = new Map();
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
    else for (const [k, inv] of Object.entries(j.invites || {})) add(inv.player?.privateKey, `${f}:${k}:${inv.player?.houseName ?? ''}`);
  } catch { /* skip */ }
}

const client = ccc.ClientPublicTestnet.open({ urls: [RPC] }).value;
const hashToSrc = new Map();
for (const [k, src] of keys) {
  const signer = new ccc.SignerCkbPrivateKey(client, k);
  await signer.connect();
  const { script } = await signer.getRecommendedAddressObj();
  hashToSrc.set(script.hash().toLowerCase(), src);
}
console.log(`mapped ${hashToSrc.size} locks`);

for (const [label, codeHash] of Object.entries(SALES)) {
  let cursor = null, n = 0;
  for (let page = 0; page < 30; page++) {
    const r = await fetch(RPC, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'get_cells', params: [
        { script: { code_hash: codeHash, hash_type: 'data1', args: '0x' }, script_type: 'lock' },
        'asc', '0x64', ...(cursor ? [cursor] : []),
      ] }),
    }).then((x) => x.json()).then((x) => x.result);
    for (const o of r.objects || []) {
      n++;
      const args = String(o.output.lock.args || '');
      const owner = '0x' + args.slice(2, 66);
      const typeHash = o.output.type?.code_hash?.slice(0, 14) || 'none';
      console.log(`${label} ${o.out_point.tx_hash.slice(0, 12)} type=${typeHash} cap=${Number(BigInt(o.output.capacity) / 100000000n)} owner=${owner.slice(0, 14)} -> ${hashToSrc.get(owner.toLowerCase()) || '!! NO KEY !!'}`);
    }
    cursor = r.last_cursor;
    if (!cursor || (r.objects || []).length < 100) break;
  }
  console.log(`${label}: ${n} listings`);
}
await client.dispose?.();
