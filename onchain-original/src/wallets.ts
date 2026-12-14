/**
 * Wallets for the Orbit Original Preprod run.
 *
 * No new keys: we reuse the funded test wallets already in the git-ignored
 * ../onchain/.env. member01-04 are the circle's four members (payout order
 * A, B, C, D) and member10, which holds most of the faucet tADA, is the
 * organiser. Recovery phrases never leave this machine and are never printed.
 */
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { config } from "dotenv";
import { MeshWallet, deserializeAddress } from "@meshsdk/core";
import { NETWORK_ID, provider } from "./provider.js";

const ENV_PATH = join(dirname(fileURLToPath(import.meta.url)), "../../onchain/.env");

export type Party = { name: string; wallet: MeshWallet; address: string; pkh: string };

async function load(envName: string, name: string): Promise<Party> {
  const phrase = process.env[envName];
  if (!phrase) throw new Error(`Missing ${envName} in ${ENV_PATH}`);
  const wallet = new MeshWallet({ networkId: NETWORK_ID, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: phrase.trim().split(/\s+/) } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  return { name, wallet, address, pkh: deserializeAddress(address).pubKeyHash };
}

export async function loadParties(): Promise<{ members: Party[]; organiser: Party }> {
  config({ path: ENV_PATH, quiet: true });
  const names = ["A", "B", "C", "D"];
  const members: Party[] = [];
  for (let i = 0; i < 4; i++) members.push(await load(`MEMBER0${i + 1}_MNEMONIC`, `member ${names[i]}`));
  return { members, organiser: await load("MEMBER10_MNEMONIC", "organiser") };
}
