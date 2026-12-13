/**
 * Creates the 10 Preprod test wallets the Orbit validator needs (it requires
 * exactly 10 members, and all 10 must sign the opening transaction).
 * Recovery phrases go ONLY to onchain/.env (git-ignored, mode 600). Only
 * public addresses are printed. Refuses to overwrite existing wallets.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { MeshWallet } from "@meshsdk/core";
import { ENV_PATH, MEMBER_COUNT, envName, walletFromWords } from "../src/wallets.js";
import { explorerAddress } from "../src/provider.js";

if (existsSync(ENV_PATH) && readFileSync(ENV_PATH, "utf8").includes("_MNEMONIC=")) {
  console.error(`Wallets already exist in ${ENV_PATH}. Not overwriting them. Run: npm run balances`);
  process.exit(1);
}
const lines = ["# Orbit Preprod TEST wallets. SECRET: never commit, never share. Testnet only."];
for (let slot = 1; slot <= MEMBER_COUNT; slot++) {
  const words = MeshWallet.brew() as string[]; // 24 recovery words
  if (!Array.isArray(words) || words.length !== 24) throw new Error("Unexpected brew() result");
  const address = await (await walletFromWords(words)).getChangeAddress();
  lines.push(`${envName(slot)}="${words.join(" ")}"`);
  console.log(`member${String(slot).padStart(2, "0")}${slot === MEMBER_COUNT ? " (funder)" : ""}  ${address}\n          ${explorerAddress(address)}`);
}
writeFileSync(ENV_PATH, lines.join("\n") + "\n", { mode: 0o600 });
console.log(`\nSaved ${MEMBER_COUNT} wallets to ${ENV_PATH} (git-ignored).`);
