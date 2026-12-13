import Link from "next/link";
import { requireAccount } from "@/lib/auth";
import { PageHeading } from "@/components/workspace-ui";
import { SignOut, TwoFactorSetup } from "@/components/auth-form";

export const metadata = { title: "Account security" };
export default async function Page() {
  const user = await requireAccount();
  return <>
    <PageHeading title="Account security" detail="Manage your session and sign-in protection." />
    <section className="panel form-panel">
      <h2>Account details</h2>
      <dl className="definition-list"><dt>Display name</dt><dd>{user.name}</dd><dt>Email</dt><dd>{user.email}</dd><dt>Role</dt><dd>{user.role}</dd></dl>
      <div className="button-row"><Link className="button secondary" href="/forgot-password">Reset password</Link><SignOut /></div>
    </section>
    <section className="panel form-panel section-block">
      <h2>Two-factor authentication</h2>
      {user.twoFactorEnabled ? <p className="form-success">Two-factor authentication is enabled.</p> :
        <><p>Use an authenticator app to protect your account. This step is required for admin access.</p><TwoFactorSetup /></>}
      {user.role === "admin" && user.twoFactorEnabled && <Link className="button primary top-space" href="/admin">Open admin panel</Link>}
    </section>
  </>;
}
