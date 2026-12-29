// 服务端金库与链上发钻模块（面向本地 devnet 内测）
//
// 职责：
//   1. 读取 web/devnet.json，提供脱敏后的公开配置（绝不把预置 devnet 私钥暴露给玩家）
//   2. 为每个激活的邀请码生成独立 secp256k1 链上钱包
//   3. 串行发款队列：用 devnet 金库账户给新玩家打「迎新钻石」或「低保资金」，避免并发 UTXO 冲突

import { ccc } from '@ckb-ccc/shell';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { listCats } from '../../web/chain.js';
import { getSpendableBalanceSingle, SPENDABLE_CELL_FILTER } from '../../web/tx-builder.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DEFAULT_DEVNET_JSON = join(ROOT, 'web/devnet.json');
const TESTNET_JSON = join(ROOT, 'testnet/config.json');
const DEVNET_JSON = process.env.CELLCAT_CONFIG_FILE || (existsSync(DEFAULT_DEVNET_JSON) ? DEFAULT_DEVNET_JSON : TESTNET_JSON);

export const CKB = 100_000_000n;
// 1 钻石 = 10 CKB（与 web/game.js 保持一致）
export const DIAMOND_CKB = 10n;

export const STARTER_CKB = BigInt(process.env.STARTER_CKB || 5_000); // 500 💎
export const ALLOWANCE_CKB = BigInt(process.env.ALLOWANCE_CKB || 1_200); // 120 💎（破产兜底，确保领完能重回集市与繁育）
export const ALLOWANCE_THRESHOLD_CKB = BigInt(process.env.ALLOWANCE_THRESHOLD_CKB || 2_000); // 可用余额 < 200 💎 可领低保资金
export const ALLOWANCE_COOLDOWN_SEC = Number(process.env.ALLOWANCE_COOLDOWN_SEC || 86_400); // 每天限领 1 次
export const DAILY_REWARD_CKB = BigInt(process.env.DAILY_REWARD_CKB || 400); // 每日暖心陪伴奖 40 💎（金库回流给日常活跃玩家）
export const DAILY_REWARD_CARE_TARGET = Number(process.env.DAILY_REWARD_CARE_TARGET || 3); // 每日陪伴 >= 3 次
export const DAILY_REWARD_VISIT_TARGET = Number(process.env.DAILY_REWARD_VISIT_TARGET || 1); // 每日串门 >= 1 次
export const FREE_ADOPT_LIMIT = Number(process.env.FREE_ADOPT_LIMIT || 2); // 每号限免费领养 2 只 Gen0（仅收 40 钻押金）
export const PAID_ADOPT_TOTAL_DIAMONDS = Number(process.env.PAID_ADOPT_TOTAL_DIAMONDS || 100); // 超过后每只 100 钻（含 40 钻押金 + 60 钻领养费）

let cachedDevnetCfg = null;
let cachedDevnetMtime = -1;
let lastDevnetStatAt = 0;
let cachedPublicCfg = null;

export function readRawDevnetConfig() {
  const now = Date.now();
  if (cachedDevnetCfg && now - lastDevnetStatAt < 5000) return cachedDevnetCfg;
  const st = statSync(DEVNET_JSON);
  lastDevnetStatAt = now;
  if (cachedDevnetCfg && st.mtimeMs === cachedDevnetMtime) return cachedDevnetCfg;
  cachedDevnetCfg = JSON.parse(readFileSync(DEVNET_JSON, 'utf8'));
  cachedDevnetMtime = st.mtimeMs;
  cachedPublicCfg = null;
  return cachedDevnetCfg;
}

