// Verify CKB testnet balances for the generated wallets.
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/ccc";

const wallets = JSON.parse(readFileSync("testnet-wallets.json", "utf8"));
const owner = ccc.ClientPublicTestnet.open();
const client = owner.value;

for (const w of wallets) {
  const signer = new ccc.SignerCkbPrivateKey(client, w.privateKey);
  const addrObj = await signer.getRecommendedAddressObj();
  try {
    const bal = await client.getBalance([addrObj.script]);
    console.log(`#${w.index} ${w.address} => ${ccc.fixedPointToString(bal)} CKB`);
  } catch (e) {
    console.log(`#${w.index} ${w.address} => ERROR ${e.message}`);
  }
}
await owner.dispose();
