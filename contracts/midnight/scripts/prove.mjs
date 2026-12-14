/**
 * The member (holder) proves "I hold an issued on-time receipt" for a FRESH
 * verifier request, without revealing which receipt. The proof uses the holder
 * key and Merkle path privately; only the request ID is disclosed and added to
 * the contract's `verified` set, which the app's /verify/midnight page reads.
 *
 * Usage: node scripts/prove.mjs [request hex]   (default: 32 fresh random bytes)
 */
import { randomBytes } from "node:crypto";
import { loadSecrets, startWallet, ensureDust, log, fromHex } from "./lib.mjs";
import { buildProviders, open, loadEvidence, saveEvidence, readLedger } from "./contract.mjs";

const requestHex = process.argv[2] ?? randomBytes(32).toString("hex");
if (!/^[0-9a-f]{64}$/.test(requestHex)) throw new Error("The request must be 64 hex characters");
const secrets = loadSecrets();
const evidence = loadEvidence();
if (!evidence.contractAddress) throw new Error("Deploy first: npm run deploy");
log("syncing wallet…");
const w = await startWallet(secrets.seed);
await ensureDust(w);
w.state = await w.facade.waitForSyncedState();
const providers = buildProviders(w, secrets.password);
const before = await readLedger(providers, evidence.contractAddress);
log(`request ${requestHex}: verified before = ${before.verified.member(fromHex(requestHex))}`);
const holder = await open(providers, evidence.contractAddress, "orbit-holder", { holderKey: secrets.holderKey });
log("proveOnTime (proving locally)…");
const r = await holder.callTx.proveOnTime(fromHex(requestHex));
log(`proveOnTime tx ${r.public.txId} (block ${r.public.blockHeight})`);
const after = await readLedger(providers, evidence.contractAddress);
const verified = after.verified.member(fromHex(requestHex));
log(`verified after = ${verified}`);
evidence.steps.push({
  step: "proveOnTime",
  detail: "Holder proved membership of an issued receipt for a fresh verifier request; only the request ID is disclosed.",
  request: requestHex,
  verifiedBefore: before.verified.member(fromHex(requestHex)),
  verifiedAfter: verified,
  txId: r.public.txId,
  txHash: r.public.txHash,
  blockHeight: r.public.blockHeight,
  at: new Date().toISOString(),
});
saveEvidence(evidence);
process.exit(0);
