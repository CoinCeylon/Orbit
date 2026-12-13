import Link from "next/link";
import { notFound } from "next/navigation";
import { account } from "@/lib/auth";
import { acceptedTerms, invitation } from "@/lib/circles";
import { DocumentPage } from "@/components/public-pages";
import { TermsNotice } from "@/components/workspace-ui";
import { ActionForm } from "@/components/action-form";
import { joinAction } from "@/app/actions";

export const metadata = { title: "Join a circle" };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await invitation(token);
  if (!invite) notFound();
  const user = await account();
  const terms = user ? await acceptedTerms(user.id) : null;
  return <DocumentPage title={"Join " + invite.name} lead={"Payout slot " + String(invite.slot).padStart(2, "0") + " in a ten-member practice circle."}>
    <section className="panel prose">
      <h2>Circle agreement</h2>
      <p>Each member contributes 5 tADA per round and receives one 50 tADA pot. Your payment window is {invite.duration_hours} hours with {invite.grace_hours} hours of grace.</p>
      <p>Member {String(invite.reserve_funder).padStart(2, "0")} is the reserve funder. Previously funded reserve can cover a prior recipient’s miss if enough remains for future rounds.</p>
      {terms?.accepted ? <ActionForm action={joinAction} label="Accept and join">
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="hash" value={invite.agreement_hash} />
        <input type="hidden" name="version" value={terms.version} />
        <label className="check-label"><input type="checkbox" name="agreed" value="yes" required />I approve this circle agreement.</label>
      </ActionForm> : !user ? <Link className="button primary" href={"/login?next=" + encodeURIComponent("/join/" + token)}>Log in to join</Link> : null}
    </section>
    {terms && !terms.accepted && <TermsNotice version={terms.version} />}
  </DocumentPage>;
}
