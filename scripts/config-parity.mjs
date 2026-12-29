#!/usr/bin/env node
// ConfigData 布局一致性向量生成器（JS 编码 ↔ Rust 解码）
//
//   node scripts/config-parity.mjs            生成 fixtures/configs.txt
//   node scripts/config-parity.mjs --check    校验 Rust 侧解析结果与 JS 一致
//
// 与 parity.mjs（基因向量）同风格：fixtures 用纯文本，不给 no_std 仓库引入 JSON 依赖。

import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_LEN, CONFIG_FIELDS, encodeConfig, decodeConfig, bytesToHex } from './lib/config-layout.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'fixtures', 'configs.txt');

// 确定性伪随机（与 parity.mjs 同款 xorshift32）
let s = 0x1a2b3c4d;
const rnd = () => {
  s ^= s << 13; s >>>= 0;
  s ^= s >>> 17;
  s ^= s << 5; s >>>= 0;
  return s >>> 0;
};

function hash32(seed = 0) {
  let out = '';
  for (let i = 0; i < 32; i++) out += rnd().toString(16).padStart(8, '0').slice(0, 2);
  return '0x' + out.slice(0, 62) + (seed & 0xff).toString(16).padStart(2, '0');
}

const cases = [
  { name: 'zero', maxBreed: 0, cooldownBase: 0, step: 0, fee: 0n, hatchDelay: 0, treasury: '0x' + '00'.repeat(32), genesisFee: 0n,
    catCodeHash: '0x' + '01'.repeat(32), eggCodeHash: '0x' + '02'.repeat(32), oldCatCodeHash: '0x' + '03'.repeat(32), oldEggCodeHash: '0x' + '04'.repeat(32), migrationLockHash: '0x' + '05'.repeat(32), oldConfigHash: '0x' + '06'.repeat(32) },
  { name: 'max', maxBreed: 65535, cooldownBase: 0xffffffff, step: 0xffffffff, fee: (1n << 64n) - 1n, hatchDelay: 0xffffffff, treasury: '0x' + 'ff'.repeat(32), genesisFee: (1n << 64n) - 1n,
    catCodeHash: '0x' + 'ff'.repeat(32), eggCodeHash: '0x' + 'fe'.repeat(32), oldCatCodeHash: '0x' + 'fd'.repeat(32), oldEggCodeHash: '0x' + 'fc'.repeat(32), migrationLockHash: '0x' + 'fb'.repeat(32), oldConfigHash: '0x' + 'fa'.repeat(32) },
  { name: 'devnet', maxBreed: 8, cooldownBase: 60, step: 6, fee: 200n * 100000000n, hatchDelay: 12, treasury: '0x' + '11'.repeat(32), genesisFee: 0n,
    catCodeHash: '0x' + '21'.repeat(32), eggCodeHash: '0x' + '22'.repeat(32), oldCatCodeHash: '0x' + '23'.repeat(32), oldEggCodeHash: '0x' + '24'.repeat(32), migrationLockHash: '0x' + '25'.repeat(32), oldConfigHash: '0x' + '26'.repeat(32) },
];
for (let i = 0; i < 12; i++) {
  cases.push({
    name: `rnd${i}`,
    maxBreed: rnd() & 0xffff,
    cooldownBase: rnd(),
    step: rnd(),
    fee: BigInt(rnd()) << 32n | BigInt(rnd()),
    hatchDelay: rnd(),
    treasury: hash32(i),
    genesisFee: BigInt(rnd()) << 32n | BigInt(rnd()),
    catCodeHash: hash32(i + 1),
    eggCodeHash: hash32(i + 2),
    oldCatCodeHash: hash32(i + 3),
    oldEggCodeHash: hash32(i + 4),
    migrationLockHash: hash32(i + 5),
    oldConfigHash: hash32(i + 6),
  });
}

const lines = [
  '# CellCat config fixtures v2',
  `# layout ${CONFIG_LEN}`,
  '# fields ' + CONFIG_FIELDS.map((f) => `${f.name}@${f.offset}:${f.width}`).join(','),
  '# format: c <hex256> <maxBreed> <cooldownBase> <step> <fee> <hatchDelay> <treasuryHex> <genesisFee> <catCodeHash> <eggCodeHash> <oldCatCodeHash> <oldEggCodeHash> <migrationLockHash> <oldConfigHash>',
  `# count ${cases.length}`,
];

for (const c of cases) {
  const bytes = encodeConfig(c);
  const back = decodeConfig(bytes);
  for (const f of ['treasury', 'catCodeHash', 'eggCodeHash', 'oldCatCodeHash', 'oldEggCodeHash', 'migrationLockHash', 'oldConfigHash']) {
    if (back[f].toLowerCase() !== c[f].toLowerCase()) {
      throw new Error(`向量 ${c.name} 的 ${f} 往返不一致`);
    }
  }
  lines.push(
    `c ${bytesToHex(bytes)} ${c.maxBreed} ${c.cooldownBase} ${c.step} ${c.fee} ${c.hatchDelay} ${c.treasury} ${c.genesisFee} ${c.catCodeHash} ${c.eggCodeHash} ${c.oldCatCodeHash} ${c.oldEggCodeHash} ${c.migrationLockHash} ${c.oldConfigHash}`
  );
}

await mkdir(join(ROOT, 'fixtures'), { recursive: true });
await writeFile(OUT, lines.join('\n') + '\n', 'utf8');
console.log(`写入 ${OUT}（${cases.length} 条向量）`);

if (process.argv.includes('--check')) {
  const toolchain = process.env.CARGO_TOOLCHAIN ? `+${process.env.CARGO_TOOLCHAIN}` : '';
  try {
    execFileSync('cargo', [toolchain, 'test', '-q', '-p', 'cat-common'].filter(Boolean), {
      cwd: ROOT,
      stdio: 'inherit',
    });
    console.log('✅ Rust 与 JS 的 ConfigData 布局一致');
  } catch {
    console.error('❌ Rust 测试失败：ConfigData 字段偏移已经不一致');
    process.exit(1);
  }
}

export { OUT, readFile };
