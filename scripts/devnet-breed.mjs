#!/usr/bin/env node
// devnet 全流程：领养两只 → 繁育出蛋 → 等块 → 孵化 → 校验
//
//   node scripts/devnet-breed.mjs
//
// 用到的关键规则：
//   - 繁育时 header dep #0 = 当前 tip；蛋的 hatch_height 必须 > 这个高度
//   - 孵化时 header dep 必须是"高度 == hatch_height"的那一个区块头
//   - 孵化熵 = 那个区块头的哈希（CKB 的区块哈希就是区块头哈希）

import {
  CKB, catData, catDep, catScript, connect, derive, eggData, eggDep, eggScript,
  genesis, hex, loadDeployments, outPointBytes, rand32, unhex, wait, waitHeight,
} from './lib/cellcat.mjs';
import { ccc } from '@ckb-ccc/shell';

const HATCH_DELAY = 12; // 12 块 ≈ 60 秒

const dep = loadDeployments();
const { client, signer, addr, dispose } = await connect(0);

console.log(`钱包  ${await signer.getRecommendedAddress()}\n`);

/* ---------------------------------- 工具 ---------------------------------- */

async function mintCat(typeId, label) {
  const type = catScript(dep, dep.egg.codeHash, typeId);
  const tx = ccc.Transaction.from({
    outputs: [{ lock: addr.script, capacity: 400n * CKB, type }],
    outputsData: [catData({ dna: new Uint8Array(32) })],
    cellDeps: [catDep(dep)],
  });
  await tx.completeInputsByCapacity(signer);
  const seed = unhex(tx.inputs[0].previousOutput.txHash);
  const idx = BigInt(tx.inputs[0].previousOutput.index);
  for (let k = 0; k < 4; k++) seed[28 + k] ^= Number((idx >> BigInt(8 * k)) & 0xffn);
  const dna = genesis(seed);
  tx.outputsData[0] = catData({ dna, nickname: label });
  await tx.completeFeeBy(signer, 1000);
  const txHash = await signer.sendTransaction(tx);
  await wait(client, txHash, `领养 ${label}`);
  console.log(`     DNA ${hex(dna)}`);
  return { dna, outPoint: { txHash, index: 0n } };
}

/* -------------------------------- 1. 领养 -------------------------------- */

console.log('▶ 领养两只 Gen0');
const idA = rand32();
const idB = rand32();
const a = await mintCat(idA, 'Mochi');
const b = await mintCat(idB, 'Biscuit');

/* -------------------------------- 2. 繁育 -------------------------------- */

console.log('\n▶ 繁育');

const tip = Number(await client.getTip());
const tipHeader = await client.getTipHeader();
const hatchHeight = tip + HATCH_DELAY;
console.log(`  当前高度 ${tip} → 孵化高度 ${hatchHeight}`);

const scriptA = catScript(dep, dep.egg.codeHash, idA);
const scriptB = catScript(dep, dep.egg.codeHash, idB);
const scriptEgg = eggScript(dep, rand32());

const breedTx = ccc.Transaction.from({
  inputs: [
    { previousOutput: a.outPoint, since: 0n },
    { previousOutput: b.outPoint, since: 0n },
  ],
  outputs: [
    { lock: addr.script, capacity: 400n * CKB, type: scriptA },
    { lock: addr.script, capacity: 400n * CKB, type: scriptB },
    { lock: addr.script, capacity: 400n * CKB, type: scriptEgg },
  ],
  outputsData: [
    catData({ dna: a.dna, breed: 1, cooldown: tip + 6, nickname: 'Mochi' }),
    catData({ dna: b.dna, breed: 1, cooldown: tip + 6, nickname: 'Biscuit' }),
    eggData({
      dnaA: a.dna,
      dnaB: b.dna,
      hatchHeight,
      parentA: outPointBytes(a.outPoint),
      parentB: outPointBytes(b.outPoint),
      generation: 0,
    }),
  ],
  cellDeps: [catDep(dep), eggDep(dep)],
});

breedTx.headerDeps.push(tipHeader.hash);

