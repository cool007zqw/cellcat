#!/usr/bin/env node
// 把 devnet 的部署信息 + 账户列表导出给前端用
//
//   node scripts/gen-devnet-config.mjs
//
// 产出 web/devnet.json（前端只读这一个文件，不需要知道 WSL 的存在）

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEVNET = process.env.DEVNET_DIR || 'D:/vibeCoding/ckbTestnet';

const dep = JSON.parse(readFileSync(join(ROOT, 'deployments.devnet.json'), 'utf8'));
const accounts = JSON.parse(readFileSync(join(DEVNET, 'config/accounts.json'), 'utf8'));
const sys = JSON.parse(readFileSync(join(DEVNET, 'config/system-scripts.json'), 'utf8')).devnet;

const out = {
  network: 'ckb_dev (offckb devnet)',
  rpc: '/rpc', // 由 scripts/serve.mjs 代理到 127.0.0.1:8114，避免 CORS
  cat: { codeHash: dep.cat.codeHash, outPoint: dep.cat.outPoint },
  egg: { codeHash: dep.egg.codeHash, outPoint: dep.egg.outPoint },
  sale: dep.sale ? { codeHash: dep.sale.codeHash, outPoint: dep.sale.outPoint } : null,
  config: {
    codeHash: dep.config.codeHash,
    outPoint: dep.config.outPoint,
    cell: dep.config.cell,
    scriptHash: dep.config.scriptHash,
    params: dep.config.params,
  },
  lock: accounts.lock,
  // 浏览器要自己拼交易，需要 devnet 的 cellDep
  systemScripts: {
    secp256k1: sys.secp256k1_blake160_sighash_all.script,
    multisig: sys.secp256k1_blake160_multisig_all.script,
    dao: sys.dao.script,
  },
  accounts: accounts.accounts.map((a) => ({
    label: a.label,
    address: a.address,
    // 公开的 devnet 私钥，只在本地 devnet 用
    privateKey: a.privateKey,
    lock: {
      codeHash: accounts.lock.codeHash,
      hashType: accounts.lock.hashType,
      args: a.lockArg,
    },
  })),
};

writeFileSync(join(ROOT, 'web/devnet.json'), JSON.stringify(out, null, 2));
console.log(`写入 web/devnet.json：${out.accounts.length} 个账户，cat ${out.cat.codeHash.slice(0, 10)}…`);
