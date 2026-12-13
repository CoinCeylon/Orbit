"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BadgeCheck, CircleDot, LayoutGrid, Settings, ShieldCheck, Wallet } from "lucide-react";

export function SideNav({ admin }: { admin: boolean }) {
  const current = usePathname();
  const links = [
    { href: "/dashboard", label: "Overview", icon: LayoutGrid },
    { href: "/circles", label: "Circles", icon: CircleDot },
    { href: "/wallets", label: "Wallets", icon: Wallet },
    { href: "/receipts", label: "Receipts", icon: BadgeCheck },
    { href: "/settings/security", label: "Account", icon: Settings },
    ...(admin ? [{ href: "/admin", label: "Admin panel", icon: ShieldCheck }] : []),
  ];
  return <nav className="workspace-nav" aria-label="Member workspace">
    {links.map(({ href, label, icon: Icon }) => {
      const active = current === href || current.startsWith(href + "/");
      return <Link key={href} href={href} aria-current={active ? "page" : undefined}><Icon size={18} />{label}</Link>;
    })}
  </nav>;
}
