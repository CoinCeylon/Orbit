/**
 * The whole Midnight flow in ONE process, so the headless wallet syncs once:
 *   1. sync the wallet, wait for tNIGHT from the Preview faucet
 *   2. register NIGHT for DUST (fees) and wait for DUST
 *   3. deploy the receipt contract (skipped if evidence.json already has one)
 *   4. registerReceipt for an eligible on-time Cardano payment (checked with scripts/preprod-check.mjs)
 *   5. proveOnTime for a fresh random verifier request
 * Every step is saved to contracts/midnight/evidence.json.
 *
 * Usage: node scripts/run-all.mjs <cardano settlement tx> <member address> <slot>
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import * as Rx from "rxjs";
import { loadSecrets, startWallet, ensureDust, nightBalance, proofServerUp, log, fromHex, HERE } from "./lib.mjs";
import { buildProviders, deploy, open, loadEvidence, saveEvidence, readLedger, receiptCommitment } from "./contract.mjs";

const [settlementTx, memberAddress, slot] = process.argv.slice(2);
if (!settlementTx || !memberAddress || !slot) throw new Error("Usage: node scripts/run-all.mjs <settlement tx> <member address> <slot>");
const ROOT = join(HERE, "../..");
const hex = b => Buffer.from(b).toString("hex");

const version = await proofServerUp();
if (!version) throw new Error("Proof server not reachable at http://127.0.0.1:6300");
log(`proof server ${version}`);
const secrets = loadSecrets();
const evidence = loadEvidence();

log("syncing wallet (first sync scans the chain)…");
const w = await startWallet(secrets.seed);
if (nightBalance(w.state) === 0n) {
  log(`no tNIGHT yet: waiting for the faucet (${w.address})`);
  await Rx.firstValueFrom(w.facade.state().pipe(Rx.filter(s => s.isSynced && nightBalance(s) > 0n)));
}
log(`tNIGHT balance ${nightBalance(await w.facade.waitForSyncedState())}`);
await ensureDust(w);
w.state = await w.facade.waitForSyncedState();
log(`DUST balance ${w.state.dust.balance(new Date())}`);
const providers = buildProviders(w, secrets.password);

// 3. Deploy
if (!evidence.contractAddress) {
  log("deploying orbit_receipt (proof made by the local proof server)…");
  const deployed = await deploy(providers, secrets.issuerKey);
  const pub = deployed.deployTxData.public;
  const l = await readLedger(providers, pub.contractAddress);
  evidence.contractAddress = pub.contractAddress;
  evidence.proofServer = version;
  evidence.steps.push({
    step: "Deploy", txId: pub.txId, txHash: pub.txHash, blockHeight: pub.blockHeight, at: new Date().toISOString(),
    detail: "Deployed orbit_receipt.compact. The ledger stores only issuerKeyHash = hash(issuer key).",
    issuerKeyHash: hex(l.issuerKeyHash),
  });
  saveEvidence(evidence);
  log(`contract ${pub.contractAddress}  tx ${pub.txId}`);
}

// 4. Register the receipt for an eligible on-time Cardano payment
if (!evidence.steps.some(s => s.step === "registerReceipt")) {
  const policy = JSON.parse(readFileSync(join(ROOT, "onchain/circle.json"), "utf8")).policy;
  log("issuer checks the Cardano settlement with scripts/preprod-check.mjs…");
  const check = spawnSync(process.execPath, ["scripts/preprod-check.mjs", settlementTx, memberAddress, slot], {
    cwd: ROOT, env: { ...process.env, ORBIT_CARDANO_POLICY: policy }, encoding: "utf8",
  });
  const checkOutput = (check.stdout + check.stderr).trim();
  log(`  ${checkOutput} (exit ${check.status})`);
  if (check.status !== 0 || !JSON.parse(check.stdout).eligible) throw new Error("Not eligible: no receipt issued.");
  const commitment = receiptCommitment(secrets.holderKey);
  const issuer = await open(providers, evidence.contractAddress, "orbit-issuer", { issuerKey: secrets.issuerKey });
  log("registerReceipt (proving)…");
  const r = await issuer.callTx.registerReceipt(commitment);
  const l = await readLedger(providers, evidence.contractAddress);
  evidence.steps.push({
    step: "registerReceipt", txId: r.public.txId, txHash: r.public.txHash, blockHeight: r.public.blockHeight, at: new Date().toISOString(),
    detail: `Issuer verified Cardano settlement ${settlementTx}, slot ${slot}, as eligible (on time), then published one receipt commitment = hash(holder key). It contains no name, address or Cardano tx id.`,
    cardanoSettlement: settlementTx, slot: Number(slot), checker: checkOutput, commitment: hex(commitment),
    issuedCount: Number(l.issued.size()), committedInIssued: l.issued.member(commitment),
  });
  saveEvidence(evidence);
  log(`registerReceipt tx ${r.public.txId}`);
}

// 5. Prove on time for a fresh verifier request
const request = randomBytes(32);
const before = (await readLedger(providers, evidence.contractAddress)).verified.member(request);
const holder = await open(providers, evidence.contractAddress, "orbit-holder", { holderKey: secrets.holderKey });
log(`proveOnTime for fresh request ${hex(request)} (proving)…`);
const p = await holder.callTx.proveOnTime(request);
const after = (await readLedger(providers, evidence.contractAddress)).verified.member(request);
evidence.steps.push({
  step: "proveOnTime", txId: p.public.txId, txHash: p.public.txHash, blockHeight: p.public.blockHeight, at: new Date().toISOString(),
  detail: "The holder proved, in zero knowledge, that it holds a receipt in the issued tree, bound to a fresh verifier request. Only the request id is disclosed.",
  request: hex(request), verifiedBefore: before, verifiedAfter: after,
});
saveEvidence(evidence);
log(`proveOnTime tx ${p.public.txId}; request verified: ${before} -> ${after}`);
process.exit(0);
