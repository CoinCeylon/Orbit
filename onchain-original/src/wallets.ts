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

/**
 * 10-member run: member01-10 from ../onchain/.env are members A-J, and a
 * separate organiser wallet lives in the git-ignored onchain-original/.env
 * (created once on this machine if missing; the phrase is never printed).
 */
export async function loadParties10(): Promise<{ members: Party[]; organiser: Party }> {
  config({ path: ENV_PATH, quiet: true });
  const own = join(dirname(fileURLToPath(import.meta.url)), "../.env");
  config({ path: own, quiet: true });
  if (!process.env.ORGANISER_MNEMONIC) {
    const { appendFileSync } = await import("node:fs");
    const words = MeshWallet.brew() as string[];
    appendFileSync(own, `ORGANISER_MNEMONIC="${words.join(" ")}"\n`, { mode: 0o600 });
    process.env.ORGANISER_MNEMONIC = words.join(" ");
  }
  const members: Party[] = [];
  for (let i = 0; i < 10; i++) members.push(await load(`MEMBER${String(i + 1).padStart(2, "0")}_MNEMONIC`, `member ${"ABCDEFGHIJ"[i]}`));
  return { members, organiser: await load("ORGANISER_MNEMONIC", "organiser") };
}
