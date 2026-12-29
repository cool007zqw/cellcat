#!/usr/bin/env node
// 编译合约 + 跑集成测试（一条命令搞定）
//
//   node scripts/test-contract.mjs
//   CARGO_TOOLCHAIN=stable-x86_64-pc-windows-gnu node scripts/test-contract.mjs
//
// 为什么必须两步：集成测试里 include_bytes! 的是 RISC-V release 产物，
// 所以永远先 build 再 test，避免测到旧二进制。

import { spawnSync } from 'node:child_process';

const toolchain = process.env.CARGO_TOOLCHAIN ? `+${process.env.CARGO_TOOLCHAIN}` : '';
const cargo = ['cargo'];
if (toolchain) cargo.push(toolchain);

const run = (args, title) => {
  console.log(`\n▶ ${title}`);
  console.log(`  ${cargo.join(' ')} ${args.join(' ')}`);
  const r = spawnSync(cargo[0], [...cargo.slice(1), ...args], { stdio: 'inherit', shell: false });
  if (r.error) {
    console.error(r.error.message);
    process.exit(1);
  }
  if (r.status !== 0) {
    console.error(`\n✗ 失败：${title}`);
    if (process.platform === 'win32') {
      console.error('  提示：Windows 上若报 link.exe not found，试试');
      console.error('  CARGO_TOOLCHAIN=stable-x86_64-pc-windows-gnu node scripts/test-contract.mjs');
    }
    process.exit(r.status ?? 1);
  }
};

run(['build', '-p', 'cat-type', '-p', 'egg-type', '-p', 'sale-lock', '-p', 'config-type', '--target', 'riscv64imac-unknown-none-elf', '--release'], '编译合约 (RISC-V)');
run(['test', '-p', 'cellcat-tests'], '集成测试 (ckb-testtool)');
run(['test', '-p', 'cellcat-gene'], '基因算法一致性测试');

console.log('\n✅ 全部通过');
