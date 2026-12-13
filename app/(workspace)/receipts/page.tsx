import { BadgeCheck, Fingerprint } from "lucide-react";
import { requireAccount } from "@/lib/auth";
import { receiptsPage } from "@/lib/receipts";
import { formatDate } from "@/lib/format";
import { PageHeading } from "@/components/workspace-ui";
import { ActionForm } from "@/components/action-form";
import { shareAction, revokeAction } from "@/app/actions";

export const metadata = { title: "Receipts" };
export default async function Page() {
  const user = await requireAccount();
  const { eligible, issued } = await receiptsPage(user.id);
  return <>
    <PageHeading title="Payment receipts" detail="Share a receipt for one of your own on-time contributions in a settled round." />
    <section className="panel notice">
      <h2><Fingerprint size={20} /> Practice verification</h2>
      <p>Links on this page verify against Orbit’s simulated ledger. The Midnight contract is packaged with the project for testnet deployment.</p>
    </section>
    <section className="panel section-block">
      <h2>Eligible contributions</h2>
      {!eligible.length && <div className="empty"><BadgeCheck size={25} /><p>Eligible rounds appear after one of your on-time payments settles.</p></div>}
      {eligible.map(p => <div className="receipt-row" key={p.circle_id + ":" + p.round_number}>
        <div><strong>{p.name}</strong><small>Round {p.round_number} · on time</small></div>
        <ActionForm action={shareAction} label="Create demo link" secondary>
          <input type="hidden" name="id" value={p.circle_id} /><input type="hidden" name="round" value={p.round_number} />
        </ActionForm>
      </div>)}
    </section>
    <section className="panel section-block">
      <h2>Shared links</h2>
      {!issued.length && <p className="subtle">Your share history is empty.</p>}
      {issued.map(r => <div className="receipt-row" key={r.id}>
        <div><strong>{r.name} · Round {r.round_number}</strong><small>{r.revoked_at ? "Revoked" : r.expires_at < new Date() ? "Expired" : "Expires " + formatDate(r.expires_at)}</small></div>
        {!r.revoked_at && r.expires_at >= new Date() && <ActionForm action={revokeAction} label="Revoke link" secondary>
          <input type="hidden" name="id" value={r.id} />
        </ActionForm>}
      </div>)}
    </section>
  </>;
}
