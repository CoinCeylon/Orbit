import Link from "next/link";
import { DocumentPage } from "@/components/public-pages";
import { VerifyForm } from "@/components/verify-form";

export const metadata = { title: "Verify a receipt" };
export default function Page() {
  return <DocumentPage title="Verify a receipt" lead="Check the share link a member gave you.">
    <section className="panel form-panel"><VerifyForm /></section>
    <p className="top-space"><Link href="/verify/midnight">Check a Midnight Preview request</Link></p>
  </DocumentPage>;
}
