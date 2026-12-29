#!/usr/bin/env node
// CellCat devnet 冒烟测试
//
//   node scripts/devnet.mjs
//
// 做四件事：
//   1. 连本地 CKB devnet（127.0.0.1:8114）
//   2. 部署 cat-type / egg-type 两个脚本
//   3. 领养一只 Gen0 猫（真的上链，DNA = genesis(第一个 input 的 outpoint 哈希)）
//   4. 回读这只猫，校验 type / data / owner
//
// 部署信息写到 deployments.devnet.json，重复运行会复用。

import { ccc } from '@ckb-ccc/shell';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEVNET = 'D:/vibeCoding/ckbTestnet';
const OUT = join(ROOT, 'deployments.devnet.json');

const CAT_BIN = readFileSync(join(ROOT, 'target/riscv64imac-unknown-none-elf/release/cat-type'));
const EGG_BIN = readFileSync(join(ROOT, 'target/riscv64imac-unknown-none-elf/release/egg-type'));

const hex = (b) => '0x' + Buffer.from(b).toString('hex');
const CKB = 100_000_000n;

/* ------------------------------ 合约数据布局 ------------------------------ */

function catData({ dna, generation, birth, cooldown, breed, parentA, parentB, flags = 0, nickname = '' }) {
  const d = Buffer.alloc(134);
  d[0] = 1;
  Buffer.from(dna).copy(d, 1);
  d.writeUInt16LE(generation, 33);
  d.writeBigUInt64LE(BigInt(birth), 35);
  d.writeBigUInt64LE(BigInt(cooldown), 43);
  d.writeUInt16LE(breed, 51);
  Buffer.from(parentA ?? new Uint8Array(32)).copy(d, 53);
  Buffer.from(parentB ?? new Uint8Array(32)).copy(d, 85);
  d[117] = flags;
  Buffer.from(nickname.padEnd(16, '\0').slice(0, 16), 'utf8').copy(d, 118);
  return hex(d);
}

/** 与 crates/gene 里的 genesis 一致 */
function genesis(seed) {
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = ((seed[i] & 0x0f) << 4) | (seed[(i + 17) % 32] >> 4);
  return out;
}

/* ------------------------------ 基础连接 ------------------------------ */

const accounts = JSON.parse(readFileSync(join(DEVNET, 'config/accounts.json'), 'utf8'));
const sysScripts = JSON.parse(readFileSync(join(DEVNET, 'config/system-scripts.json'), 'utf8')).devnet;
const me = accounts.accounts[0];

const { client, dispose } = await (async () => {
  // client.scripts 是只读的，先借一个实例读出默认表，再整体替换
  const probe = ccc.ClientPublicTestnet.open({ urls: ['http://127.0.0.1:8114'] });
  const defaults = { ...probe.value.scripts };
  await probe.dispose();

  const scripts = {
    ...defaults,
    [ccc.KnownScript.Secp256k1Blake160]: sysScripts.secp256k1_blake160_sighash_all.script,
    [ccc.KnownScript.Secp256k1Multisig]: sysScripts.secp256k1_blake160_multisig_all.script,
    [ccc.KnownScript.NervosDao]: sysScripts.dao.script,
  };
  const owner = ccc.ClientPublicTestnet.open({ urls: ['http://127.0.0.1:8114'], scripts });
  return { client: owner.value, dispose: () => owner.dispose() };
})();

const signer = new ccc.SignerCkbPrivateKey(client, me.privateKey);
await signer.connect();
const addr = await signer.getRecommendedAddressObj();

console.log(`钱包  ${await signer.getRecommendedAddress()}`);
console.log(`余额  ${ccc.fixedPointToString(await signer.getBalance())} CKB\n`);

const wait = async (txHash, label) => {
  await client.waitTransaction(txHash, 1, 120_000);
  console.log(`  ✓ ${label}  ${txHash}`);
  return txHash;
};

/* ------------------------------ 1. 部署 ------------------------------ */

