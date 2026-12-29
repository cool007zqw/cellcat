#!/usr/bin/env node
// TEMP read-only global type-cell scan.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'D:/vibeCoding/ckbKitty';
const RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';
const cfg = JSON.parse(readFileSync(join(ROOT, 'testnet/config.json'), 'utf8'));

async function rpc(method, params) {
  const r = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result;
}
const CKB = 100000000n;
const formats = (v) => (BigInt(v) / CKB).toString();

const TARGETS = [
  ['newCat', cfg.cat.codeHash],
  ['newEgg', cfg.egg.codeHash],
  ['sale', cfg.sale.codeHash],
  ['oldCat-A', '0xf418393729e6eb6c1d431fcfa335bcef408282cc62fa1a3e459869c6bac2309d'],
  ['oldEgg-A', '0xab751b1b47ed1f0bedb8280db1506907d6d973ff60222b3128c513c4c40c9f45'],
  ['oldCat-B', cfg.config.params.oldCatCodeHash],
  ['oldEgg-B', cfg.config.params.oldEggCodeHash],
  ['oldSale', '0xbe4c150c56c42f6838a8babf29d637b0e7c372b60d6fb278e0e67d705c6ed5d4'],
  ['config', cfg.config.codeHash],
];

for (const [name, codeHash] of TARGETS) {
  for (const hashType of ['data1', 'type']) {
    let cursor = null, count = 0, total = 0n;
    const locks = {}, dataLens = {};
    for (let page = 0; page < 40; page++) {
      const r = await rpc('get_cells', [
        { script: { code_hash: codeHash, hash_type: hashType, args: '0x' }, script_type: 'type' },
        'asc', '0x64', ...(cursor ? [cursor] : []),
      ]);
      for (const o of r.objects || []) {
        count++;
        total += BigInt(o.output.capacity);
        const lh = String(o.output.lock.code_hash).slice(0, 14);
        locks[lh] = (locks[lh] || 0) + 1;
        const dlen = (o.output_data?.length ? (o.output_data.length - 2) / 2 : 0);
        dataLens[dlen] = (dataLens[dlen] || 0) + 1;
      }
      cursor = r.last_cursor;
      if (!cursor || (r.objects || []).length < 100) break;
    }
    if (count) console.log(`${name}/${hashType}: ${count} cells, ${formats(total)} CKB, locks=${JSON.stringify(locks)}, dataLen=${JSON.stringify(dataLens)}`);
  }
}
