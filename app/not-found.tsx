import Link from "next/link";
import { DocumentPage } from "@/components/public-pages";

export default function NotFound() {
  return <DocumentPage title="Page unavailable" lead="Check the address or return to your circles."><Link className="button primary" href="/dashboard">Open dashboard</Link></DocumentPage>;
}