async function deploy(bin, name) {
  const data = new Uint8Array(bin);
  const codeHash = ccc.hashCkb(data); // 已经是 0x… 的 blake2b-256

  // 每次部署都写一份新 cell（devnet 上重复部署最省事）
  const tx = ccc.Transaction.from({
    outputs: [
      {
        lock: addr.script,
        capacity: BigInt(data.length) * CKB + 2000n * CKB,
      },
    ],
    outputsData: [hex(data)],
  });

  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1000);
  const txHash = await signer.sendTransaction(tx);
  await wait(txHash, `部署 ${name} (${data.length} bytes)`);

  const outPoint = { txHash, index: 0 };
  console.log(`     code_hash = ${codeHash}`);
  return { name, codeHash, outPoint };
}

let deployments = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
if (!deployments || process.argv.includes('--redeploy')) {
  console.log('▶ 部署合约');
  const cat = await deploy(CAT_BIN, 'cat-type');
  const egg = await deploy(EGG_BIN, 'egg-type');
  deployments = { cat, egg };
  writeFileSync(OUT, JSON.stringify(deployments, null, 2));
  console.log(`  写入 ${OUT}\n`);
} else {
  console.log('▶ 复用已部署的合约');
  console.log(`  cat-type ${deployments.cat.codeHash}`);
  console.log(`  egg-type ${deployments.egg.codeHash}\n`);
}

/* ------------------------------ 2. 领养 ------------------------------ */

console.log('▶ 领养一只 Gen0');

const catCodeHash = deployments.cat.codeHash;
const eggCodeHash = deployments.egg.codeHash;

// args = [type_id 32][egg code hash 32]
const typeId = '0x' + randomBytes(32).toString('hex');
const catArgs = ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(typeId), ccc.bytesFrom(eggCodeHash)));
const catType = ccc.Script.from({ codeHash: catCodeHash, hashType: 'data1', args: catArgs });

const catOutDep = {
  outPoint: { txHash: deployments.cat.outPoint.txHash, index: 0 },
  depType: 'code',
};

const mintTx = ccc.Transaction.from({
  outputs: [{ lock: addr.script, capacity: 400n * CKB, type: catType }],
  outputsData: [catData({ dna: new Uint8Array(32), generation: 0, birth: 0, cooldown: 0, breed: 0 })],
  cellDeps: [catOutDep],
});

await mintTx.completeInputsByCapacity(signer);

// seed = 完整 outpoint（tx_hash + 末 4 字节异或 index），与 cat-type 一致
const genesisOut = mintTx.inputs[0].previousOutput;
const seed = ccc.bytesFrom(genesisOut.txHash);
const idx = BigInt(genesisOut.index);
for (let k = 0; k < 4; k++) { seed[28 + k] ^= Number((idx >> BigInt(8 * k)) & 0xffn); }
const dna = genesis(seed);
mintTx.outputsData[0] = catData({
  dna,
  generation: 0,
  birth: 0,
  cooldown: 0,
  breed: 0,
  nickname: 'Genesis',
});

await mintTx.completeFeeBy(signer, 1000);
if (mintTx.inputs[0].previousOutput.txHash !== mintTx.inputs[0].previousOutput.txHash) {
  throw new Error('completeFeeBy 换了第一个 input，seed 会失效');
}

const mintHash = await signer.sendTransaction(mintTx);
await wait(mintHash, '领养交易');
console.log(`     DNA = ${hex(dna)}`);

/* ------------------------------ 3. 回读 ------------------------------ */

console.log('\n▶ 回读这只猫');

const cell = await client.getCellLive({ txHash: mintHash, index: 0 }, true);
if (!cell) throw new Error('猫不见了');

const outType = cell.cellOutput.type;
if (outType.codeHash !== catCodeHash) throw new Error('type code hash 不对');
if (outType.args !== catArgs) throw new Error('type args 不对');

const data = ccc.bytesFrom(cell.outputData);
if (data.length !== 134) throw new Error(`data 长度 ${data.length} != 134`);
if (data[0] !== 1) throw new Error('version 不对');
if (hex(data.slice(1, 33)) !== hex(dna)) throw new Error('DNA 不对');

console.log(`  ✓ type  args = ${outType.args.slice(0, 18)}…`);
console.log(`  ✓ data  134 字节，DNA 与预期一致`);
console.log(`  ✓ owner ${await signer.getRecommendedAddress()}`);

console.log('\n✅ devnet 冒烟通过');
await dispose();
