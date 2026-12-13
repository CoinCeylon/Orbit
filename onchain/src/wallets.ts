/**
 * The 10 circle members' Preprod test wallets, loaded from onchain/.env
 * (git-ignored). Recovery phrases never leave this machine; they only sign
 * transactions locally. MEMBER10 is also the funder (organiser) who locks the
 * bond and reserve and gets them back at the close.
 */
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { config } from "dotenv";
import { MeshWallet, deserializeAddress } from "@meshsdk/core";
import { NETWORK_ID, provider } from "./provider.js";

export const ENV_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", ".env");
export const MEMBER_COUNT = 10;
export const envName = (slot: number) => `MEMBER${String(slot).padStart(2, "0")}_MNEMONIC`;

export type Member = {
  slot: number; // 1..10 = payout turn
  name: string;
  wallet: MeshWallet;
  address: string;
  pkh: string; // payment key hash: how the validator identifies the member
};

export async function walletFromWords(words: string[]) {
  const wallet = new MeshWallet({ networkId: NETWORK_ID, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
  await wallet.init();
  return wallet;
}

export async function loadMembers(): Promise<Member[]> {
  config({ path: ENV_PATH, quiet: true });
  const members: Member[] = [];
  for (let slot = 1; slot <= MEMBER_COUNT; slot++) {
    const phrase = process.env[envName(slot)];
    if (!phrase) throw new Error(`Missing ${envName(slot)} in ${ENV_PATH}. Run: npm run wallets`);
    const wallet = await walletFromWords(phrase.trim().split(/\s+/));
    const address = await wallet.getChangeAddress();
    members.push({ slot, name: `member${String(slot).padStart(2, "0")}`, wallet, address, pkh: deserializeAddress(address).pubKeyHash });
  }
  return members;
}
