/**
 * Runs one full Orbit circle on Cardano Preprod: open -> 10 rounds -> close.
 *
 * Resumable: the script reads the circle's state from the chain and decides
 * the next step from it, so if it stops (network, laptop sleep) just run it
 * again. The circle's seed/policy are kept in onchain/circle.json.
 *
 * Scenario (10 members, 5 tADA each per round, pot 50 tADA):
 *   - every round: members pay on time, then the round's recipient settles
 *   - round 3: member01 (already paid out in round 1) skips; the reserve covers 5 tADA
 *   - round 4: member02 pays late (after the deadline); still counts, flagged late
 *   - round 10: the final settlement burns the ORBIT token and returns reserve + bond
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadMembers, type Member } from "../src/wallets.js";
import { explorerTx } from "../src/provider.js";
import {
  SIZE, CONTRIBUTION, POT, contribute, contributionWindow, coveredAmount, dueMs, fetchLive, minimumReserve,
  msToSlot, nowSlot, openCircle, tipSlot, orbitScript, settle, settleWindow, slotToMs, stateLovelace,
  type Live, type OrbitScript,
} from "../src/orbit.js";
import { CIRCLE_JSON, addStep, loadEvidence, log, saveEvidence, sleep, waitForTx } from "../src/evidence.js";

const BOND = 2_000_000;
const RESERVE = 135_000_000; // floor peaks at 125 tADA in round 5 (5 x 5 x 5), plus 5 for the covered miss, plus 5 spare
const PAYMENT_WINDOW_MS = 7 * 60_000; // time to collect 10 sequential payments (~30 s each on Preprod)
const GRACE_MS = 0;
const AGREEMENT = "Orbit Preprod demo circle: 10 members, 5 tADA per round, pot 50 tADA, payout order = member01..member10, funder member10.";
const SKIP: Record<number, number[]> = { 3: [1] }; // round -> slots that do not pay
const LATE: Record<number, number[]> = { 4: [2] }; // round -> slots that pay after the deadline

const members = await loadMembers();
const funder = members[SIZE - 1]!;
const evidence = loadEvidence();
const tada = (l: number) => `${(l / 1e6).toFixed(l % 1e6 ? 2 : 0)} tADA`;
const flagName = (f: number) => (f === 1 ? "on time" : f === 2 ? "late" : "not paid");

/** Wait for a tx, and for Koios to show the state UTxO it created (or that the state is gone). */
async function confirm(script: OrbitScript, txHash: string, upperSlot: number, stateGone = false) {
  log(`  submitted ${explorerTx(txHash)}`);
  const ok = await waitForTx(txHash, upperSlot, async () => {
    const live = await fetchLive(script);
    return stateGone ? !live : live?.utxo.input.txHash === txHash;
  });
  if (ok) log("  confirmed");
  else log("  expired before it reached a block: rebuilding");
  return ok;
}

async function waitUntilSlot(slot: number, why: string) {
  const s = slot - nowSlot();
  if (s > 0) {
    log(`  waiting ${s} s ${why}`);
    await sleep(s * 1000 + 1500);
  } else {
    await sleep(5000); // the clock has passed it; wait for a block to move the chain tip there
  }
}

// ---------------------------------------------------------------------------
// Open (once)
// ---------------------------------------------------------------------------
let script: OrbitScript;
if (!existsSync(CIRCLE_JSON)) {
  log(`Opening the circle: ${funder.name} spends a seed UTxO, mints the ORBIT token and locks bond ${tada(BOND)} + reserve ${tada(RESERVE)}; all 10 members sign.`);
  for (;;) {
    const opened = await openCircle({ members, funder, bond: BOND, reserve: RESERVE, paymentWindowMs: PAYMENT_WINDOW_MS, graceMs: GRACE_MS, agreement: AGREEMENT });
    script = opened.script;
    writeFileSync(CIRCLE_JSON, JSON.stringify({ seed: script.seed, policy: script.policy, address: script.address }, null, 2) + "\n");
    Object.assign(evidence, {
      policy: script.policy,
      scriptAddress: script.address,
      seed: `${script.seed.txHash}#${script.seed.outputIndex}`,
      settings: {
        Members: "10 (the validator requires exactly 10, all signing the opening)",
        "Contribution / pot": `${tada(CONTRIBUTION)} per member per round / ${tada(POT)}`,
        "Bond / starting reserve": `${tada(BOND)} / ${tada(RESERVE)} (funder: member10)`,
        "Payment window / grace": `${PAYMENT_WINDOW_MS / 60000} min / ${GRACE_MS / 1000} s`,
        "Agreement hash": `sha256("${AGREEMENT}") = \`${opened.state.agreementHash}\``,
      },
      members: members.map(m => ({ slot: m.slot, name: m.name, address: m.address, pkh: m.pkh, role: m.slot === SIZE ? "funder + recipient of round 10" : `recipient of round ${m.slot}` })),
    });
    saveEvidence(evidence);
    if (await confirm(script, opened.txHash, opened.upperSlot)) {
      addStep(evidence, { round: 1, step: "Open", who: funder.name + " + all 10 sign", detail: `Minted the ORBIT state token; locked bond ${tada(BOND)} + reserve ${tada(RESERVE)}. Round 1 opens at the tx's upper validity bound.`, txHash: opened.txHash });
      break;
    }
    // Expired: the seed was not spent, so the same seed (and policy) is reused.
  }
} else {
  const c = JSON.parse(readFileSync(CIRCLE_JSON, "utf8"));
  script = orbitScript(c.seed);
  if (script.policy !== c.policy) throw new Error("circle.json policy does not match the script");
  log(`Resuming circle ${script.policy}`);
}

