#!/usr/bin/env node
// 部署 CellCat 全部合约到 CKB 官方测试网（Pudge）并生成 testnet/config.json
//
// 用法：
//   node testnet/deploy.mjs             # 幂等部署（已部署且 codeHash 一致则跳过）
//   node testnet/deploy.mjs --redeploy  # 强制重新部署全部合约
//
// 私钥来源：优先环境变量 TREASURY_PRIVATE_KEY，其次 data/testnet-wallets.json 第 1 个钱包。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ccc } from '@ckb-ccc/shell';

const TESTNET_DIR = fileURLToPath(new URL('.', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RPC = process.env.CKB_RPC || 'https://testnet.ckb.dev';
const DEP_FILE = join(TESTNET_DIR, 'deployments.json');
const CFG_FILE = join(TESTNET_DIR, 'config.json');
const REDEPLOY = process.argv.includes('--redeploy');
const CKB = 100_000_000n;

function loadPrivateKey() {
  if (process.env.TREASURY_PRIVATE_KEY) return process.env.TREASURY_PRIVATE_KEY;
  const walletFile = join(ROOT, 'data/testnet-wallets.json');
  if (!existsSync(walletFile)) {
    throw new Error('找不到 TREASURY_PRIVATE_KEY，且 data/testnet-wallets.json 不存在');
  }
  const data = JSON.parse(readFileSync(walletFile, 'utf8'));
  const first = Array.isArray(data) ? data[0] : data.wallets?.[0];
  if (!first?.privateKey) throw new Error('data/testnet-wallets.json 中缺少私钥');
  return first.privateKey;
}

const readBin = (name) =>
  new Uint8Array(readFileSync(join(ROOT, `target/riscv64imac-unknown-none-elf/release/${name}`)));

const unhex = (h) => {
  const s = h.replace(/^0x/, '');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
};

import { encodeConfig } from '../scripts/lib/config-layout.mjs';
import { SPENDABLE_CELL_FILTER } from '../web/tx-builder.js';

function saveDeployments(dep) {
  mkdirSync(TESTNET_DIR, { recursive: true });
  writeFileSync(DEP_FILE, JSON.stringify(dep, null, 2));
}

/** A-07 防线：读取 crates/cat-common/src/lib.rs 中硬编码的治理锚点，防止重部署后与链上 ConfigCell 失步 */
function readCatCommonAnchors() {
  const src = readFileSync(join(ROOT, 'crates/cat-common/src/lib.rs'), 'utf8');
  const parseBytes32 = (name) => {
    const m = src.match(new RegExp(`pub const ${name}:\\s*\\[u8;\\s*32\\]\\s*=\\s*\\[([\\s\\S]*?)\\];`));
    if (!m) return null;
    const nums = m[1].match(/0x[0-9a-fA-F]{1,2}|\b\d+\b/g);
    if (!nums || nums.length !== 32) return null;
    return '0x' + nums.map((v) => Number(v).toString(16).padStart(2, '0')).join('');
  };
  return {
    configCodeHash: parseBytes32('CONFIG_TYPE_CODE_HASH'),
    configTypeId: parseBytes32('CONFIG_TYPE_ID'),
  };
}

function formatRustBytes32(hexStr) {
  const bytes = Array.from(unhex(hexStr)).map((b) => `0x${b.toString(16).padStart(2, '0')}`);
  return `[\n    ${bytes.slice(0, 16).join(', ')},\n    ${bytes.slice(16, 32).join(', ')},\n]`;
}

function assertCatCommonAnchorParity({ configCodeHash, configScriptHash, govLockHash, actualTypeId = null }) {
  const anchors = readCatCommonAnchors();
  if (!anchors.configCodeHash || !anchors.configTypeId) {
    throw new Error('无法从 crates/cat-common/src/lib.rs 解析 CONFIG_TYPE_CODE_HASH / CONFIG_TYPE_ID');
  }
  const mismatches = [];
  if (anchors.configCodeHash.toLowerCase() !== String(configCodeHash).toLowerCase()) {
    mismatches.push(
      `CONFIG_TYPE_CODE_HASH 不一致:\n  cat-common: ${anchors.configCodeHash}\n  本次部署:   ${configCodeHash}\n  请更新为:\n  ${formatRustBytes32(configCodeHash)}`,
    );
  }
  if (actualTypeId && anchors.configTypeId.toLowerCase() !== String(actualTypeId).toLowerCase()) {
    mismatches.push(
      `CONFIG_TYPE_ID 不一致:\n  cat-common: ${anchors.configTypeId}\n  本次创建:   ${actualTypeId}\n  请更新为:\n  ${formatRustBytes32(actualTypeId)}`,
    );
  } else if (govLockHash && configScriptHash) {
    const expectedScript = ccc.Script.from({
      codeHash: anchors.configCodeHash,
      hashType: 'data1',
      args: ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(anchors.configTypeId), ccc.bytesFrom(govLockHash))),
    });
    if (expectedScript.hash().toLowerCase() !== String(configScriptHash).toLowerCase()) {
      mismatches.push(
        `ConfigCell scriptHash 与 cat-common 治理锚点不匹配:\n  期望(cat-common): ${expectedScript.hash()}\n  实际 ConfigCell:  ${configScriptHash}`,
      );
    }
  }
  if (mismatches.length) {
    throw new Error(
      `[A-07 门禁拦截] cat-common 硬编码治理锚点与链上 ConfigCell 失步，继续写入配置会导致全网交易报 BadConfig (30)！\n\n` +
        `${mismatches.join('\n\n')}\n\n` +
        `修复步骤：更新 crates/cat-common/src/lib.rs 后重新编译 cat-type / egg-type，再重新运行 node testnet/deploy.mjs。`,
    );
  }
  console.log('  ✓ cat-common 治理锚点（CONFIG_TYPE_CODE_HASH / CONFIG_TYPE_ID）与链上 ConfigCell 一致');
}

