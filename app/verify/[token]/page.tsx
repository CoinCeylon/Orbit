import Link from "next/link";
import { CircleCheck, CircleHelp } from "lucide-react";
import { verifyDemoReceipt } from "@/lib/receipts";
import { DocumentPage } from "@/components/public-pages";

export const metadata = { title: "Receipt result" };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const valid = await verifyDemoReceipt((await params).token);
  return <DocumentPage title="Receipt result">
    <section className="panel verification-result">
      {valid ? <CircleCheck size={45} className="verified-icon" /> : <CircleHelp size={45} />}
      <span className="pill slate">Simulation receipt</span>
      <h2>{valid ? "Eligible on-time contribution" : "Receipt unavailable"}</h2>
      <p>{valid ? "Orbit’s practice ledger confirms that a member paid on time in a settled round." :
        "The link is invalid, expired, or revoked."}</p>
      <Link className="button secondary" href="/verify">Check another receipt</Link>
    </section>
  </DocumentPage>;
}
