// 256 字节 ConfigData v2 的唯一布局定义。
//
// Rust 侧由 scripts/config-parity.mjs 生成 fixtures/configs.txt 逐字段校验。

export const CONFIG_VERSION = 2;
export const CONFIG_LEN = 256;

/** 字段表：offset 为字节偏移，width 为字节数（uN 一律小端） */
export const CONFIG_FIELDS = Object.freeze([
  { name: 'version', offset: 0, width: 1, type: 'u8' },
  { name: 'maxBreed', offset: 1, width: 2, type: 'u16' },
  { name: 'cooldownBase', offset: 3, width: 4, type: 'u32' },
  { name: 'step', offset: 7, width: 4, type: 'u32', rust: 'cooldown_step' },
  { name: 'fee', offset: 11, width: 8, type: 'u64', rust: 'breed_fee' },
  { name: 'hatchDelay', offset: 19, width: 4, type: 'u32' },
  { name: 'treasury', offset: 24, width: 32, type: 'bytes32' },
  { name: 'genesisFee', offset: 56, width: 8, type: 'u64' },
  { name: 'catCodeHash', offset: 64, width: 32, type: 'bytes32' },
  { name: 'eggCodeHash', offset: 96, width: 32, type: 'bytes32' },
  { name: 'oldCatCodeHash', offset: 128, width: 32, type: 'bytes32' },
  { name: 'oldEggCodeHash', offset: 160, width: 32, type: 'bytes32' },
  { name: 'migrationLockHash', offset: 192, width: 32, type: 'bytes32' },
  { name: 'oldConfigHash', offset: 224, width: 32, type: 'bytes32' },
]);

function assertRange(value, width, name) {
  const n = BigInt(value);
  if (n < 0n || n >= 1n << BigInt(width * 8)) {
    throw new Error(`ConfigData 字段 ${name} 超出 ${width * 8} 位无符号整数范围: ${value}`);
  }
  return n;
}

function hexToBytes(raw, name) {
  const s = String(raw || '').replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(s)) {
    throw new Error(`ConfigData 字段 ${name} 必须是 32 字节十六进制（64 个 hex 字符），收到 ${raw}`);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function writeUint(view, offset, width, value, name) {
  const n = assertRange(value, width, name);
  if (width === 1) view.setUint8(offset, Number(n));
  else if (width === 2) view.setUint16(offset, Number(n), true);
  else if (width === 4) view.setUint32(offset, Number(n), true);
  else view.setBigUint64(offset, n, true);
}

function readUint(view, offset, width) {
  if (width === 1) return view.getUint8(offset);
  if (width === 2) return view.getUint16(offset, true);
  if (width === 4) return view.getUint32(offset, true);
  return view.getBigUint64(offset, true);
}

const readBytes = (d, offset, width) =>
  '0x' + Array.from(d.slice(offset, offset + width), (b) => b.toString(16).padStart(2, '0')).join('');

/** 参数对象 → 256 字节 ConfigData */
export function encodeConfig(params = {}) {
  const d = new Uint8Array(CONFIG_LEN);
  const v = new DataView(d.buffer);
  d[0] = CONFIG_VERSION;
  writeUint(v, 1, 2, params.maxBreed ?? 0, 'maxBreed');
  writeUint(v, 3, 4, params.cooldownBase ?? 0, 'cooldownBase');
  writeUint(v, 7, 4, params.step ?? 0, 'step');
  writeUint(v, 11, 8, params.fee ?? 0, 'fee');
  writeUint(v, 19, 4, params.hatchDelay ?? 0, 'hatchDelay');
  d.set(hexToBytes(params.treasury, 'treasury'), 24);
  writeUint(v, 56, 8, params.genesisFee ?? 0, 'genesisFee');
  d.set(hexToBytes(params.catCodeHash, 'catCodeHash'), 64);
  d.set(hexToBytes(params.eggCodeHash, 'eggCodeHash'), 96);
  d.set(hexToBytes(params.oldCatCodeHash, 'oldCatCodeHash'), 128);
  d.set(hexToBytes(params.oldEggCodeHash, 'oldEggCodeHash'), 160);
  d.set(hexToBytes(params.migrationLockHash, 'migrationLockHash'), 192);
  d.set(hexToBytes(params.oldConfigHash, 'oldConfigHash'), 224);
  return d;
}

/** 256 字节 ConfigData → 参数对象（与 encodeConfig 往返一致） */
export function decodeConfig(bytes) {
  const d = Uint8Array.from(bytes || []);
  if (d.length !== CONFIG_LEN) throw new Error(`ConfigData 长度 ${d.length} != ${CONFIG_LEN}`);
  if (d[0] !== CONFIG_VERSION) throw new Error(`ConfigData 版本 ${d[0]} != ${CONFIG_VERSION}`);
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  return {
    version: d[0],
    maxBreed: readUint(v, 1, 2),
    cooldownBase: readUint(v, 3, 4),
    step: readUint(v, 7, 4),
    fee: readUint(v, 11, 8),
    hatchDelay: readUint(v, 19, 4),
    treasury: readBytes(d, 24, 32),
    genesisFee: readUint(v, 56, 8),
    catCodeHash: readBytes(d, 64, 32),
    eggCodeHash: readBytes(d, 96, 32),
    oldCatCodeHash: readBytes(d, 128, 32),
    oldEggCodeHash: readBytes(d, 160, 32),
    migrationLockHash: readBytes(d, 192, 32),
    oldConfigHash: readBytes(d, 224, 32),
  };
}

export const bytesToHex = (bytes) =>
  '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
