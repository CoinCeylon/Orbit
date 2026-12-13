/**
 * Runs the project's read-only checker (scripts/preprod-check.mjs, Koios) on the
 * REAL settlement transactions of the circle, and records the results in
 * docs/testnet-evidence.md:
 *   - an on-time member                      -> expected eligible: true  (exit 0)
 *   - the member whose miss the reserve covered -> expected eligible: false (exit 2)
 *   - the member who paid late                -> expected eligible: false (exit 2)
 * The checker needs 6 confirmations, so this waits for them first.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { confirmations } from "../../lib/koios.mjs";
import { loadMembers } from "../src/wallets.js";
import { loadEvidence, saveEvidence, log, sleep, type Check } from "../src/evidence.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const evidence = loadEvidence();
if (!evidence.policy) throw new Error("No circle in onchain/evidence.json: run npm run circle first");
const members = await loadMembers();
const settlement = (round: number) => {
  const s = evidence.steps.find(x => x.round === round && x.step.startsWith("Settle"));
  if (!s) throw new Error(`No settlement for round ${round} in the evidence yet`);
  return s;
};

const cases = [
  { round: 3, slot: 2, title: "On-time member is eligible (member02, round 3 settlement)", expected: 'eligible: true, exit code 0 (member02 paid round 3 on time)', want: 0 },
  { round: 3, slot: 1, title: "Reserve-covered member is not eligible (member01, round 3 settlement)", expected: "eligible: false, exit code 2 (member01 did not pay round 3; the reserve covered it)", want: 2 },
  { round: 4, slot: 2, title: "Late member is not eligible (member02, round 4 settlement)", expected: "eligible: false, exit code 2 (member02 paid round 4 after the deadline)", want: 2 },
];

const checks: Check[] = [];
for (const c of cases) {
  const tx = settlement(c.round).txHash;
  while ((await confirmations(tx)) < 6) {
    log(`waiting for 6 confirmations of ${tx.slice(0, 12)}…`);
    await sleep(20_000);
  }
  const address = members[c.slot - 1]!.address;
  const r = spawnSync(process.execPath, ["scripts/preprod-check.mjs", tx, address, String(c.slot)], {
    cwd: ROOT,
    env: { ...process.env, ORBIT_CARDANO_POLICY: evidence.policy },
    encoding: "utf8",
  });
  const output = (r.stdout + r.stderr).trim();
  const ok = r.status === c.want;
  log(`${ok ? "OK  " : "FAIL"} ${c.title}: ${output} (exit ${r.status})`);
  checks.push({
    title: c.title,
    command: `ORBIT_CARDANO_POLICY=${evidence.policy} node scripts/preprod-check.mjs ${tx} ${address} ${c.slot}`,
    output,
    exitCode: r.status ?? -1,
    expected: c.expected,
    ok,
  });
}
evidence.checks = checks;
saveEvidence(evidence);
if (checks.some(c => !c.ok)) process.exitCode = 1;
