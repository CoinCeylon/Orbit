import assert from "node:assert/strict";
import { test } from "node:test";
// Load compact-runtime from the same folder as the compiled contract. contracts/midnight
// has its own node_modules (for the deploy scripts); a second copy of the runtime would
// make the contract reject state objects built by the other copy.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const runtimePath = createRequire(new URL("../contracts/midnight/generated/contract/index.js", import.meta.url)).resolve("@midnight-ntwrk/compact-runtime");
const { createConstructorContext, createCircuitContext, dummyContractAddress } = await import(pathToFileURL(runtimePath).href);
import { Contract, ledger } from "../contracts/midnight/generated/contract/index.js";
import { receiptCommitment, witnesses } from "../contracts/midnight/witnesses.mjs";

const issuer = new Uint8Array(32).fill(1);
const holder = new Uint8Array(32).fill(2);
const wrongKey = new Uint8Array(32).fill(3);
const request = new Uint8Array(32).fill(4);
const pubkey = "00".repeat(32);
const contract = new Contract(witnesses);

const context = (circuitId, contractState, privateState) => createCircuitContext({
  circuitId, contractState, privateState, contractAddress: dummyContractAddress(), coinPublicKeyOrZswapState: pubkey,
});

test("compiled Compact circuits require issuer, holder and a fresh verifier request", async () => {
  const { currentContractState } = await contract.initialState(createConstructorContext({}, pubkey), receiptCommitment(issuer));
  const commitment = receiptCommitment(holder);
  await assert.rejects(contract.circuits.registerReceipt(
    context("registerReceipt", currentContractState, { issuerKey: wrongKey }), commitment,
  ), /Issuer required/);
  const recorded = await contract.circuits.registerReceipt(
    context("registerReceipt", currentContractState, { issuerKey: issuer }), commitment,
  );
  const recordedState = recorded.context.callContext.currentQueryContext.state;
  assert(ledger(recordedState).issued.member(commitment));
  await assert.rejects(contract.circuits.registerReceipt(
    context("registerReceipt", recordedState, { issuerKey: issuer }), commitment,
  ), /already issued/);
  await assert.rejects(contract.circuits.proveOnTime(
    context("proveOnTime", recordedState, { holderKey: wrongKey }), request,
  ), /absent from the receipt tree/);
  const accepted = await contract.circuits.proveOnTime(
    context("proveOnTime", recordedState, { holderKey: holder }), request,
  );
  const verifiedState = accepted.context.callContext.currentQueryContext.state;
  assert(ledger(verifiedState).verified.member(request));
  await assert.rejects(contract.circuits.proveOnTime(
    context("proveOnTime", verifiedState, { holderKey: holder }), request,
  ), /already verified/);
});
