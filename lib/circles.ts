import { randomUUID } from "node:crypto";
import { database, audit, type Sql } from "./db";
import { digest, randomToken } from "./config";
import { DUE, EARLY_SLOTS, HOUR, MEMBERS, POT, inspectRound, potFee, roundWindow, settleOriginal, type Book, type Payment } from "./rules";

export class OrbitError extends Error {}

export type Circle = {
  id: string; name: string; owner_id: string; state: "draft" | "active" | "closed";
  reserve: number; returned_reserve: number; reserve_funder: number; current_round: number;
  duration_hours: number; grace_hours: number; sample: boolean; agreement_hash: string; shortfall: number;
};
export type Member = { user_id: string | null; slot: number; alias: string; accepted_hash: string; terms_version: number };
export type Round = {
  number: number; opened_at: Date; due_at: Date; grace_until: Date; settled_at: Date | null; reserve_draw: number;
};
type Terms = { version: number; title: string; body: string; published_at: Date };

export async function latestTerms(sql?: Sql) {
  const query = sql ?? (await database()).query;
  const [terms] = await query<Terms>("SELECT version,title,body,published_at FROM terms ORDER BY version DESC LIMIT 1");
  return terms;
}

export async function acceptTerms(userId: string, version: number) {
  const db = await database();
  await db.transaction(async (sql) => {
    if (version !== (await latestTerms(sql)).version) throw new OrbitError("The terms changed. Open the current version and review it.");
    await sql("INSERT INTO terms_acceptance(user_id,version) VALUES ($1,$2) ON CONFLICT DO NOTHING", [userId, version]);
  });
}

export async function acceptedTerms(userId: string, sql?: Sql) {
  const query = sql ?? (await database()).query;
  const version = (await latestTerms(query)).version;
  const [receipt] = await query("SELECT 1 FROM terms_acceptance WHERE user_id=$1 AND version=$2", [userId, version]);
  return { version, accepted: !!receipt };
}

function termsRequired(accepted: boolean) {
  if (!accepted) throw new OrbitError("Review and accept the current demo terms before joining or creating a circle.");
}

async function insertCircle(sql: Sql, owner: string, options: {
  name: string; hours: number; grace: number; funder: number; scenario?: Scenario;
}, termsVersion: number) {
  const id = randomUUID();
  const scenario = options.scenario;
  const agreement = JSON.stringify({
    id, size: MEMBERS, contribution: DUE, payout: POT, durationHours: options.hours,
    graceHours: options.grace, funderSlot: options.funder, order: "member-slot",
    rules: "orbit-original-v1: deposit then pool, debts before your turn, defaults after, reduced pot, never paused",
  });
  const hash = digest(agreement);
  // Practice scenarios open at round 9 (Member 09 receives).
  const firstRound = scenario ? 9 : 1;
  // The organiser's protection pool: 10 tADA (2 x contribution); empty in "short".
  const reserve = scenario === "short" ? 0 : scenario ? 10 : 0;
  await sql(
    "INSERT INTO circle(id,owner_id,name,state,reserve,reserve_funder,current_round,duration_hours,grace_hours,sample,agreement,agreement_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
    [id, owner, options.name, scenario ? "active" : "draft", reserve, options.funder, firstRound,
      options.hours, options.grace, !!scenario, agreement, hash],
  );

  if (!scenario) {
    await addMember(sql, id, options.funder, owner, hash, termsVersion);
  } else {
    const ownerSlot = 9;
    for (let slot = 1; slot <= MEMBERS; slot++) {
      await addMember(sql, id, slot, slot === ownerSlot ? owner : null, hash, termsVersion);
    }
    if (reserve) await sql("INSERT INTO reserve_funding(id,circle_id,recorded_by,amount) VALUES ($1,$2,$3,$4)",
      [randomUUID(), id, owner, reserve]);
    const interval = (options.hours + options.grace) * HOUR;
    const starts = Date.now() - firstRound * interval - HOUR;
    for (let n = 1; n <= firstRound; n++) {
      const window = await insertRound(sql, id, n, new Date(starts + (n - 1) * interval), options.hours, options.grace);
      // Who never pays in the open round: "waiting" = Member 10 (turn still ahead),
      // "covered" and "short" = Member 01 (already received in round 1).
      const missed = n < firstRound ? 0 : scenario === "waiting" ? 10 : 1;
      for (let slot = 1; slot <= MEMBERS; slot++) {
        if (slot !== missed) {
          await sql("INSERT INTO contribution VALUES ($1,$2,$3,$4,'on_time',$5)", [id, n, slot, DUE, window.opened]);
        }
      }
      if (n < firstRound) {
        await sql("UPDATE round SET settled_at=$3 WHERE circle_id=$1 AND number=$2", [id, n, window.graceUntil]);
        await sql("INSERT INTO payout(circle_id,round_number,recipient,amount,settled_at) VALUES ($1,$2,$2,$3,$4)", [id, n, POT - potFee(POT), window.graceUntil]);
      }
    }
    // "short": Member 01 already missed earlier, so their deposit is used up, and the pool is empty.
    if (scenario === "short") await sql("UPDATE member SET deposit=0,missed=1,defaulted=true WHERE circle_id=$1 AND slot=1", [id]);
  }
  await audit(sql, owner, scenario ? "scenario.created" : "circle.created", id);
  return id;
}

