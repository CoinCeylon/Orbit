import net from "node:net";
import { indexerPublicDataProvider } from "@midnight-ntwrk/midnight-js-indexer-public-data-provider";
import { ContractState } from "@midnightntwrk/onchain-runtime-v4";
import { verifierKeyHashOf } from "@midnight-ntwrk/compact-runtime";
import { expectedVk, ledger } from "./generated/contract/index.js";

// Node gives each IP address only 250 ms to connect. On networks with a broken IPv6
// route and slow IPv4, requests to the Preview indexer then fail; allow 5 s, as
// lib/koios.mjs and contracts/midnight/scripts/lib.mjs do.
if (net.getDefaultAutoSelectFamilyAttemptTimeout() < 5_000) net.setDefaultAutoSelectFamilyAttemptTimeout(5_000);

const queryURL = "https://indexer.preview.midnight.network/api/v3/graphql";
const subscriptionURL = "wss://indexer.preview.midnight.network/api/v3/graphql/ws";

export function checkContractState(state, requestId) {
  for (const [operation, expected] of Object.entries(expectedVk)) {
    const key = state.operation(operation)?.verifierKey;
    if (!key || verifierKeyHashOf(key) !== expected) {
      throw new Error("The configured contract has different verification keys.");
    }
  }
  return ledger(state.data).verified.member(requestId);
}

export async function verifyPreviewRequest(address, requestHex) {
  if (!/^[0-9a-f]{64}$/.test(address) || !/^[0-9a-f]{64}$/.test(requestHex)) {
    throw new Error("Expected a contract address and a 32-byte request.");
  }
  const reader = indexerPublicDataProvider({ queryURL, subscriptionURL });
  try {
    const response = await reader.queryContractState(address);
    if (response?.contractState?.era !== "v9") throw new Error("The Ledger 9 contract is unavailable.");
    const state = response.contractState.deserialize({ v9: ContractState });
    return checkContractState(state, Buffer.from(requestHex, "hex"));
  } finally {
    await reader.dispose();
  }
}
