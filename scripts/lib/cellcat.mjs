// devnet 脚本的公共部分：连节点 / 合约数据编解码 / 部署信息
//
// 数据编解码放在 web/catdata.js，前端和这里共用同一份实现。

import { ccc } from '@ckb-ccc/shell';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { derive, genesis } from '../../web/gene.js';
import { CKB, catData, eggData, hex, outPointBytes, unhex } from '../../web/catdata.js';

export { derive, genesis, CKB, catData, eggData, hex, outPointBytes, unhex };

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const DEVNET = 'D:/vibeCoding/ckbTestnet';

export const rand32 = () => '0x' + randomBytes(32).toString('hex');

function devnetScripts() {
  const sys = JSON.parse(readFileSync(join(DEVNET, 'config/system-scripts.json'), 'utf8')).devnet;
  return sys;
}

/** 连 devnet，并把 secp256k1 的 cellDep 换成 devnet genesis 里的那一份 */
export async function connect(accountIndex = 0) {
  const accounts = JSON.parse(readFileSync(join(DEVNET, 'config/accounts.json'), 'utf8'));
  const sys = devnetScripts();

  const probe = ccc.ClientPublicTestnet.open({ urls: ['http://127.0.0.1:8114'] });
  const defaults = { ...probe.value.scripts };
  await probe.dispose();

  const owner = ccc.ClientPublicTestnet.open({
    urls: ['http://127.0.0.1:8114'],
    scripts: {
      ...defaults,
      [ccc.KnownScript.Secp256k1Blake160]: sys.secp256k1_blake160_sighash_all.script,
      [ccc.KnownScript.Secp256k1Multisig]: sys.secp256k1_blake160_multisig_all.script,
      [ccc.KnownScript.NervosDao]: sys.dao.script,
    },
  });
  const client = owner.value;

  const signer = new ccc.SignerCkbPrivateKey(client, accounts.accounts[accountIndex].privateKey);
  await signer.connect();
  const addr = await signer.getRecommendedAddressObj();

  return { client, signer, addr, dispose: () => owner.dispose() };
}

export function loadDeployments() {
  return JSON.parse(readFileSync(join(ROOT, 'deployments.devnet.json'), 'utf8'));
}

/** cat-type 脚本：args = [type_id 32][egg code hash 32] */
export function catScript(dep, eggCodeHash, typeId) {
  return ccc.Script.from({
    codeHash: dep.cat.codeHash,
    hashType: 'data1',
    args: ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(typeId), ccc.bytesFrom(eggCodeHash))),
  });
}

/** egg-type 脚本：args = [type_id 32][cat code hash 32] */
export function eggScript(dep, typeId) {
  return ccc.Script.from({
    codeHash: dep.egg.codeHash,
    hashType: 'data1',
    args: ccc.hexFrom(ccc.bytesConcat(ccc.bytesFrom(typeId), ccc.bytesFrom(dep.cat.codeHash))),
  });
}

export const catDep = (dep) => ({ outPoint: dep.cat.outPoint, depType: 'code' });
export const eggDep = (dep) => ({ outPoint: dep.egg.outPoint, depType: 'code' });

export const wait = async (client, txHash, label) => {
  await client.waitTransaction(txHash, 1, 180_000);
  console.log(`  ✓ ${label}  ${txHash}`);
  return txHash;
};

/** 等到区块高度 >= h */
export async function waitHeight(client, h, onTick) {
  for (;;) {
    const tip = Number(await client.getTip());
    if (tip >= h) return tip;
    onTick?.(tip, h);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
