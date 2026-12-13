import { existsSync } from "node:fs";
import { Address, PlutusData } from "@emurgo/cardano-serialization-lib-nodejs";
import { fetchTransaction, tipHeight } from "../lib/koios.mjs";

const marker = "4f52424954";
const isHex = (value, n) => typeof value === "string" && value.length === n && /^[0-9a-f]+$/.test(value);

function number(data) {
  const value = data?.as_integer()?.to_str();
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error("Unexpected integer in the escrow state.");
  return result;
}

export function decodeState(datum) {
  if (typeof datum !== "string" || !/^(?:[0-9a-f]{2})+$/.test(datum)) throw new Error("The state output has no inline datum.");
  const verified = PlutusData.from_hex(datum).as_constr_plutus_data();
  if (!verified || verified.alternative().to_str() !== "0") throw new Error("Unexpected escrow datum constructor.");
  const fields = verified.data();
  if (fields.len() !== 10) throw new Error("Unexpected escrow datum layout.");
  const keys = fields.get(0).as_list();
  const payments = fields.get(9).as_list();
  const round = number(fields.get(5));
  if (keys?.len() !== 10 || payments?.len() !== 10 || round < 1 || round > 10) throw new Error("Invalid escrow datum.");
  return {
    round,
    keys: Array.from({ length: 10 }, (_, slot) => Buffer.from(keys.get(slot).as_bytes()).toString("hex")),
    payments: Array.from({ length: 10 }, (_, slot) => number(payments.get(slot))),
  };
}

function escrowOutput(output, unit, policy) {
  if (output.collateral || output.reference || !output.amount?.some(amount => amount.unit === unit && amount.quantity === "1")) return false;
  try {
    const address = Address.from_bech32(output.address);
    return address.network_id() === 0 && address.payment_cred()?.to_scripthash()?.to_hex() === policy;
  } catch {
    return false;
  }
}

export function eligibleSettlement(tx, { policy, memberAddress, slot }) {
  if (!isHex(policy, 56) || !Number.isInteger(slot) || slot < 1 || slot > 10) throw new Error("Provide a deployed policy and a payout slot from 1 through 10.");
  const member = Address.from_bech32(memberAddress);
  const credential = member.payment_cred()?.to_keyhash()?.to_hex();
  if (member.network_id() !== 0 || !credential) throw new Error("Use an authenticated Cardano testnet payment address.");
  const unit = policy + marker;
  const previous = tx.inputs.filter(input => escrowOutput(input, unit, policy));
  const next = tx.outputs.filter(output => escrowOutput(output, unit, policy));
  if (previous.length !== 1) throw new Error("The transaction did not spend the registered Orbit state.");
  const state = decodeState(previous[0].inline_datum);
  const sameRound = state.round < 10 && (next.length !== 1 || decodeState(next[0].inline_datum).round !== state.round + 1);
  if (sameRound || (state.round === 10 && next.length !== 0)) throw new Error("The transaction did not settle a round.");
  return { round: state.round, eligible: state.keys[slot - 1] === credential && state.payments[slot - 1] === 1 };
}

async function main() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const [hash, address, slot] = process.argv.slice(2);
  const policy = process.env.ORBIT_CARDANO_POLICY;
  if (!isHex(policy, 56) || !isHex(hash, 64) || !address || !slot) {
    throw new Error("Set the deployed Orbit policy (ORBIT_CARDANO_POLICY) in .env.local. Pass the settlement transaction, registered member address and payout slot.");
  }
  // Chain data comes from Koios Preprod (no API key), via lib/koios.mjs.
  const [tx, tip] = await Promise.all([fetchTransaction(hash), tipHeight()]);
  if (!Number.isSafeInteger(tx.blockHeight) || tip - tx.blockHeight + 1 < 6) {
    throw new Error("Wait for six Cardano Preprod confirmations before checking this contribution.");
  }
  const result = eligibleSettlement(tx, { policy, memberAddress: address, slot: Number(slot) });
  console.log(JSON.stringify(result));
  if (!result.eligible) process.exitCode = 2;
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/preprod-check.mjs")) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
