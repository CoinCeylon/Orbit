import { requireAccount } from "@/lib/auth";
import { SideNav } from "@/components/side-nav";

export default async function Workspace({ children }: { children: React.ReactNode }) {
  const user = await requireAccount();
  return <div className="workspace">
    <aside className="workspace-sidebar">
      <div className="account-mini"><span className="avatar" aria-hidden="true">{user.name.slice(0, 1).toUpperCase() || "O"}</span>
        <div><strong>{user.name}</strong><small>{user.role === "admin" ? "Administrator" : "Member workspace"}</small></div>
      </div>
      <SideNav admin={user.role === "admin"} />
    </aside>
    <div className="workspace-content">{children}</div>
  </div>;
}
