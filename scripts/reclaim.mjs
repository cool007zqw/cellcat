#!/usr/bin/env node
// CellCat 独立链上赎回工具（无前端 / 无服务端依赖）
//
// 当游戏前端或服务端完全下线时，玩家仍可直接连接任意公开 CKB RPC 节点，
// 构造并签名「熔猫（cat-type 1 进 0 出）」或「回收废蛋（egg-type 1 进 0 出）」交易，
// 将 Cell 内锁定的全部 CKB（扣除极少矿工费）直接退回自己的钱包。
//
// 用法示例：
//   node scripts/reclaim.mjs --address ckt1... --list
//   node scripts/reclaim.mjs --key 0x... --all --dry-run
//   node scripts/reclaim.mjs --key 0x... --cat 0xabc...:0 --broadcast
//   node scripts/reclaim.mjs --key 0x... --all --eggs --broadcast

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ccc } from '@ckb-ccc/shell';
import { listCatsAndEggs } from '../web/chain.js';
import { buildMeltTx, buildRecycleEggTx, minCellCapacity } from '../web/tx-builder.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEFAULT_RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';
const DEFAULT_CONFIG = process.env.CELLCAT_CONFIG_FILE || join(ROOT, 'testnet/config.json');
const DEFAULT_FEE_SHANNON = 10_000n; // 0.0001 CKB

function printHelp() {
  console.log(`CellCat 独立链上赎回工具（无需游戏前端与服务端）

用法：
  node scripts/reclaim.mjs [选项]

选项：
  --list                 仅查询链上猫与蛋资产及可赎回 CKB（默认只读）
  --address <addr>       CKB 地址（用于 --list 只读查询，无需私钥）
  --key <0x...>          secp256k1 私钥（也可通过环境变量 RECLAIM_PRIVATE_KEY 传入）
  --cat <txHash:index>   指定要熔掉的猫 OutPoint（可多次传入）
  --egg <txHash:index>   指定要回收的蛋 OutPoint（可多次传入）
  --all                  选中该地址下全部猫（配合 --eggs 同时回收全部蛋）
  --eggs                 与 --all 联用，同时回收蛋 Cell
  --fee <shannons>       每笔交易矿工费，默认 10000 shannons（0.0001 CKB），直接从赎回容量中扣除
  --dry-run              仅本地构造（有私钥时同时完成签名）并打印交易摘要，不广播上链
  --broadcast            签名并直接广播到 CKB RPC 节点，等待上链确认
  --rpc <url>            CKB 节点 RPC（默认 ${DEFAULT_RPC}）
  --config <path>        合约部署配置 JSON（默认 testnet/config.json）
  -h, --help             显示本帮助
`);
}

export function parseOutPointArg(raw) {
  const s = String(raw || '').trim();
  const idx = s.lastIndexOf(':');
  if (idx <= 0) throw new Error(`无效的 OutPoint 格式: ${s}（应为 0x<txHash>:<index>）`);
  const txHash = s.slice(0, idx).toLowerCase();
  const indexStr = s.slice(idx + 1);
  if (!/^0x[0-9a-f]{64}$/.test(txHash)) throw new Error(`无效的 txHash: ${txHash}`);
  if (!/^\d+$/.test(indexStr)) throw new Error(`无效的 output index: ${indexStr}`);
  return { txHash, index: BigInt(indexStr) };
}

