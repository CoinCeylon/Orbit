/**
 * Orbit Original -> Midnight: issue a receipt on the ALREADY-DEPLOYED receipt
 * contract (address in evidence.json, the one main uses; it is not changed or
 * redeployed) for an eligible payment from the Original circle on Preprod,
 * then prove it for a fresh verifier request.
 *
 *   1. sync the headless wallet (no browser wallet)
 *   2. wait for the Original round-0 settlement in onchain-original/evidence.json
 *   3. check it with scripts/preprod-check-original.mjs: must be eligible
 *   4. registerReceipt(hash(new holder key)): a NEW holder key, because the
 *      contract refuses a receipt that was already issued
 *   5. proveOnTime(fresh random request)
 * Results go to contracts/midnight/evidence-original.json.
 *
 * Usage: node scripts/register-original.mjs <member address> <slot>
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { loadSecrets, startWallet, ensureDust, proofServerUp, log, fromHex, HERE, ENV_PATH } from "./lib.mjs";
import { buildProviders, open, loadEvidence, readLedger, receiptCommitment } from "./contract.mjs";

const [memberAddress, slot] = process.argv.slice(2);
if (!memberAddress || !slot) throw new Error("Usage: node scripts/register-original.mjs <member address> <slot>");
const ROOT = join(HERE, "../..");
// ORBIT_RUN=10: the 10-member run uses its own evidence files and a new holder key.
const RUN = process.env.ORBIT_RUN === "10" ? "-10" : "";
const KEY_NAME = RUN ? "ORBIT_ORIGINAL10_HOLDER_KEY" : "ORBIT_ORIGINAL_HOLDER_KEY";
const OUT = join(HERE, `evidence-original${RUN}.json`);
const ORIGINAL = join(ROOT, `onchain-original/evidence${RUN}.json`);
const hex = b => Buffer.from(b).toString("hex");
const sleep = ms => new Promise(r => setTimeout(r, ms));

const version = await proofServerUp();
if (!version) throw new Error("Proof server not reachable at http://127.0.0.1:6300");
log(`proof server ${version}`);
const secrets = loadSecrets();
if (!process.env[KEY_NAME]) {
  process.env[KEY_NAME] = hex(randomBytes(32));
  appendFileSync(ENV_PATH, `${KEY_NAME}=${process.env[KEY_NAME]}\n`);
}
const holderKey = fromHex(process.env[KEY_NAME]);
const contractAddress = loadEvidence().contractAddress;
if (!contractAddress) throw new Error("No deployed receipt contract in contracts/midnight/evidence.json");
const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { network: "Midnight Preview", contractAddress, steps: [] };
const save = () => writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");

log("syncing wallet…");
const w = await startWallet(secrets.seed);
await ensureDust(w);
w.state = await w.facade.waitForSyncedState();
const providers = buildProviders(w, secrets.password);

if (!out.steps.some(s => s.step === "registerReceipt")) {
  let settlementTx;
  for (;;) {
    const ev = existsSync(ORIGINAL) ? JSON.parse(readFileSync(ORIGINAL, "utf8")) : { steps: [] };
    settlementTx = ev.steps.find(s => s.round === "0" && s.step === "Settle")?.txHash;
    if (settlementTx && ev.script) { out.policy = ev.script.policy; break; }
    log("waiting for the Original round-0 settlement…");
    await sleep(30_000);
  }
  let check;
  for (;;) {
    check = spawnSync(process.execPath, ["scripts/preprod-check-original.mjs", settlementTx, memberAddress, slot], {
      cwd: ROOT, env: { ...process.env, ORBIT_ORIGINAL_POLICY: out.policy }, encoding: "utf8",
    });
    if (!/six Cardano Preprod confirmations/.test(check.stderr)) break;
    log("waiting for six confirmations…");
    await sleep(30_000);
  }
  const checkOutput = (check.stdout + check.stderr).trim();
  log(`issuer check: ${checkOutput} (exit ${check.status})`);
  if (check.status !== 0 || !JSON.parse(check.stdout).eligible) throw new Error("Not eligible: no receipt issued.");
  const commitment = receiptCommitment(holderKey);
  const issuer = await open(providers, contractAddress, "orbit-issuer", { issuerKey: secrets.issuerKey });
  log("registerReceipt (proving)…");
  const r = await issuer.callTx.registerReceipt(commitment);
  out.steps.push({
    step: "registerReceipt", txId: r.public.txId, txHash: r.public.txHash, blockHeight: r.public.blockHeight, at: new Date().toISOString(),
    detail: `Issuer checked Original settlement ${settlementTx} (slot ${slot}) with preprod-check-original.mjs: ${checkOutput}. Then published one commitment = hash(new holder key).`,
    cardanoSettlement: settlementTx, slot: Number(slot), checker: checkOutput, commitment: hex(commitment),
  });
  save();
  log(`registerReceipt tx ${r.public.txHash}`);
}

const request = randomBytes(32);
const before = (await readLedger(providers, contractAddress)).verified.member(request);
const holder = await open(providers, contractAddress, "orbit-holder-original" + RUN, { holderKey });
log(`proveOnTime for fresh request ${hex(request)} (proving)…`);
const p = await holder.callTx.proveOnTime(request);
const after = (await readLedger(providers, contractAddress)).verified.member(request);
out.steps.push({
  step: "proveOnTime", txId: p.public.txId, txHash: p.public.txHash, blockHeight: p.public.blockHeight, at: new Date().toISOString(),
  detail: `The Original member proved in zero knowledge that they hold an issued receipt, for fresh request ${hex(request)} (verified ${before} -> ${after}). Check it at /verify/midnight?request=${hex(request)}.`,
  request: hex(request), verifiedBefore: before, verifiedAfter: after,
});
save();
log(`proveOnTime tx ${p.public.txHash}; verified ${before} -> ${after}`);
process.exit(0);
