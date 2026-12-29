#!/usr/bin/env node
// 部署 v2：config-type + ConfigCell + cat-type + egg-type
//
//   node scripts/deploy-v2.mjs
//
// ⚠️ 会换掉 cat-type / egg-type 的 code hash，链上已有的旧猫不再被识别。

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { connect, CKB, DEVNET } from './lib/cellcat.mjs';
import { encodeConfig } from './lib/config-layout.mjs';
import { ccc } from '@ckb-ccc/shell';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = (n) => new Uint8Array(readFileSync(join(ROOT, `target/riscv64imac-unknown-none-elf/release/${n}`)));
const rand32 = () => ccc.hexFrom(crypto.getRandomValues(new Uint8Array(32)));

const { client, signer, addr, dispose } = await connect(0);

const send = async (tx, label) => {
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1000);
  const hash = await signer.sendTransaction(tx);
  await client.waitTransaction(hash, 1, 120_000);
  console.log(`  ✓ ${label}  ${hash}`);
  return hash;
};

const deployCode = async (name, bin) => {
  const hash = await send(
    ccc.Transaction.from({
      outputs: [{ lock: addr.script, capacity: BigInt(bin.length) * CKB + 2000n * CKB }],
      outputsData: [ccc.hexFrom(bin)],
    }),
    `部署 ${name}`
  );
  return { codeHash: ccc.hashCkb(bin), outPoint: { txHash: hash, index: 0 } };
};

/* ---------------------------- 1. 治理参数 ---------------------------- */

console.log('▶ 部署全部合约（v2 安全版）');

const config = await deployCode('config-type', BIN('config-type'));
const cat = await deployCode('cat-type', BIN('cat-type'));
const egg = await deployCode('egg-type', BIN('egg-type'));

const old = JSON.parse(readFileSync(join(ROOT, 'deployments.devnet.json'), 'utf8'));

// args = [type_id 32][governance lock hash 32]，治理权 = account-0
const govLock = addr.script;
const cfgArgs = ccc.hexFrom(
  ccc.bytesConcat(ccc.bytesFrom(rand32()), ccc.bytesFrom(govLock.hash()))
);
const cfgScript = ccc.Script.from({ codeHash: config.codeHash, hashType: 'data1', args: cfgArgs });

// 金库用一个单独的 devnet 地址（account-9），这样费用看得见
const accts = JSON.parse(readFileSync(join(DEVNET, 'config/accounts.json'), 'utf8'));
const treasuryLock = {
  codeHash: accts.lock.codeHash,
  hashType: accts.lock.hashType,
  args: accts.accounts[9].lockArg,
};
const treasuryHash = ccc.Script.from(treasuryLock).hash();

const params = {
  maxBreed: 8,
  cooldownBase: 60,
  step: 6,
  fee: 200 * 100_000_000,
  hatchDelay: 12,
  treasury: treasuryHash,
  treasuryLock,
  genesisFee: 0,
  catCodeHash: cat.codeHash,
  eggCodeHash: egg.codeHash,
  oldCatCodeHash: old.cat?.codeHash || cat.codeHash,
  oldEggCodeHash: old.egg?.codeHash || egg.codeHash,
  migrationLockHash: govLock.hash(),
  oldConfigHash: old.config?.scriptHash || cfgScript.hash(),
};
const cfgTx = await send(
  ccc.Transaction.from({
    outputs: [{ lock: addr.script, capacity: 500n * CKB, type: cfgScript }],
    outputsData: [ccc.hexFrom(encodeConfig(params))],
    cellDeps: [{ outPoint: config.outPoint, depType: 'code' }],
  }),
  '创建 ConfigCell'
);
const cfgHash = cfgScript.hash();
console.log(`  config type hash ${cfgHash}`);

console.log('\n参数：', params);
console.log(`  cat  ${cat.codeHash}`);
console.log(`  egg  ${egg.codeHash}`);
console.log(`  cfg  ${config.codeHash}`);

writeFileSync(
  join(ROOT, 'deployments.devnet.json'),
  JSON.stringify(
    {
      ...old,
      cat,
      egg,
      config: {
        ...config,
        cell: { txHash: cfgTx, index: 0 },
        scriptHash: cfgHash,
        params,
      },
    },
    null,
    2
  )
);
console.log('\n写入 deployments.devnet.json');

await dispose();
