/** Creates (once) the headless Preview wallet and secrets in .env, then shows its address and balances. */
import { loadSecrets, keysFromSeed, startWallet, nightBalance, proofServerUp, log, NETWORK } from "./lib.mjs";

const secrets = loadSecrets();
const { address } = keysFromSeed(secrets.seed);
console.log(`Network: Midnight ${NETWORK.networkId}`);
console.log(`Wallet unshielded address (for the tNIGHT faucet):\n  ${address}`);
console.log(`Proof server ${process.env.PROOF_SERVER_URL || "http://127.0.0.1:6300"}: ${(await proofServerUp()) ?? "NOT reachable"}`);
if (process.argv.includes("--sync")) {
  log("syncing wallet…");
  const w = await startWallet(secrets.seed);
  const s = w.state;
  console.log(`NIGHT: ${nightBalance(s)} (smallest units)  DUST: ${s.dust.balance(new Date())}  NIGHT UTxOs: ${s.unshielded.availableCoins.length}`);
  await w.facade.stop?.();
  process.exit(0);
}
