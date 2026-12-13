import Link from "next/link";
import { CircleCheck, Fingerprint } from "lucide-react";
import { DocumentPage } from "@/components/public-pages";

export const metadata = { title: "Verify on Midnight" };

export default async function Page({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  const request = (await searchParams).request;
  const address = process.env.ORBIT_MIDNIGHT_PREVIEW_CONTRACT;
  let result: boolean | null = null;
  let error = "";
  if (address && request) {
    if (!/^[0-9a-f]{64}$/.test(request)) error = "Enter a 64-character hexadecimal request ID.";
    else {
      try {
        const { verifyPreviewRequest } = await import("@/contracts/midnight/public-check.mjs");
        result = await verifyPreviewRequest(address, request);
      } catch {
        error = "The Midnight Preview check could not be completed. Check the deployed address and network.";
      }
    }
  }
  return <DocumentPage title="Verify on Midnight Preview" lead="Look up a request in the configured Orbit receipt contract.">
    <section className="panel form-panel">
      {!address ? <div className="verification-result"><Fingerprint size={35} />
        <h2>Deployment needed</h2><p>Configure the deployed Orbit Preview contract address to check live requests.</p>
        <Link className="button secondary" href="/verify">Check a demo link</Link>
      </div> : <form action="/verify/midnight" className="form-stack">
        <label>Verifier request ID<input name="request" defaultValue={request} minLength={64} maxLength={64} pattern="[a-f0-9]{64}" required autoComplete="off" /></label>
        <button className="button primary">Check on Midnight</button>
        {error && <p className="form-error" role="alert">{error}</p>}
        {result === true && <p className="form-success" role="status"><CircleCheck size={18} /> Verified on Midnight Preview for this request.</p>}
        {result === false && <p className="subtle" role="status">This request has no verified result yet.</p>}
      </form>}
    </section>
  </DocumentPage>;
}
