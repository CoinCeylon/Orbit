import assert from "node:assert/strict";
import { test } from "node:test";
import { BigInt as PlutusInt, BigNum, ConstrPlutusData, Credential, Ed25519KeyHash, EnterpriseAddress, PlutusData, PlutusList, ScriptHash, hash_plutus_data } from "@emurgo/cardano-serialization-lib-nodejs";
import { eligibleSettlement } from "../scripts/preprod-check.mjs";
import { fetchTransaction, toUtxo } from "../lib/koios.mjs";

const policy = "ab".repeat(28);
const unit = policy + "4f52424954";
const scriptAddress = EnterpriseAddress.new(0,Credential.from_scripthash(ScriptHash.from_hex(policy))).to_address().to_bech32();
const memberAddress = EnterpriseAddress.new(0,Credential.from_keyhash(Ed25519KeyHash.from_hex("01".repeat(28)))).to_address().to_bech32();

const integer = n => PlutusData.new_integer(PlutusInt.from_str(String(n)));
const bytes = b => PlutusData.new_bytes(Buffer.from(b,"hex"));
const list = entries => {
  const out = PlutusList.new();
  for (const entry of entries) out.add(entry);
  return out;
};
const datum = (round, status) => {
  const members = Array.from({length:10},(_, i) => bytes(String(i + 1).padStart(2,"0").repeat(28)));
  const payments = [status, ...Array(9).fill(1)].map(integer);
  return PlutusData.new_constr_plutus_data(ConstrPlutusData.new(BigNum.from_str("0"), list([
    PlutusData.new_list(list(members)), bytes("01".repeat(28)), bytes("00".repeat(32)),
    integer(2_000_000), integer(50_000_000), integer(round), integer(1000),
    integer(60_000), integer(0), PlutusData.new_list(list(payments)),
  ]))).to_hex();
};
const output = (round, timing) => ({
  address: scriptAddress, amount: [{unit,quantity:"1"}], inline_datum: datum(round,timing),
});

test("Preprod checker requires an authentic settled marker transition and member-funded on-time flag", () => {
  const filters = {policy,memberAddress,slot:1};
  const tx = {inputs:[output(9,1)],outputs:[output(10,0)]};
  assert.deepEqual(eligibleSettlement(tx,filters),{round:9,eligible:true});
  assert.equal(eligibleSettlement({...tx,inputs:[output(9,2)]},filters).eligible,false);
  assert.equal(eligibleSettlement({...tx,inputs:[output(9,0)]},filters).eligible,false);
  assert.equal(eligibleSettlement(tx,{...filters,slot:2}).eligible,false);
  assert.throws(() => eligibleSettlement({...tx,outputs:[output(9,1)]},filters),/did not settle/);
  assert.throws(() => eligibleSettlement({...tx,inputs:[{...output(9,1),collateral:true}]},filters),/registered Orbit state/);
});

// Koios returns UTxOs in its own shape; lib/koios.mjs converts them.
const koiosUtxo = (round, timing, bytes = true) => {
  const hex = datum(round,timing);
  return {
    value: "5000000", payment_addr: { bech32: scriptAddress },
    asset_list: [{ policy_id: policy, asset_name: "4f52424954", quantity: "1" }],
    datum_hash: hash_plutus_data(PlutusData.from_hex(hex)).to_hex(),
    inline_datum: { bytes: bytes ? hex : null, value: {} },
  };
};
const stubFetch = replies => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(url.replace(/^.*\/api\/v1/, ""));
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return { ok: reply.status === undefined, status: reply.status ?? 200, json: async () => reply.body };
  };
  return calls;
};

test("Koios UTxOs convert to the checker's shape and give the same verdict", () => {
  const filters = {policy,memberAddress,slot:1};
  const tx = {inputs:[toUtxo(koiosUtxo(9,1))],outputs:[toUtxo(koiosUtxo(10,0))]};
  assert.deepEqual(tx.inputs[0].amount, [{unit:"lovelace",quantity:"5000000"},{unit,quantity:"1"}]);
  assert.deepEqual(eligibleSettlement(tx,filters),{round:9,eligible:true});
});

test("Koios lookups never fail silently", async t => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const hash = "cd".repeat(32);

  // Koios answers an unknown transaction with 200 and an empty list.
  stubFetch([{ body: [] }]);
  await assert.rejects(fetchTransaction(hash), /not on Cardano Preprod/);
  stubFetch([{ status: 429 }]);
  await assert.rejects(fetchTransaction(hash), /HTTP 429/);
  stubFetch([Object.assign(new Error("fetch failed"), { cause: { code: "ETIMEDOUT" } })]);
  await assert.rejects(fetchTransaction(hash), /Could not reach Koios Preprod \(ETIMEDOUT\)/);

  // Inline datum sent only as JSON: fetch the exact bytes by hash and check them.
  const input = koiosUtxo(9,1,false);
  const calls = stubFetch([
    { body: [{ block_height: 100, inputs: [input], outputs: [koiosUtxo(10,0)] }] },
    { body: [{ datum_hash: input.datum_hash, bytes: datum(9,1) }] },
  ]);
  const tx = await fetchTransaction(hash);
  assert.deepEqual(calls, ["/tx_info", "/datum_info"]);
  assert.equal(tx.inputs[0].inline_datum, datum(9,1));
  assert.deepEqual(eligibleSettlement(tx,{policy,memberAddress,slot:1}),{round:9,eligible:true});

  // Bytes that do not match the on-chain hash are refused.
  stubFetch([
    { body: [{ block_height: 100, inputs: [koiosUtxo(9,1,false)], outputs: [] }] },
    { body: [{ datum_hash: input.datum_hash, bytes: datum(9,2) }] },
  ]);
  assert.equal((await fetchTransaction(hash)).inputs[0].inline_datum, null);
});
