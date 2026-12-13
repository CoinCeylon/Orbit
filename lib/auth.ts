import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { appOrigin, applicationSecret, platformEmail } from "./config";
import { database, audit } from "./db";
import * as tables from "@/db/auth-schema";
import { sendAccountLink } from "./mail";

async function initializeAuth() {
  const db = await database();
  return betterAuth({
    appName: "Orbit",
    baseURL: appOrigin,
    secret: applicationSecret(),
    trustedOrigins: [appOrigin],
    database: drizzleAdapter(db.orm, { provider: "pg", schema: tables }),
    disabledPaths: ["/two-factor/disable"],
    advanced: { useSecureCookies: new URL(appOrigin).protocol === "https:" },
    user: { additionalFields: { role: { type: "string", defaultValue: "member", input: false } } },
    session: { expiresIn: 60 * 60 * 24, updateAge: 60 * 15 },
    rateLimit: {
      enabled: true, storage: "database", window: 60, max: 80,
      customRules: {
        "/sign-in/email": { window: 60, max: 8 },
        "/sign-up/email": { window: 300, max: 5 },
        "/request-password-reset": { window: 300, max: 4 },
        "/send-verification-email": { window: 300, max: 4 },
        "/two-factor/verify-totp": { window: 60, max: 8 },
      },
    },
    emailAndPassword: {
      enabled: true, minPasswordLength: 12, maxPasswordLength: 128, requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 20,
      sendResetPassword: async ({ user, url }) => sendAccountLink(user.email, "Reset password", url),
    },
    emailVerification: {
      sendOnSignUp: true, sendOnSignIn: true,
      autoSignInAfterVerification: false, expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url }) => sendAccountLink(user.email, "Verify email", url),
      afterEmailVerification: async (user) => {
        if (platformEmail && user.email.toLowerCase() === platformEmail) {
          await db.transaction(async (sql) => {
            const promoted = await sql("UPDATE orbit_user SET role='admin',updated_at=now() WHERE id=$1 AND role='member' RETURNING id", [user.id]);
            if (promoted.length) {
              await sql("DELETE FROM session WHERE user_id=$1", [user.id]);
              await audit(sql, user.id, "admin.granted", user.id);
            }
          });
        }
      },
    },
    plugins: [twoFactor({ issuer: "Orbit" })],
  });
}

const runtime = globalThis as typeof globalThis & { orbitAuthentication?: ReturnType<typeof initializeAuth> };
export const authentication = () => runtime.orbitAuthentication ??= initializeAuth();

export type Account = { id: string; name: string; email: string; emailVerified: boolean; role: string; twoFactorEnabled: boolean };

export async function account(): Promise<Account | null> {
  const auth = await authentication();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user.emailVerified) return null;
  const user = session.user;
  return {
    id: user.id, name: user.name, email: user.email,
    emailVerified: user.emailVerified, role: user.role ?? "member",
    twoFactorEnabled: user.twoFactorEnabled ?? false,
  };
}

export async function requireAccount() {
  const user = await account();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin() {
  const user = await requireAccount();
  if (user.role !== "admin") redirect("/dashboard");
  if (!user.twoFactorEnabled) redirect("/settings/security");
  return user;
}
