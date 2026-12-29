#!/usr/bin/env node
// ConfigData 布局 JS 侧回归测试（Rust 侧由 scripts/config-parity.mjs --check 覆盖）

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { CONFIG_LEN, encodeConfig, decodeConfig, bytesToHex } from './lib/config-layout.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// 1. 所有一致性向量都能在 JS 侧编解码往返
const text = readFileSync(join(ROOT, 'fixtures/configs.txt'), 'utf8');
let count = 0;
for (const line of text.split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const [tag, hex, maxBreed, cooldownBase, step, fee, hatchDelay, treasury, genesisFee,
    catCodeHash, eggCodeHash, oldCatCodeHash, oldEggCodeHash, migrationLockHash, oldConfigHash] = t.split(/\s+/);
  assert.equal(tag, 'c');
  const bytes = encodeConfig({
    maxBreed: Number(maxBreed),
    cooldownBase: Number(cooldownBase),
    step: Number(step),
    fee: BigInt(fee),
    hatchDelay: Number(hatchDelay),
    treasury,
    genesisFee: BigInt(genesisFee),
    catCodeHash,
    eggCodeHash,
    oldCatCodeHash,
    oldEggCodeHash,
    migrationLockHash,
    oldConfigHash,
  });
  assert.equal(bytes.length, CONFIG_LEN);
  assert.equal(bytesToHex(bytes), hex);
  const back = decodeConfig(bytes);
  assert.equal(back.maxBreed, Number(maxBreed));
  assert.equal(back.cooldownBase, Number(cooldownBase));
  assert.equal(back.step, Number(step));
  assert.equal(back.fee, BigInt(fee));
  assert.equal(back.hatchDelay, Number(hatchDelay));
  assert.equal(back.treasury.toLowerCase(), treasury.toLowerCase());
  assert.equal(back.genesisFee, BigInt(genesisFee));
  assert.equal(back.oldConfigHash.toLowerCase(), oldConfigHash.toLowerCase());
  count++;
}
assert.ok(count >= 10, `配置向量太少: ${count}`);

// 2. 越界与坏输入必须尽早报错，而不是静默截断后上链
const hashes = {
  catCodeHash: '0x' + '01'.repeat(32),
  eggCodeHash: '0x' + '02'.repeat(32),
  oldCatCodeHash: '0x' + '03'.repeat(32),
  oldEggCodeHash: '0x' + '04'.repeat(32),
  migrationLockHash: '0x' + '05'.repeat(32),
  oldConfigHash: '0x' + '06'.repeat(32),
  treasury: '0x' + '00'.repeat(32),
};
assert.throws(() => encodeConfig({ ...hashes, maxBreed: -1 }), /maxBreed/);
assert.throws(() => encodeConfig({ ...hashes, maxBreed: 65536 }), /maxBreed/);
assert.throws(() => encodeConfig({ ...hashes, treasury: '0x1234' }), /treasury/);
assert.throws(() => decodeConfig(new Uint8Array(24)), /长度/);
assert.throws(() => decodeConfig(new Uint8Array(CONFIG_LEN)), /版本/);

// 3. 部署/治理脚本不得再自带一份 configData 实现
for (const f of ['scripts/deploy-v2.mjs', 'scripts/update-config.mjs']) {
  const src = readFileSync(join(ROOT, f), 'utf8');
  assert.ok(!/function\s+configData\s*\(/.test(src), `${f} 仍有本地 configData()`);
  assert.ok(src.includes('encodeConfig'), `${f} 未使用共享 config-layout`);
}

console.log(`✅ ConfigData 布局测试通过（${count} 条向量，越界校验 + 单一来源）`);
