/**
 * The issuer registers a receipt for ONE eligible on-time Cardano payment.
 *
 * 1. Runs the project's checker (scripts/preprod-check.mjs, Koios) on the real
 *    Cardano Preprod settlement: it must report eligible: true.
 * 2. Calls registerReceipt(hash(holder key)) on Midnight. The circuit proves the
 *    caller knows the issuer key. The commitment reveals no name, address or
 *    Cardano transaction.
 *
 * Usage: node scripts/register.mjs <settlement tx> <member address> <slot 1-10>
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadSecrets, startWallet, ensureDust, log, HERE } from "./lib.mjs";
import { buildProviders, open, loadEvidence, saveEvidence, readLedger, receiptCommitment } from "./contract.mjs";

const [settlementTx, memberAddress, slot] = process.argv.slice(2);
if (!settlementTx || !memberAddress || !slot) throw new Error("Usage: node scripts/register.mjs <settlement tx> <member address> <slot>");
const ROOT = join(HERE, "../..");
const policy = JSON.parse(readFileSync(join(ROOT, "onchain/circle.json"), "utf8")).policy;

log("checking the Cardano settlement with scripts/preprod-check.mjs (Koios Preprod)…");
const check = spawnSync(process.execPath, ["scripts/preprod-check.mjs", settlementTx, memberAddress, slot], {
  cwd: ROOT, env: { ...process.env, ORBIT_CARDANO_POLICY: policy }, encoding: "utf8",
});
const checkOutput = (check.stdout + check.stderr).trim();
log(`  ${checkOutput} (exit ${check.status})`);
if (check.status !== 0 || !JSON.parse(check.stdout).eligible) throw new Error("Not eligible: no receipt issued.");

const secrets = loadSecrets();
const evidence = loadEvidence();
if (!evidence.contractAddress) throw new Error("Deploy first: npm run deploy");
const commitment = receiptCommitment(secrets.holderKey);
log("syncing wallet…");
const w = await startWallet(secrets.seed);
await ensureDust(w);
w.state = await w.facade.waitForSyncedState();
const providers = buildProviders(w, secrets.password);
const issuer = await open(providers, evidence.contractAddress, "orbit-issuer", { issuerKey: secrets.issuerKey });
log("registerReceipt (proving locally)…");
const r = await issuer.callTx.registerReceipt(commitment);
log(`registerReceipt tx ${r.public.txId} (block ${r.public.blockHeight})`);
const l = await readLedger(providers, evidence.contractAddress);
evidence.steps.push({
  step: "registerReceipt",
  detail: `Issuer checked Cardano settlement ${settlementTx} for slot ${slot} (eligible: true) and published one receipt commitment.`,
  cardanoSettlement: settlementTx,
  slot: Number(slot),
  checker: checkOutput,
  commitment: Buffer.from(commitment).toString("hex"),
  issuedCount: Number(l.issued.size()),
  txId: r.public.txId,
  txHash: r.public.txHash,
  blockHeight: r.public.blockHeight,
  at: new Date().toISOString(),
});
saveEvidence(evidence);
process.exit(0);
