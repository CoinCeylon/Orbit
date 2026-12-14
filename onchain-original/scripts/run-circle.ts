/**
 * Runs a real 4-member Orbit Original circle on Cardano Preprod. Resumable:
 * after a crash or restart it reads the live circle from the chain and
 * carries on from there.
 *
 * Plan (payout order A, B, C, D; contribution 5 tADA; deposit 5; pool 10):
 *   round 0 (A receives): everyone pays on time; settled as soon as all paid.
 *   round 1 (B receives): D, whose turn is still ahead, never pays.
 *            It still settles after deadline + grace: D's deposit covers, debt 5 recorded.
 *   round 2 (C receives): A, who already received, never pays: A's deposit
 *            covers, A is marked defaulted. C pays LATE (after the deadline).
 *   round 3 (D receives): everyone pays (A on time, but A is defaulted).
 *            D's debt is deducted from D's payout and refills D's deposit.
 *   close: every remaining deposit back, pool + anchor to the organiser, token burned.
 * The organiser (not a member) submits every settlement and the close: anyone can.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadParties, type Party } from "../src/wallets.js";
import {
  allPaid, circleScript, close, contribute, contributionWindow, createCircle, deadline, fetchLive, isFinished,
  joinCircle, settle, settleWindow, holdings, type CircleScript, type Live,
} from "../src/original.js";
import { explorerAddress } from "../src/provider.js";
import { CIRCLE_JSON, addStep, loadEvidence, log, saveEvidence, sleep, waitForTx } from "../src/evidence.js";

const C = 5_000_000, POOL = 10_000_000, WINDOW_MS = 180_000, GRACE_MS = 30_000;
const SKIP: Record<number, number[]> = { 1: [3], 2: [0] };
const LATE: Record<number, number[]> = { 2: [2] };
const NAMES = ["A", "B", "C", "D"];
const tada = (l: number) => `${(l / 1e6).toFixed(2)} tADA`;

const { members, organiser } = await loadParties();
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
    Members: "4 (payout order A, B, C, D = onchain wallets member01-04); organiser = member10",
    "Contribution / deposit": "5 tADA / 5 tADA",
    "Protection pool (seeded by organiser)": "10 tADA (2 × C), +1% of every pot",
    "Anchor (organiser, returned at close)": "5 tADA",
    "Payment window / grace": "3 min / 30 s",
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
  log(`Round ${r} (${NAMES[r]} receives): paid [${d.members.map(m => m.paid).join(",")}], deposits [${d.members.map(m => m.deposit / 1e6).join(",")}], debts [${d.members.map(m => m.debt / 1e6).join(",")}], pool ${tada(d.pool)}, due ${new Date(deadline(d)).toISOString().slice(11, 19)}`);

  // Contributions
  // Planned-late payers go last, so the others still pay on time.
  const toPay = d.members.map((m, i) => i).filter(i => d.members[i]!.paid === 0 && !(SKIP[r] ?? []).includes(i))
    .sort((x, y) => Number((LATE[r] ?? []).includes(x)) - Number((LATE[r] ?? []).includes(y)));
  if (toPay.length) {
    const i = toPay[0]!;
    const late = (LATE[r] ?? []).includes(i);
    let w = await contributionWindow(d, late);
    if (!w && !late && Date.now() > deadline(d) - 90_000) {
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
    let proves = `Round ${r} settled by the organiser (not a member: anyone can). ${members[r]!.name} received ${tada(s.payout)} = pot ${tada(s.pot)} − 1% fee ${tada(s.fee)}${s.deduction ? ` − own debt ${tada(s.deduction)}` : ""}.`;
    if (r === 1) proves = `**A member who had NOT yet received never paid, and the round still settled.** ${missing.join(", ")}'s deposit covered the 5 tADA and a 5 tADA debt was recorded against them; ${members[r]!.name} still got the full pot minus the fee (${tada(s.payout)}).`;
    if (r === 2) proves = `**A member who HAD already received never paid.** ${missing.join(", ")}'s deposit covered it and they were marked defaulted. ${members[r]!.name} got ${tada(s.payout)}. The round settled after deadline + grace without anyone's help.`;
    if (r === 3) proves = `**The debtor's turn: their debt was deducted from their payout.** ${members[r]!.name} received ${tada(s.payout)} (pot ${tada(s.pot)} − fee ${tada(s.fee)} − debt ${tada(s.deduction)}); the deduction refilled their deposit.`;
    addStep(ev, { round: String(r), step: "Settle", who: "organiser", txHash: s.txHash, proves, detail: s.notes.join("; ") });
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
saveEvidence(ev);
log("Done. Evidence: docs/testnet-evidence-original.md");
