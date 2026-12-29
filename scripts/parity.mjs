#!/usr/bin/env node
// 一致性测试向量生成器
//
//   node scripts/parity.mjs            生成 fixtures/genes.txt
//   node scripts/parity.mjs --check    校验 Rust 侧与 JS 侧是否一致（需要 cargo）
//
// fixtures/genes.txt 是 Rust 测试的唯一输入，格式为纯文本，避免给 no_std 仓库引入 JSON 依赖。

import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { derive, genesis, toHex, fromHex, sameDna } from '../web/gene.js';
import { LOCI, lociChecksum } from '../web/loci.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'fixtures', 'genes.txt');

/* 确定性伪随机（xorshift32），保证每次生成的向量完全一致 */
let s = 0x9e3779b9;
const rnd = () => {
  s ^= s << 13; s >>>= 0;
  s ^= s >>> 17;
  s ^= s << 5; s >>>= 0;
  return s >>> 0;
};
const bytes = () => Uint8Array.from({ length: 32 }, () => rnd() & 0xff);

const lines = [
  `# CellCat gene fixtures v1`,
  `# loci ${lociChecksum()}`,
  `# count ${LOCI.length}`,
];

for (let i = 0; i < 64; i++) {
  const a = bytes(), b = bytes(), seed = bytes();
  lines.push(`d 0x${toHex(a)} 0x${toHex(b)} 0x${toHex(seed)} 0x${toHex(derive(a, b, seed))}`);
}
for (let i = 0; i < 16; i++) {
  const seed = bytes();
  lines.push(`g 0x${toHex(seed)} 0x${toHex(genesis(seed))}`);
}

// 边界：全 0、全 FF、同源自交
const zero = new Uint8Array(32);
const ff = new Uint8Array(32).fill(0xff);
lines.push(`d 0x${toHex(zero)} 0x${toHex(ff)} 0x${toHex(zero)} 0x${toHex(derive(zero, ff, zero))}`);
lines.push(`d 0x${toHex(ff)} 0x${toHex(ff)} 0x${toHex(ff)} 0x${toHex(derive(ff, ff, ff))}`);

await mkdir(join(ROOT, 'fixtures'), { recursive: true });
await writeFile(OUT, lines.join('\n') + '\n', 'utf8');
console.log(`写入 ${OUT}（${lines.length - 3} 条向量）`);

if (process.argv.includes('--check')) {
  const toolchain = process.env.CARGO_TOOLCHAIN ? `+${process.env.CARGO_TOOLCHAIN}` : '';
  try {
    execFileSync('cargo', [toolchain, 'test', '-q', '-p', 'cellcat-gene'].filter(Boolean), {
      cwd: ROOT,
      stdio: 'inherit',
    });
    console.log('✅ Rust 与 JS 基因算法一致');
  } catch {
    console.error('❌ Rust 测试失败：两侧算法已经不一致');
    process.exit(1);
  }
}

export { OUT, readFile, fromHex, sameDna };
