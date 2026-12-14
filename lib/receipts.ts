import { randomUUID } from "node:crypto";
import { database, audit } from "./db";
import { digest, randomToken } from "./config";
import { HOUR } from "./rules";
import { OrbitError } from "./circles";

type Eligible = { circle_id: string; round_number: number; name: string; slot: number };
type Receipt = { id: string; name: string; round_number: number; expires_at: Date; revoked_at: Date | null };

// Rule 7: only an on-time payment in a settled round, by a member who is not defaulted.
const eligibleQuery = "SELECT p.circle_id,p.round_number,c.name,p.slot FROM contribution p JOIN member m ON m.circle_id=p.circle_id AND m.slot=p.slot JOIN circle c ON c.id=p.circle_id JOIN round r ON r.circle_id=p.circle_id AND r.number=p.round_number WHERE m.user_id=$1 AND p.timing='on_time' AND r.settled_at IS NOT NULL AND NOT m.defaulted";

export async function receiptsPage(userId: string) {
  const db = await database();
  const [eligible, issued] = await Promise.all([
    db.query<Eligible>(eligibleQuery + " ORDER BY r.settled_at DESC", [userId]),
    db.query<Receipt>("SELECT d.id,c.name,d.round_number,d.expires_at,d.revoked_at FROM demo_receipt d JOIN circle c ON c.id=d.circle_id WHERE d.owner_id=$1 ORDER BY d.created_at DESC", [userId]),
  ]);
  return { eligible, issued };
}

export async function createReceipt(userId: string, circleId: string, round: number) {
  const db = await database();
  return db.transaction(async (sql) => {
    const [eligible] = await sql<Eligible>(eligibleQuery + " AND p.circle_id=$2 AND p.round_number=$3", [userId, circleId, round]);
    if (!eligible) throw new OrbitError("Only your on-time contribution to a settled round can be shared, and only while you are not defaulted.");
    const id = randomUUID();
    const token = randomToken();
    await sql("INSERT INTO demo_receipt(id,token_digest,owner_id,circle_id,round_number,slot,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [id, digest(token), userId, circleId, round, eligible.slot, new Date(Date.now() + 24 * HOUR)]);
    await audit(sql, userId, "demo.receipt_shared", id);
    return token;
  });
}

export async function revokeReceipt(userId: string, id: string) {
  const db = await database();
  await db.transaction(async (sql) => {
    const revoked = await sql("UPDATE demo_receipt SET revoked_at=now() WHERE id=$1 AND owner_id=$2 AND revoked_at IS NULL RETURNING id", [id, userId]);
    if (!revoked.length) throw new OrbitError("That share link is unavailable.");
    await audit(sql, userId, "demo.receipt_revoked", id);
  });
}

export async function verifyDemoReceipt(token: string) {
  if (!/^[\w-]{43}$/.test(token)) return false;
  const db = await database();
  const rows = await db.query(
    "SELECT 1 FROM demo_receipt d JOIN contribution p ON p.circle_id=d.circle_id AND p.round_number=d.round_number AND p.slot=d.slot JOIN round r ON r.circle_id=p.circle_id AND r.number=p.round_number WHERE d.token_digest=$1 AND d.revoked_at IS NULL AND d.expires_at>now() AND p.timing='on_time' AND r.settled_at IS NOT NULL",
    [digest(token)],
  );
  return rows.length === 1;
}
