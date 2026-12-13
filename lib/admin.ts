import { database, audit, type Sql } from "./db";
import { OrbitError } from "./circles";

async function staff(sql: Sql, userId: string) {
  const [row] = await sql("SELECT 1 FROM orbit_user WHERE id=$1 AND email_verified AND role='admin' AND two_factor_enabled", [userId]);
  if (!row) throw new OrbitError("This action requires an administrator with two-factor authentication.");
}

export async function siteGuide() {
  const db = await database();
  const [guide] = await db.query<{ title: string; video_id: string | null }>("SELECT title,video_id FROM site_content WHERE slug='guide'");
  return guide;
}

export async function adminView(userId: string) {
  const db = await database();
  await staff(db.query, userId);
  const [users, circles, disputes, events, terms, guide] = await Promise.all([
    db.query<{ id: string; name: string; email: string; email_verified: boolean; role: string; created_at: Date }>(
      "SELECT id,name,email,email_verified,role,created_at FROM orbit_user ORDER BY created_at DESC LIMIT 40"),
    db.query<{ id: string; name: string; state: string; current_round: number; reserve: number; collected: number }>(
      "SELECT c.id,c.name,c.state,c.current_round,c.reserve,coalesce((SELECT sum(amount)::int FROM contribution p WHERE p.circle_id=c.id AND p.round_number=c.current_round),0) AS collected FROM circle c ORDER BY c.created_at DESC LIMIT 40"),
    db.query<{ id: string; name: string; subject: string; details: string; status: string; resolution: string | null }>(
      "SELECT d.id,c.name,d.subject,d.details,d.status,d.resolution FROM dispute d JOIN circle c ON c.id=d.circle_id ORDER BY d.created_at DESC LIMIT 40"),
    db.query<{ action: string; name: string | null; target_id: string; created_at: Date }>(
      "SELECT a.action,a.target_id,a.created_at,u.name FROM audit a LEFT JOIN orbit_user u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 50"),
    db.query<{ version: number; title: string; body: string; published_at: Date; acceptances: number }>(
      "SELECT t.*, (SELECT count(*)::int FROM terms_acceptance a WHERE a.version=t.version) AS acceptances FROM terms t ORDER BY version DESC LIMIT 20"),
    siteGuide(),
  ]);
  return { users, circles, disputes, events, terms, guide };
}

export async function publishTerms(userId: string, title: string, body: string) {
  const db = await database();
  await db.transaction(async (sql) => {
    await staff(sql, userId);
    const [term] = await sql<{ version: number }>("INSERT INTO terms(title,body,created_by) VALUES ($1,$2,$3) RETURNING version", [title, body, userId]);
    await audit(sql, userId, "terms.published", String(term.version));
  });
}

export function readVideoId(input: string): string | null {
  if (!input) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) return input;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const id = url.hostname === "youtu.be" ? url.pathname.slice(1) :
      ["youtube.com", "www.youtube.com"].includes(url.hostname) && url.pathname === "/watch" ? url.searchParams.get("v") : null;
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export async function updateGuide(userId: string, title: string, video: string) {
  const db = await database();
  const videoId = readVideoId(video);
  if (video && !videoId) throw new OrbitError("Use a YouTube video ID or an HTTPS YouTube watch link.");
  await db.transaction(async (sql) => {
    await staff(sql, userId);
    await sql("UPDATE site_content SET title=$1,video_id=$2,updated_at=now() WHERE slug='guide'", [title, videoId]);
    await audit(sql, userId, "guide.updated", "guide");
  });
}

export async function resolveDispute(userId: string, id: string, resolution: string) {
  const db = await database();
  await db.transaction(async (sql) => {
    await staff(sql, userId);
    const changed = await sql("UPDATE dispute SET status='resolved',resolution=$3,resolved_by=$2,resolved_at=now() WHERE id=$1 AND status='open' RETURNING id", [id, userId, resolution]);
    if (!changed.length) throw new OrbitError("That dispute is already resolved or unavailable.");
    await audit(sql, userId, "dispute.resolved", id);
  });
}
