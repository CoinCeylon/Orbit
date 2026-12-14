import Link from "next/link";
import { siteGuide } from "@/lib/admin";
import { DocumentPage } from "@/components/public-pages";

export const metadata = { title: "How it works" };
export default async function Page() {
  const guide = await siteGuide();
  return <DocumentPage title={guide.title} lead="A sittu is a rotating savings circle. Each member contributes to a pot and takes one turn receiving it.">
    <div className="video-panel">
      {guide.video_id ? <iframe title={guide.title} loading="lazy"
        src={"https://www.youtube-nocookie.com/embed/" + guide.video_id}
        referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /> :
        <video controls preload="metadata" aria-label="Orbit practice walkthrough">
          <source src="/orbit-tour.mp4" type="video/mp4" />
          <track kind="captions" src="/orbit-tour.vtt" srcLang="en" label="English" default />
        </video>}
    </div>
    <div className="panel prose">
      <h2>Join and agree</h2><p>Join one of ten payout slots. Everyone approves the same amount, deposit, rules and payment windows. Slots in the first half need a verified on-time receipt.</p>
      <h2>Contribute each round</h2><p>Each member contributes 5 test ADA in the planned testnet circle. Everyone keeps paying after their payout. A full pot is 50 test ADA.</p>
      <h2>Nothing waits for a missing payment</h2><p>After the grace period every round settles. A member whose turn is still ahead has the miss covered by their deposit and repays it from their own payout. A member who already received is covered by their deposit, then the protection pool, and is marked defaulted. If both are empty the recipient gets a reduced pot for future rounds.</p>
      <h2>Share an on-time receipt</h2><p>Only an on-time contribution from a settled round qualifies. Members choose who receives their share link.</p>
      <Link className="button secondary" href="/dashboard">Open the practice dashboard</Link>
    </div>
    <details className="panel prose"><summary>Frequently asked questions</summary>
      <h3>Which wallet does Orbit use?</h3><p>Any CIP-30 Cardano wallet set to Preprod; Orbit is tested with Eternl. A Midnight wallet is optional: proofs are checked on Midnight Preview without one.</p>
      <h3>Where does the protection pool come from?</h3><p>The organiser seeds it, and 1% of every pot is added to it. What is left goes back to the organiser at the end, and every remaining deposit goes back to its member.</p>
      <h3>Are practice amounts real?</h3><p>Practice circle entries are stored in the local app as simulated amounts.</p>
    </details>
  </DocumentPage>;
}
