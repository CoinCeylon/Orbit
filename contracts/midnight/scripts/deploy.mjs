/**
 * Deploys the Orbit receipt contract on Midnight Preview with a headless wallet.
 * Constructor argument: hash(issuer key). Only whoever knows the issuer key can
 * later call registerReceipt. The issuer key stays in .env and the local
 * (encrypted) private-state store; it is never sent to the chain.
 */
import { loadSecrets, startWallet, ensureDust, proofServerUp, log, NETWORK } from "./lib.mjs";
import { buildProviders, deploy, loadEvidence, saveEvidence, readLedger } from "./contract.mjs";

const secrets = loadSecrets();
const version = await proofServerUp();
if (!version) throw new Error("Proof server not reachable at http://127.0.0.1:6300. Start it: docker compose --profile midnight up -d proof-server");
log(`proof server ${version}`);
const evidence = loadEvidence();
if (evidence.contractAddress) {
  log(`Already deployed: ${evidence.contractAddress}`);
  process.exit(0);
}
log("syncing wallet…");
const w = await startWallet(secrets.seed);
await ensureDust(w);
w.state = await w.facade.waitForSyncedState();
const providers = buildProviders(w, secrets.password);
log("deploying (proving locally; this takes a minute)…");
const deployed = await deploy(providers, secrets.issuerKey);
const pub = deployed.deployTxData.public;
log(`contract address ${pub.contractAddress}`);
log(`deploy tx ${pub.txId} (block ${pub.blockHeight})`);
const l = await readLedger(providers, pub.contractAddress);
evidence.contractAddress = pub.contractAddress;
evidence.proofServer = version;
evidence.steps.push({
  step: "Deploy",
  detail: "Deployed orbit_receipt.compact. Ledger stores issuerKeyHash = hash(issuer key); receipts tree and verified set start empty.",
  txId: pub.txId,
  txHash: pub.txHash,
  blockHeight: pub.blockHeight,
  issuerKeyHash: Buffer.from(l.issuerKeyHash).toString("hex"),
  at: new Date().toISOString(),
});
saveEvidence(evidence);
process.exit(0);
