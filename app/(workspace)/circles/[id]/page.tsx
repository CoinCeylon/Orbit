import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, LockKeyhole } from "lucide-react";
import { requireAccount } from "@/lib/auth";
import { circlePage } from "@/lib/circles";
import { DUE, MEMBERS, POT, inspectRound, type RoundStatus } from "@/lib/rules";
import { ActionForm } from "@/components/action-form";
import { PageHeading } from "@/components/workspace-ui";
import { formatDate } from "@/lib/format";
import { activateAction, contributeAction, disputeAction, fundAction, inviteAction, settleAction } from "@/app/actions";

const statusNames: Record<RoundStatus, string> = {
  collecting: "Collecting", grace: "Grace period", missing: "Paused · payment due",
  short: "Paused · reserve low", ready: "Ready to settle", settled: "Settled",
};
const timingNames = { on_time: "Paid", late: "Paid late", covered: "Reserve covered" } as const;

export const metadata = { title: "Circle details" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAccount();
  const { id } = await params;
  const page = await circlePage(id, user.id);
  if (!page) notFound();
  const { circle, members, member, rounds, payments, disputes } = page;
  const round = rounds.find(r => r.number === circle.current_round);
  const view = round && inspectRound(round, payments, circle.reserve);
  const memberPayment = payments.find(p => p.slot === member.slot);
  const organiser = user.id === circle.owner_id;
  const funder = member.slot === circle.reserve_funder;
  const openSlots = Array.from({ length: MEMBERS }, (_, i) => i + 1).filter(slot => !members.some(m => m.slot === slot));
  const status = circle.state === "closed" ? "Closed" : view ? statusNames[view.status] : "Draft";
  const locked = view && ["short", "missing"].includes(view.status);

  return <>
    <Link className="small-link" href="/circles">All circles</Link>
    <PageHeading title={circle.name} detail={"Practice circle · " + member.alias}>
      <span className={"pill " + (locked ? "amber" : view?.status === "ready" || circle.state === "closed" ? "green" : "blue")}>{status}</span>
    </PageHeading>
    {circle.state === "draft" ? <section className="panel section-block">
      <h2>Member invitations</h2><p>{members.length} of 10 accepted. Reserve funder is Member {String(circle.reserve_funder).padStart(2, "0")}.</p>
      {organiser && openSlots.length > 0 && <ActionForm action={inviteAction} label="Generate an invite" className="form-stack top-space">
        <input type="hidden" name="id" value={id} />
        <label>Payout slot<select name="slot">{openSlots.map(slot => <option key={slot} value={slot}>Member {String(slot).padStart(2, "0")}</option>)}</select></label>
      </ActionForm>}
      {organiser && openSlots.length === 0 && <ActionForm action={activateAction} label="Open round one" className="form-stack top-space">
        <input type="hidden" name="id" value={id} />
      </ActionForm>}
    </section> : view && round && <>
      <div className="circle-overview">
        <section className="panel pot-card">
          <div className="panel-heading"><h2>Round {round.number} of 10</h2><span className="pill slate">Simulation</span></div>
          <p className="label-muted">Round pot</p>
          <strong className="pot-number">{view.collected}<small> / {POT} tADA</small></strong>
          <div className="segments" aria-label={String(view.paid) + " of 10 paid"}>{Array.from({length:10}, (_, i) =>
            <i key={i} className={i < view.paid ? "" : "gap"} />)}</div>
          <div className="preview-meta"><span>{view.paid} of 10 recorded</span><span>Member {String(round.number).padStart(2, "0")} receives the pot</span></div>
          {circle.state === "active" && <p className="date-line"><Clock size={16} /> Due {formatDate(round.due_at)} · Grace ends {formatDate(round.grace_until)}</p>}
        </section>
        <section className="panel funding-card">
          <h2>{circle.state === "closed" ? "Reserve released" : "Locked reserve"}</h2>
          <strong className="pot-number">{circle.state === "closed" ? circle.returned_reserve : circle.reserve}<small> tADA</small></strong>
          <p>{circle.state === "closed" ? "Unused reserve returned to the funder in the simulation." : "Minimum after this round · " + view.minimum + " tADA"}</p>
          {funder && circle.state === "active" && <ActionForm action={fundAction} label="Add simulated reserve" secondary className="form-stack top-space">
            <input type="hidden" name="id" value={id} />
            <label>Top-up (tADA)<input name="amount" type="number" min={1} max={10000} defaultValue={Math.max(1, view.shortfall)} required /></label>
          </ActionForm>}
        </section>
      </div>
      {circle.state === "active" && <section className={locked ? "panel notice" : "panel section-block"}>
        <h2>{locked ? <><LockKeyhole size={18} /> Funds held</> : "Round actions"}</h2>
        <p>{view.status === "missing" ? "A member who has yet to receive a pot still needs to pay. Deposits stay locked." :
          view.status === "short" ? "The reserve needs " + view.shortfall + " more tADA before the round can settle." :
          view.status === "ready" ? "The settlement can release the full 50 tADA pot and advance the practice circle." :
          "The circle accepts contributions. Settlement is checked after the grace period."}</p>
        <div className="button-row top-space">
          {!memberPayment && <ActionForm action={contributeAction} label={"Simulate " + DUE + " tADA contribution"}>
            <input type="hidden" name="id" value={id} /><input type="hidden" name="round" value={round.number} />
          </ActionForm>}
          {view.status === "ready" && <ActionForm action={settleAction} label="Settle demo round">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="round" value={round.number} />
          </ActionForm>}
          {memberPayment && <span className="pill green">Your contribution · {timingNames[memberPayment.timing]}</span>}
        </div>
      </section>}
    </>}
    <section className="panel section-block">
      <h2>Payout order</h2>
      <div className="table-scroll"><table><thead><tr><th>Round</th><th>Member</th><th>Contribution</th><th>Payout</th></tr></thead><tbody>
        {Array.from({length: MEMBERS}, (_, i) => i + 1).map(slot => {
          const row = members.find(m => m.slot === slot);
          const entry = payments.find(p => p.slot === slot);
          const paidOut = rounds.find(r => r.number === slot)?.settled_at;
          return <tr key={slot} className={slot === circle.current_round && circle.state === "active" ? "selected-row" : undefined}>
            <td>{String(slot).padStart(2, "0")}</td><td>{row?.alias ?? "Available"}{slot === member.slot ? " · you" : ""}</td>
            <td>{entry ? timingNames[entry.timing] : row ? "Waiting" : "—"}</td>
            <td>{paidOut ? "Settled" : slot === circle.current_round && circle.state === "active" ? "Current" : "Scheduled"}</td>
          </tr>;
        })}
      </tbody></table></div>
    </section>
    <details className="panel section-block">
      <summary>Circle agreement</summary>
      <div className="prose"><p>5 tADA per member, 50 tADA per full pot, {circle.duration_hours} hour payment window and {circle.grace_hours} hour grace period. Each member contributes after receiving a payout.</p>
      <p>Member {String(circle.reserve_funder).padStart(2, "0")} funds the reserve. Cover is limited to missed payments by prior recipients, subject to the future reserve requirement.</p>
      <p>Accepted terms version <Link href={"/terms?version=" + member.terms_version}>{member.terms_version}</Link></p>
      <p className="hash">Agreement fingerprint <code>{circle.agreement_hash}</code></p></div>
    </details>
    <details className="panel section-block">
      <summary>Disputes</summary>
      {disputes.map(d => <div className="case-line" key={d.id}><strong>{d.subject}</strong><span>{d.status}</span>{d.resolution && <p>{d.resolution}</p>}</div>)}
      <ActionForm action={disputeAction} label="Open dispute" secondary className="form-stack top-space">
        <input type="hidden" name="id" value={id} />
        <label>Subject<input name="subject" minLength={3} maxLength={100} required /></label>
        <label>Details<textarea name="body" minLength={10} maxLength={2000} rows={3} required /></label>
      </ActionForm>
    </details>
  </>;
}
