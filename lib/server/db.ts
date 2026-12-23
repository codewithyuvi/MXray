import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

export type Db = pg.Pool;

export function createDb(url = process.env.DATABASE_URL): Db {
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env first.");
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // Idle connections can drop, for example when a hosted database sleeps. The pool replaces them.
  pool.on("error", (error) => console.error("Database connection lost:", error.message));
  return pool;
}

export async function transaction<T>(db: Db, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function migrate(db: Db): Promise<void> {
  const sql = await readFile(path.join(process.cwd(), "db", "schema.sql"), "utf8");
  await transaction(db, async (client) => {
    await client.query("select pg_advisory_xact_lock(72110)");
    await client.query(sql);
  });
}
