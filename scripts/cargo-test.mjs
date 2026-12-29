#!/usr/bin/env node
// cargo test 跨平台包装：Windows 无 MSVC linker 时可用
// CARGO_TOOLCHAIN=stable-x86_64-pc-windows-gnu npm test 切换工具链。
// CI（Linux）不设该变量，行为与直接 cargo test 完全一致。

import { spawnSync } from 'node:child_process';

const toolchain = process.env.CARGO_TOOLCHAIN ? `+${process.env.CARGO_TOOLCHAIN}` : '';
const r = spawnSync('cargo', [toolchain, 'test', ...process.argv.slice(2)].filter(Boolean), {
  stdio: 'inherit',
  shell: false,
});
if (r.error) {
  console.error(r.error.message);
  process.exit(1);
}
process.exit(r.status ?? 1);
