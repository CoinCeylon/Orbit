import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ORBIT_DB_MEMORY = "1";
process.env.ORBIT_DATA_DIR = await mkdtemp(join(tmpdir(), "orbit-circles-"));
const { database } = await import("../lib/db");
const {
  acceptTerms, acceptedTerms, activateCircle, circlePage, contribute, createCircle,
  createInvite, createSample, invitation, joinCircle, openDispute, settleRound,
} = await import("../lib/circles");
const { createReceipt, verifyDemoReceipt, revokeReceipt } = await import("../lib/receipts");
const { publishTerms, resolveDispute, readVideoId } = await import("../lib/admin");
const { inspectRound, qualifies, settleOriginal } = await import("../lib/rules");
const { query, close } = await database();

before(async () => {
  for (let i = 1; i <= 11; i++) {
    await query("INSERT INTO orbit_user(id,name,email,email_verified,role,two_factor_enabled) VALUES ($1,$2,$3,true,$4,$5)",
      ["u" + i, "Test account " + i, "member" + i + "@orbit.example", i === 11 ? "admin" : "member", i === 11]);
    await acceptTerms("u" + i, 1);
  }
});
after(close);

test("a member who never pays before their turn: the round still settles and a debt is recorded", async () => {
  const id = await createSample("u1", "waiting");
  const circle = await circlePage(id, "u1");
  assert(circle);
  const current = circle.rounds.find(r => r.number === 9)!;
  // Member 10 never paid, but after the grace period the round is ready: nothing waits.
  assert.equal(inspectRound(current, circle.payments).status, "ready");
  assert.equal(circle.payments.length, 9);
  assert.equal(await circlePage(id, "u2"), null);
  await assert.rejects(contribute(id, "u2", 9), /unavailable/);
  await settleRound(id, "u1", 9);
  const after = await circlePage(id, "u1");
  assert.equal(after?.circle.current_round, 10);
  const m10 = after!.members.find(m => m.slot === 10)!;
  assert.deepEqual([m10.deposit, m10.debt, m10.missed, m10.defaulted], [0, 5, 1, false]);
  const [payout] = await query<{ amount: number }>("SELECT amount FROM payout WHERE circle_id=$1 AND round_number=9", [id]);
  assert.equal(payout.amount, 49); // full pot 50 - 1 fee: the recipient does not lose
  assert.equal(after?.circle.reserve, 11); // pool 10 + fee 1
  await assert.rejects(settleRound(id, "u1", 9), /no longer/);
  const token = await createReceipt("u1", id, 9);
  assert.equal(await verifyDemoReceipt(token), true);
  const [receipt] = await query<{ id: string }>("SELECT id FROM demo_receipt WHERE circle_id=$1", [id]);
  await assert.rejects(revokeReceipt("u2", receipt.id), /unavailable/);
  await revokeReceipt("u1", receipt.id);
  assert.equal(await verifyDemoReceipt(token), false);
});

test("the debt is deducted at the debtor's own turn and refills their deposit", () => {
  const books = Array.from({ length: 10 }, (_, i) => ({ slot: i + 1, deposit: 5, debt: 0, missed: 0, defaulted: false }));
  books[9] = { slot: 10, deposit: 0, debt: 5, missed: 1, defaulted: false };
  const all = new Set(books.map(b => b.slot));
  const r = settleOriginal(10, all, books, 11);
  assert.equal(r.payout, 44); // 50 - 1 fee - 5 debt
  assert.deepEqual(r.books[9], { slot: 10, deposit: 5, debt: 0, missed: 1, defaulted: false });
});

test("a member who already received and misses: deposit covers it, marked defaulted", async () => {
  const id = await createSample("u2", "covered");
  await settleRound(id, "u2", 9);
  const page = await circlePage(id, "u2");
  const m1 = page!.members.find(m => m.slot === 1)!;
  assert.deepEqual([m1.deposit, m1.defaulted], [0, true]);
  assert.equal(page?.circle.reserve, 11); // the pool was not needed; +1 fee
  const [covered] = await query<{ timing: string }>("SELECT timing FROM contribution WHERE circle_id=$1 AND round_number=9 AND slot=1", [id]);
  assert.equal(covered.timing, "covered");
  const [payout] = await query<{ amount: number; recipient: number }>("SELECT amount,recipient FROM payout WHERE circle_id=$1 AND round_number=9", [id]);
  assert.deepEqual(payout, { amount: 49, recipient: 9 });
});

test("deposit and pool both used up: reduced pot, shortfall recorded, still settles", async () => {
  const id = await createSample("u3", "short");
  await settleRound(id, "u3", 9);
  const page = await circlePage(id, "u3");
  const [payout] = await query<{ amount: number }>("SELECT amount FROM payout WHERE circle_id=$1 AND round_number=9", [id]);
  assert.equal(payout.amount, 44); // pot 45 - 1 fee
  assert.equal(page?.circle.shortfall, 5);
  assert.equal(page?.circle.current_round, 10);
});

