import assert from "node:assert/strict";
import { test } from "node:test";
import { BigInt as PlutusInt, BigNum, ConstrPlutusData, Credential, Ed25519KeyHash, EnterpriseAddress, PlutusData, PlutusList, ScriptHash } from "@emurgo/cardano-serialization-lib-nodejs";
import { eligibleSettlement } from "../scripts/preprod-check.mjs";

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
