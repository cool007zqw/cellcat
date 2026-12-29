import assert from 'node:assert/strict';
import {
  defaultTraitFilter,
  hasTraitFilter,
  traitFilterLabel,
  evalTraitFilter,
  summarizeTraitCounts,
  findSharedRareGenes,
  traceGeneOrigins,
} from '../web/persona.js';

/** 构造一份可控 32 字节 DNA，默认全 0（每字节高 4 位显性、低 4 位隐性） */
function makeDna(pairs = {}) {
  const dna = new Uint8Array(32);
  for (const [idxStr, [dom, rec]] of Object.entries(pairs)) {
    const i = Number(idxStr);
    dna[i] = ((dom & 0x0f) << 4) | (rec & 0x0f);
  }
  return dna;
}

// loci 参考：
// 1: coat (14 = 午夜, w=1 传说)
// 2: pattern (15 = 彩虹, w=1 传说)
// 4: eyes (14 = 异瞳, w=1 传说; 15 = 星辉, w=1 传说)
// 7: tail (15 = 九尾, w=1 传说)

// 1. evalTraitFilter: 显性 / 隐性 / 关键词 / rareRecOnly
{
  const catDom = makeDna({ 4: [14, 0] }); // 显性 异瞳
  const catRec = makeDna({ 4: [0, 14] }); // 隐性 异瞳
  const catBoth = makeDna({ 4: [14, 14] }); // 显隐双 异瞳
  const catPlain = makeDna({ 4: [0, 0] });

  const fRec = { ...defaultTraitFilter(), locusKey: 'eyes', alleleIdx: 14, scope: 'rec' };
  assert.equal(hasTraitFilter(fRec), true);
  assert.equal(traitFilterLabel(fRec), '仅隐性·瞳色·异瞳');
  assert.equal(evalTraitFilter(catDom, fRec).matched, false);
  assert.deepEqual(evalTraitFilter(catRec, fRec), { matched: true, hitTag: '隐·异瞳' });
  assert.deepEqual(evalTraitFilter(catBoth, fRec), { matched: true, hitTag: '隐·异瞳' });
  assert.equal(evalTraitFilter(catPlain, fRec).matched, false);

  const fAny = { ...defaultTraitFilter(), locusKey: 'eyes', alleleIdx: 14, scope: 'any' };
  assert.deepEqual(evalTraitFilter(catDom, fAny), { matched: true, hitTag: '显·异瞳' });
  assert.deepEqual(evalTraitFilter(catRec, fAny), { matched: true, hitTag: '隐·异瞳' });
  assert.deepEqual(evalTraitFilter(catBoth, fAny), { matched: true, hitTag: '双·异瞳' });

  const fQuery = { ...defaultTraitFilter(), query: '异瞳', scope: 'rec' };
  assert.equal(evalTraitFilter(catDom, fQuery).matched, false);
  assert.deepEqual(evalTraitFilter(catRec, fQuery), { matched: true, hitTag: '隐·异瞳' });

  const fRareRec = { ...defaultTraitFilter(), rareRecOnly: true };
  assert.equal(evalTraitFilter(catPlain, fRareRec).matched, false);
  assert.deepEqual(evalTraitFilter(catRec, fRareRec), { matched: true, hitTag: '隐·异瞳' });
}

// 2. summarizeTraitCounts: 统计与稀有度排序
{
  const list = [
    makeDna({ 4: [0, 14], 2: [1, 15] }), // 隐·异瞳, 显·虎斑, 隐·彩虹
    makeDna({ 4: [0, 14], 2: [1, 0] }),  // 隐·异瞳, 显·虎斑
  ];
  const recItems = summarizeTraitCounts(list, { scope: 'rec', query: '异瞳' });
  assert.equal(recItems.length, 1);
  assert.equal(recItems[0].locusKey, 'eyes');
  assert.equal(recItems[0].alleleIdx, 14);
  assert.equal(recItems[0].count, 2);

  const topRec = summarizeTraitCounts(list, { scope: 'rec', limit: 5 });
  assert.equal(topRec[0].weight, 1);
  assert.equal(topRec[0].count, 2);
}

// 3. findSharedRareGenes: 繁育同隐性搭档
{
  const a = makeDna({ 4: [0, 14], 2: [15, 0] }); // 隐·异瞳 + 显·彩虹
  const b = makeDna({ 4: [0, 14], 7: [0, 15] }); // 隐·异瞳 + 隐·九尾
  const c = makeDna({ 4: [1, 2] });
  const sharedAB = findSharedRareGenes(a, b);
  assert.equal(sharedAB.length, 1);
  assert.equal(sharedAB[0].alleleZh, '异瞳');
  assert.equal(sharedAB[0].bothRec, true);
  assert.equal(findSharedRareGenes(a, c).length, 0);
}

// 4. traceGeneOrigins: 父母、祖父母、隐性觉醒、变异溯源
{
  const gpAA = makeDna({ 4: [14, 0], 2: [15, 0] }); // 爷爷有 显·异瞳、显·彩虹
  const gpAB = makeDna({});
  const gpBA = makeDna({ 7: [0, 15] }); // 外公有 隐·九尾
  const gpBB = makeDna({});

  const father = makeDna({ 4: [0, 14], 2: [15, 0] }); // 爸爸：隐·异瞳（来自爷爷）、显·彩虹（来自爷爷）
  const mother = makeDna({ 4: [0, 14], 7: [0, 15] }); // 妈妈：隐·异瞳、隐·九尾（来自外公）

  // 主角：
  // - locus 4 (eyes): 显性 14 (异瞳) -> 父母都只有隐性 14 => 隐性觉醒
  // - locus 2 (pattern): 显性 15 (彩虹) -> 来自爸爸显性·爷爷
  // - locus 7 (tail): 隐性 15 (九尾) -> 来自妈妈隐性·外公
  // - locus 1 (coat): 显性 14 (午夜) -> 父母都没有 14 => 稀有变异
  const child = makeDna({ 4: [14, 0], 2: [15, 0], 7: [0, 15], 1: [14, 0] });

  const origins = traceGeneOrigins(child, {
    parents: [father, mother],
    grandparents: [
      [gpAA, gpAB],
      [gpBA, gpBB],
    ],
  });

  assert.equal(origins.get('4:d')?.cls, 'origin-wake');
  assert.match(origins.get('4:d')?.label || '', /隐性觉醒/);
  assert.equal(origins.get('2:d')?.label, '← 爸爸显·爷爷');
  assert.equal(origins.get('7:r')?.label, '← 妈妈隐·外公');
  assert.equal(origins.get('1:d')?.cls, 'origin-mut');
  assert.equal(origins.get('1:d')?.label, '✦ 稀有变异');

  // 创世猫无父母时返回空 Map
  assert.equal(traceGeneOrigins(child, { parents: [null, null], grandparents: [[null, null], [null, null]] }).size, 0);
}

console.log('ALL PEDIGREE & TRAIT FILTER TESTS PASSED');