test("the pool covers a miss once the member's deposit is gone", () => {
  const books = Array.from({ length: 10 }, (_, i) => ({ slot: i + 1, deposit: 5, debt: 0, missed: 0, defaulted: false }));
  books[0] = { ...books[0], deposit: 0, defaulted: true };
  const paid = new Set(books.slice(1).map(b => b.slot));
  const r = settleOriginal(9, paid, books, 10);
  assert.deepEqual(r.covers, [{ slot: 1, fromDeposit: 0, fromPool: 5, uncovered: 0, turnAhead: false }]);
  assert.equal(r.pool, 6); // 10 - 5 + 1 fee
  assert.equal(r.payout, 49);
});

test("settlement is never blocked: only timing decides, never who paid", () => {
  const now = new Date();
  const hour = 3_600_000;
  const open = { number: 3, due_at: new Date(+now + hour), grace_until: new Date(+now + 2 * hour), settled_at: null };
  const past = { number: 3, due_at: new Date(+now - 2 * hour), grace_until: new Date(+now - hour), settled_at: null };
  const nobody: { slot: number; timing: "on_time"; amount: number }[] = [];
  const everyone = Array.from({ length: 10 }, (_, i) => ({ slot: i + 1, timing: "on_time" as const, amount: 5 }));
  assert.equal(inspectRound(open, nobody, now).status, "collecting");
  assert.equal(inspectRound(open, everyone, now).status, "ready");
  assert.equal(inspectRound(past, nobody, now).status, "ready");
});

test("only on-time payments by members who are not defaulted qualify", () => {
  const settled = new Date();
  assert.equal(qualifies("on_time", settled), true);
  assert.equal(qualifies("on_time", settled, true), false);
  assert.equal(qualifies("late", settled), false);
  assert.equal(qualifies("covered", settled), false);
  assert.equal(qualifies("on_time", null), false);
});

test("early payout slots need a verified receipt; invites bind the agreement", async () => {
  const id = await createCircle("u1", { name: "Test circle", hours: 24, grace: 2 });
  // u1 has no live receipt (revoked above), so the organiser takes the last slot.
  let page = await circlePage(id, "u1");
  assert.equal(page?.member.slot, 10);
  await assert.rejects(activateCircle(id, "u1"), /ten members/);
  const link = await createInvite(id, "u1", 1);
  const invite = await invitation(link);
  assert(invite);
  await assert.rejects(joinCircle(link, "u2", invite.agreement_hash, 1), /verified on-time receipt/);
  // Members 2-6 earn a receipt in a practice circle first.
  for (let i = 2; i <= 6; i++) {
    const sample = await createSample("u" + i, "covered");
    await createReceipt("u" + i, sample, 8);
  }
  await assert.rejects(joinCircle(link, "u2", "wrong", 1), /agreement/);
  await joinCircle(link, "u2", invite.agreement_hash, 1);
  await assert.rejects(joinCircle(link, "u3", invite.agreement_hash, 1), /expired or was used/);
  for (let slot = 2; slot <= 9; slot++) {
    const token = await createInvite(id, "u1", slot);
    await joinCircle(token, "u" + (slot + 1), invite.agreement_hash, 1);
  }
  await activateCircle(id, "u1");
  page = await circlePage(id, "u2");
  assert.equal(page?.circle.state, "active");
  assert.equal(page?.members.length, 10);
  assert.equal(Object.hasOwn(page!.members[0], "user_id"), false);
  await openDispute("u2", id, "Round concern", "A fictional dispute for the test.");
  const [row] = await query<{ id: string }>("SELECT id FROM dispute WHERE circle_id=$1", [id]);
  await assert.rejects(resolveDispute("u1", row.id, "Member cannot resolve"), /administrator/);
  await resolveDispute("u11", row.id, "Issue checked and resolved.");
  assert.equal((await circlePage(id, "u2"))?.disputes[0].status, "resolved");
});

test("terms publication preserves past acceptance and checks access", async () => {
  await assert.rejects(publishTerms("u1", "Another version", "A regular member cannot publish changes."), /administrator/);
  await publishTerms("u11", "Updated terms", "The agreed practice circle still uses its original rules.");
  assert.deepEqual(await acceptedTerms("u1"), { version: 2, accepted: false });
  await assert.rejects(acceptTerms("u1", 1), /changed/);
  await acceptTerms("u1", 2);
  assert.equal((await acceptedTerms("u1")).accepted, true);
});

test("video content accepts supported IDs without arbitrary embed hosts", () => {
  const id = "nIb5EcAqmR0";
  assert.equal(readVideoId("https://youtu.be/" + id), id);
  assert.equal(readVideoId("https://www.youtube.com/watch?v=" + id), id);
  assert.equal(readVideoId("https://www.youtube.com.example/watch?v=" + id), null);
  assert.equal(readVideoId("javascript:alert(1)"), null);
});
