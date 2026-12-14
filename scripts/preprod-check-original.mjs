/**
 * Read-only eligibility checker for Orbit Original (contracts/cardano on the
 * `original` branch). Given a real settlement transaction on Cardano Preprod,
 * it decodes the circle datum that the settlement spent and answers: did this
 * member pay THIS round on time, while not defaulted?
 *
 * Eligible = the member's key is in the given slot AND paid flag == 1 (on time)
 *            AND they are not defaulted before or after this settlement.
 * Missed (flag 0), late (flag 2) or defaulted members are not eligible.
 *
 * Chain data comes from Koios Preprod through lib/koios.mjs (no API key).
 * Usage: ORBIT_ORIGINAL_POLICY=<policy> node scripts/preprod-check-original.mjs <settlement tx> <member address> <slot 1..N>
 * Prints {"round":r,"eligible":bool,"reason":"..."}; exit 0 eligible, 2 not eligible, 1 error.
 */
import { existsSync } from "node:fs";
import { Address, PlutusData } from "@emurgo/cardano-serialization-lib-nodejs";
import { fetchTransaction, tipHeight } from "../lib/koios.mjs";

const TOKEN = Buffer.from("ORBIT_CIRCLE").toString("hex");
const isHex = (value, n) => typeof value === "string" && value.length === n && /^[0-9a-f]+$/.test(value);

function int(data) {
  const n = Number(data?.as_integer()?.to_str());
  if (!Number.isSafeInteger(n)) throw new Error("Unexpected integer in the circle datum.");
  return n;
}
function bool(data) {
  const c = data?.as_constr_plutus_data();
  if (!c || c.data().len() !== 0) throw new Error("Unexpected boolean in the circle datum.");
  return c.alternative().to_str() === "1";
}

/** Decodes the Original CircleDatum (field order as in lib/orbit/types.ak). */
export function decodeOriginal(datum) {
  if (typeof datum !== "string" || !/^(?:[0-9a-f]{2})+$/.test(datum)) throw new Error("The circle output has no inline datum.");
  const c = PlutusData.from_hex(datum).as_constr_plutus_data();
  if (!c || c.alternative().to_str() !== "0" || c.data().len() !== 10) throw new Error("Unexpected circle datum layout.");
  const f = c.data();
  const list = f.get(1).as_list();
  if (!list) throw new Error("Unexpected member list.");
  const members = Array.from({ length: list.len() }, (_, i) => {
    const m = list.get(i).as_constr_plutus_data();
    if (!m || m.data().len() !== 8) throw new Error("Unexpected member layout.");
    const g = m.data();
    return {
      pkh: Buffer.from(g.get(0).as_bytes()).toString("hex"), joined: bool(g.get(1)), paid: int(g.get(2)),
      deposit: int(g.get(3)), debt: int(g.get(4)), missed: int(g.get(5)), late: int(g.get(6)), defaulted: bool(g.get(7)),
    };
  });
  return { members, round: int(f.get(8)) };
}

function circleOutput(output, unit, policy) {
  if (output.collateral || output.reference || !output.amount?.some(a => a.unit === unit && a.quantity === "1")) return false;
  try {
    const address = Address.from_bech32(output.address);
    return address.network_id() === 0 && address.payment_cred()?.to_scripthash()?.to_hex() === policy;
  } catch {
    return false;
  }
}

export function eligibleOriginalSettlement(tx, { policy, memberAddress, slot }) {
  if (!isHex(policy, 56) || !Number.isInteger(slot) || slot < 1) throw new Error("Provide the Original policy and a payout slot (1 = first).");
  const member = Address.from_bech32(memberAddress);
  const credential = member.payment_cred()?.to_keyhash()?.to_hex();
  if (member.network_id() !== 0 || !credential) throw new Error("Use a Cardano testnet payment address.");
  const unit = policy + TOKEN;
  const spent = tx.inputs.filter(i => circleOutput(i, unit, policy));
  const created = tx.outputs.filter(o => circleOutput(o, unit, policy));
  if (spent.length !== 1 || created.length !== 1) throw new Error("The transaction did not settle a round of this circle.");
  const before = decodeOriginal(spent[0].inline_datum);
  const after = decodeOriginal(created[0].inline_datum);
  if (after.round !== before.round + 1) throw new Error("The transaction did not settle a round of this circle.");
  const m = before.members[slot - 1];
  const m2 = after.members[slot - 1];
  if (!m || m.pkh !== credential) return { round: before.round, eligible: false, reason: "this address is not the member in that slot" };
  if (m.paid === 0) return { round: before.round, eligible: false, reason: "missed: did not pay this round" };
  if (m.paid === 2) return { round: before.round, eligible: false, reason: "late: paid after the deadline" };
  if (m.defaulted || m2.defaulted) return { round: before.round, eligible: false, reason: "defaulted member" };
  return { round: before.round, eligible: true, reason: "paid on time, not defaulted" };
}

async function main() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const [hash, address, slot] = process.argv.slice(2);
  const policy = process.env.ORBIT_ORIGINAL_POLICY;
  if (!isHex(policy, 56) || !isHex(hash, 64) || !address || !slot) {
    throw new Error("Set ORBIT_ORIGINAL_POLICY. Pass the settlement transaction, the member address and their payout slot (1 = first).");
  }
  const [tx, tip] = await Promise.all([fetchTransaction(hash), tipHeight()]);
  if (!Number.isSafeInteger(tx.blockHeight) || tip - tx.blockHeight + 1 < 6) throw new Error("Wait for six Cardano Preprod confirmations before checking.");
  const result = eligibleOriginalSettlement(tx, { policy, memberAddress: address, slot: Number(slot) });
  console.log(JSON.stringify(result));
  if (!result.eligible) process.exitCode = 2;
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/preprod-check-original.mjs")) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
