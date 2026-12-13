import { randomUUID } from "node:crypto";
import { database, audit, type Sql } from "./db";
import { digest, randomToken } from "./config";
import { DUE, HOUR, MEMBERS, POT, inspectRound, roundWindow, type Payment } from "./rules";

export class OrbitError extends Error {}

export type Circle = {
  id: string; name: string; owner_id: string; state: "draft" | "active" | "closed";
  reserve: number; returned_reserve: number; reserve_funder: number; current_round: number;
  duration_hours: number; grace_hours: number; sample: boolean; agreement_hash: string;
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
  name: string; hours: number; grace: number; funder: number; scenario?: "waiting" | "covered" | "short";
}, termsVersion: number) {
  const id = randomUUID();
  const scenario = options.scenario;
  const agreement = JSON.stringify({
    id, size: MEMBERS, contribution: DUE, payout: POT, durationHours: options.hours,
    graceHours: options.grace, funderSlot: options.funder, order: "member-slot",
    reserveRule: "prior-recipient-and-future-cover-v1",
  });
  const hash = digest(agreement);
  const firstRound = scenario && scenario !== "short" ? 9 : 1;
  const reserve = scenario === "short" ? 40 : scenario ? 50 : 0;
  await sql(
    "INSERT INTO circle(id,owner_id,name,state,reserve,reserve_funder,current_round,duration_hours,grace_hours,sample,agreement,agreement_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
    [id, owner, options.name, scenario ? "active" : "draft", reserve, options.funder, firstRound,
      options.hours, options.grace, !!scenario, agreement, hash],
  );

  if (!scenario) {
    await addMember(sql, id, 1, owner, hash, termsVersion);
  } else {
    const ownerSlot = scenario === "short" ? 1 : 9;
    for (let slot = 1; slot <= MEMBERS; slot++) {
      await addMember(sql, id, slot, slot === ownerSlot ? owner : null, hash, termsVersion);
    }
    if (reserve) await sql("INSERT INTO reserve_funding(id,circle_id,recorded_by,amount) VALUES ($1,$2,$3,$4)",
      [randomUUID(), id, owner, reserve]);
    const interval = (options.hours + options.grace) * HOUR;
    const starts = Date.now() - firstRound * interval - HOUR;
    for (let n = 1; n <= firstRound; n++) {
      const window = await insertRound(sql, id, n, new Date(starts + (n - 1) * interval), options.hours, options.grace);
      const missed = n < firstRound ? 0 : scenario === "waiting" ? 9 : scenario === "covered" ? 1 : 0;
      for (let slot = 1; slot <= MEMBERS; slot++) {
        if (slot !== missed) {
          await sql("INSERT INTO contribution VALUES ($1,$2,$3,$4,'on_time',$5)", [id, n, slot, DUE, window.opened]);
        }
      }
      if (n < firstRound) {
        await sql("UPDATE round SET settled_at=$3 WHERE circle_id=$1 AND number=$2", [id, n, window.graceUntil]);
        await sql("INSERT INTO payout(circle_id,round_number,recipient,amount,settled_at) VALUES ($1,$2,$2,$3,$4)", [id, n, POT, window.graceUntil]);
      }
    }
  }
  await audit(sql, owner, scenario ? "scenario.created" : "circle.created", id);
  return id;
}

export async function createCircle(owner: string, options: { name: string; hours: number; grace: number; funder: number }) {
  const db = await database();
  return db.transaction(async (sql) => {
    const terms = await acceptedTerms(owner, sql);
    termsRequired(terms.accepted);
    return insertCircle(sql, owner, options, terms.version);
  });
}

export async function createSample(owner: string, scenario: "waiting" | "covered" | "short") {
  const db = await database();
  const names = { waiting: "Campus savings circle", covered: "Reserve cover circle", short: "Reserve shortfall circle" };
  return db.transaction(async (sql) => {
    const terms = await acceptedTerms(owner, sql);
    termsRequired(terms.accepted);
    return insertCircle(sql, owner, {
      name: names[scenario], hours: 24, grace: 2, funder: scenario === "short" ? 1 : 9, scenario,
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
    if (circle.owner_id !== userId || circle.state !== "draft" || slot < 2 || slot > MEMBERS) {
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

export async function fundReserve(id: string, userId: string, amount: number) {
  const db = await database();
  await db.transaction(async (sql) => {
    const circle = await lockedCircle(sql, id);
    const member = await findMember(sql, id, userId);
    if (circle.state === "closed" || member.slot !== circle.reserve_funder) throw new OrbitError("The agreed funder can add reserve to an open circle.");
    if (!Number.isInteger(amount) || amount < 1 || circle.reserve + amount > 10000) throw new OrbitError("Enter a whole amount within the reserve limit.");
    await sql("INSERT INTO reserve_funding(id,circle_id,recorded_by,amount) VALUES ($1,$2,$3,$4)", [randomUUID(), id, userId, amount]);
    await sql("UPDATE circle SET reserve=reserve+$2 WHERE id=$1", [id, amount]);
    await audit(sql, userId, "demo.reserve_funded", id);
  });
}

export async function settleRound(id: string, userId: string, n: number) {
  const db = await database();
  await db.transaction(async (sql) => {
    const circle = await lockedCircle(sql, id);
    await findMember(sql, id, userId);
    if (circle.state !== "active" || n !== circle.current_round) throw new OrbitError("This is no longer the open round.");
    const round = await currentRound(sql, circle);
    const payments = await sql<Payment>("SELECT slot,timing,amount FROM contribution WHERE circle_id=$1 AND round_number=$2", [id, n]);
    const now = new Date();
    const result = inspectRound(round, payments, circle.reserve, now);
    if (result.status !== "ready" || result.collected + result.draw !== POT) throw new OrbitError("The round cannot settle until contributions, reserve and timing checks pass.");
    for (const slot of result.missing) {
      await sql("INSERT INTO contribution VALUES ($1,$2,$3,$4,'covered',$5)", [id, n, slot, DUE, now]);
    }
    await sql("INSERT INTO payout(circle_id,round_number,recipient,amount,settled_at) VALUES ($1,$2,$2,$3,$4)", [id, n, POT, now]);
    await sql("UPDATE round SET settled_at=$3,reserve_draw=$4 WHERE circle_id=$1 AND number=$2", [id, n, now, result.draw]);
    if (n === MEMBERS) {
      await sql("UPDATE circle SET state='closed',returned_reserve=reserve-$2,reserve=0 WHERE id=$1", [id, result.draw]);
    } else {
      await insertRound(sql, id, n + 1, now, circle.duration_hours, circle.grace_hours);
      await sql("UPDATE circle SET reserve=reserve-$2,current_round=current_round+1 WHERE id=$1", [id, result.draw]);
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
    db.query<{ slot: number; alias: string }>("SELECT slot,alias FROM member WHERE circle_id=$1 ORDER BY slot", [id]),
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
