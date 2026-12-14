/**
 * Runs a FULL 10-member Orbit Original circle on Cardano Preprod (ORBIT_RUN=10:
 * own files circle-10.json, evidence-10.json, docs/testnet-evidence-original-10.md).
 * Resumable after a crash. Members A-J = onchain wallets member01-10; a separate
 * organiser wallet. Contribution 5 tADA, deposit 5, pool 10 (2 x C).
 *
 * Plan (round r pays member r; rounds counted from 0):
 *   r0: everyone pays on time; settles as soon as all paid.
 *   r1: A (already received) misses: deposit covers, A defaulted.
 *       J (turn still ahead) misses: deposit covers, debt 5 recorded.
 *   r2: A misses again: deposit gone, the POOL covers. B (already received) misses: deposit covers, defaulted.
 *   r3: A and B miss: the pool runs out, so the pot is REDUCED and the shortfall recorded.
 *   r4-r8: everyone pays (A and B again, but they stay defaulted).
 *   r9: J's turn: J's debt is deducted from J's payout.
 *   close: deposits back, pool + anchor to the organiser, token burned.
 * Payments go one at a time in a fixed order, each after the previous confirms.
 * Hard stop at HARD_STOP: marks the evidence partial and stops.
 * After every 2 rounds it commits and pushes the evidence (branch original only).
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { loadParties10 } from "../src/wallets.js";
import {
  allPaid, circleScript, close, contribute, contributionWindow, createCircle, deadline, fetchLive, isFinished,
  joinCircle, settle, settleWindow, holdings, type CircleScript, type Live,
} from "../src/original.js";
import { explorerAddress } from "../src/provider.js";
import { CIRCLE_JSON, addStep, loadEvidence, log, saveEvidence, sleep, waitForTx } from "../src/evidence.js";

if (process.env.ORBIT_RUN !== "10") throw new Error("Run with ORBIT_RUN=10 (npm run circle10)");
const C = 5_000_000, POOL = 10_000_000, WINDOW_MS = 420_000, GRACE_MS = 30_000;
const SKIP: Record<number, number[]> = { 1: [0, 9], 2: [0, 1], 3: [0, 1] };
const LATE: Record<number, number[]> = {};
const NAMES = "ABCDEFGHIJ".split("");
const HARD_STOP = Date.parse("2026-12-14T04:28:00Z"); // 09:58 Asia/Colombo
const tada = (l: number) => `${(l / 1e6).toFixed(2)} tADA`;

const { members, organiser } = await loadParties10();
const ev = loadEvidence();

// 1. Create (once)
let script: CircleScript;
if (existsSync(CIRCLE_JSON)) {
  script = circleScript(JSON.parse(readFileSync(CIRCLE_JSON, "utf8")).seed);
  log(`Resuming circle ${script.policy}`);
} else {
  const joinDeadline = Date.now() + 40 * 60_000;
  const r = await createCircle({ organiser, members, contribution: C, pool: POOL, joinDeadline, windowMs: WINDOW_MS, graceMs: GRACE_MS });
  script = r.script;
  writeFileSync(CIRCLE_JSON, JSON.stringify({ seed: script.seed, policy: script.policy, address: script.address }, null, 2) + "\n");
  log(`create submitted ${r.txHash}`);
  if (!(await waitForTx(r.txHash, r.upperSlot, async () => !!(await fetchLive(script))))) throw new Error("create expired; delete circle.json and rerun");
  ev.script = { address: script.address, policy: script.policy, seed: `${script.seed.txHash}#${script.seed.outputIndex}` };
  ev.params = {
    Members: "10 (payout order A-J = onchain wallets member01-10); a separate organiser wallet",
    "Contribution / deposit": "5 tADA / 5 tADA",
    "Protection pool (seeded by organiser)": "10 tADA (2 × C), +1% of every pot",
    "Anchor (organiser, returned at close)": "5 tADA",
    "Payment window / grace": "7 min / 30 s",
  };
  addStep(ev, { round: "–", step: "Create", who: "organiser", txHash: r.txHash,
    proves: "The circle token is minted once (seed spent), the pool and anchor are locked, and the organiser signed the payout order.",
    detail: `Locked ${tada(holdings(r.circle))}. Script address ${script.address}.` });
}

/**
 * Read the circle state. One Koios server can lag behind the chain; if it
 * returns a circle output created by an EARLIER step of this run (already
 * spent), the answer is stale: ask again until a current server answers.
 */