/** 剥离 devnet 预置账户私钥的公开配置，发给所有玩家前端 */
export function getPublicConfig() {
  const raw = readRawDevnetConfig();
  if (cachedPublicCfg) return cachedPublicCfg;
  const { accounts: _stripped, ...rest } = raw;
  cachedPublicCfg = {
    ...rest,
    beta: {
      inviteRequired: true,
      starterDiamonds: Number(STARTER_CKB / DIAMOND_CKB),
      allowanceDiamonds: Number(ALLOWANCE_CKB / DIAMOND_CKB),
      allowanceThresholdDiamonds: Number(ALLOWANCE_THRESHOLD_CKB / DIAMOND_CKB),
      allowanceCooldownSec: ALLOWANCE_COOLDOWN_SEC,
      dailyRewardDiamonds: Number(DAILY_REWARD_CKB / DIAMOND_CKB),
      dailyRewardCareTarget: DAILY_REWARD_CARE_TARGET,
      dailyRewardVisitTarget: DAILY_REWARD_VISIT_TARGET,
      freeAdoptLimit: FREE_ADOPT_LIMIT,
      paidAdoptTotalDiamonds: PAID_ADOPT_TOTAL_DIAMONDS,
    },
  };
  return cachedPublicCfg;
}

let cached = null;
let cachedDefaultScripts = null;
let treasuryInitInFlight = null;

async function buildDevnetScripts(rpcUrl) {
  const raw = readRawDevnetConfig();
  const sys = raw.systemScripts || {};

  if (!cachedDefaultScripts) {
    const probe = ccc.ClientPublicTestnet.open({ urls: [rpcUrl] });
    cachedDefaultScripts = { ...probe.value.scripts };
    await probe.dispose();
  }

  const scripts = { ...cachedDefaultScripts };
  if (sys.secp256k1) scripts[ccc.KnownScript.Secp256k1Blake160] = sys.secp256k1;
  if (sys.multisig) scripts[ccc.KnownScript.Secp256k1Multisig] = sys.multisig;
  if (sys.dao) scripts[ccc.KnownScript.NervosDao] = sys.dao;
  return { raw, scripts };
}

/** 打开一个无历史内存 UTXO 缓存的全新 CCC Client（用完务必 dispose） */
async function openFreshClient(rpcUrl) {
  const { scripts } = await buildDevnetScripts(rpcUrl);
  const owner = ccc.ClientPublicTestnet.open({ urls: [rpcUrl], scripts });
  return { client: owner.value, dispose: () => owner.dispose() };
}

async function ensureTreasury(rpcUrl) {
  if (cached && cached.rpcUrl === rpcUrl) return cached;
  if (treasuryInitInFlight) return await treasuryInitInFlight;

  treasuryInitInFlight = (async () => {
    const { raw, scripts } = await buildDevnetScripts(rpcUrl);
    const owner = ccc.ClientPublicTestnet.open({ urls: [rpcUrl], scripts });
    const client = owner.value;

    const acctIdx = Number(process.env.TREASURY_ACCOUNT_INDEX || 0);
    const treasuryKey =
      process.env.TREASURY_PRIVATE_KEY || raw.accounts?.[acctIdx]?.privateKey || raw.accounts?.[0]?.privateKey;
    if (!treasuryKey) {
      await owner.dispose();
      throw new Error('找不到金库私钥：请先生成 web/devnet.json 或设置 TREASURY_PRIVATE_KEY');
    }

    const signer = new ccc.SignerCkbPrivateKey(client, treasuryKey);
    await signer.connect();

    cached = { rpcUrl, client, signer, dispose: () => owner.dispose() };
    return cached;
  })().finally(() => {
    treasuryInitInFlight = null;
  });

  return await treasuryInitInFlight;
}

export async function resetTreasury() {
  if (!cached) return;
  try {
    await cached.dispose();
  } catch {
    // 忽略清理异常
  }
  cached = null;
}

/** 生成（或从私钥推导）一个独立的 CKB secp256k1 钱包 */
export async function createPlayerWallet(rpcUrl, existingPrivateKey) {
  const { client } = await ensureTreasury(rpcUrl);
  const privateKey = existingPrivateKey || '0x' + randomBytes(32).toString('hex');
  const signer = new ccc.SignerCkbPrivateKey(client, privateKey);
  await signer.connect();
  const addrObj = await signer.getRecommendedAddressObj();
  return {
    privateKey,
    address: addrObj.toString(),
    lock: {
      codeHash: addrObj.script.codeHash,
      hashType: addrObj.script.hashType,
      args: addrObj.script.args,
    },
    lockArgs: addrObj.script.args,
  };
}