export type Scenario = "waiting" | "covered" | "short";

/**
 * Rule 6: payout slots before the halfway point are earned. A member can take
 * one only with a verified on-time receipt (a live, unrevoked share link for an
 * on-time payment in a settled round). On Cardano the organiser signs the
 * payout order; this check is what the organiser's app enforces.
 */
export async function hasVerifiedReceipt(sql: Sql, userId: string) {
  const rows = await sql(
    "SELECT 1 FROM demo_receipt d JOIN contribution p ON p.circle_id=d.circle_id AND p.round_number=d.round_number AND p.slot=d.slot JOIN round r ON r.circle_id=p.circle_id AND r.number=p.round_number WHERE d.owner_id=$1 AND d.revoked_at IS NULL AND d.expires_at>now() AND p.timing='on_time' AND r.settled_at IS NOT NULL LIMIT 1",
    [userId],
  );
  return rows.length > 0;
}

export async function createCircle(owner: string, options: { name: string; hours: number; grace: number }) {
  const db = await database();
  return db.transaction(async (sql) => {
    const terms = await acceptedTerms(owner, sql);
    termsRequired(terms.accepted);
    // The organiser takes slot 1 only with a verified receipt; otherwise the last slot.
    const slot = (await hasVerifiedReceipt(sql, owner)) ? 1 : MEMBERS;
    return insertCircle(sql, owner, { ...options, funder: slot }, terms.version);
  });
}

export async function createSample(owner: string, scenario: Scenario) {
  const db = await database();
  const names = { waiting: "Debt before your turn", covered: "Default after your turn", short: "Deposit and pool used up" };
  return db.transaction(async (sql) => {
    const terms = await acceptedTerms(owner, sql);
    termsRequired(terms.accepted);
    return insertCircle(sql, owner, {
      name: names[scenario], hours: 24, grace: 2, funder: 9, scenario,
    }, terms.version);
  });
}

const memberAlias = (slot: number) => "Member " + String(slot).padStart(2, "0");

async function addMember(sql: Sql, id: string, slot: number, userId: string | null, hash: string, terms: number) {
  await sql("INSERT INTO member(circle_id,slot,user_id,alias,accepted_hash,terms_version) VALUES ($1,$2,$3,$4,$5,$6)",
    [id, slot, userId, memberAlias(slot), hash, terms]);
}

async function lockedCircle(sql: Sql, id: string) {
  const [circle] = await sql<Circle>("SELECT * FROM circle WHERE id=$1 FOR UPDATE", [id]);
  if (!circle) throw new OrbitError("This circle is unavailable.");
  return circle;
}

