/**
 * Shared setup for the headless Midnight scripts (no browser wallet, no Lace).
 *
 * Network: Midnight Preview (the testnet the compiled contract targets: Compact
 * 0.36.1, compact-runtime 0.21.0, Ledger 9). Proofs are made by the local proof
 * server in Docker (http://127.0.0.1:6300). Pattern from the midnight-js skill
 * (Wallet SDK 2.x headless wallet).
 *
 * Secrets live only in contracts/midnight/.env (git-ignored):
 *   MIDNIGHT_WALLET_SEED  wallet master seed (hex) - pays fees in DUST
 *   ORBIT_ISSUER_KEY      32-byte issuer secret; its hash is the contract's issuerKeyHash
 *   ORBIT_HOLDER_KEY      32-byte holder secret for the member's receipt
 *   PRIVATE_STORAGE_PASSWORD  encrypts the local private-state database
 */
import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { WebSocket } from "ws";
import * as Rx from "rxjs";
import { networks } from "@midnightntwrk/midnight-js-utils";
import { WalletFacade, WalletEntrySchema } from "@midnightntwrk/wallet-sdk-facade";
import { ShieldedWallet } from "@midnightntwrk/wallet-sdk-shielded";
import { UnshieldedWallet, createKeystore, PublicKey } from "@midnightntwrk/wallet-sdk-unshielded-wallet";
import { DustWallet } from "@midnightntwrk/wallet-sdk-dust-wallet";
import { WalletSeeds, generateRandomSeed } from "@midnightntwrk/wallet-sdk-hd";
import { InMemoryTransactionHistoryStorage } from "@midnightntwrk/wallet-sdk-abstractions";

// GraphQL subscriptions in Node need a global WebSocket.
globalThis.WebSocket = WebSocket;

// Network fix (same as lib/koios.mjs). Node gives each IP address only 250 ms to
// connect; on networks with a broken IPv6 route and slow IPv4 the Preview
// indexer WebSocket then fails with ETIMEDOUT and the wallet never syncs.
import net from "node:net";
if (net.getDefaultAutoSelectFamilyAttemptTimeout() < 5_000) net.setDefaultAutoSelectFamilyAttemptTimeout(5_000);

export const HERE = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ENV_PATH = join(HERE, ".env");
export const NETWORK = networks.preview();
export const PROOF_SERVER = process.env.PROOF_SERVER_URL || "http://127.0.0.1:6300";
export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const hex = b => Buffer.from(b).toString("hex");
export const fromHex = h => new Uint8Array(Buffer.from(h, "hex"));

/** Load secrets from .env, creating any that are missing (never printed). */
export function loadSecrets() {
  if (existsSync(ENV_PATH)) process.loadEnvFile(ENV_PATH);
  const add = [];
  if (!process.env.MIDNIGHT_WALLET_SEED) add.push(["MIDNIGHT_WALLET_SEED", hex(generateRandomSeed())]);
  if (!process.env.ORBIT_ISSUER_KEY) add.push(["ORBIT_ISSUER_KEY", hex(randomBytes(32))]);
  if (!process.env.ORBIT_HOLDER_KEY) add.push(["ORBIT_HOLDER_KEY", hex(randomBytes(32))]);
  if (!process.env.PRIVATE_STORAGE_PASSWORD) add.push(["PRIVATE_STORAGE_PASSWORD", "Orbit-" + randomBytes(12).toString("base64url") + "-9x"]);
  if (add.length) {
    if (!existsSync(ENV_PATH)) writeFileSync(ENV_PATH, "# Orbit Midnight Preview secrets. SECRET: never commit, never share. Testnet only.\n", { mode: 0o600 });
    appendFileSync(ENV_PATH, add.map(([k, v]) => `${k}=${v}\n`).join(""));
    for (const [k, v] of add) process.env[k] = v;
  }
  return {
    seed: fromHex(process.env.MIDNIGHT_WALLET_SEED),
    issuerKey: fromHex(process.env.ORBIT_ISSUER_KEY),
    holderKey: fromHex(process.env.ORBIT_HOLDER_KEY),
    password: process.env.PRIVATE_STORAGE_PASSWORD,
  };
}

export function keysFromSeed(seed) {
  const seeds = WalletSeeds.fromMasterSeed(seed);
  const keystore = createKeystore({ kind: "schnorr", secret: seeds.unshielded }, NETWORK.networkId);
  return { seeds, keystore, address: keystore.getBech32Address().asString() };
}

/** Start the headless wallet (shielded + unshielded + DUST) and wait until it has synced. */
export async function startWallet(seed) {
  const { seeds, keystore, address } = keysFromSeed(seed);
  const facade = await WalletFacade.init({
    configuration: {
      networkId: NETWORK.networkId,
      indexerClientConnection: { indexerHttpUrl: NETWORK.indexer.queryURL, indexerWsUrl: NETWORK.indexer.subscriptionURL },
      relayURL: new URL(NETWORK.nodeWsURL),
      provingServerUrl: new URL(PROOF_SERVER),
      costParameters: { feeBlocksMargin: 5 },
      txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema),
    },
    shielded: config => ShieldedWallet(config).startWithSeed(seeds.shielded),
    unshielded: config =>
      UnshieldedWallet(config).startWithPublicKey(PublicKey.fromKeyStore(createKeystore({ kind: "schnorr", secret: seeds.unshielded }, config.networkId))),
    dust: config => DustWallet(config).startWithSeed(seeds.dust),
  });
  await facade.start(seeds);
  // A new wallet scans the whole chain once; show progress while it does.
  const fmt = p => (p ? `${p.appliedIndex}/${p.highestIndex}` : "?");
  const progress = facade
    .state()
    .pipe(Rx.throttleTime(15_000))
    .subscribe(s => {
      if (!s.isSynced) log(`  syncing: shielded ${fmt(s.shielded?.progress)}  unshielded ${fmt(s.unshielded?.progress)}  dust ${fmt(s.dust?.progress)}`);
    });
  const state = await facade.waitForSyncedState();
  progress.unsubscribe();
  const signSegment = payload => Promise.resolve(keystore.signData(payload));
  return { facade, seeds, keystore, address, state, signSegment };
}

export const nightBalance = state => {
  const b = state.unshielded.balances ?? {};
  return Object.values(b).reduce((s, v) => s + BigInt(v), 0n);
};

/** Make sure the wallet has DUST for fees: register its NIGHT for DUST generation and wait for DUST. */
export async function ensureDust(w) {
  let state = await w.facade.waitForSyncedState();
  if (state.dust.balance(new Date()) > 0n) return state;
  const unregistered = state.unshielded.availableCoins.filter(c => c.meta?.registeredForDustGeneration !== true);
  if (unregistered.length) {
    log(`registering ${unregistered.length} NIGHT UTxO(s) for DUST generation`);
    const recipe = await w.facade.registerNightUtxosForDustGeneration(unregistered, w.keystore.getPublicKey(), w.signSegment);
    const txId = await w.facade.submitTransaction(await w.facade.finalizeRecipe(recipe));
    log(`  DUST registration tx ${txId}`);
  }
  log("waiting for DUST to accrue");
  return Rx.firstValueFrom(
    w.facade.state().pipe(Rx.throttleTime(5_000), Rx.filter(s => s.isSynced && s.dust.balance(new Date()) > 0n)),
  );
}

/** Proof server reachable? */
export async function proofServerUp() {
  try {
    const r = await fetch(PROOF_SERVER + "/version", { signal: AbortSignal.timeout(5000) });
    return r.ok ? (await r.text()).trim() : null;
  } catch {
    return null;
  }
}
