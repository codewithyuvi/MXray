import { createDb, migrate } from "../lib/server/db.ts";

const db = createDb();
await migrate(db);
await db.end();
console.log("Database is ready.");