async function findMember(sql: Sql, id: string, user: string) {
  const [member] = await sql<Member>("SELECT * FROM member WHERE circle_id=$1 AND user_id=$2", [id, user]);
  if (!member) throw new OrbitError("This circle is unavailable.");
  return member;
}

async function insertRound(sql: Sql, id: string, n: number, opened: Date, hours: number, grace: number) {
  const window = roundWindow(opened, hours, grace);
  await sql("INSERT INTO round(circle_id,number,opened_at,due_at,grace_until) VALUES ($1,$2,$3,$4,$5)",
    [id, n, window.opened, window.due, window.graceUntil]);
  return window;
}

export async function createInvite(id: string, userId: string, slot: number) {
  const db = await database();
  return db.transaction(async (sql) => {
    const circle = await lockedCircle(sql, id);
    if (circle.owner_id !== userId || circle.state !== "draft" || slot < 1 || slot > MEMBERS) {
      throw new OrbitError("Only the circle organizer can invite a member to an open draft slot.");
    }
    const occupied = await sql("SELECT 1 FROM member WHERE circle_id=$1 AND slot=$2", [id, slot]);
    if (occupied.length) throw new OrbitError("That payout slot is already taken.");
    const token = randomToken();
    await sql(
      "INSERT INTO invite AS i(circle_id,slot,token_digest,expires_at) VALUES ($1,$2,$3,$4) ON CONFLICT (circle_id,slot) DO UPDATE SET token_digest=EXCLUDED.token_digest,expires_at=EXCLUDED.expires_at,redeemed_at=NULL",
      [id, slot, digest(token), new Date(Date.now() + 7 * 24 * HOUR)],
    );
    await audit(sql, userId, "invite.created", id);
    return token;
  });
}

type Invite = { circle_id: string; slot: number; name: string; duration_hours: number; grace_hours: number; reserve_funder: number; agreement_hash: string };

export async function invitation(token: string) {
  if (!/^[\w-]{43}$/.test(token)) return null;
  const db = await database();
  const [invite] = await db.query<Invite>(
    "SELECT i.circle_id,i.slot,c.name,c.duration_hours,c.grace_hours,c.reserve_funder,c.agreement_hash FROM invite i JOIN circle c ON c.id=i.circle_id WHERE i.token_digest=$1 AND i.expires_at>now() AND i.redeemed_at IS NULL AND c.state='draft'",
    [digest(token)],
  );
  return invite ?? null;
}

export async function joinCircle(token: string, userId: string, acceptedHash: string, termsVersion: number) {
  const invitationData = await invitation(token);
  if (!invitationData) throw new OrbitError("The invitation has expired or was used.");
  const db = await database();
  return db.transaction(async (sql) => {
    const circle = await lockedCircle(sql, invitationData.circle_id);
    const [activeInvite] = await sql<{ slot: number }>(
      "SELECT slot FROM invite WHERE circle_id=$1 AND token_digest=$2 AND expires_at>now() AND redeemed_at IS NULL FOR UPDATE",
      [circle.id, digest(token)],
    );
    const currentTerms = await acceptedTerms(userId, sql);
    termsRequired(currentTerms.accepted);
    if (circle.state !== "draft" || !activeInvite) throw new OrbitError("The invitation has expired or was used.");
    if (acceptedHash !== circle.agreement_hash || termsVersion !== currentTerms.version) throw new OrbitError("Review the current agreement.");
    if (activeInvite.slot <= EARLY_SLOTS && !(await hasVerifiedReceipt(sql, userId))) {
      throw new OrbitError("Payout slots 1-" + EARLY_SLOTS + " need a verified on-time receipt. Ask the organiser for a later slot.");
    }
    const conflict = await sql("SELECT 1 FROM member WHERE circle_id=$1 AND (slot=$2 OR user_id=$3)", [circle.id, activeInvite.slot, userId]);
    if (conflict.length) throw new OrbitError("That slot is occupied or you already belong to this circle.");
    await addMember(sql, circle.id, activeInvite.slot, userId, acceptedHash, termsVersion);
    await sql("UPDATE invite SET redeemed_at=now() WHERE circle_id=$1 AND slot=$2", [circle.id, activeInvite.slot]);
    await audit(sql, userId, "circle.joined", circle.id);
    return circle.id;
  });
}

