import Link from "next/link";
import { ArrowDownToLine, CalendarDays, CircleCheck, Fingerprint, LockKeyhole, UsersRound } from "lucide-react";
import { account } from "@/lib/auth";

export default async function Home() {
  const user = await account();
  return <div className="public-wrap">
    <section className="hero">
      <div className="hero-copy">
        <p className="network-label"><span /> UniHack testnet</p>
        <h1>A shared pot.<br />A clear payout order.</h1>
        <p className="intro">Ten members contribute each round. One member receives the pot. Orbit tracks the rules and lets you share a private on-time payment claim.</p>
        <div className="button-row">
          <Link className="button primary large" href={user ? "/dashboard" : "/signup"}>{user ? "Open dashboard" : "Create an account"}</Link>
          <Link className="button secondary large" href="/guide">See how it works</Link>
        </div>
      </div>
      <div className="preview-panel" aria-label="Example circle overview">
        <div className="preview-heading"><span className="preview-icon"><UsersRound size={21} /></span><div><strong>Campus savings circle</strong><small>Example · Round 9 of 10</small></div><span className="pill green">Settles anyway</span></div>
        <div className="preview-pot"><span>Round pot</span><p>50 <small>/ 50 tADA</small></p></div>
        <div className="segments" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i === 8 ? "gap" : ""} />)}</div>
        <div className="preview-meta"><span>9 of 10 paid · 1 covered by a deposit</span><span>5 tADA each</span></div>
        <div className="preview-bottom"><LockKeyhole size={19} /><div><strong>Nothing waits</strong><small>Member 10’s deposit covered the miss; the debt comes off their own payout.</small></div></div>
      </div>
    </section>
    <section className="feature-grid" aria-label="Circle rules">
      <article><CalendarDays size={23} /><h2>One turn per member</h2><p>Set the order and payment windows before the circle opens.</p></article>
      <article><ArrowDownToLine size={23} /><h2>Deposits and a protection pool</h2><p>Every member locks a deposit. A miss is covered by the member’s own deposit first, then by a pool that grows with every pot.</p></article>
      <article><Fingerprint size={23} /><h2>Share only the claim</h2><p>Let a verifier check an on-time contribution without sending your full payment history.</p></article>
    </section>
    <section className="testnet-note"><CircleCheck size={22} /><div><h2>Try a practice circle</h2><p>Run through a debt before a member’s turn, a default after it, a reduced pot, and a shared demo receipt with a fictional balance.</p></div>
      <Link className="button secondary" href={user ? "/dashboard" : "/signup"}>{user ? "Open your circles" : "Get started"}</Link>
    </section>
  </div>;
}
