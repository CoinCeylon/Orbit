import Link from "next/link";
import { CircleDollarSign, Clock3, ShieldCheck, UsersRound } from "lucide-react";
import { requireAccount } from "@/lib/auth";
import { acceptedTerms, memberCircles } from "@/lib/circles";
import { ActionForm } from "@/components/action-form";
import { CircleList, PageHeading, TermsNotice } from "@/components/workspace-ui";
import { sampleAction } from "@/app/actions";

export const metadata = { title: "Your dashboard" };
const scenarios = [
  { key: "waiting", title: "Debt before your turn", detail: "Member 10 has not had their turn and never pays round 9. The round still settles: their deposit covers it and the debt comes off their own payout in round 10.", icon: Clock3 },
  { key: "covered", title: "Default after your turn", detail: "Member 01 already received a pot and stops paying. Their deposit covers the round and they are marked defaulted. Nobody else loses.", icon: ShieldCheck },
  { key: "short", title: "Deposit and pool used up", detail: "Member 01's deposit is already spent and the pool is empty. The round still settles with a reduced pot and the shortfall is recorded.", icon: CircleDollarSign },
] as const;

export default async function Page() {
  const user = await requireAccount();
  const [circles, terms] = await Promise.all([memberCircles(user.id), acceptedTerms(user.id)]);
  return <>
    <PageHeading title="Your overview" detail="Manage your circles and payment receipts.">
      <Link className="button primary" href="/circles/new">Create circle</Link>
    </PageHeading>
    {!terms.accepted && <TermsNotice version={terms.version} />}
    <section className="stats-grid" aria-label="Your circle summary">
      <article className="panel stat"><UsersRound size={21} /><span>My circles</span><strong>{circles.length}</strong></article>
      <article className="panel stat"><Clock3 size={21} /><span>In progress</span><strong>{circles.filter(c => c.state === "active").length}</strong></article>
      <article className="panel stat"><ShieldCheck size={21} /><span>Closed circles</span><strong>{circles.filter(c => c.state === "closed").length}</strong></article>
    </section>
    <section className="panel section-block">
      <h2>Your circles</h2><CircleList circles={circles} />
    </section>
    <section className="section-block">
      <h2>Practice scenarios</h2>
      <div className="scenario-grid">{scenarios.map(({ key, title, detail, icon: Icon }) =>
        <article className="panel scenario" key={key}><Icon size={21} /><h3>{title}</h3><p>{detail}</p>
          {terms.accepted && <ActionForm action={sampleAction} label="Open scenario" secondary>
            <input type="hidden" name="scenario" value={key} />
          </ActionForm>}
        </article>)}</div>
    </section>
  </>;
}