export async function activateCircle(id: string, userId: string) {
  const db = await database();
  await db.transaction(async (sql) => {
    const circle = await lockedCircle(sql, id);
    const [count] = await sql<{ n: number }>("SELECT count(*)::int AS n FROM member WHERE circle_id=$1 AND accepted_hash=$2", [id, circle.agreement_hash]);
    if (circle.owner_id !== userId || circle.state !== "draft" || count.n !== MEMBERS) {
      throw new OrbitError("The organizer can open the circle once ten members accept its rules.");
    }
    await insertRound(sql, id, 1, new Date(), circle.duration_hours, circle.grace_hours);
    await sql("UPDATE circle SET state='active' WHERE id=$1", [id]);
    await audit(sql, userId, "circle.activated", id);
  });
}

async function currentRound(sql: Sql, circle: Circle) {
  const [round] = await sql<Round>("SELECT * FROM round WHERE circle_id=$1 AND number=$2", [circle.id, circle.current_round]);
  if (!round) throw new OrbitError("The round has not opened.");
  return round;
}

export async function contribute(id: string, userId: string, n: number) {
  const db = await database();
  return db.transaction(async (sql) => {
    const circle = await lockedCircle(sql, id);
    const member = await findMember(sql, id, userId);
    if (circle.state !== "active" || n !== circle.current_round) throw new OrbitError("This round is no longer accepting deposits.");
    const round = await currentRound(sql, circle);
    const now = new Date();
    const timing = now <= round.due_at ? "on_time" : "late";
    const added = await sql(
      "INSERT INTO contribution(circle_id,round_number,slot,amount,timing,recorded_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING slot",
      [id, n, member.slot, DUE, timing, now],
    );
    if (!added.length) throw new OrbitError("Your contribution has already been recorded for this round.");
    await audit(sql, userId, "demo.contribution", id);
  });
}

/** The organiser tops up the protection pool. */
export async function fundReserve(id: string, userId: string, amount: number) {
  const db = await database();
  await db.transaction(async (sql) => {
    const circle = await lockedCircle(sql, id);
    const member = await findMember(sql, id, userId);
    if (circle.state === "closed" || member.slot !== circle.reserve_funder) throw new OrbitError("The organiser can add to the protection pool of an open circle.");
    if (!Number.isInteger(amount) || amount < 1 || circle.reserve + amount > 10000) throw new OrbitError("Enter a whole amount within the pool limit.");
    await sql("INSERT INTO reserve_funding(id,circle_id,recorded_by,amount) VALUES ($1,$2,$3,$4)", [randomUUID(), id, userId, amount]);
    await sql("UPDATE circle SET reserve=reserve+$2 WHERE id=$1", [id, amount]);
    await audit(sql, userId, "demo.reserve_funded", id);
  });
}

/**
 * Settle the open round with the Original rules. Never blocked: once the
 * grace period ends (or everyone paid), any member may settle, whoever did or
 * did not pay. Deposits, then the pool, cover misses; debts and defaults are
 * recorded; the recipient may get a reduced pot.
 */
