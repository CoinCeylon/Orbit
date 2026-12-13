import Link from "next/link";
import type { ReactNode } from "react";

export function DocumentPage({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return <section className="public-wrap document-wrap">
    <header><h1>{title}</h1>{lead && <p className="intro">{lead}</p>}</header>
    {children}
  </section>;
}

export function AuthPage({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <section className="auth-shell">
    <div className="auth-card panel">
      <Link className="small-link" href="/">Orbit home</Link>
      <h1>{title}</h1>
      <p className="subtle">{description}</p>
      {children}
    </div>
  </section>;
}
