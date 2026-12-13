"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { authClient } from "@/lib/auth-client";

type Kind = "login" | "signup" | "forgot" | "reset" | "otp";
const captions: Record<Kind, string> = {
  login: "Log in", signup: "Create account", forgot: "Send reset link", reset: "Save new password", otp: "Verify code",
};
function returnPath(next?: string) {
  return next && /^\/join\/[\w-]{43}$/.test(next) ? next : "/dashboard";
}

export function AuthForm({ kind, next, token, verified }: { kind: Kind; next?: string; token?: string; verified?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(verified ? "Email verified. Log in to continue." : "");
  const [backup, setBackup] = useState(false);
  const target = returnPath(next);
  const suffix = target === "/dashboard" ? "" : "?next=" + encodeURIComponent(target);
  const needsEmail = kind === "login" || kind === "signup" || kind === "forgot";
  const needPassword = kind === "login" || kind === "signup" || kind === "reset";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    try {
      if (kind === "signup") {
        const response = await authClient.signUp.email({
          name: String(data.get("name") || "").trim(),
          email, password, callbackURL: "/login?verified=1" + (suffix ? "&" + suffix.slice(1) : ""),
        });
        if (response.error) setError("Account setup failed. Check the email and password, or try logging in.");
        else setNotice("Check your email for a verification link. For a local demo, run npm run inbox in a second command window.");
      } else if (kind === "login") {
        const response = await authClient.signIn.email({ email, password, rememberMe: false });
        if (response.error?.code === "EMAIL_NOT_VERIFIED") {
          setError("Verify your email to continue. Check your inbox for the verification link.");
        } else if (response.error) setError("Login failed. Check your details or try again in a minute.");
        else if (response.data && "twoFactorRedirect" in response.data && response.data.twoFactorRedirect) {
          location.assign("/login/code" + suffix);
        } else location.assign(target);
      } else if (kind === "otp") {
        const code = String(data.get("code")).trim();
        const response = backup ? await authClient.twoFactor.verifyBackupCode({ code, trustDevice: false }) :
          await authClient.twoFactor.verifyTotp({ code, trustDevice: false });
        if (response.error) setError("The code could not be verified. Try a new code or log in again.");
        else location.assign(target);
      } else if (kind === "forgot") {
        const response = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
        if (response.error) setError("Try again in a minute.");
        else setNotice("Use the reset link if this address has an Orbit account. For a local demo, run npm run inbox.");
      } else {
        const response = await authClient.resetPassword({ newPassword: password, token: token || "" });
        if (response.error) setError("This reset link is invalid or expired. Request a new link.");
        else location.assign("/login");
      }
    } catch {
      setError("Orbit could not complete that request. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="form-stack">
      {kind === "signup" && <label>Display name<input name="name" required maxLength={60} autoComplete="nickname" /></label>}
      {needsEmail && <label>Email<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>}
      {needPassword && <label>{kind === "reset" ? "New password" : "Password"}<input name="password" type="password"
        minLength={kind === "login" ? undefined : 12} maxLength={128} required autoComplete={kind === "login" ? "current-password" : "new-password"} />
        {kind !== "login" && <small>Use at least 12 characters.</small>}</label>}
      {kind === "otp" && <>
        <label>{backup ? "Recovery code" : "Authenticator code"}<input name="code" required autoComplete="one-time-code"
          inputMode={backup ? "text" : "numeric"} pattern={backup ? undefined : "[0-9]{6}"} maxLength={backup ? 40 : 6} /></label>
        <button type="button" className="text-button" onClick={() => setBackup(!backup)}>
          {backup ? "Use authenticator code" : "Use a recovery code"}
        </button>
      </>}
      {kind === "login" && <Link className="small-link" href="/forgot-password">Forgot password?</Link>}
      <button className="button primary full" disabled={busy || (kind === "reset" && !token)}>
        {busy ? "Please wait…" : captions[kind]}
      </button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {kind === "login" && <p className="form-aside">New to Orbit? <Link href={"/signup" + suffix}>Create an account</Link></p>}
      {kind === "signup" && <p className="form-aside">Already have an account? <Link href={"/login" + suffix}>Log in</Link></p>}
      {kind === "forgot" && <Link className="small-link" href="/login">Back to login</Link>}
      {kind === "reset" && !token && <Link href="/forgot-password">Request a new reset link</Link>}
    </form>
  );
}

export function SignOut() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return <div>
    <button className="button secondary" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        const response = await authClient.signOut();
        if (response.error) setError(true);
        else location.assign("/");
      } catch { setError(true); }
      finally { setBusy(false); }
    }}>{busy ? "Logging out…" : "Log out"}</button>
    {error && <p className="form-error" role="alert">Could not log out. Try again.</p>}
  </div>;
}

export function TwoFactorSetup() {
  const [secret, setSecret] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const code = String(values.get("code") || "");
    setBusy(true);
    setError("");
    try {
      if (secret) {
        const response = await authClient.twoFactor.verifyTotp({ code, trustDevice: false });
        if (response.error) setError("Check your authenticator code and try again.");
        else location.assign("/settings/security");
      } else {
        const response = await authClient.twoFactor.enable({ password: String(values.get("password") || "") });
        if (response.error || response.data?.method !== "totp") setError("Check your password and try again.");
        else {
          setSecret(new URL(response.data.totpURI).searchParams.get("secret") || "");
          setCodes(response.data.backupCodes);
        }
      }
    } catch { setError("Could not set up two-factor authentication."); }
    finally { setBusy(false); }
  }

  return <form onSubmit={submit} className="form-stack">
    {secret ? <>
      <p>In your authenticator app, add a time-based account called Orbit with this setup key.</p>
      <code className="secret">{secret}</code>
      <p>Save these recovery codes privately. Each can be used once.</p>
      <ul className="code-grid">{codes.map(code => <li key={code}><code>{code}</code></li>)}</ul>
      <label>Authenticator code<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required /></label>
    </> : <label>Confirm your password<input name="password" type="password" autoComplete="current-password" required /></label>}
    <button className="button primary" disabled={busy}>{busy ? "Please wait…" : secret ? "Enable two-factor authentication" : "Get setup key"}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}
