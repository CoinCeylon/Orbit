import Link from "next/link";
import { ClipboardList, FileText, ShieldCheck, Users } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { adminView } from "@/lib/admin";
import { formatDate } from "@/lib/format";
import { PageHeading } from "@/components/workspace-ui";
import { ActionForm } from "@/components/action-form";
import { guideAction, publishTermsAction, resolveAction } from "@/app/actions";

export const metadata = { title: "Admin panel" };
export default async function Page() {
  const admin = await requireAdmin();
  const view = await adminView(admin.id);
  const current = view.terms[0];
  return <>
    <PageHeading title="Admin panel" detail="Review members, practice circles, support cases and published content."><span className="pill green"><ShieldCheck size={15} /> 2FA enabled</span></PageHeading>
    <nav className="admin-nav" aria-label="Admin sections">
      <a href="#users">Users</a><a href="#circles">Circles</a><a href="#disputes">Disputes</a>
      <a href="#content">Terms & video</a><a href="#testnets">Testnets</a><a href="#audit">Activity</a>
    </nav>
    <div className="stats-grid">
      <article className="panel stat"><Users size={20} /><span>Users shown</span><strong>{view.users.length}</strong></article>
      <article className="panel stat"><ClipboardList size={20} /><span>Circles shown</span><strong>{view.circles.length}</strong></article>
      <article className="panel stat"><FileText size={20} /><span>Terms version</span><strong>{current.version}</strong></article>
    </div>
    <section className="panel section-block" id="users">
      <h2>Recent users</h2>
      <div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Email status</th></tr></thead><tbody>
        {view.users.map(u => <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{u.role}</td><td>{u.email_verified ? "Verified" : "Pending"}</td></tr>)}
      </tbody></table></div>
    </section>
    <section className="panel section-block" id="circles">
      <h2>Recent practice circles</h2>
      {!view.circles.length ? <p className="subtle">No circles yet.</p> :
        <div className="table-scroll"><table><thead><tr><th>Circle</th><th>State</th><th>Round</th><th>Pot recorded</th><th>Reserve</th></tr></thead><tbody>
          {view.circles.map(c => <tr key={c.id}><td>{c.name}</td><td>{c.state}</td><td>{c.current_round}</td><td>{c.collected} tADA</td><td>{c.reserve} tADA</td></tr>)}
        </tbody></table></div>}
    </section>
    <section className="panel section-block" id="disputes">
      <h2>Disputes</h2>
      {!view.disputes.length && <p className="subtle">No disputes have been filed.</p>}
      {view.disputes.map(d => <details className="case-line" key={d.id}>
        <summary>{d.subject} · {d.status}</summary><p>{d.name}</p><p className="preserved-text">{d.details}</p>
        {d.resolution ? <p className="form-success">{d.resolution}</p> : <ActionForm action={resolveAction} label="Resolve case" secondary className="form-stack top-space">
          <input name="id" type="hidden" value={d.id} />
          <label>Resolution<textarea name="body" required minLength={10} maxLength={2000} rows={3} /></label>
        </ActionForm>}
      </details>)}
    </section>
    <section className="section-block" id="content">
      <h2>Terms and video</h2>
      <div className="admin-edit">
        <section className="panel">
          <h3>Publish terms</h3>
          <p className="subtle">Publishing adds a new version. Past versions and member acceptances stay on record.</p>
          <ActionForm action={publishTermsAction} label="Publish version" className="form-stack top-space">
            <label>Title<input name="title" minLength={3} maxLength={100} defaultValue={current.title} required /></label>
            <label>Terms text<textarea name="body" rows={7} minLength={20} maxLength={12000} defaultValue={current.body} required /></label>
            <label className="check-label"><input type="checkbox" required />I reviewed this version.</label>
          </ActionForm>
          <ul className="terms-history">{view.terms.map(t => <li key={t.version}>
            <Link href={"/terms?version=" + t.version}>Version {t.version}</Link><span>{t.acceptances} accepted</span>
          </li>)}</ul>
        </section>
        <section className="panel">
          <h3>Guide video</h3>
          <p className="subtle">Enter a YouTube ID or watch link. A blank field uses the built-in walkthrough.</p>
          <ActionForm action={guideAction} label="Save guide" className="form-stack top-space">
            <label>Guide title<input name="title" required minLength={3} maxLength={100} defaultValue={view.guide.title} /></label>
            <label>YouTube video<input name="video" maxLength={400} defaultValue={view.guide.video_id ?? ""} /></label>
          </ActionForm>
          <Link className="small-link top-space" href="/guide" target="_blank">Open guide</Link>
        </section>
      </div>
    </section>
    <section className="panel section-block" id="testnets">
      <h2>Testnet configuration</h2>
      <dl className="definition-list">
        <dt>Cardano Preprod</dt><dd>{process.env.ORBIT_CARDANO_POLICY ? "Policy configured for the settlement checker" : "Awaiting deployed circle policy"}</dd>
        <dt>Midnight Preview</dt><dd>{process.env.ORBIT_MIDNIGHT_PREVIEW_CONTRACT ? "Address configured for the proof verifier" : "Awaiting deployed receipt contract"}</dd>
      </dl>
    </section>
    <section className="panel section-block" id="audit">
      <h2>Recent activity</h2>
      <div className="table-scroll"><table><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Record</th></tr></thead><tbody>
        {view.events.map((e, i) => <tr key={i}><td>{formatDate(e.created_at)}</td><td>{e.name ?? "System"}</td><td>{e.action}</td><td className="mono">{e.target_id.slice(0, 12)}</td></tr>)}
      </tbody></table></div>
    </section>
  </>;
}
