// CellCat — 链上数据读取（只读，不签名）
//
// 走 scripts/serve.mjs 的 /rpc 代理，同源调用 devnet。
// 所有 Cell 数据都在链上，这里只是把 134 字节解码成人能看的东西。

export const CAT_LEN = 134;

let _id = 0;

/** 调 CKB JSON-RPC */
export async function rpc(url, method, params = []) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: ++_id, jsonrpc: '2.0', method, params }),
  });
  if (!res.ok) throw new Error(`RPC ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || String(json.error));
  return json.result;
}

const hexToBytes = (h) => {
  if (h instanceof Uint8Array) return h;
  if (Array.isArray(h)) return Uint8Array.from(h);
  const s = String(h || '0x').replace(/^0x/, '');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
};

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u64 = (b, o) => {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[o + i]);
  return v;
};

/** 134 字节 CatData → 对象；不合法返回 null */
export function decodeCat(data) {
  const b = hexToBytes(data);
  if (b.length !== CAT_LEN || b[0] !== 1) return null;
  const dna = b.slice(1, 33);
  return {
    dna,
    generation: u16(b, 33),
    birthHeight: u64(b, 35),
    cooldownEnd: u64(b, 43),
    breedCount: u16(b, 51),
    parentA: b.slice(53, 85),
    parentB: b.slice(85, 117),
    flags: b[117],
    nickname: new TextDecoder().decode(b.slice(118, 134)).replace(/\0+$/, ''),
  };
}

/** CKB RPC 要 snake_case，前端配置是 camelCase */
const toRpcScript = (s) => ({
  code_hash: s.codeHash ?? s.code_hash,
  hash_type: s.hashType ?? s.hash_type,
  args: s.args,
});

/**
 * 只认本协议的规范 type script：code_hash + hash_type('data1') + args 里的 cfg_hash。
 * 同时兼容 RPC snake_case（code_hash/hash_type）与 CCC camelCase（codeHash/hashType）。
 * 仅按 code_hash 过滤会让攻击者用自己的 gov_lock 部署的假 ConfigCell 所铸的猫
 * 混进官方集市（买家买下后无法与真猫繁育）。
 */
export const officialType = (t, codeHash, cfgHash, argsLen, cfgOffset, { allowUnanchored = false } = {}) => {
  if (!t || !codeHash) return false;
  const ch = String(t.code_hash ?? t.codeHash ?? '').toLowerCase();
  const ht = String(t.hash_type ?? t.hashType ?? '');
  if (ch !== String(codeHash).toLowerCase()) return false;
  if (ht !== 'data1') return false;
  const a = hexToBytes(t.args);
  if (a.length !== argsLen) return false;
  // AUD-09：默认 Fail-Closed，未提供合法 32 字节 cfgHash 锚点直接拒绝，防止配置异常放行假 ConfigCell 资产
  if (!cfgHash) return allowUnanchored;
  const want = hexToBytes(cfgHash);
  if (want.length !== 32) return false;
  for (let i = 0; i < 32; i++) {
    if (a[cfgOffset + i] !== want[i]) return false;
  }
  return true;
};

/** 规范官方猫 type script（100 字节 args，68..100 为 cfgHash） */
export const isOfficialCatType = (t, catCodeHash, cfgHash = null, opts = undefined) =>
  officialType(t, catCodeHash, cfgHash, 100, 68, opts);

/** 规范官方蛋 type script（136 字节 args，104..136 为 cfgHash） */
export const isOfficialEggType = (t, eggCodeHash, cfgHash = null, opts = undefined) =>
  officialType(t, eggCodeHash, cfgHash, 136, 104, opts);

/**
 * 按 owner lock 一次拉取所有猫与蛋（合并扫描 + output_data_len_range 过滤，跳过普通找零与大字节合约 Cell）
 * 猫数据固定 134 字节 (0x86)，蛋数据固定 147 字节 (0x93)，范围 [0x86, 0x94) 精准命中两者。
 */
export async function listCatsAndEggs(url, lock, catCodeHash, eggCodeHash, { limit = 100, cfgHash = null } = {}) {
  const cats = [];
  const eggs = [];
  let cursor = null;

  for (let page = 0; page < 20; page++) {
    const result = await rpc(url, 'get_cells', [
      {
        script: toRpcScript(lock),
        script_type: 'lock',
        filter: { output_data_len_range: ['0x86', '0x94'] },
      },
      'asc',
      `0x${limit.toString(16)}`,
      ...(cursor ? [cursor] : []),
    ]);

    for (const obj of result.objects || []) {
      const t = obj.output.type;
      if (!t) continue;
      if (officialType(t, catCodeHash, cfgHash, 100, 68)) {
        const cat = decodeCat(obj.output_data);
        if (!cat) continue;
        cats.push({
          ...cat,
          raw: hexToBytes(obj.output_data),
          // RPC 是 snake_case，CCC 要 camelCase
          outPoint: { txHash: obj.out_point.tx_hash, index: BigInt(obj.out_point.index) },
          lock: obj.output.lock,
          capacity: BigInt(obj.output.capacity),
          typeArgs: t.args,
          blockNumber: Number(obj.block_number),
        });
      } else if (officialType(t, eggCodeHash, cfgHash, 136, 104)) {
        const egg = decodeEgg(obj.output_data);
        if (!egg) continue;
        eggs.push({
          ...egg,
          outPoint: { txHash: obj.out_point.tx_hash, index: BigInt(obj.out_point.index) },
          capacity: BigInt(obj.output.capacity),
          typeArgs: t.args,
          blockNumber: Number(obj.block_number),
        });
      }
    }

    cursor = result.last_cursor;
    if (!result.objects || result.objects.length < limit || !cursor) break;
  }

  // 新生的排在前面；快孵出来的蛋排前面
  cats.sort((a, b) => b.blockNumber - a.blockNumber);
  eggs.sort((a, b) => a.hatchHeight - b.hatchHeight);
  return { cats, eggs };
}

/**
 * 按 owner lock 拉取所有猫（带 134 字节长度过滤，跳过普通找零与合约 Cell）
 */
export async function listCats(url, lock, catCodeHash, { limit = 100, cfgHash = null } = {}) {
  const cats = [];
  let cursor = null;

  for (let page = 0; page < 20; page++) {
    const result = await rpc(url, 'get_cells', [
      {
        script: toRpcScript(lock),
        script_type: 'lock',
        filter: { output_data_len_range: ['0x86', '0x87'] },
      },
      'asc',
      `0x${limit.toString(16)}`,
      ...(cursor ? [cursor] : []),
    ]);

    for (const obj of result.objects || []) {
      const t = obj.output.type;
      if (!officialType(t, catCodeHash, cfgHash, 100, 68)) continue;
      const cat = decodeCat(obj.output_data);
      if (!cat) continue;
      cats.push({
        ...cat,
        raw: hexToBytes(obj.output_data),
        // RPC 是 snake_case，CCC 要 camelCase
        outPoint: { txHash: obj.out_point.tx_hash, index: BigInt(obj.out_point.index) },
        lock: obj.output.lock,
        capacity: BigInt(obj.output.capacity),
        typeArgs: t.args,
        blockNumber: Number(obj.block_number),
      });
    }

    cursor = result.last_cursor;
    if (!result.objects || result.objects.length < limit || !cursor) break;
  }

  // 新生的排在前面
  cats.sort((a, b) => b.blockNumber - a.blockNumber);
  return cats;
}

/** 147 字节 EggData → 对象（含 isGenesis 创世蛋识别） */
export function decodeEgg(data) {
  const b = hexToBytes(data);
  if (b.length !== 147 || b[0] !== 1) return null;
  const txOf = (o) => '0x' + [...b.slice(o, o + 32)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const generation = u16(b, 145);
  let allZero = generation === 0;
  if (allZero) {
    for (let i = 1; i < 65; i++) if (b[i] !== 0) { allZero = false; break; }
  }
  if (allZero) {
    for (let i = 73; i < 145; i++) if (b[i] !== 0) { allZero = false; break; }
  }
  return {
    dnaA: b.slice(1, 33),
    dnaB: b.slice(33, 65),
    hatchHeight: Number(u64(b, 65)),
    parentA: { txHash: txOf(73) },
    parentB: { txHash: txOf(109) },
    generation,
    isGenesis: allZero,
  };
}

/** 按 owner lock 拉取所有猫蛋（带 147 字节长度过滤，以链上为准，不看本地缓存） */
export async function listEggs(url, lock, eggCodeHash, { limit = 100, cfgHash = null } = {}) {
  const eggs = [];
  let cursor = null;

  for (let page = 0; page < 20; page++) {
    const result = await rpc(url, 'get_cells', [
      {
        script: toRpcScript(lock),
        script_type: 'lock',
        filter: { output_data_len_range: ['0x93', '0x94'] },
      },
      'asc',
      `0x${limit.toString(16)}`,
      ...(cursor ? [cursor] : []),
    ]);

    for (const obj of result.objects || []) {
      const t = obj.output.type;
      if (!officialType(t, eggCodeHash, cfgHash, 136, 104)) continue;
      const egg = decodeEgg(obj.output_data);
      if (!egg) continue;
      eggs.push({
        ...egg,
        outPoint: { txHash: obj.out_point.tx_hash, index: BigInt(obj.out_point.index) },
        capacity: BigInt(obj.output.capacity),
        typeArgs: t.args,
        blockNumber: Number(obj.block_number),
      });
    }

    cursor = result.last_cursor;
    if (!result.objects || result.objects.length < limit || !cursor) break;
  }

  // 快孵出来的排前面
  eggs.sort((a, b) => a.hatchHeight - b.hatchHeight);
  return eggs;
}

/** 解析 40 字节 sale-lock args → { ownerLockHash, price }，不合法返回 null */
export function parseSaleLockArgs(argsHex) {
  const b = hexToBytes(argsHex);
  if (b.length !== 40) return null;
  const ownerLockHash =
    '0x' + [...b.slice(0, 32)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const price = u64(b, 32);
  return { ownerLockHash, price };
}

/**
 * 无状态扫链重建集市挂单：直接按 sale-lock code_hash 扫描所有 134 字节的在售猫 Cell。
 * 链上 sale-lock args 是价格与卖家哈希的唯一权威来源，不依赖任何中心化 JSON 文件。
 */
export async function listMarketListings(url, saleCodeHash, catCodeHash, { limit = 100, cfgHash = null, ownerLockHash = null } = {}) {
  if (!saleCodeHash || !catCodeHash) return [];
  const listings = [];
  let cursor = null;
  // sale-lock args = [owner_lock_hash 32][price 8]：传入 ownerLockHash 时按前缀只扫该卖家的挂单
  const argsPrefix = ownerLockHash && /^0x[0-9a-fA-F]{64}$/.test(String(ownerLockHash))
    ? String(ownerLockHash).toLowerCase()
    : '0x';

  for (let page = 0; page < 20; page++) {
    const result = await rpc(url, 'get_cells', [
      {
        script: { code_hash: saleCodeHash, hash_type: 'data1', args: argsPrefix },
        script_type: 'lock',
        script_search_mode: 'prefix',
        filter: { output_data_len_range: ['0x86', '0x87'] },
      },
      'desc',
      `0x${limit.toString(16)}`,
      ...(cursor ? [cursor] : []),
    ]);

    for (const obj of result.objects || []) {
      const t = obj.output?.type;
      if (!officialType(t, catCodeHash, cfgHash, 100, 68)) continue;
      const sale = parseSaleLockArgs(obj.output?.lock?.args);
      if (!sale) continue;
      const cat = decodeCat(obj.output_data);
      if (!cat) continue;
      listings.push({
        ...cat,
        raw: hexToBytes(obj.output_data),
        rawHex: obj.output_data,
        outPoint: { txHash: obj.out_point.tx_hash, index: BigInt(obj.out_point.index) },
        capacity: BigInt(obj.output.capacity),
        typeArgs: t.args,
        blockNumber: Number(obj.block_number),
        ownerLockHash: sale.ownerLockHash,
        price: sale.price,
      });
    }

    cursor = result.last_cursor;
    if (!result.objects || result.objects.length < limit || !cursor) break;
  }

  listings.sort((a, b) => b.blockNumber - a.blockNumber);
  return listings;
}

/** 链上 tip，用来判断"现在能不能繁殖" */
export const tipNumber = (url) => rpc(url, 'get_tip_block_number').then((h) => BigInt(h));

export const shortHex = (h, n = 6) =>
  !h ? '—' : `${String(h).slice(0, 2 + n)}…${String(h).slice(-4)}`;

export { hexToBytes };
