/**
 * Runs ../scripts/preprod-check-original.mjs (read-only, Koios) on the REAL
 * settlement transactions of the Original circle and records the results:
 *   B, round 0, paid on time           -> eligible     (exit 0)
 *   D, round 1, never paid (missed)    -> not eligible (exit 2)
 *   C, round 2, paid late              -> not eligible (exit 2)
 *   A, round 3, on time but defaulted  -> not eligible (exit 2)
 *   B, round 3, on time                -> eligible     (exit 0)
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { confirmations } from "../../lib/koios.mjs";
import { loadParties, loadParties10 } from "../src/wallets.js";
import { RUN10, loadEvidence, saveEvidence, log, sleep, type Check } from "../src/evidence.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const ev = loadEvidence();
if (!ev.script) throw new Error("No circle yet: run npm run circle first");
const policy = ev.script.policy;
const { members } = RUN10 ? await loadParties10() : await loadParties();
const settlement = (round: number) => {
  const s = ev.steps.find(x => x.round === String(round) && x.step === "Settle");
  if (!s) throw new Error(`No settlement for round ${round} yet`);
  return s.txHash;
};
// 10-member run (ORBIT_RUN=10): two on-time payments, one missed, one defaulted.
const cases10 = [
  { round: 0, slot: 2, title: "On-time payment is eligible (member B, round 0)", expected: "eligible: true, exit 0", want: 0 },
  { round: 4, slot: 3, title: "On-time payment is eligible (member C, round 4)", expected: "eligible: true, exit 0", want: 0 },
  { round: 1, slot: 10, title: "Missed payment is not eligible (member J, round 1: never paid, debt recorded)", expected: "eligible: false (missed), exit 2", want: 2 },
  { round: 4, slot: 1, title: "Defaulted member is not eligible (member A, round 4: paid, but defaulted since round 1)", expected: "eligible: false (defaulted), exit 2", want: 2 },
];
const cases4 = [
  { round: 0, slot: 2, title: "On-time payment is eligible (member B, round 0)", expected: "eligible: true, exit 0", want: 0 },
  { round: 0, slot: 4, title: "Late payment is not eligible (member D, round 0: landed after the deadline)", expected: "eligible: false (late), exit 2", want: 2 },
  { round: 1, slot: 4, title: "Missed payment is not eligible (member D, round 1: never paid, debt recorded)", expected: "eligible: false (missed), exit 2", want: 2 },
  { round: 2, slot: 3, title: "Late payment is not eligible (member C, round 2: paid after the deadline)", expected: "eligible: false (late), exit 2", want: 2 },
  { round: 3, slot: 1, title: "Defaulted member is not eligible even when on time (member A, round 3)", expected: "eligible: false (defaulted), exit 2", want: 2 },
];
const cases = RUN10 ? cases10 : cases4;
const only = process.argv[2] ? Number(process.argv[2]) : undefined;
const checks: Check[] = ev.checks ?? [];
for (const c of cases) {
  if (only !== undefined && c.round !== only) continue;
  let tx: string;
  try { tx = settlement(c.round); } catch (e) { log(`skip: ${(e as Error).message}`); continue; }
  while ((await confirmations(tx)) < 6) { log(`waiting for 6 confirmations of ${tx.slice(0, 12)}…`); await sleep(20_000); }
  const address = members[c.slot - 1]!.address;
  const r = spawnSync(process.execPath, ["scripts/preprod-check-original.mjs", tx, address, String(c.slot)], {
    cwd: ROOT, env: { ...process.env, ORBIT_ORIGINAL_POLICY: policy }, encoding: "utf8",
  });
  const output = (r.stdout + r.stderr).trim();
  const ok = r.status === c.want;
  log(`${ok ? "OK  " : "FAIL"} ${c.title}: ${output} (exit ${r.status})`);
  const check = { title: c.title, command: `ORBIT_ORIGINAL_POLICY=${policy} node scripts/preprod-check-original.mjs ${tx} ${address} ${c.slot}`, output, exitCode: r.status ?? -1, expected: c.expected, ok };
  const at = checks.findIndex(x => x.title === c.title);
  if (at >= 0) checks[at] = check; else checks.push(check);
}
ev.checks = cases.map(c => checks.find(x => x.title === c.title)).filter((x): x is Check => !!x);
saveEvidence(ev);
if (ev.checks.some(c => !c.ok)) process.exitCode = 1;
