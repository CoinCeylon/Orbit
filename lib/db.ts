import { readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as embeddedDrizzle } from "drizzle-orm/pglite";
import { drizzle as postgresDrizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/auth-schema";
import { dataDirectory } from "./config";

export type Sql = <Row extends object = Record<string, unknown>>(
  query: string, args?: unknown[],
) => Promise<Row[]>;

const initialTerms = {
  title: "Orbit demo terms",
  body: [
    "Orbit is a UniHack testnet project. Use fictional member details and test wallets.",
    "A circle fixes ten member slots, a contribution of 5 test ADA per round, and a payout order. A 50 test ADA pot goes to the scheduled member when the round can settle.",
    "Every member locks a 5 test ADA deposit and keeps paying after receiving a payout. A missed payment is covered by the member's own deposit, then by the organiser's protection pool. A miss before your turn becomes a debt taken from your own payout; a miss after your turn marks you as defaulted. Late, missed and covered payments, and payments by defaulted members, are ineligible for an on-time receipt.",
    "No round pauses: after the grace period any member can settle it. If deposits and the pool cannot cover a miss, the recipient receives a reduced pot. At the end, remaining deposits return to their members and the pool to the organiser.",
    "Circle members see aliases. Cardano testnet transaction data is public. Members decide whether to share a private payment claim. Use the dispute page to record an issue with a circle.",
  ].join("\n\n"),
};

async function initialize() {
  const dbUrl = process.env.DATABASE_URL;
  await mkdir(dataDirectory, { recursive: true, mode: 0o700 });
  const ddl = await readFile(resolve(process.cwd(), "db", "schema.sql"), "utf8");

  if (dbUrl) {
    const pool = new Pool({ connectionString: dbUrl, max: 8 });
    const query: Sql = async <Row extends object>(statement: string, args: unknown[] = []) =>
      (await pool.query<Row>(statement, args)).rows;
    async function transaction<T>(fn: (sql: Sql) => Promise<T>) {
      const client = await pool.connect();
      const execute: Sql = async <Row extends object>(statement: string, args: unknown[] = []) =>
        (await client.query<Row>(statement, args)).rows;
      try {
        await client.query("BEGIN");
        const result = await fn(execute);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
    await transaction(async (sql) => {
      await sql("SELECT pg_advisory_xact_lock(810241)");
      await sql(ddl);
      await initializeContent(sql);
    });
    return { orm: postgresDrizzle(pool, { schema }), query, transaction, close: () => pool.end() };
  }

  const pg = new PGlite(process.env.ORBIT_DB_MEMORY === "1" ? "memory://" : resolve(dataDirectory, "postgres"));
  await pg.exec(ddl);
  const query: Sql = async <Row extends object>(statement: string, args: unknown[] = []) =>
    (await pg.query<Row>(statement, args)).rows;
  async function transaction<T>(fn: (sql: Sql) => Promise<T>) {
    return pg.transaction(async (tx) => {
      const execute: Sql = async <Row extends object>(statement: string, args: unknown[] = []) =>
        (await tx.query<Row>(statement, args)).rows;
      return fn(execute);
    });
  }
  await transaction(initializeContent);
  return { orm: embeddedDrizzle(pg, { schema }), query, transaction, close: () => pg.close() };
}

async function initializeContent(query: Sql) {
  await query("INSERT INTO terms(title, body) SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM terms)", [initialTerms.title, initialTerms.body]);
  await query("INSERT INTO site_content(slug,title) VALUES ('guide','How Orbit works') ON CONFLICT DO NOTHING");
}

const runtime = globalThis as typeof globalThis & { orbitDb?: ReturnType<typeof initialize> };
export const database = () => runtime.orbitDb ??= initialize();

export async function audit(query: Sql, user: string, action: string, target: string) {
  await query("INSERT INTO audit(actor_id,action,target_id) VALUES ($1,$2,$3)", [user, action, target]);
}
