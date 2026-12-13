import Link from "next/link";
import { requireAccount } from "@/lib/auth";
import { memberCircles } from "@/lib/circles";
import { CircleList, PageHeading } from "@/components/workspace-ui";

export const metadata = { title: "Circles" };
export default async function Page() {
  const user = await requireAccount();
  const circles = await memberCircles(user.id);
  return <>
    <PageHeading title="Circles" detail="View payout slots and the current round."><Link className="button primary" href="/circles/new">Create circle</Link></PageHeading>
    <section className="panel"><CircleList circles={circles} /></section>
  </>;
}
