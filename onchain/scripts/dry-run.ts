/**
 * Safety check before spending real tADA: builds the real opening transaction,
 * has Koios (Ogmios) evaluate the validator against it, signs it with all 10
 * members, and prints a summary WITHOUT submitting. Uses a small reserve so it
 * works before the funder is fully funded.
 */
import { Serialization } from "@meshsdk/core-cst";
import { loadMembers } from "../src/wallets.js";
import { openCircle } from "../src/orbit.js";

const members = await loadMembers();
const r = await openCircle({
  members, funder: members[9]!, bond: 2_000_000, reserve: Number(process.env.DRY_RESERVE ?? 45_000_000),
  paymentWindowMs: 420_000, graceMs: 0, agreement: "dry run", dryRun: true,
});
const tx = Serialization.Transaction.fromCbor(Serialization.TxCBOR(r.signedTx!));
const body = tx.body();
console.log("policy", r.script.policy);
console.log("script address", r.script.address);
console.log("validity slots", r.lowerSlot, "->", r.upperSlot, "opened_ms", r.state.openedMs);
console.log("fee", Number(body.fee()) / 1e6, "tADA; size", r.signedTx!.length / 2, "bytes");
console.log("required signers", body.requiredSigners()?.values().length);
console.log("vkey witnesses", tx.witnessSet().vkeys()?.values().length);
console.log("redeemers", JSON.stringify(tx.witnessSet().redeemers()?.values().map(x => ({ tag: x.tag(), mem: Number(x.exUnits().mem()), steps: Number(x.exUnits().steps()) }))));