/** 查询某个地址当前链上可花费余额（含 9 字节集市收款与手续费回执 Cell，单位 shannon） */
export async function getPlayerBalance(rpcUrl, lock) {
  const { client } = await ensureTreasury(rpcUrl);
  return getSpendableBalanceSingle(client, ccc.Script.from(lock));
}

/** 查询服务端金库当前可用余额（含 9 字节创世/繁育手续费回执 Cell，单位 shannon） */
export async function getTreasuryBalance(rpcUrl) {
  const { client, signer } = await ensureTreasury(rpcUrl);
  const addr = await signer.getRecommendedAddressObj();
  return getSpendableBalanceSingle(client, addr.script);
}

/** 查询某个邻居小屋当前链上所有小猫（用于邻居串门参观） */
export async function getHouseCats(rpcUrl, lock) {
  const cfg = readRawDevnetConfig();
  return listCats(rpcUrl, lock, cfg.cat.codeHash, { cfgHash: cfg.config?.scriptHash });
}

// 微批合并发钻队列（方案 A）：
// - 将 350ms 窗口内并发进入的多笔发钻请求（迎新 / 低保资金 / 每日暖心奖）合并为 1 笔多输出 CKB 交易发出；
// - 单批最多合并 20 笔请求或 64 个 outputs，所有收款方共享同一轮出块确认，百人开服并发提速 10~20 倍；
// - 批次之间依然严格串行，彻底杜绝金库找零 UTXO 冲突。
const FUND_BATCH_WINDOW_MS = Number(process.env.FUND_BATCH_WINDOW_MS || 80);
const FUND_BATCH_MAX_REQUESTS = 20;
const FUND_BATCH_MAX_OUTPUTS = 64;

const pendingFunds = [];
let fundBatchTimer = null;
let fundFlushing = false;

function scheduleFundPump() {
  if (fundFlushing || !pendingFunds.length) return;
  const estOutputs = pendingFunds.reduce((s, r) => s + r.splits, 0);
  if (pendingFunds.length >= FUND_BATCH_MAX_REQUESTS || estOutputs >= FUND_BATCH_MAX_OUTPUTS) {
    if (fundBatchTimer) {
      clearTimeout(fundBatchTimer);
      fundBatchTimer = null;
    }
    void pumpFundBatches();
    return;
  }
  if (!fundBatchTimer) {
    fundBatchTimer = setTimeout(() => {
      fundBatchTimer = null;
      void pumpFundBatches();
    }, FUND_BATCH_WINDOW_MS);
  }
}