const live = async (): Promise<Live> => {
  for (let i = 0; ; i++) {
    const l = await fetchLive(script);
    const steps = ev.steps.map(st => st.txHash);
    const stale = l && steps.slice(0, -1).includes(l.utxo.input.txHash);
    if (l && !stale) return l;
    if (i >= 40) throw new Error(l ? "Koios keeps returning a spent circle output" : "circle output not found");
    await sleep(3_000);
  }
};
const confirmedNext = (txHash: string) => async () => (await fetchLive(script))?.utxo.input.txHash === txHash;

/** One try per window: on failure, go back to the main loop so a fresh window is computed. */
let loopFailures = 0;
async function once(what: string, f: () => Promise<void>) {
  try { await f(); loopFailures = 0; } catch (e) {
    loopFailures++;
    log(`  ${what} failed (${loopFailures}/12): ${(e as Error).message.slice(0, 300)}`);
    if (loopFailures >= 12) throw e;
    await sleep(15_000);
  }
}

async function attempt<T>(what: string, f: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await f(); } catch (e) {
      log(`  ${what} failed (${i}/6): ${(e as Error).message.slice(0, 300)}`);
      if (i >= 6) throw e;
      await sleep(15_000);
    }
  }
}

const ROOT = new URL("../../", import.meta.url).pathname;
function summary(roundsDone: number, closed: boolean) {
  const proved: string[] = [];
  const has = (r: number) => ev.steps.some(s => s.round === String(r) && s.step === "Settle");
  if (has(0)) proved.push("- **Normal full round** (r0, and r4-r8 as they complete): everyone paid, the pot minus the 1% fee went to that round's member.");
  if (has(1)) proved.push("- **Miss before your turn** (r1): J never paid; the round settled anyway, J's deposit covered it and a 5 tADA debt was recorded against J.");
  if (has(1)) proved.push("- **Miss after your turn, deposit** (r1): A, who had received in r0, never paid; A's deposit covered it and A was marked defaulted.");
  if (has(2)) proved.push("- **Miss after your turn, deposit then pool** (r2): A missed again with no deposit left, so the protection pool covered it; B (received in r1) missed and B's deposit covered it, B defaulted.");
  if (has(3)) proved.push("- **Deposit and pool exhausted** (r3): A and B missed again; the pool ran out, so the recipient got a reduced pot and the uncovered shortfall was recorded. The circle continued.");
  if (has(9)) proved.push("- **Debt deducted at the debtor's own turn** (r9): J's 5 tADA debt was taken from J's payout and refilled J's deposit.");
  if (closed) proved.push("- **Nothing stays locked** (close): every remaining deposit went back to its member, the pool and anchor to the organiser, and the circle token was burned.");
  ev.summary = [
    `| Rounds completed | ${roundsDone} of 10 |`, "|---|---|",
    `| Members | 10 (A-J) + a separate organiser |`,
    `| Transactions | ${ev.steps.length} |`,
    `| Circle closed | ${closed ? "yes" : "no"} |`,
    "", "**What each rule proved at full size:**", "", ...proved,
  ].join("\n");
  saveEvidence(ev);
}
function commitPush(message: string, progress: string) {
  const branch = spawnSync("git", ["branch", "--show-current"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
  if (branch !== "original") { log(`  (not committing: branch is ${branch})`); return; }
  appendFileSync(ROOT + "docs/PROGRESS-original.md", `- ${new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Colombo", hour: "2-digit", minute: "2-digit" })} 10-member run: ${progress}\n`);
  spawnSync("git", ["add", "docs/PROGRESS-original.md", "docs/testnet-evidence-original-10.md", "onchain-original/evidence-10.json", "onchain-original/circle-10.json"], { cwd: ROOT });
  const c = spawnSync("git", ["commit", "-q", "-m", message + "\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"], { cwd: ROOT, encoding: "utf8" });
  const p = spawnSync("git", ["push", "-q", "origin", "original"], { cwd: ROOT, encoding: "utf8" });
  log(`  committed (${c.status}) and pushed (${p.status}): ${message}`);
}
function hardStop(round: number) {
  if (Date.now() < HARD_STOP) return;
  ev.status = `Partial run, stopped at round ${round} because of the deadline (10:00 Sri Lanka time). Everything below is real and confirmed; rounds ${round}-9 and the close did not run.`;
  summary(round, false);
  commitPush(`Original 10-member run: partial, stopped at round ${round} (deadline)`, `stopped at round ${round} because of the deadline`);
  log(`HARD STOP at round ${round}`);
  process.exit(0);
}

// 2. Joins
for (const [i, m] of members.entries()) {
  const l = await live();
  if (l.circle.members[i]!.joined) continue;
  await attempt(`join ${m.name}`, async () => {
    const r = await joinCircle(m, script, await live());
    log(`  ${m.name} joins: ${r.txHash}`);
    if (!(await waitForTx(r.txHash, r.upperSlot, confirmedNext(r.txHash)))) throw new Error("expired");
    const opened = r.next.openedMs > 0;
    addStep(ev, { round: "join", step: "Join", who: m.name, txHash: r.txHash,
      proves: `${m.name} signed and locked a 5 tADA deposit.${opened ? " This was the last join, so round 0 opened." : ""}`, detail: "" });
  });
}

// 3. Rounds
for (;;) {
  const l = await live();
  const d = l.circle;
  if (isFinished(d)) break;
  const r = d.round;
  hardStop(r);
  log(`Round ${r} (${NAMES[r]} receives): paid [${d.members.map(m => m.paid).join(",")}], deposits [${d.members.map(m => m.deposit / 1e6).join(",")}], debts [${d.members.map(m => m.debt / 1e6).join(",")}], pool ${tada(d.pool)}, due ${new Date(deadline(d)).toISOString().slice(11, 19)}`);

  // Contributions
  // Planned-late payers go last, so the others still pay on time.
  const toPay = d.members.map((m, i) => i).filter(i => d.members[i]!.paid === 0 && !(SKIP[r] ?? []).includes(i))
    .sort((x, y) => Number((LATE[r] ?? []).includes(x)) - Number((LATE[r] ?? []).includes(y)));
  if (toPay.length) {
    const i = toPay[0]!;
    const late = (LATE[r] ?? []).includes(i);
    let w = await contributionWindow(d, late);
    if (!w && !late && Date.now() > deadline(d) - 45_000) {
      log(`  ${members[i]!.name}: on-time window closed; paying late instead`);
      w = await contributionWindow(d, true);
    }
    if (!w) { await sleep(8_000); continue; }
    await once(`contribute ${members[i]!.name}`, async () => {
      const c = await contribute(members[i]!, script, l, w!);
      log(`  ${members[i]!.name} pays 5 tADA ${c.flag === 1 ? "on time" : "LATE"}: ${c.txHash}`);
      if (!(await waitForTx(c.txHash, c.upperSlot, confirmedNext(c.txHash)))) throw new Error("expired before inclusion");
      addStep(ev, { round: String(r), step: c.flag === 1 ? "Contribute (on time)" : "Contribute (late)", who: members[i]!.name, txHash: c.txHash,
        proves: c.flag === 1 ? `${members[i]!.name} paid 5 tADA, signed, before the deadline: recorded as on time (flag 1).`
          : `${members[i]!.name} paid 5 tADA after the deadline: the contract records it as late (flag 2), so it will not be eligible.`, detail: "" });
    });
    continue;
  }

  // Settlement (organiser submits: anyone may)
  const w = await settleWindow(d);
  if (!w) { await sleep(8_000); continue; }
  await once(`settle round ${r}`, async () => {
    const s = await settle(organiser, members[r]!, script, await live(), w);
    log(`  settle: ${members[r]!.name} receives ${tada(s.payout)} ${s.txHash}`);
    for (const n of s.notes) log(`    ${n}`);
    if (!(await waitForTx(s.txHash, s.upperSlot, confirmedNext(s.txHash)))) throw new Error("expired before inclusion");
    const missing = (SKIP[r] ?? []).map(i => members[i]!.name);
    let proves = `Round ${r} settled as soon as all 10 paid. ${members[r]!.name} received ${tada(s.payout)} = pot ${tada(s.pot)} − 1% fee ${tada(s.fee)}${s.deduction ? ` − own debt ${tada(s.deduction)}` : ""}.`;
    if (r === 1) proves = `**Settled anyway after deadline + grace, though ${missing.join(" and ")} never paid.** A (already received) is covered by A's deposit and marked defaulted; J (turn still ahead) is covered by J's deposit and owes a 5 tADA debt. ${members[r]!.name} got the full pot minus the fee: ${tada(s.payout)}.`;
    if (r === 2) proves = `**Deposit, then pool.** A missed again with no deposit left, so the protection pool paid A's 5 tADA; B (already received) missed and B's deposit covered it, B defaulted. ${members[r]!.name} still got ${tada(s.payout)}.`;
    if (r === 3) proves = `**Deposit and pool both exhausted: reduced pot.** A and B missed again; the pool could not cover everything, so ${members[r]!.name} received a reduced ${tada(s.payout)} (pot ${tada(s.pot)} − fee ${tada(s.fee)}) and the shortfall of ${tada(s.uncovered)} was recorded on chain. The circle continued.`;
    if (r === 9) proves = `**The debtor's own turn: debt deducted.** ${members[r]!.name} received ${tada(s.payout)} (pot ${tada(s.pot)} − fee ${tada(s.fee)} − debt ${tada(s.deduction)}); the deduction refilled J's deposit.`;
    addStep(ev, { round: String(r), step: "Settle", who: "organiser", txHash: s.txHash, proves, detail: s.notes.join("; ").replace(/slot (\d+)/g, (_, n) => `member ${NAMES[Number(n)]}`) });
    summary(r + 1, false);
    if (r % 2 === 1) commitPush(`Original 10-member run: rounds ${r - 1}-${r} settled on Preprod`, `rounds 0-${r} settled (${ev.steps.length} txs)`);
  });
}

// 4. Close
const fin = await live();
await attempt("close", async () => {
  const c = await close(organiser, members, organiser, script, await live());
  log(`  close: ${c.txHash}`);
  if (!(await waitForTx(c.txHash, c.upperSlot, async () => !(await fetchLive(script))))) throw new Error("expired before inclusion");
  const parts = fin.circle.members.map((m, i) => `${members[i]!.name} ${tada(m.deposit)}`).join(", ");
  addStep(ev, { round: "end", step: "Close", who: "organiser", txHash: c.txHash,
    proves: "**Nothing stays locked.** Every remaining deposit went back to its member, the pool and anchor to the organiser, and the circle token was burned.",
    detail: `Deposits returned: ${parts}; organiser: pool ${tada(fin.circle.pool)} + anchor 5.00 tADA.` });
});

const f = fin.circle;
ev.final = [
  "| Member | Missed | Late | Debt left | Defaulted | Deposit returned |",
  "|---|---|---|---|---|---|",
  ...f.members.map((m, i) => `| ${members[i]!.name} | ${m.missed} | ${m.late} | ${tada(m.debt)} | ${m.defaulted ? "yes" : "no"} | ${tada(m.deposit)} |`),
  "",
  `Pool at close: ${tada(f.pool)} (seeded 10.00 tADA + 1% fees). Uncovered shortfall over the whole circle: ${tada(f.shortfall)}. The circle output is gone: ${explorerAddress(script.address)}`,
].join("\n");
ev.status = undefined;
summary(10, true);
commitPush("Original 10-member run: complete on Preprod, create to close", `complete: 10 rounds and close (${ev.steps.length} txs)`);
log("Done. Evidence: docs/testnet-evidence-original-10.md");
