import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac } from "node:crypto";

const dir = await mkdtemp(join(tmpdir(), "orbit-auth-"));
process.env.ORBIT_DB_MEMORY = "1";
process.env.ORBIT_DATA_DIR = dir;
process.env.ORBIT_URL = "http://127.0.0.1:3000";
process.env.ORBIT_ADMIN_EMAIL = "organizer@example.test";
delete process.env.RESEND_API_KEY;
const origin = process.env.ORBIT_URL;
const { authentication } = await import("../lib/auth");
const { database } = await import("../lib/db");
const { adminView } = await import("../lib/admin");
const auth = await authentication();
const db = await database();
after(db.close);

const cookies = new Map<string, string>();
let sent = 0;
async function call(path: string, body?: object) {
  const headers: Record<string, string> = { origin, "x-forwarded-for": "127.0.0.1" };
  if (cookies.size) headers.cookie = [...cookies].map(([k,v]) => k + "=" + v).join("; ");
  if (body) headers["content-type"] = "application/json";
  const response = await auth.handler(new Request(origin + "/api/auth" + path, {
    method: body ? "POST" : "GET", headers,
    body: body ? JSON.stringify(body) : undefined,
  }));
  for (const line of response.headers.getSetCookie()) {
    const [part] = line.split(";");
    const index = part.indexOf("=");
    const key = part.slice(0, index);
    const value = part.slice(index + 1);
    if (value) cookies.set(key, value);
    else cookies.delete(key);
  }
  return response;
}

async function mail(kind: string) {
  const filenames = await readdir(join(dir, "mail"));
  const records = await Promise.all(filenames.map(async file => JSON.parse(await readFile(join(dir, "mail", file), "utf8"))));
  const matching = records.filter(record => record.kind === kind).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  assert(matching.length > 0);
  sent++;
  return new URL(matching[0].url);
}

function currentCode(uri: string) {
  const secret = new URL(uri).searchParams.get("secret")!;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/,"")) bits += alphabet.indexOf(char).toString(2).padStart(5,"0");
  const key = Buffer.from((bits.match(/.{8}/g) || []).map(byte => parseInt(byte,2)));
  const frame = Buffer.alloc(8);
  frame.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac("sha1", key).update(frame).digest();
  return String((hash.readUInt32BE(hash[hash.length - 1] & 15) & 0x7fffffff) % 1_000_000).padStart(6,"0");
}

test("signup verifies email, protects staff by 2FA, then rotates the session on reset", async () => {
  const email = "organizer@example.test";
  const password = "An orbit demo passphrase 9";
  assert.equal((await call("/sign-up/email", { name: "Test organizer", email, password, callbackURL: "/login", role: "admin" })).status, 200);
  assert.equal((await call("/sign-in/email", { email, password })).status, 403);

  const verify = await mail("Verify email");
  assert.equal((await call(verify.pathname.slice("/api/auth".length) + verify.search)).status, 302);
  const response = await call("/sign-in/email", { email, password });
  assert.equal(response.status, 200);
  assert(response.headers.getSetCookie().some(cookie => /httponly/i.test(cookie)));
  const [user] = await db.query<{ id: string; role: string }>("SELECT id,role FROM orbit_user WHERE email=$1", [email]);
  assert.equal(user.role, "admin");
  await assert.rejects(adminView(user.id), /two-factor/);
  const setup = await call("/two-factor/enable", { password });
  assert.equal(setup.status, 200);
  const enrollment = await setup.json();
  assert(enrollment.totpURI);
  assert.equal((await call("/two-factor/verify-totp", { code: currentCode(enrollment.totpURI), trustDevice: false })).status, 200);
  assert.equal((await adminView(user.id)).terms[0].version, 1);

  await call("/sign-out", {});
  const secondLogin = await call("/sign-in/email", { email, password });
  assert.equal(secondLogin.status, 200);
  assert.equal((await secondLogin.json()).twoFactorRedirect, true);
  assert.equal((await call("/get-session")).status, 200);
  assert.equal(await (await call("/get-session")).json(), null);
  const otp = await call("/two-factor/verify-totp", { code: currentCode(enrollment.totpURI), trustDevice: false });
  assert.equal(otp.status, 200);
  assert((await (await call("/get-session")).json()).user.emailVerified);

  assert.equal((await call("/request-password-reset", { email, redirectTo: "/reset-password" })).status, 200);
  const reset = await mail("Reset password");
  const token = reset.pathname.split("/").at(-1);
  assert(token);
  assert.equal((await call("/reset-password", { token, newPassword: "A new orbit passphrase 22" })).status, 200);
  assert.equal(await (await call("/get-session")).json(), null);
  assert.equal(sent, 2);
});
