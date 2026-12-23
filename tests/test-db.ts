import pg from "pg";
import { createDb, migrate, type Db } from "../lib/server/db.ts";

const ADMIN_URL = process.env.TEST_DATABASE_URL ?? "postgres://mxray:mxray@127.0.0.1:5434/mxray";

/** Makes an empty database for one test file, so real data is never touched. */
export async function createTestDb(): Promise<{ db: Db; drop: () => Promise<void> }> {
  const name = `mxray_test_${process.pid}_${Date.now()}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`create database ${name}`);
  // This database is thrown away, so there is no need to wait for the disk.
  await admin.query(`alter database ${name} set synchronous_commit = off`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const db = createDb(url.toString());
  await migrate(db);
  return {
    db,
    async drop() {
      await db.end();
      await admin.query(`drop database ${name}`);
      await admin.end();
    },
  };
}
