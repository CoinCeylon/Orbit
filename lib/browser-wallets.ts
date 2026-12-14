/**
 * Finds the browser wallets a member can use, without assuming any brand.
 *
 * Cardano: every CIP-30 wallet (Eternl, Lace, Nami, Typhon, ...) adds itself to
 * window.cardano under its own key, with a name and an enable() function. We list
 * all of them and let the member pick. Eternl is the default because it is the
 * wallet Orbit was tested with.
 *
 * Midnight: wallets that speak the Midnight DApp Connector API v4 add themselves
 * to window.midnight. Connecting one is optional: nothing in Orbit needs it, and
 * the live verifier reads the contract on the server without any wallet.
 */

export type CardanoWalletOption = { key: string; name: string; icon?: string };
export type MidnightWalletOption = { key: string; name: string };

/** The wallet Orbit was tested with; picked first when it is installed. */
export const DEFAULT_CARDANO_WALLET = "eternl";

type Cip30Entry = { name?: unknown; icon?: unknown; enable?: unknown };
type MidnightEntry = { name?: unknown; rdns?: unknown; apiVersion?: unknown; connect?: unknown };

/** Lists CIP-30 wallets from window.cardano, default first, one entry per wallet name. */
export function listCardanoWallets(cardano: Record<string, unknown> | undefined): CardanoWalletOption[] {
  const seen = new Set<string>();
  const options: CardanoWalletOption[] = [];
  for (const [key, value] of Object.entries(cardano ?? {})) {
    const entry = value as Cip30Entry | null;
    if (!entry || typeof entry !== "object" || typeof entry.enable !== "function") continue;
    const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : key;
    // Some wallets register twice under old and new keys (e.g. Eternl as "eternl" and "ccvault").
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    options.push({ key, name, icon: typeof entry.icon === "string" ? entry.icon : undefined });
  }
  return options.sort((a, b) =>
    Number(b.key === DEFAULT_CARDANO_WALLET) - Number(a.key === DEFAULT_CARDANO_WALLET) || a.name.localeCompare(b.name));
}

/** Lists Midnight wallets from window.midnight that offer the DApp Connector API v4. */
export function listMidnightWallets(midnight: Record<string, unknown> | undefined): MidnightWalletOption[] {
  const options: MidnightWalletOption[] = [];
  for (const [key, value] of Object.entries(midnight ?? {})) {
    const entry = value as MidnightEntry | null;
    if (!entry || typeof entry !== "object" || typeof entry.connect !== "function") continue;
    if (typeof entry.apiVersion !== "string" || !/^4\.\d+\.\d+(?:-[0-9a-z.-]+)?$/i.test(entry.apiVersion)) continue;
    const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim()
      : typeof entry.rdns === "string" ? entry.rdns : key;
    options.push({ key, name });
  }
  return options.sort((a, b) => a.name.localeCompare(b.name));
}

/** CIP-30 wallets reject with plain objects like { code: -3, info: "user declined" }, not Error. */
export function walletErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object") {
    const { info, message } = error as { info?: unknown; message?: unknown };
    if (typeof info === "string" && info) return info;
    if (typeof message === "string" && message) return message;
  }
  return fallback;
}
