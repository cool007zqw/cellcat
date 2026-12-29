// 家谱加载优化回归：验证解析结果不变，且 get_transaction 被合并成批量请求。
// 运行：node scripts/test-pedigree-perf.mjs
import assert from 'node:assert/strict';
import { createPedigreeUI } from '../web/pedigree-ui.js';
import { toHex } from '../web/gene.js';

const CAT = 'cat-code-hash';
const EGG = 'egg-code-hash';
const h = (x) => `0x${x}`;
const u = (hex) => Uint8Array.from(Buffer.from(String(hex).replace(/^0x/, ''), 'hex'));
const rep = (s, n = 32) => s.repeat(n);

function setup(ops = {}) {
  const S = { cfg: { rpc: '/rpc', cat: { codeHash: CAT }, egg: { codeHash: EGG } }, cats: [] };
  const txMap = new Map();
  const calls = [];
  const parentMap = new Map(); // dnaHex -> [parentA txhash, parentB txhash]

  const catOutput = (dna) => ({ type: { code_hash: CAT, args: h(dna) }, capacity: '0x1' });
  const eggOutput = () => ({ type: { code_hash: EGG, args: '0x' }, capacity: '0x1' });
  const mkTx = (dnaOuts, inputs = []) => ({
    outputs: dnaOuts.map(catOutput),
    outputs_data: dnaOuts.map(h),
    inputs,
  });

  const ui = createPedigreeUI({
    getState: () => S,
    rpc: async () => { throw new Error('不应走单笔回退'); },
    decodeCat: (data) => {
      const dna = u(data);
      const [pa, pb] = parentMap.get(toHex(dna)) || [null, null];
      return {
        dna,
        parentA: pa ? u(pa) : new Uint8Array(32),
        parentB: pb ? u(pb) : new Uint8Array(32),
        nickname: '',
      };
    },
    decodeEgg: (data) => {
      const b = u(data);
      return { dnaA: b.slice(0, 32), dnaB: b.slice(32, 64) };
    },
    toHex,
  });

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const reqs = JSON.parse(opts.body);
    calls.push(reqs);
    const json = reqs.map((r) => {
      const tx = txMap.get(String(r.params[0]).toLowerCase());
      return { id: r.id, jsonrpc: '2.0', result: { transaction: tx ?? null } };
    });
    return { ok: true, json: async () => json };
  };

  return {
    ui, S, txMap, calls, parentMap, catOutput, eggOutput, mkTx,
    put: (hash, tx) => txMap.set(h(hash).toLowerCase(), tx),
    restore: () => { globalThis.fetch = realFetch; },
    ...ops,
  };
}

// 1. 基本情况：父母各在一笔交易里，合并成 1 次批量请求
{
  const t = setup();
  const HA = rep('aa'), HB = rep('bb'), DA = rep('11'), DB = rep('22'), DC = rep('cc');
  t.put(HA, t.mkTx([DA]));
  t.put(HB, t.mkTx([DB]));
  const child = { dna: u(DC), parentA: u(HA), parentB: u(HB), outPoint: { txHash: h(rep('ff')) } };
  const parents = await t.ui.resolveParents(child);
  assert.equal(parents.length, 2);
  assert.equal(toHex(parents[0].cat.dna), DA);
  assert.equal(toHex(parents[1].cat.dna), DB);
  assert.equal(t.calls.length, 1, '两笔父母交易应合并为一次 batch');
  assert.equal(t.calls[0].length, 2);
  assert.equal(parents.every((p) => p.readonly), true);
  t.restore();
}

// 2. 同笔繁育有多个猫输出：用蛋 DNA 区分父母，且两轮各一次 batch
{
  const t = setup();
  const HA = rep('aa'), HB = rep('bb'), HATCH = rep('cc'), EGG = rep('dd');
  const DA = rep('11'), DB = rep('22'), DX = rep('33'), DY = rep('44'), DC = rep('55');
  // 父 A 的真实猫在输出 1，母 B 的真实猫在输出 0
  t.put(HA, t.mkTx([DX, DA]));
  t.put(HB, t.mkTx([DB, DY]));
  t.put(HATCH, { outputs: [], outputs_data: [], inputs: [{ previous_output: { tx_hash: h(EGG), index: 0 } }] });
  t.put(EGG, {
    outputs: [t.eggOutput(), t.eggOutput()],
    outputs_data: [h(DA + DB), '0x'],
    inputs: [],
  });
  const child = { dna: u(DC), parentA: u(HA), parentB: u(HB), outPoint: { txHash: h(HATCH) } };
  const parents = await t.ui.resolveParents(child);
  assert.equal(toHex(parents[0].cat.dna), DA);
  assert.equal(toHex(parents[1].cat.dna), DB);
  assert.equal(t.calls.length, 3, '父母一轮 + 孵化交易 + 蛋交易各一次 batch');
  assert.deepEqual(t.calls.map((c) => c.length), [2, 1, 1]);
  t.restore();
}

// 3. 三代树：四位祖辈并行解析，相同哈希去重，缓存命中不再请求
{
  const t = setup();
  const HA = rep('aa'), HB = rep('bb');
  const DA = rep('11'), DB = rep('22'), DC = rep('33');
  const G1 = rep('01'), G2 = rep('02'), G3 = rep('03'), G4 = rep('04');
  const DG1 = rep('a1'), DG2 = rep('a2'), DG3 = rep('b1'), DG4 = rep('b2');
  t.put(HA, t.mkTx([DA]));
  t.put(HB, t.mkTx([DB]));
  for (const [hash, dna] of [[G1, DG1], [G2, DG2], [G3, DG3], [G4, DG4]]) t.put(hash, t.mkTx([dna]));
  t.parentMap.set(DA, [G1, G2]);
  t.parentMap.set(DB, [G3, G4]);
  const child = { dna: u(DC), parentA: u(HA), parentB: u(HB), outPoint: { txHash: h(rep('ff')) } };

  const ped = await t.ui.resolvePedigree(child);
  assert.equal(toHex(ped.parents[0].cat.dna), DA);
  assert.equal(toHex(ped.parents[1].cat.dna), DB);
  assert.equal(toHex(ped.grandparents[0][0].cat.dna), DG1);
  assert.equal(toHex(ped.grandparents[0][1].cat.dna), DG2);
  assert.equal(toHex(ped.grandparents[1][0].cat.dna), DG3);
  assert.equal(toHex(ped.grandparents[1][1].cat.dna), DG4);
  assert.equal(t.calls.length, 2, '父母一轮 + 四位祖辈一轮，共两次 batch');
  assert.deepEqual(t.calls.map((c) => c.length), [2, 4]);

  // 缓存命中：同一只猫再解析不再发请求
  const before = t.calls.length;
  await t.ui.resolveParents(child);
  await t.ui.resolvePedigree(child);
  assert.equal(t.calls.length, before, '重复解析应全部命中缓存');
  t.restore();
}

console.log('PEDIGREE LOADING OPTIMIZATION TESTS PASSED');
