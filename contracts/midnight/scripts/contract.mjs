/**
 * Providers + compiled contract for the Orbit receipt contract on Midnight Preview
 * (headless: the wallet is the seed in .env; proofs come from the local proof server).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CompiledContract } from "@midnight-ntwrk/compact-js";
import { ContractState } from "@midnight-ntwrk/compact-runtime";
import { deployContract, findDeployedContract } from "@midnightntwrk/midnight-js-contracts";
import { httpClientProofProvider } from "@midnightntwrk/midnight-js-http-client-proof-provider";
import { indexerPublicDataProvider } from "@midnightntwrk/midnight-js-indexer-public-data-provider";
import { NodeZkConfigProvider } from "@midnightntwrk/midnight-js-node-zk-config-provider";
import { levelPrivateStateProvider } from "@midnightntwrk/midnight-js-level-private-state-provider";
import { createLedger9MidnightProvider, createLedger9WalletProvider } from "@midnightntwrk/midnight-js-types";
import { Contract, ledger } from "../generated/contract/index.js";
import { witnesses, receiptCommitment } from "../witnesses.mjs";
import { HERE, NETWORK, PROOF_SERVER, log } from "./lib.mjs";

export { receiptCommitment };
export const GENERATED = join(HERE, "generated");
export const EVIDENCE = join(HERE, "evidence.json");

export const compiledContract = CompiledContract.make("OrbitReceipt", Contract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(GENERATED),
);

export function buildProviders(w, password) {
  const walletProvider = createLedger9WalletProvider({
    getCoinPublicKey: () => w.state.shielded.coinPublicKey.toHexString(),
    getEncryptionPublicKey: () => w.state.shielded.encryptionPublicKey.toHexString(),
    balanceTx: async (tx, ttl) => {
      const recipe = await w.facade.balanceUnboundTransaction(w.facade.adoptTransaction(tx.serialize(), "Unbound"), {
        ttl: ttl ?? new Date(Date.now() + 30 * 60 * 1000),
      });
      return w.facade.finalizeRecipe(await w.facade.signRecipe(recipe, w.signSegment));
    },
  });
  const midnightProvider = createLedger9MidnightProvider(tx => w.facade.submitTransaction(w.facade.adoptTransaction(tx.serialize(), "Finalized")));
  const zkConfigProvider = new NodeZkConfigProvider(GENERATED);
  return {
    privateStateProvider: levelPrivateStateProvider({
      accountId: w.address,
      privateStoragePasswordProvider: async () => password,
      midnightDbName: join(HERE, ".midnight-private-state"),
    }),
    publicDataProvider: indexerPublicDataProvider(NETWORK.indexer),
    zkConfigProvider,
    proofProvider: httpClientProofProvider({ url: PROOF_SERVER, zkConfigProvider }),
    walletProvider,
    midnightProvider,
    config: { networkId: NETWORK.networkId, ttlSeconds: 3600 },
  };
}

export const deploy = (providers, issuerKey) =>
  deployContract(providers, {
    compiledContract,
    args: [receiptCommitment(issuerKey)], // the ledger stores only the HASH of the issuer key
    privateStateId: "orbit-issuer",
    initialPrivateState: { issuerKey },
  });

export const open = (providers, contractAddress, privateStateId, initialPrivateState) =>
  findDeployedContract(providers, { compiledContract, contractAddress, privateStateId, initialPrivateState });

export async function readLedger(providers, contractAddress) {
  const read = await providers.publicDataProvider.queryContractState(contractAddress);
  if (!read) throw new Error("Contract not found on the Preview indexer");
  return ledger(read.contractState.deserialize({ v9: ContractState }).data);
}

export function loadEvidence() {
  return existsSync(EVIDENCE) ? JSON.parse(readFileSync(EVIDENCE, "utf8")) : { network: "Midnight Preview", steps: [] };
}
export function saveEvidence(e) {
  writeFileSync(EVIDENCE, JSON.stringify(e, null, 2) + "\n");
  log("saved contracts/midnight/evidence.json");
}