async function executeFundBatch(rpcUrl, batch) {
  // 校验每条请求的 targetLock，坏请求单独 reject 不牵连同批其他玩家
  const valid = [];
  for (const req of batch) {
    try {
      const lock = ccc.Script.from(req.targetLock);
      valid.push({ ...req, lock });
    } catch (e) {
      req.reject(e);
    }
  }
  if (!valid.length) return;

  // AUD-08 防线：严格分离「广播上链」与「等待确认」，一旦 sendTransaction 返回 txHash 绝不重试二次广播，杜绝超时/网络抖动导致金库双发钻
  const broadcastBatch = async () => {
    const { client, signer } = await ensureTreasury(rpcUrl);
    const outputs = [];
    const outputsData = [];
    let batchTotalCkb = 0n;

    for (const item of valid) {
      const n = item.splits;
      const totalShannon = BigInt(item.totalCkb) * CKB;
      const each = totalShannon / BigInt(n);
      const rem = totalShannon - each * BigInt(n);
      batchTotalCkb += BigInt(item.totalCkb);
      for (let i = 0; i < n; i++) {
        outputs.push({ lock: item.lock, capacity: each + (i === 0 ? rem : 0n) });
        outputsData.push('0x');
      }
    }

    const tx = ccc.Transaction.from({ outputs, outputsData });
    await tx.completeInputsByCapacity(signer, 0n, SPENDABLE_CELL_FILTER);
    // P9：与前端一致用 20x 协议下限费率，避免最低费率在内存池滞留多块、发钻确认超时
    await tx.completeFeeBy(signer, 20000, SPENDABLE_CELL_FILTER);
    const txHash = await signer.sendTransaction(tx);
    return { client, txHash, outputsCount: outputs.length, batchTotalCkb };
  };

  let sent = null;
  try {
    sent = await broadcastBatch();
  } catch (e) {
    await resetTreasury();
    // 仅在尚未成功广播前遇到瞬时 UTXO/连接错误时才允许重试
    if (/Unknown|Dead|OutPoint|RBF|fetch|ECONN|socket/i.test(String(e?.message || e))) {
      await new Promise((r) => setTimeout(r, 800));
      try {
        sent = await broadcastBatch();
      } catch (e2) {
        for (const item of valid) item.reject(e2);
        return;
      }
    } else {
      for (const item of valid) item.reject(e);
      return;
    }
  }

  let confirmed = false;
  const needWait = valid.some((v) => v.waitConfirm);
  if (needWait) {
    try {
      await sent.client.waitTransaction(sent.txHash, 0, 90_000, 1000);
      confirmed = true;
    } catch (waitErr) {
      // 交易已进入 mempool，等待确认超时绝不能 reject 触发上层重复打款，仅记录告警并按已广播返回
      console.warn(`[treasury] 交易 ${sent.txHash.slice(0, 14)}… 已广播但等待确认超时: ${waitErr?.message || waitErr}`);
    }
  }
  if (valid.length > 1) {
    console.log(
      `[treasury] 批量发钻 ${valid.length} 笔请求 (${sent.outputsCount} outputs, 共 ${sent.batchTotalCkb} CKB) -> ${sent.txHash.slice(0, 14)}…`,
    );
  }

  for (const item of valid) {
    item.resolve({ txHash: sent.txHash, totalCkb: Number(item.totalCkb), batchSize: valid.length, confirmed });
  }
}

async function pumpFundBatches() {
  if (fundFlushing) return;
  fundFlushing = true;
  try {
    while (pendingFunds.length) {
      const rpcUrl = pendingFunds[0].rpcUrl;
      const batch = [];
      let outputsSum = 0;
      let i = 0;
      while (i < pendingFunds.length && batch.length < FUND_BATCH_MAX_REQUESTS) {
        const cur = pendingFunds[i];
        if (cur.rpcUrl !== rpcUrl) {
          i++;
          continue;
        }
        if (batch.length > 0 && outputsSum + cur.splits > FUND_BATCH_MAX_OUTPUTS) break;
        batch.push(cur);
        outputsSum += cur.splits;
        pendingFunds.splice(i, 1);
      }
      if (!batch.length) break;
      await executeFundBatch(rpcUrl, batch);
    }
  } finally {
    fundFlushing = false;
    if (pendingFunds.length) scheduleFundPump();
  }
}

/**
 * 从金库往目标玩家地址打一笔启动钻石 / 低保资金 / 每日奖励。
 * 自动参与微批合并：并发到达的多个发钻请求合并为单笔多输出交易，大幅提升并发冷启动与领奖吞吐。
 */
export function fundPlayerAddress(rpcUrl, targetLock, totalCkb, { splits = 4, waitConfirm = true } = {}) {
  const n = Math.max(1, Math.min(8, Number(splits) || 1));
  return new Promise((resolve, reject) => {
    pendingFunds.push({
      rpcUrl,
      targetLock,
      totalCkb,
      splits: n,
      waitConfirm,
      resolve,
      reject,
    });
    scheduleFundPump();
  });
}
