import type { Metadata } from "next";
import Link from "next/link";
import { account } from "@/lib/auth";
import "./styles.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { default: "Orbit · Sittu circles", template: "%s · Orbit" },
  description: "A testnet sittu circle with a clear payout order and private payment receipts.",
  robots: { index: false, follow: false },
};

function Brand() {
  return <Link className="brand" href="/" aria-label="Orbit home"><span className="orb" aria-hidden="true" />Orbit</Link>;
}

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await account();
  return <html lang="en"><body>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="topbar"><div className="topbar-inner">
      <Brand />
      <nav aria-label="Public pages" className="top-links">
        <Link href="/guide">How it works</Link>
        <Link href="/verify">Verify a receipt</Link>
      </nav>
      <div className="top-actions">{user ?
        <Link className="button primary" href="/dashboard">Dashboard</Link> :
        <><Link className="button plain login-link" href="/login">Log in</Link><Link className="button primary" href="/signup">Sign up</Link></>}
      </div>
    </div></header>
    <main id="main">{children}</main>
    <footer className="footer"><div className="footer-inner">
      <div><Brand /><p>UniHack 2026 testnet project</p></div>
      <nav aria-label="Footer"><Link href="/guide">Guide</Link><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link></nav>
    </div></footer>
  </body></html>;
}