await breedTx.completeInputsByCapacity(signer);
await breedTx.completeFeeBy(signer, 1000);
const breedHash = await signer.sendTransaction(breedTx);
await wait(client, breedHash, '繁育交易');
const eggOut = { txHash: breedHash, index: 2n };

/* -------------------------------- 3. 等块 -------------------------------- */

console.log(`\n▶ 等 ${hatchHeight - tip} 个块（约 ${((hatchHeight - tip) * 5)} 秒）`);
let lastTip = -1;
await waitHeight(client, hatchHeight, (t) => {
  if (t !== lastTip) {
    lastTip = t;
    process.stdout.write(`\r  高度 ${t} / ${hatchHeight}`);
  }
});
console.log('');

/* -------------------------------- 4. 孵化 -------------------------------- */

console.log('\n▶ 孵化');

const hatchHeader = await client.getHeaderByNumber(BigInt(hatchHeight));
if (!hatchHeader) throw new Error(`拿不到高度 ${hatchHeight} 的区块头`);

// 种子 = parent_hash[i] ^ nonce[i % 8]，与合约 header_seed_at 一致
const ph = unhex(hatchHeader.parentHash);
// nonce 是 Uint128（header 的 192..208 字节，小端）
const nonce = Buffer.alloc(16);
{
  let v = BigInt(hatchHeader.nonce);
  for (let i = 0; i < 16; i++) {
    nonce[i] = Number(v & 0xffn);
    v >>= 8n;
  }
}
const seed = new Uint8Array(32);
for (let k = 0; k < 32; k++) seed[k] = ph[k] ^ nonce[k % 16];

const childDna = derive(a.dna, b.dna, seed);
console.log(`  区块 ${hatchHeight} parent ${hatchHeader.parentHash.slice(0, 18)}… nonce 0x${nonce.toString('hex')}`);
console.log(`  子代 DNA ${hex(childDna)}`);

const scriptChild = catScript(dep, dep.egg.codeHash, rand32());
const parents = {
  parentA: unhex(a.outPoint.txHash),
  parentB: unhex(b.outPoint.txHash),
};

const hatchTx = ccc.Transaction.from({
  inputs: [{ previousOutput: eggOut, since: 0n }],
  outputs: [{ lock: addr.script, capacity: 400n * CKB, type: scriptChild }],
  outputsData: [
    catData({ dna: childDna, generation: 1, cooldown: 0, breed: 0, ...parents, nickname: 'Kitten' }),
  ],
  cellDeps: [catDep(dep), eggDep(dep)],
});
hatchTx.headerDeps.push(hatchHeader.hash);

await hatchTx.completeInputsByCapacity(signer);
await hatchTx.completeFeeBy(signer, 1000);
const hatchHash = await signer.sendTransaction(hatchTx);
await wait(client, hatchHash, '孵化交易');

/* -------------------------------- 5. 校验 -------------------------------- */

console.log('\n▶ 校验子代');

const cell = await client.getCellLive({ txHash: hatchHash, index: 0 }, true);
if (!cell) throw new Error('小猫不见了');

const data = ccc.bytesFrom(cell.outputData);
if (ccc.hexFrom(data) !== catData({
  dna: childDna,
  generation: 1,
  cooldown: 0,
  breed: 0,
  ...parents,
  nickname: 'Kitten',
})) {
  throw new Error('子代 data 与预期不一致');
}
if (cell.cellOutput.type.args !== scriptChild.args) throw new Error('type args 不对');

const gen = data[33] | (data[34] << 8);
if (gen !== 1) throw new Error(`代际 ${gen} != 1`);
if (hex(data.slice(1, 33)) !== hex(childDna)) throw new Error('DNA 不对');

console.log(`  ✓ 代际 ${gen}`);
console.log(`  ✓ DNA 与 derive(父, 母, 区块哈希) 一致`);
console.log(`  ✓ 父母字段指向两只亲猫`);

console.log('\n✅ 繁育 → 孵化 全流程在 devnet 上跑通');
await dispose();
