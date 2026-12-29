// CellCat — 浏览器钱包（CCC）
//
// 两种签名器：
//   1. JoyID（Passkey，无种子词）—— 需要链上有 JoyID lock 脚本
//   2. devnet 私钥 —— 本地 secp256k1，devnet 上直接可用
//
// 交易构造逻辑和 scripts/devnet.mjs 完全一致。

import { ccc, JoyId } from './vendor/ccc.js';
import {
  buildGenesisEggDraftTx,
  buildHatchTx,
  finalizeGenesisEggTx,
  getSpendableBalance,
  planHatchHeight,
  resolveCellBlockHeader,
  SPENDABLE_CELL_FILTER,
} from './tx-builder.js';
import { clearClientCache, completeFeeSafe, isStaleUtxoError } from './actions.js';

export { ccc };

/** 用 devnet 的脚本信息建 client（公共测试网的 cellDep 在 devnet 上不存在） */
export async function createClient(cfg) {
  const url = location.origin + cfg.rpc;
  const probe = ccc.ClientPublicTestnet.open({ urls: [url] });
  const defaults = { ...probe.value.scripts };
  await probe.dispose();

  const sys = cfg.systemScripts || {};
  const scripts = { ...defaults };
  if (sys.secp256k1) scripts[ccc.KnownScript.Secp256k1Blake160] = sys.secp256k1;
  if (sys.multisig) scripts[ccc.KnownScript.Secp256k1Multisig] = sys.multisig;
  if (sys.dao) scripts[ccc.KnownScript.NervosDao] = sys.dao;

  const owner = ccc.ClientPublicTestnet.open({ urls: [url], scripts });
  return { client: owner.value, dispose: () => owner.dispose() };
}

export async function signerFromPrivateKey(client, privateKey) {
  const signer = new ccc.SignerCkbPrivateKey(client, privateKey);
  await signer.connect();
  return signer;
}

export async function signerFromJoyId(client) {
  const signer = new JoyId.CkbSigner(client, 'CellCat', location.origin + '/icon.png');
  await signer.connect();
  return signer;
}

export function createSignersController() {
  return new ccc.SignersController();
}

export async function refreshCccWallets(controller, client, onUpdate, configs = {}) {
  return controller.refresh(client, onUpdate, {
    name: 'CellCat',
    icon: location.origin + '/icon.png',
    ...configs,
  });
}

export function isRealCccSigner(signer) {
  return Boolean(signer) && !(signer instanceof ccc.SignerDummy);
}

export async function connectCccSigner(signer) {
  await signer.connect();
  return walletInfo(signer);
}

export async function signCccMessage(signer, message) {
  return signer.signMessage(message);
}

export async function walletInfo(signer) {
  const addrObj = await signer.getRecommendedAddressObj();
  return {
    address: addrObj.toString(),
    balance: await getSpendableBalance(signer),
    lock: addrObj.script,
  };
}

/**
 * Commit 阶段（AUD-02 Commit-Reveal 领养 Gen0）：
 * 在链上埋下一枚创世猫蛋并缴纳领养费，锁定未来孵化高度 hatchHeight；
 * 达到 hatchHeight 后通过标准 hatch 流程由未来区块头熵揭示 Gen0 DNA。
 */
export async function commitGenesisEgg({ signer, cfg, delayBlocks = 12, feeShannon = 0n, onStage }) {
  const attempt = async () => {
    onStage?.('prepare');
    const { script: lock } = await signer.getRecommendedAddressObj();
    const tipHeader = await signer.client.getTipHeader();
    const hatchHeight = planHatchHeight(Number(tipHeader.number), cfg?.config?.params || {}, delayBlocks);
    const tx = buildGenesisEggDraftTx({ ccc, cfg, lock, hatchHeight, feeShannon });

    await tx.completeInputsByCapacity(signer, 0n, SPENDABLE_CELL_FILTER);
    const { firstInputTxHash, firstInputIndex } = finalizeGenesisEggTx({ ccc, cfg, tx });
    await completeFeeSafe(tx, signer, { changeOutputIndex: 0 });
    if (
      tx.inputs[0].previousOutput.txHash !== firstInputTxHash ||
      BigInt(tx.inputs[0].previousOutput.index) !== BigInt(firstInputIndex)
    ) {
      throw new Error('第一个 input 被换了，创世蛋事件 ID 会失效');
    }

    const txHash = await signer.sendTransaction(tx);
    onStage?.('confirm');
    await signer.client.waitTransaction(txHash, 0, 120_000, 1000);
    return {
      txHash,
      outPoint: { txHash, index: 0n },
      hatchHeight,
      isGenesis: true,
    };
  };

  try {
    return await attempt();
  } catch (err) {
    if (!isStaleUtxoError(err)) throw err;
    await clearClientCache(signer.client);
    return await attempt();
  }
}

/**
 * 两阶段完整领养 Gen0（Commit 创世猫蛋 → 等待达到 hatchHeight → Reveal 破壳）：
 * 适用于工具页或自动化脚本；游戏主界面直接使用 commitGenesisEgg 写入保温窝以免阻塞页面。
 */
export async function mintCat({ signer, cfg, nickname = 'Genesis', feeShannon = 0n, delayBlocks = 12, onStage }) {
  const egg = await commitGenesisEgg({ signer, cfg, delayBlocks, feeShannon, onStage });
  const eggHeader = await resolveCellBlockHeader(signer.client, egg.outPoint);
  const hatchDelay = Number(cfg?.config?.params?.hatchDelay ?? 0);
  const effectiveHatchHeight = Math.max(Number(egg.hatchHeight), Number(eggHeader.number) + hatchDelay);
  const deadline = Date.now() + 420_000;
  while (Date.now() < deadline) {
    const tip = Number((await signer.client.getTipHeader()).number);
    if (tip >= effectiveHatchHeight) break;
    await new Promise((r) => setTimeout(r, 1500));
  }
  const { script: lock } = await signer.getRecommendedAddressObj();
  const { tx, dna } = await buildHatchTx({
    ccc,
    client: signer.client,
    cfg,
    lock,
    egg: {
      ...egg,
      dnaA: new Uint8Array(32),
      dnaB: new Uint8Array(32),
      parentA: { txHash: '0x' + '00'.repeat(32) },
      parentB: { txHash: '0x' + '00'.repeat(32) },
      generation: 0,
    },
    nickname,
  });
  await completeFeeSafe(tx, signer, { changeOutputIndex: 0, allowSelfFeeOutputIndex: 0 });
  const txHash = await signer.sendTransaction(tx);
  await signer.client.waitTransaction(txHash, 0, 120_000, 1000);
  return { txHash, dna, commitTxHash: egg.txHash, hatchHeight: egg.hatchHeight };
}
