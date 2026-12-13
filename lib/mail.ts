import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { dataDirectory, isLoopback } from "./config";

export async function sendAccountLink(email: string, kind: "Verify email" | "Reset password", url: string) {
  const key = process.env.RESEND_API_KEY;
  if (key) {
    const from = process.env.ORBIT_MAIL_FROM;
    if (!from) throw new Error("Set ORBIT_MAIL_FROM to an address from the verified sending domain.");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from, to: [email], subject: kind + " for Orbit",
        text: kind + " by opening this link:\n\n" + url + "\n\nThis link expires automatically.",
      }),
    });
    if (!response.ok) throw new Error("The account email could not be delivered.");
    return;
  }
  if (!isLoopback) throw new Error("Configure account email delivery for an external Orbit origin.");
  const inbox = join(dataDirectory, "mail");
  await mkdir(inbox, { recursive: true, mode: 0o700 });
  await writeFile(join(inbox, randomUUID() + ".json"), JSON.stringify({
    email, kind, url, createdAt: new Date().toISOString(),
  }), { mode: 0o600, flag: "wx" });
}
