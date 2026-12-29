#!/usr/bin/env node
// TEMP read-only: list data hashes of all cells in the treasury wallet.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ccc } from '@ckb-ccc/shell';
const ROOT = 'D:/vibeCoding/ckbKitty';
const RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';
const data = JSON.parse(readFileSync(join(ROOT, 'data/testnet-wallets.json'), 'utf8'));
const wallets = Array.isArray(data) ? data : data.wallets;
const client = ccc.ClientPublicTestnet.open({ urls: [RPC] }).value;
const signer = new ccc.SignerCkbPrivateKey(client, wallets[0].privateKey);
await signer.connect();
const { script: lock } = await signer.getRecommendedAddressObj();
const cfg = JSON.parse(readFileSync(join(ROOT, 'testnet/config.json'), 'utf8'));
const wanted = {
  newCat: cfg.cat.codeHash, newEgg: cfg.egg.codeHash, newSale: cfg.sale.codeHash,
  configType: cfg.config.codeHash,
  oldCatA: '0xf418393729e6eb6c1d431fcfa335bcef408282cc62fa1a3e459869c6bac2309d',
  oldEggA: '0xab751b1b47ed1f0bedb8280db1506907d6d973ff60222b3128c513c4c40c9f45',
  oldCatB: cfg.config.params.oldCatCodeHash, oldEggB: cfg.config.params.oldEggCodeHash,
  oldSale: '0xdd250e45d3bef0f2b6a00413dec90bf4d47436a84f8088b2f45140f073e95f30',
  oldCatC: '0xaedcee94e03a245e5dbbe168c5aa19a40fee25bf7357a7724f1983073b540788',
};
const found = new Map();
for await (const c of client.findCells({ script: lock, scriptType: 'lock', withData: true })) {
  if (!c.outputData || c.outputData === '0x') continue;
  const h = ccc.hashCkb(c.outputData);
  found.set(h, (found.get(h) || 0) + 1);
}
for (const [name, h] of Object.entries(wanted)) {
  console.log(`${name.padEnd(10)} ${h}  live=${found.get(h.toLowerCase()) || 0}`);
}
console.log('all data hashes in treasury:', JSON.stringify([...found.entries()], null, 2));
await client.dispose?.();