const privateKey = loadPrivateKey();
const owner = ccc.ClientPublicTestnet.open({ urls: [RPC] });
const client = owner.value;
const signer = new ccc.SignerCkbPrivateKey(client, privateKey);
await signer.connect();

const addr = await signer.getRecommendedAddressObj();
const balBefore = await client.getBalanceSingle(addr.script);
console.log(`▶ CKB 官方测试网部署 (${RPC})`);
console.log(`  部署/金库地址: ${addr.toString()}`);
console.log(`  当前余额:      ${ccc.fixedPointToString(balBefore)} CKB\n`);

const dep = !REDEPLOY && existsSync(DEP_FILE) ? JSON.parse(readFileSync(DEP_FILE, 'utf8')) : { network: 'ckb_testnet', rpc: RPC };

async function sendTx(tx, label) {
  await tx.completeInputsByCapacity(signer, 0n, SPENDABLE_CELL_FILTER);
  await tx.completeFeeBy(signer, 1500, SPENDABLE_CELL_FILTER);
  const hash = await signer.sendTransaction(tx);
  console.log(`  … ${label} 已广播 ${hash}，等待上链确认…`);
  await client.waitTransaction(hash, 1, 180_000);
  console.log(`  ✓ ${label} 已确认 ${hash}`);
  return hash;
}

async function ensureCode(key, binName) {
  const bin = readBin(binName);
  const codeHash = ccc.hashCkb(bin);
  if (dep[key]?.codeHash === codeHash && dep[key]?.outPoint?.txHash) {
    console.log(`  ↺ ${binName} 已部署（跳过） ${dep[key].outPoint.txHash}`);
    return dep[key];
  }
  // CKB 共识按 1 CKB / byte 计容量（不是 1 shannon / byte），再留 100 CKB 安全余量
  const capacity = BigInt(bin.length) * CKB + 100n * CKB;
  // 若设置 CODE_BURN_LOCK=1，将合约代码 Cell 锁定到不可花费的零锁，防止热私钥误花或被盗后销毁代码 Cell
  const codeLock =
    process.env.CODE_BURN_LOCK === '1'
      ? ccc.Script.from({
          codeHash: '0x' + '00'.repeat(32),
          hashType: 'data1',
          args: '0x',
        })
      : addr.script;
  const txHash = await sendTx(
    ccc.Transaction.from({
      outputs: [{ lock: codeLock, capacity }],
      outputsData: [ccc.hexFrom(bin)],
    }),
    `部署 ${binName} (${(bin.length / 1024).toFixed(1)} KB)`
  );
  dep[key] = { codeHash, outPoint: { txHash, index: 0 } };
  saveDeployments(dep);
  return dep[key];
}