export async function settleRound(id: string, userId: string, n: number) {
  const db = await database();
  await db.transaction(async (sql) => {
    const circle = await lockedCircle(sql, id);
    await findMember(sql, id, userId);
    if (circle.state !== "active" || n !== circle.current_round) throw new OrbitError("This is no longer the open round.");
    const round = await currentRound(sql, circle);
    const payments = await sql<Payment>("SELECT slot,timing,amount FROM contribution WHERE circle_id=$1 AND round_number=$2", [id, n]);
    const now = new Date();
    if (inspectRound(round, payments, now).status !== "ready") throw new OrbitError("The round can settle once everyone has paid or the grace period has ended.");
    const books = await sql<Book>("SELECT slot,deposit,debt,missed,defaulted FROM member WHERE circle_id=$1 ORDER BY slot FOR UPDATE", [id]);
    const result = settleOriginal(n, new Set(payments.map(p => p.slot)), books, circle.reserve);
    for (const cover of result.covers) {
      if (cover.uncovered === 0) await sql("INSERT INTO contribution VALUES ($1,$2,$3,$4,'covered',$5)", [id, n, cover.slot, DUE, now]);
    }
    for (const book of result.books) {
      await sql("UPDATE member SET deposit=$3,debt=$4,missed=$5,defaulted=$6 WHERE circle_id=$1 AND slot=$2",
        [id, book.slot, book.deposit, book.debt, book.missed, book.defaulted]);
    }
    await sql("INSERT INTO payout(circle_id,round_number,recipient,amount,settled_at) VALUES ($1,$2,$2,$3,$4)", [id, n, result.payout, now]);
    await sql("UPDATE round SET settled_at=$3,reserve_draw=$4 WHERE circle_id=$1 AND number=$2",
      [id, n, now, result.covers.reduce((sum, c) => sum + c.fromPool, 0)]);
    if (n === MEMBERS) {
      // Close: deposits back to their members, the pool back to the organiser. Nothing stays locked.
      await sql("UPDATE circle SET state='closed',returned_reserve=$2,reserve=0,shortfall=shortfall+$3 WHERE id=$1", [id, result.pool, result.shortfall]);
    } else {
      await insertRound(sql, id, n + 1, now, circle.duration_hours, circle.grace_hours);
      await sql("UPDATE circle SET reserve=$2,shortfall=shortfall+$3,current_round=current_round+1 WHERE id=$1", [id, result.pool, result.shortfall]);
    }
    await audit(sql, userId, "demo.round_settled", id);
  });
}

export async function memberCircles(userId: string) {
  const db = await database();
  return db.query<Circle & { slot: number }>(
    "SELECT c.*,m.slot FROM circle c JOIN member m ON m.circle_id=c.id WHERE m.user_id=$1 ORDER BY c.created_at DESC", [userId],
  );
}

export async function circlePage(id: string, userId: string) {
  const db = await database();
  const [circle] = await db.query<Circle>("SELECT c.* FROM circle c JOIN member m ON m.circle_id=c.id WHERE c.id=$1 AND m.user_id=$2", [id, userId]);
  if (!circle) return null;
  const [members, rounds, payments, disputes] = await Promise.all([
    db.query<{ slot: number; alias: string } & Book>("SELECT slot,alias,deposit,debt,missed,defaulted FROM member WHERE circle_id=$1 ORDER BY slot", [id]),
    db.query<Round>("SELECT * FROM round WHERE circle_id=$1 ORDER BY number", [id]),
    db.query<Payment>("SELECT slot,timing,amount FROM contribution WHERE circle_id=$1 AND round_number=$2 ORDER BY slot", [id, circle.current_round]),
    db.query<{ id: string; subject: string; status: string; resolution: string | null }>("SELECT id,subject,status,resolution FROM dispute WHERE circle_id=$1 AND opened_by=$2 ORDER BY created_at DESC", [id, userId]),
  ]);
  const member = await findMember(db.query, id, userId);
  return { circle, members, rounds, payments, disputes, member };
}

export async function openDispute(userId: string, id: string, subject: string, details: string) {
  const db = await database();
  await db.transaction(async (sql) => {
    await findMember(sql, id, userId);
    const caseId = randomUUID();
    await sql("INSERT INTO dispute(id,circle_id,opened_by,subject,details) VALUES ($1,$2,$3,$4,$5)", [caseId, id, userId, subject, details]);
    await audit(sql, userId, "dispute.opened", caseId);
  });
}
