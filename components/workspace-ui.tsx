import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm } from "./action-form";
import { acceptTermsAction } from "@/app/actions";
import type { Circle } from "@/lib/circles";

export function PageHeading({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return <header className="workspace-heading"><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>{children}</header>;
}

export function TermsNotice({ version }: { version: number }) {
  return <section className="panel notice">
    <h2>Review the demo terms</h2>
    <p>Accept version {version} before creating or joining a circle. <Link href={"/terms?version=" + version} target="_blank">Read the terms</Link>.</p>
    <ActionForm action={acceptTermsAction} label="Accept terms">
      <input type="hidden" name="version" value={version} />
      <label className="check-label"><input type="checkbox" name="accept" value="yes" required />I accept this version of the Orbit demo terms.</label>
    </ActionForm>
  </section>;
}

export function CircleList({ circles }: { circles: (Circle & { slot: number })[] }) {
  if (!circles.length) return <div className="empty"><strong>No circles yet</strong><p>Create a practice circle or open an invitation to join one.</p></div>;
  return <div className="circle-list">
    {circles.map(circle => <Link className="circle-row" href={"/circles/" + circle.id} key={circle.id}>
      <div><strong>{circle.name}</strong><small>{circle.sample ? "Sample scenario" : "Practice circle"} · Member {String(circle.slot).padStart(2, "0")}</small></div>
      <span className={"pill " + (circle.state === "closed" ? "green" : circle.state === "active" ? "blue" : "slate")}>
        {circle.state === "active" ? "Round " + circle.current_round : circle.state === "closed" ? "Closed" : "Draft"}
      </span>
    </Link>)}
  </div>;
}
