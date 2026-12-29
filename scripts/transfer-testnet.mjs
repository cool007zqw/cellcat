// Transfer the full testnet balance of each generated wallet to a target address.
// Usage: node scripts/transfer-testnet.mjs <targetAddress> [--dry]
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/ccc";

const target = process.argv[2];
const dry = process.argv.includes("--dry");
if (!target || !target.startsWith("ckt1")) {
  console.error("Usage: node scripts/transfer-testnet.mjs <ckt1...address> [--dry]");
  process.exit(1);
}

const wi = process.argv.indexOf("--wallets");
const walletsFile = wi >= 0 ? process.argv[wi + 1] : "testnet-wallets.json";
const wallets = JSON.parse(readFileSync(walletsFile, "utf8"));
const owner = ccc.ClientPublicTestnet.open();
const client = owner.value;
const targetObj = await ccc.Address.fromString(target, client);

for (const w of wallets) {
  const signer = new ccc.SignerCkbPrivateKey(client, w.privateKey);
  const tx = ccc.Transaction.from({
    outputs: [{ lock: targetObj.script, capacity: ccc.numFrom(61_00000000) }],
  });
  const added = await tx.completeInputsAll(signer);
  const [feeInputs, hasChange] = await tx.completeFeeChangeToLock(signer, targetObj.script, 1000);

  const inCap = await tx.getInputsCapacity(client);
  const outCap = tx.getOutputsCapacity();
  const fee = inCap - outCap;
  console.log(
    `#${w.index} inputs=${added} feeInputs=${feeInputs} change=${hasChange} ` +
    `in=${ccc.fixedPointToString(inCap)} out=${ccc.fixedPointToString(outCap)} fee=${ccc.fixedPointToString(fee)}`
  );

  if (!dry) {
    const hash = await signer.sendTransaction(tx);
    console.log(`  -> sent ${hash}`);
  }
}
await owner.dispose();
