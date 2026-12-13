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
  createInvite, createSample, fundReserve, invitation, joinCircle, openDispute, settleRound,
} = await import("../lib/circles");
const { createReceipt, verifyDemoReceipt, revokeReceipt } = await import("../lib/receipts");
const { publishTerms, resolveDispute, readVideoId } = await import("../lib/admin");
const { inspectRound } = await import("../lib/rules");
const { query, close } = await database();

before(async () => {
  for (let i = 1; i <= 11; i++) {
    await query("INSERT INTO orbit_user(id,name,email,email_verified,role,two_factor_enabled) VALUES ($1,$2,$3,true,$4,$5)",
      ["u" + i, "Test account " + i, "member" + i + "@orbit.example", i === 11 ? "admin" : "member", i === 11]);
    await acceptTerms("u" + i, 1);
  }
});
after(close);

test("a missing payout recipient keeps the deposits locked, then a late contribution resumes the circle", async () => {
  const id = await createSample("u1", "waiting");
  const circle = await circlePage(id, "u1");
  assert(circle);
  const current = circle.rounds.find(r => r.number === 9)!;
  assert.equal(inspectRound(current, circle.payments, circle.circle.reserve).status, "missing");
  assert.equal(circle.payments.length, 9);
  assert.equal(await circlePage(id, "u2"), null);
  await assert.rejects(settleRound(id, "u1", 9), /cannot settle/);
  await assert.rejects(contribute(id, "u2", 9), /unavailable/);
  const retry = await Promise.allSettled([contribute(id, "u1", 9), contribute(id, "u1", 9)]);
  assert.equal(retry.filter(r => r.status === "fulfilled").length, 1);
  await settleRound(id, "u1", 9);
  assert.equal((await circlePage(id, "u1"))?.circle.current_round, 10);
  await assert.rejects(settleRound(id, "u1", 9), /no longer/);
  await assert.rejects(createReceipt("u1", id, 9), /on-time/);
  const token = await createReceipt("u1", id, 8);
  assert.equal(await verifyDemoReceipt(token), true);
  const [receipt] = await query<{ id: string }>("SELECT id FROM demo_receipt WHERE circle_id=$1", [id]);
  await assert.rejects(revokeReceipt("u2", receipt.id), /unavailable/);
  await revokeReceipt("u1", receipt.id);
  assert.equal(await verifyDemoReceipt(token), false);
});

test("reserve draw is atomic and preserves the required 45 tADA", async () => {
  const id = await createSample("u2", "covered");
  await settleRound(id, "u2", 9);
  assert.equal((await circlePage(id, "u2"))?.circle.reserve, 45);
  const [covered] = await query<{ timing: string }>("SELECT timing FROM contribution WHERE circle_id=$1 AND round_number=9 AND slot=1", [id]);
  assert.equal(covered.timing, "covered");
  const [payout] = await query<{ amount: number; recipient: number }>("SELECT amount,recipient FROM payout WHERE circle_id=$1 AND round_number=9", [id]);
  assert.deepEqual(payout, { amount: 50, recipient: 9 });
});

test("a funded pot still needs the minimum reserve", async () => {
  const id = await createSample("u3", "short");
  await assert.rejects(settleRound(id, "u3", 1), /cannot settle/);
  await assert.rejects(fundReserve(id, "u2", 5), /unavailable/);
  await fundReserve(id, "u3", 5);
  await settleRound(id, "u3", 1);
  assert.equal((await circlePage(id, "u3"))?.circle.reserve, 45);
});

test("invites bind the accepted agreement and only ten accepted slots can activate", async () => {
  const id = await createCircle("u1", { name: "Test circle", hours: 24, grace: 2, funder: 1 });
  await assert.rejects(activateCircle(id, "u1"), /ten members/);
  const link = await createInvite(id, "u1", 2);
  const invite = await invitation(link);
  assert(invite);
  await assert.rejects(joinCircle(link, "u2", "wrong", 1), /agreement/);
  await joinCircle(link, "u2", invite.agreement_hash, 1);
  await assert.rejects(joinCircle(link, "u3", invite.agreement_hash, 1), /expired or was used/);
  for (let slot = 3; slot <= 10; slot++) {
    const token = await createInvite(id, "u1", slot);
    await joinCircle(token, "u" + slot, invite.agreement_hash, 1);
  }
  await activateCircle(id, "u1");
  const page = await circlePage(id, "u2");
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
