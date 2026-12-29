// CellCat — 合约数据编解码（浏览器和 Node 共用，不依赖 Buffer）
//
// 布局必须和 crates/cat-common 完全一致：
//   CatCell = 134 字节
//   EggCell = 147 字节

export const CAT_LEN = 134;
export const EGG_LEN = 147;
export const FLAG_COOLDOWN_PENDING = 0x01;
export const CKB = 100_000_000n;
/** 猫 / 猫蛋 Cell 的标准押金（400 CKB = 40 钻，覆盖 sale-lock 344 CKB 及主流钱包 lock 余量） */
export const CAT_CAPACITY = 400n * CKB;
export const EGG_CAPACITY = 400n * CKB;

const enc = new TextEncoder();

/** UTF-8 字节安全截断到最多 16 字节（避免中文超过 5 字导致 Uint8Array.set 越界） */
export function encodeNickname16(str) {
  let out = new Uint8Array(0);
  for (const ch of String(str || '').trim()) {
    const piece = enc.encode(ch);
    if (out.length + piece.length > 16) break;
    const next = new Uint8Array(out.length + piece.length);
    next.set(out, 0);
    next.set(piece, out.length);
    out = next;
  }
  return out;
}

export const hex = (b) => {
  let s = '0x';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
};

export const unhex = (s) => {
  const t = String(s).replace(/^0x/, '');
  const out = new Uint8Array(t.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(t.slice(i * 2, i * 2 + 2), 16);
  return out;
};

/**
 * 出生名：由 DNA 决定，从 32×32 种甜软组合里挑一个（4 个汉字 / 12 字节，链上 16 字节放得下）。
 * 不再让新生小猫一律叫「Baby」；同一对父母的宝宝也会因 DNA 不同而名字各异。
 */
const NAME_HEADS = [
  '云朵', '奶油', '草莓', '抹茶', '橘子', '雪团', '星月', '月光',
  '樱花', '蜂蜜', '芝麻', '栗子', '芋泥', '桃子', '海盐', '焦糖',
  '椰奶', '玫瑰', '茉莉', '薄荷', '可可', '柠檬', '蓝莓', '乌龙',
  '桂花', '杏仁', '花生', '糯米', '小熊', '棉花', '奶酪', '青提',
];
const NAME_TAILS = [
  '团子', '奶盖', '布丁', '麻薯', '泡芙', '软糖', '慕斯', '糖霜',
  '年糕', '汤圆', '大福', '冰沙', '舒芙', '波波', '奶冻', '松露',
  '奶酥', '气泡', '可颂', '曲奇', '奶昔', '果冻', '酥饼', '雪糕',
  '椰果', '芋圆', '奶皮', '蜜饯', '饼干', '蛋挞', '米糕', '方糕',
];

export function initialCatName(dna) {
  let b = dna;
  if (typeof b === 'string') b = unhex(b);
  else if (b && typeof b.length !== 'number') b = null;
  if (!b || b.length < 8) return NAME_HEADS[0] + NAME_TAILS[0];
  // 取 DNA 的多个位置混合，避免相邻出生的小猫重名
  const i = (b[0] ^ (b[3] << 1) ^ (b[6] << 2)) % NAME_HEADS.length;
  const j = (b[1] ^ (b[4] << 1) ^ (b[7] << 2)) % NAME_TAILS.length;
  return NAME_HEADS[i] + NAME_TAILS[j];
}

/** outpoint → 36 字节（tx_hash 32 + index 4 小端） */
export function outPointBytes(op) {
  const out = new Uint8Array(36);
  out.set(unhex(op.txHash), 0);
  new DataView(out.buffer).setUint32(32, Number(op.index ?? 0), true);
  return out;
}

export function catData({
  dna,
  generation = 0,
  birth = 0,
  cooldown = 0,
  breed = 0,
  parentA,
  parentB,
  flags = 0,
  nickname = '',
}) {
  const d = new Uint8Array(CAT_LEN);
  const v = new DataView(d.buffer);
  d[0] = 1;
  d.set(dna, 1);
  v.setUint16(33, generation, true);
  v.setBigUint64(35, BigInt(birth), true);
  v.setBigUint64(43, BigInt(cooldown), true);
  v.setUint16(51, breed, true);
  if (parentA) d.set(parentA, 53);
  if (parentB) d.set(parentB, 85);
  d[117] = flags;
  d.set(encodeNickname16(nickname), 118);
  return hex(d);
}

export function eggData({ dnaA, dnaB, hatchHeight, parentA, parentB, generation }) {
  const d = new Uint8Array(EGG_LEN);
  const v = new DataView(d.buffer);
  d[0] = 1;
  d.set(dnaA, 1);
  d.set(dnaB, 33);
  v.setBigUint64(65, BigInt(hatchHeight), true);
  d.set(parentA, 73);
  d.set(parentB, 109);
  v.setUint16(145, generation, true);
  return hex(d);
}