try {
  // 1. 先记录旧 config-type codeHash/outPoint（用于判断 config-type 本身是否升级，避免 ScriptNotFound — AUD-07）
  const prevConfigCodeHash = dep.config?.codeHash || null;
  const prevConfigOutPoint = dep.config?.outPoint || null;
  const configCode = await ensureCode('config', 'config-type');
  const cat = await ensureCode('cat', 'cat-type');
  const egg = await ensureCode('egg', 'egg-type');
  const sale = await ensureCode('sale', 'sale-lock');

  // 旧合约 code hash：用于迁移白名单（首次部署时回退到新 hash）
  const oldCfg = existsSync(CFG_FILE) ? JSON.parse(readFileSync(CFG_FILE, 'utf8')) : null;

  // 若 config-type 二进制本身升级，原有 ConfigCell 的 type.codeHash 仍指向旧代码，无法原位修改 codeHash，必须创建新 Type ID ConfigCell
  const configCodeChanged = Boolean(prevConfigCodeHash && prevConfigCodeHash !== configCode.codeHash);
  if (configCodeChanged) {
    console.log('  ℹ config-type 代码已变更，将创建新的 Type ID ConfigCell（旧猫/蛋需通过迁移通道迁入）');
  }

  // 2. ConfigCell（治理 lock 默认 = 部署钱包，便于内测；如需隔离治理锁需使用对应治理私钥签名）
  if (configCodeChanged || !dep.config?.cell?.txHash || !dep.config?.scriptHash || !dep.config?.params?.catCodeHash) {
    const treasuryLock = {
      codeHash: addr.script.codeHash,
      hashType: addr.script.hashType,
      args: addr.script.args,
    };
    const treasuryHash = addr.script.hash();

    // CKB 标准 Type ID = blake2b(ckb-default-hash)(inputs[0] 的 CellInput 44 字节 || 本 Cell 的 output 下标 u64 LE)。
    // config-type 现在强制校验它，随机 typeId 会被拒绝。
    // FINDING 1 修复：该 typeId 与 config-type codeHash 已被硬编码进 cat-common 作为治理锚点
    // （CONFIG_TYPE_ID / CONFIG_TYPE_CODE_HASH）。若重建 ConfigCell（新 typeId）或升级 config-type
    // 二进制，必须同步更新这两个常量并重新编译 cat-type / egg-type，否则合约会因 BadConfig 拒绝一切交易。
    // 只挑无 type、无 data 的普通 Cell；旧 ConfigCell 的 type script 依赖已被回收的旧代码，不能当 first input
    const firstIt = client.findCells({
      script: addr.script,
      scriptType: 'lock',
      filter: { scriptLenRange: [0, 1], outputDataLenRange: [0, 1] },
    });
    const firstCell = (await firstIt.next()).value;
    if (!firstCell) throw new Error('找不到可用于创建 ConfigCell 的资金 Cell');
    // CellInput 的 molecule 顺序是 since(8) + previous_output(36)，用 CCC 自己的编码器最稳
    const cellInput = ccc.CellInput.from({ previousOutput: firstCell.outPoint, since: 0n }).toBytes();
    const outputIndex = new Uint8Array(8); // 本 ConfigCell 是 output[0]
    const typeId = ccc.hashCkb(ccc.bytesConcat(cellInput, outputIndex));
    // 非零占位死锁哨兵（无旧版合约或关闭迁移时使用，绝不等于新 cat/egg codeHash，防止误触发 check_migration）
    const SENTINEL_OLD_CAT = '0x' + '00'.repeat(31) + '01';
    const SENTINEL_OLD_EGG = '0x' + '00'.repeat(31) + '02';
    const SENTINEL_DEAD_LOCK = '0x' + '00'.repeat(31) + '03';
    const SENTINEL_OLD_CFG = '0x' + '00'.repeat(31) + '04';
    const closeMigration = process.env.CLOSE_MIGRATION === '1';
    const govLockHash = process.env.GOVERNANCE_LOCK_HASH || addr.script.hash();
    // AUD-07 防线：config-type 创建交易强制校验 governance_signed(&gov)，若指定外部治理锁则不能用热私钥强行广播必然失败的交易
    if (govLockHash.toLowerCase() !== addr.script.hash().toLowerCase()) {
      throw new Error(
        `GOVERNANCE_LOCK_HASH (${govLockHash}) 与当前签名钱包 (${addr.script.hash()}) 不一致；` +
        'config-type 要求由治理私钥签名创建，请切换对应治理私钥或使用离线多签流程。',
      );
    }
    const migrationLockHash = closeMigration
      ? SENTINEL_DEAD_LOCK
      : (process.env.MIGRATION_LOCK_HASH || govLockHash);
    const genesisFee = Number(BigInt(process.env.GENESIS_FEE_CKB ?? 600) * CKB);
    if (process.env.CODE_BURN_LOCK !== '1') {
      console.warn('⚠️  安全提示：未启用 CODE_BURN_LOCK=1，合约代码 Cell 仍由部署钱包控制，正式环境请开启不可花费零锁');
    }
    if (genesisFee === 0) {
      console.warn('⚠️  安全提示：链上 GENESIS_FEE_CKB=0，任何人直连公共 RPC 均可免费铸造 Gen0；对外公测建议配置非零 GENESIS_FEE_CKB');
    }
    const cfgArgs = ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(typeId), ccc.bytesFrom(govLockHash)));
    const cfgScript = ccc.Script.from({ codeHash: configCode.codeHash, hashType: 'data1', args: cfgArgs });

    const prevOldCat = oldCfg?.cat?.codeHash && oldCfg.cat.codeHash !== cat.codeHash ? oldCfg.cat.codeHash : SENTINEL_OLD_CAT;
    const prevOldEgg = oldCfg?.egg?.codeHash && oldCfg.egg.codeHash !== egg.codeHash ? oldCfg.egg.codeHash : SENTINEL_OLD_EGG;
    const prevOldCfg = oldCfg?.config?.scriptHash ? oldCfg.config.scriptHash : SENTINEL_OLD_CFG;
    const params = {
      maxBreed: 8,
      cooldownBase: 0,
      step: 6,
      fee: 7_000_000_000, // 70 CKB = 7 💎
      genesisFee,
      hatchDelay: 0,
      treasury: treasuryHash,
      treasuryLock,
      catCodeHash: cat.codeHash,
      eggCodeHash: egg.codeHash,
      oldCatCodeHash: closeMigration ? SENTINEL_OLD_CAT : prevOldCat,
      oldEggCodeHash: closeMigration ? SENTINEL_OLD_EGG : prevOldEgg,
      migrationLockHash,
      oldConfigHash: closeMigration ? SENTINEL_OLD_CFG : prevOldCfg,
    };

    // 创建交易本身带部署钱包的 input，满足 config-type 的治理签名要求
    const cfgTx = await sendTx(
      ccc.Transaction.from({
        inputs: [{ previousOutput: firstCell.outPoint, since: 0n }],
        outputs: [{ lock: addr.script, capacity: 500n * CKB, type: cfgScript }],
        outputsData: [ccc.hexFrom(encodeConfig(params))],
        cellDeps: [{ outPoint: configCode.outPoint, depType: 'code' }],
      }),
      '创建 ConfigCell'
    );

    dep.config = {
      ...configCode,
      cell: { txHash: cfgTx, index: 0 },
      scriptHash: cfgScript.hash(),
      typeId,
      params,
    };
    saveDeployments(dep);
    // A-07 门禁：新建 ConfigCell 后立刻核验 cat-common 锚点，避免带着旧锚点的 cat/egg 二进制上线
    assertCatCommonAnchorParity({
      configCodeHash: dep.config.codeHash,
      configScriptHash: dep.config.scriptHash,
      govLockHash,
      actualTypeId: typeId,
    });
  } else {
    console.log(`  ↺ ConfigCell 已存在（跳过） ${dep.config.cell.txHash}`);
    // 代码哈希变了或需要关闭迁移通道时，同步更新链上 ConfigData
    const closeMigration = process.env.CLOSE_MIGRATION === '1';
    const wantGenesisFee = process.env.GENESIS_FEE_CKB !== undefined
      ? Number(BigInt(process.env.GENESIS_FEE_CKB) * CKB)
      : (dep.config.params.genesisFee ?? Number(600n * CKB));
    const missingAnchors = !dep.config.params.oldConfigHash || dep.config.params.genesisFee === undefined;
    if (
      dep.config.params.catCodeHash !== cat.codeHash ||
      dep.config.params.eggCodeHash !== egg.codeHash ||
      dep.config.params.genesisFee !== wantGenesisFee ||
      dep.config.params.cooldownBase !== 0 ||
      dep.config.params.hatchDelay !== 0 ||
      missingAnchors ||
      closeMigration
    ) {
      const SENTINEL_OLD_CAT = '0x' + '00'.repeat(31) + '01';
      const SENTINEL_OLD_EGG = '0x' + '00'.repeat(31) + '02';
      const SENTINEL_DEAD_LOCK = '0x' + '00'.repeat(31) + '03';
      const SENTINEL_OLD_CFG = '0x' + '00'.repeat(31) + '04';
      const live = await client.getCellLive(
        { txHash: dep.config.cell.txHash, index: dep.config.cell.index }, true,
      );
      if (!live) throw new Error('链上找不到 ConfigCell，无法更新代码哈希');
      const nextParams = {
        ...dep.config.params,
        cooldownBase: 0,
        hatchDelay: 0,
        genesisFee: wantGenesisFee,
        catCodeHash: cat.codeHash,
        eggCodeHash: egg.codeHash,
        oldCatCodeHash: closeMigration
          ? SENTINEL_OLD_CAT
          : (dep.config.params.catCodeHash !== cat.codeHash ? dep.config.params.catCodeHash : dep.config.params.oldCatCodeHash),
        oldEggCodeHash: closeMigration
          ? SENTINEL_OLD_EGG
          : (dep.config.params.eggCodeHash !== egg.codeHash ? dep.config.params.eggCodeHash : dep.config.params.oldEggCodeHash),
        migrationLockHash: closeMigration ? SENTINEL_DEAD_LOCK : dep.config.params.migrationLockHash,
        oldConfigHash: closeMigration
          ? SENTINEL_OLD_CFG
          : (dep.config.params.catCodeHash !== cat.codeHash || dep.config.params.eggCodeHash !== egg.codeHash
              ? dep.config.scriptHash
              : (dep.config.params.oldConfigHash || dep.config.scriptHash)),
      };
      const depOutPoint =
        live.cellOutput.type?.codeHash?.toLowerCase() === configCode.codeHash.toLowerCase()
          ? configCode.outPoint
          : (prevConfigOutPoint || configCode.outPoint);
      const tx = ccc.Transaction.from({
        inputs: [{ previousOutput: live.outPoint, since: 0n }],
        outputs: [{
          lock: live.cellOutput.lock,
          capacity: live.cellOutput.capacity,
          type: live.cellOutput.type,
        }],
        outputsData: [ccc.hexFrom(encodeConfig(nextParams))],
        cellDeps: [{ outPoint: depOutPoint, depType: 'code' }],
      });
      const hash = await sendTx(tx, '更新 ConfigCell 参数与代码哈希');
      dep.config.cell = { txHash: hash, index: 0 };
      dep.config.params = nextParams;
      saveDeployments(dep);
    }
  }

  // A-07 门禁：写入 testnet/config.json 前再次校验 cat-common 治理锚点与当前 ConfigCell 一致
  assertCatCommonAnchorParity({
    configCodeHash: dep.config.codeHash,
    configScriptHash: dep.config.scriptHash,
    govLockHash: process.env.GOVERNANCE_LOCK_HASH || dep.config.params?.treasury || addr.script.hash(),
    actualTypeId: dep.config.typeId || null,
  });

  // 4. 生成 testnet/config.json（不含任何私钥，不覆盖 systemScripts 以复用官方 Pudge 系统脚本）
  const publicCfg = {
    network: 'ckb_testnet (pudge)',
    rpc: '/rpc',
    cat: { codeHash: cat.codeHash, outPoint: cat.outPoint },
    egg: { codeHash: egg.codeHash, outPoint: egg.outPoint },
    sale: { codeHash: sale.codeHash, outPoint: sale.outPoint },
    config: {
      codeHash: dep.config.codeHash,
      outPoint: dep.config.outPoint,
      cell: dep.config.cell,
      scriptHash: dep.config.scriptHash,
      params: dep.config.params,
    },
    lock: {
      codeHash: addr.script.codeHash,
      hashType: addr.script.hashType,
    },
  };
  writeFileSync(CFG_FILE, JSON.stringify(publicCfg, null, 2));

  const balAfter = await client.getBalanceSingle(addr.script);
  console.log(`\n✓ 部署完成！`);
  console.log(`  部署记录: testnet/deployments.json`);
  console.log(`  运行配置: testnet/config.json`);
  console.log(`  剩余金库余额: ${ccc.fixedPointToString(balAfter)} CKB`);
} finally {
  await owner.dispose();
}
