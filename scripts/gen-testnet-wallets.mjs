// Generate throwaway CKB testnet (Pudge) wallets for faucet claims.
// Each wallet = a 32-byte secp256k1 private key -> ckt1... address.
// Usage: node scripts/gen-testnet-wallets.mjs [count] [outFile]
import { writeFileSync } from "node:fs";
import crypto from "node:crypto";
import { ccc } from "@ckb-ccc/ccc";

const count = Number(process.argv[2] || 4);
const outFile = process.argv[3] || "testnet-wallets.json";

const owner = ccc.ClientPublicTestnet.open();
const client = owner.value;
const wallets = [];

for (let i = 0; i < count; i++) {
  const privateKey = "0x" + crypto.randomBytes(32).toString("hex");
  const signer = new ccc.SignerCkbPrivateKey(client, privateKey);
  const addrObj = await signer.getAddressObjSecp256k1();
  const address = addrObj.toString();
  wallets.push({ index: i + 1, privateKey, address });
}

await owner.dispose();
writeFileSync(outFile, JSON.stringify(wallets, null, 2) + "\n");
console.log(JSON.stringify(wallets, null, 2));
