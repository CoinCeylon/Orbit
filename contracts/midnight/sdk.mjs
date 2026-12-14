import { CompiledContract } from "@midnight-ntwrk/compact-js";
import { deployContract, findDeployedContract } from "@midnight-ntwrk/midnight-js-contracts";
import { Contract } from "./generated/contract/index.js";
import { receiptCommitment, witnesses } from "./witnesses.mjs";

export const orbitReceiptContract = CompiledContract.make("OrbitReceipt", Contract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets("contracts/midnight/generated"),
);

async function assertPreview(connection) {
  const state = await connection.getConnectionStatus();
  if (state.status !== "connected" || state.networkId !== "preview") {
    throw new Error("Connect a Midnight wallet to Preview before invoking Orbit.");
  }
}

// Use provider objects built for the authenticated Midnight wallet Preview connection.
// A caller controls its own fee approval and its encrypted private state.
export async function deployOrbitReceipt(connection, providers, issuerKey) {
  await assertPreview(connection);
  return deployContract(providers, {
    compiledContract: orbitReceiptContract,
    args: [receiptCommitment(issuerKey)],
    privateStateId: "orbit-issuer",
    initialPrivateState: { issuerKey },
  });
}

export async function openOrbitReceipt(connection, providers, contractAddress, privateStateId, privateState) {
  await assertPreview(connection);
  return findDeployedContract(providers, {
    compiledContract: orbitReceiptContract,
    contractAddress, privateStateId, initialPrivateState: privateState,
  });
}