// ---------------------------------------------------------------------------
// Rounds
// ---------------------------------------------------------------------------
const bySlot = (slot: number) => members[slot - 1]!;

let failures = 0;
for (;;) {
  try {
    if (await step()) break;
    failures = 0;
  } catch (e) {
    // Usually a Koios backend that has not caught up yet ("input already spent"),
    // or a transient network error. The state on chain is the truth: wait, re-read, retry.
    failures++;
    log(`  error (${failures}/6): ${(e as Error).message.slice(0, 400)}`);
    if (failures >= 6) throw e;
    await sleep(20_000);
  }
}
log("Done. Evidence: docs/testnet-evidence.md");

/** One step of the circle. Returns true when the circle is closed. */
async function step(): Promise<boolean> {
  const live: Live | undefined = await fetchLive(script);
  if (!live) {
    if (!evidence.steps.some(s => s.step === "Open")) throw new Error("No ORBIT state on chain and no confirmed Open step: the opening tx never confirmed. Delete onchain/circle.json and run again.");
    if (!evidence.steps.some(s => s.step.startsWith("Settle + close"))) throw new Error("ORBIT state not visible yet (Koios lag?)");
    log("The ORBIT state UTxO is gone: the circle is closed.");
    return true;
  }
  const s = live.state;
  const round = s.round;
  const skip = SKIP[round] ?? [];
  const late = LATE[round] ?? [];
  log(`Round ${round}: recipient ${bySlot(round).name}; state holds ${tada(stateLovelace(s))} (reserve ${tada(s.reserve)}, floor ${tada(minimumReserve(round))}); payments [${s.payments.join(",")}]; due ${new Date(dueMs(s)).toISOString().slice(11, 19)}`);

  // 1. On-time payments, in payout order.
  const tip = await tipSlot();
  const onTimeNext = members.find(m => s.payments[m.slot - 1] === 0 && !skip.includes(m.slot) && !late.includes(m.slot));
  if (onTimeNext) {
    const w = contributionWindow(s, false, tip);
    if (!w) {
      if (tip < msToSlot(s.openedMs)) {
        await waitUntilSlot(msToSlot(s.openedMs), `for round ${round} to open`);
        return false;
      }
      // Missed the on-time window: pay late instead (recorded honestly as late).
      log(`  ${onTimeNext.name}: on-time window closed; paying late instead`);
      late.push(onTimeNext.slot);
      LATE[round] = late;
      return false;
    }
    log(`  ${onTimeNext.name} pays ${tada(CONTRIBUTION)} (on time)`);
    const r = await contribute(onTimeNext, script, live, w);
    if (await confirm(script, r.txHash, r.upperSlot)) {
      addStep(evidence, { round, step: "Contribute", who: onTimeNext.name, detail: `Paid ${tada(CONTRIBUTION)} ${flagName(r.flag)} (flag ${r.flag})`, txHash: r.txHash });
    }
    return false;
  }

  // 2. Late payments: only after the deadline has passed.
  const lateNext = members.find(m => s.payments[m.slot - 1] === 0 && late.includes(m.slot));
  if (lateNext) {
    const w = contributionWindow(s, true, tip);
    if (!w) {
      await waitUntilSlot(msToSlot(dueMs(s)) + 1, `until the round ${round} deadline passes (late payment)`);
      return false;
    }
    log(`  ${lateNext.name} pays ${tada(CONTRIBUTION)} LATE (after the deadline)`);
    const r = await contribute(lateNext, script, live, w);
    if (await confirm(script, r.txHash, r.upperSlot)) {
      addStep(evidence, { round, step: "Contribute (late)", who: lateNext.name, detail: `Paid ${tada(CONTRIBUTION)} after the deadline: counts toward the pot, flagged late (flag ${r.flag})`, txHash: r.txHash });
    }
    return false;
  }

  // 3. Settle.
  const w = settleWindow(s, tip);
  if (!w) {
    await waitUntilSlot(msToSlot(dueMs(s) + s.graceMs - 1) + 1, `until round ${round} can settle (deadline + grace)`);
    return false;
  }
  const draw = coveredAmount(s);
  if (draw === null) throw new Error(`Round ${round} cannot settle: payments [${s.payments.join(",")}], reserve ${tada(s.reserve)}`);
  const recipient = bySlot(round);
  const missed = s.payments.map((p, i) => (p === 0 ? bySlot(i + 1).name : null)).filter(Boolean);
  const final = round === SIZE;
  log(`  ${recipient.name} settles round ${round}: pot ${tada(POT)}${draw ? `, reserve covers ${tada(draw)} for ${missed.join(", ")}` : ""}${final ? ", burns the token, returns reserve + bond" : ""}`);
  const r = await settle(recipient, recipient, funder, script, live, w);
  if (await confirm(script, r.txHash, r.upperSlot, final)) {
    const flags = s.payments.map((p, i) => `${i + 1}:${p}`).join(" ");
    let detail = `Paid the ${tada(POT)} pot to ${recipient.name}. Payment flags [${flags}].`;
    if (draw) detail += ` Reserve covered ${tada(draw)} for ${missed.join(", ")} (reserve ${tada(s.reserve)} → ${tada(s.reserve - draw)}).`;
    if (final) detail += ` ORBIT token burned; ${tada(r.returned)} (unused reserve + bond) returned to the funder.`;
    else detail += ` Round ${round + 1} opens at ${new Date(slotToMs(w.upperSlot)).toISOString().slice(11, 19)} UTC.`;
    addStep(evidence, { round, step: final ? "Settle + close (burn)" : draw ? "Settle (reserve covers a miss)" : "Settle", who: recipient.name, detail, txHash: r.txHash });
  }
  return false;
}
