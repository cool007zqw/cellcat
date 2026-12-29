// Claim 100,000 test CKB per wallet from the official Nervos faucet API.
// Usage: node scripts/claim-testnet-api.mjs [walletsFile] [--limit N]
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const walletsFile = args.find((a) => !a.startsWith("--")) || "testnet-wallets-2.json";
const li = args.indexOf("--limit");
const limit = li >= 0 ? Number(args[li + 1]) : Infinity;

const wallets = JSON.parse(readFileSync(walletsFile, "utf8"));
let done = 0;
for (const w of wallets) {
  if (done >= limit) break;
  const res = await fetch("https://faucet-api.nervos.org/claim_events", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://faucet.nervos.org",
      referer: "https://faucet.nervos.org/",
      accept: "application/json",
    },
    body: JSON.stringify({ claim_event: { address_hash: w.address, amount: "100000" } }),
  });
  const text = await res.text();
  console.log(`#${w.index} ${res.status} ${text.slice(0, 300)}`);
  if (res.ok) done++;
}
