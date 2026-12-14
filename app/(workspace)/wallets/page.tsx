import { requireAccount } from "@/lib/auth";
import { database } from "@/lib/db";
import { PageHeading } from "@/components/workspace-ui";
import { WalletChecks } from "@/components/wallet-checks";

export const metadata = { title: "Wallets" };
export default async function Page() {
  const user = await requireAccount();
  const db = await database();
  const [wallet] = await db.query<{ cardano_address: string }>("SELECT cardano_address FROM wallet_link WHERE user_id=$1", [user.id]);
  return <>
    <PageHeading title="Wallets" detail="Link any CIP-30 Cardano wallet on Preprod (tested with Eternl). Midnight is optional." />
    <WalletChecks linked={wallet?.cardano_address ?? null} />
    <p className="subtle top-space">Cardano’s wallet API groups its testnets together. Check that your Cardano wallet is set to Preprod. Midnight checks Preview directly.</p>
  </>;
}