export function formatCkb(shannons) {
  const v = BigInt(shannons);
  const whole = v / 100_000_000n;
  const frac = (v % 100_000_000n).toString().padStart(8, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/** 构造独立熔猫交易：直接从猫 Cell 容量扣除矿工费，钱包零散余额为 0 也可赎回 */
export function buildReclaimCatTx({ ccc: cccLib, cfg, lock, cat, feeShannon = DEFAULT_FEE_SHANNON }) {
  const cap = BigInt(cat.capacity);
  const fee = BigInt(feeShannon);
  const outCap = cap - fee;
  const minCap = minCellCapacity(0, lock);
  if (outCap < minCap) {
    throw new Error(`猫 Cell 容量 ${formatCkb(cap)} CKB 扣除手续费后不足最小普通 Cell 容量 ${formatCkb(minCap)} CKB`);
  }
  const tx = buildMeltTx({ ccc: cccLib, cfg, lock, cat });
  tx.outputs[0] = cccLib.CellOutput.from({ lock, capacity: outCap });
  return tx;
}

/** 构造独立回收蛋交易：直接从蛋 Cell 容量扣除矿工费 */
export function buildReclaimEggTx({ ccc: cccLib, cfg, lock, egg, feeShannon = DEFAULT_FEE_SHANNON }) {
  const cap = BigInt(egg.capacity);
  const fee = BigInt(feeShannon);
  const outCap = cap - fee;
  const minCap = minCellCapacity(0, lock);
  if (outCap < minCap) {
    throw new Error(`蛋 Cell 容量 ${formatCkb(cap)} CKB 扣除手续费后不足最小普通 Cell 容量 ${formatCkb(minCap)} CKB`);
  }
  const tx = buildRecycleEggTx({ ccc: cccLib, cfg, lock, egg });
  tx.outputs[0] = cccLib.CellOutput.from({ lock, capacity: outCap });
  return tx;
}

function parseCliArgs(argv) {
  const opts = {
    list: false,
    all: false,
    eggs: false,
    dryRun: false,
    broadcast: false,
    help: false,
    rpc: DEFAULT_RPC,
    config: DEFAULT_CONFIG,
    address: '',
    key: process.env.RECLAIM_PRIVATE_KEY || '',
    fee: DEFAULT_FEE_SHANNON,
    cats: [],
    eggOutPoints: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--list') opts.list = true;
    else if (a === '--all') opts.all = true;
    else if (a === '--eggs') opts.eggs = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--broadcast') opts.broadcast = true;
    else if (a === '--rpc') opts.rpc = argv[++i] || '';
    else if (a === '--config') opts.config = argv[++i] || '';
    else if (a === '--address') opts.address = argv[++i] || '';
    else if (a === '--key') opts.key = argv[++i] || '';
    else if (a === '--fee') opts.fee = BigInt(argv[++i] || '0');
    else if (a === '--cat') opts.cats.push(parseOutPointArg(argv[++i]));
    else if (a === '--egg') opts.eggOutPoints.push(parseOutPointArg(argv[++i]));
    else throw new Error(`未知参数: ${a}`);
  }
  return opts;
}

function keyOf(op) {
  return `${String(op.txHash).toLowerCase()}:${BigInt(op.index)}`;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }
  if (!opts.address && !opts.key) {
    printHelp();
    throw new Error('请至少提供 --address（只读查询）或 --key（签名赎回）');
  }

  const cfg = JSON.parse(readFileSync(resolve(opts.config), 'utf8'));
  const isMainnet = String(cfg.network || '').includes('mainnet');
  const client = isMainnet
    ? new ccc.ClientPublicMainnet({ url: opts.rpc })
    : new ccc.ClientPublicTestnet({ url: opts.rpc });

  let signer = null;
  let address = opts.address;
  let lock = null;

  if (opts.key) {
    signer = new ccc.SignerCkbPrivateKey(client, opts.key);
    await signer.connect();
    const addrObj = await signer.getRecommendedAddressObj();
    address = addrObj.toString();
    lock = addrObj.script;
  } else {
    const addrObj = await ccc.Address.fromString(address, client);
    lock = addrObj.script;
  }

  const { cats, eggs } = await listCatsAndEggs(
    opts.rpc,
    lock,
    cfg.cat?.codeHash,
    cfg.egg?.codeHash,
    { cfgHash: cfg.config?.scriptHash || null },
  );

  const totalCatCkb = cats.reduce((sum, c) => sum + BigInt(c.capacity), 0n);
  const totalEggCkb = eggs.reduce((sum, e) => sum + BigInt(e.capacity), 0n);

  console.log(`[reclaim] RPC: ${opts.rpc}`);
  console.log(`[reclaim] 地址: ${address}`);
  console.log(`[reclaim] 链上发现 ${cats.length} 只猫（共 ${formatCkb(totalCatCkb)} CKB），${eggs.length} 枚蛋（共 ${formatCkb(totalEggCkb)} CKB）`);

  if (opts.list || (!opts.all && !opts.cats.length && !opts.eggOutPoints.length)) {
    for (const c of cats) {
      console.log(`  [猫] ${keyOf(c.outPoint)} | Gen${c.generation} | ${c.nickname || '未命名'} | ${formatCkb(c.capacity)} CKB`);
    }
    for (const e of eggs) {
      console.log(`  [蛋] ${keyOf(e.outPoint)} | Gen${e.generation} | 孵化块高 ${e.hatchHeight} | ${formatCkb(e.capacity)} CKB`);
    }
    if (!opts.all && !opts.cats.length && !opts.eggOutPoints.length && !opts.list) {
      console.log('\n提示：添加 --all --dry-run 预览赎回交易，或 --all --broadcast 直接上链赎回。');
    }
    return;
  }

  const targetCats = opts.all
    ? cats
    : cats.filter((c) => opts.cats.some((want) => keyOf(want) === keyOf(c.outPoint)));
  const targetEggs = opts.all && opts.eggs
    ? eggs
    : eggs.filter((e) => opts.eggOutPoints.some((want) => keyOf(want) === keyOf(e.outPoint)));

  if (!targetCats.length && !targetEggs.length) {
    throw new Error('未匹配到需要赎回的猫或蛋 Cell');
  }
  if (!opts.dryRun && !opts.broadcast) {
    throw new Error('请显式指定 --dry-run（仅预览）或 --broadcast（广播上链）');
  }

  const tasks = [
    ...targetCats.map((cat) => ({
      kind: '猫',
      item: cat,
      tx: buildReclaimCatTx({ ccc, cfg, lock, cat, feeShannon: opts.fee }),
    })),
    ...targetEggs.map((egg) => ({
      kind: '蛋',
      item: egg,
      tx: buildReclaimEggTx({ ccc, cfg, lock, egg, feeShannon: opts.fee }),
    })),
  ];

  const explorerBase = isMainnet
    ? 'https://explorer.nervos.org/transaction'
    : 'https://pudge.explorer.nervos.org/transaction';

  for (const t of tasks) {
    const outCap = BigInt(t.tx.outputs[0].capacity);
    if (signer) {
      const signed = await signer.signTransaction(t.tx);
      const txHash = signed.hash();
      if (opts.broadcast) {
        const sentHash = await client.sendTransaction(signed);
        console.log(`[广播] ${t.kind} ${keyOf(t.item.outPoint)} -> 赎回 ${formatCkb(outCap)} CKB | txHash: ${sentHash}`);
        await client.waitTransaction(sentHash, 1, 120_000);
        console.log(`[确认] ${explorerBase}/${sentHash}`);
      } else {
        console.log(`[dry-run] ${t.kind} ${keyOf(t.item.outPoint)} -> 赎回 ${formatCkb(outCap)} CKB | 已签名 txHash: ${txHash}`);
      }
    } else {
      const txHash = t.tx.hash();
      console.log(`[dry-run] ${t.kind} ${keyOf(t.item.outPoint)} -> 赎回 ${formatCkb(outCap)} CKB | 未签名 txHash: ${txHash}`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(`[reclaim] 失败: ${err?.message || err}`);
    process.exit(1);
  });
}
