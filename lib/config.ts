import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const dataDirectory = resolve(/* turbopackIgnore: true */ process.env.ORBIT_DATA_DIR || ".orbit");
export const appOrigin = new URL(process.env.ORBIT_URL || "http://127.0.0.1:3000").origin;
export const platformEmail = process.env.ORBIT_ADMIN_EMAIL?.trim().toLowerCase();
export const isLoopback = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(appOrigin).hostname);

export function applicationSecret(): string {
  const configured = process.env.BETTER_AUTH_SECRET;
  if (configured && configured.length >= 32) return configured;
  if (!isLoopback) {
    throw new Error("Configure BETTER_AUTH_SECRET before binding an external Orbit origin.");
  }
  mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  const secretPath = resolve(dataDirectory, "local-secret");
  try {
    writeFileSync(secretPath, randomBytes(48).toString("base64url"), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return readFileSync(secretPath, "utf8").trim();
}

export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function randomToken() {
  return randomBytes(32).toString("base64url");
}
