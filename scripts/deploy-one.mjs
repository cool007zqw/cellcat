#!/usr/bin/env node
// 单独部署一个脚本并合并进 deployments.devnet.json
//
//   node scripts/deploy-one.mjs sale-lock target/riscv64imac-unknown-none-elf/release/sale-lock
//
// 用途：cat-type / egg-type 已经部署过、链上有猫了，不能因为加一个新脚本就把
// 旧部署换掉（code hash 一变，旧猫就"看不见"了）。

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { connect, CKB } from './lib/cellcat.mjs';
import { ccc } from '@ckb-ccc/shell';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const [name, binPath] = process.argv.slice(2);
if (!name || !binPath) {
  console.error('用法: node scripts/deploy-one.mjs <name> <binary>');
  process.exit(1);
}

const bin = new Uint8Array(readFileSync(join(ROOT, binPath)));
const codeHash = ccc.hashCkb(bin);

const { client, signer, addr, dispose } = await connect(0);

const tx = ccc.Transaction.from({
  outputs: [{ lock: addr.script, capacity: BigInt(bin.length) * CKB + 2000n * CKB }],
  outputsData: [ccc.hexFrom(bin)],
});
await tx.completeInputsByCapacity(signer);
await tx.completeFeeBy(signer, 1000);
const txHash = await signer.sendTransaction(tx);
await client.waitTransaction(txHash, 1, 120_000);

console.log(`部署 ${name}: ${txHash}`);
console.log(`  code_hash ${codeHash}`);

const file = join(ROOT, 'deployments.devnet.json');
const dep = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
dep[name] = { name, codeHash, outPoint: { txHash, index: 0 } };
writeFileSync(file, JSON.stringify(dep, null, 2));
console.log(`写入 ${file}`);

await dispose();
