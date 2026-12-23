import { createDns } from "../lib/core/dns.ts";
import { readWorkerConfig } from "../lib/server/config.ts";
import { createDb, migrate } from "../lib/server/db.ts";
import { isPort25Open } from "../lib/server/network.ts";
import { claimRow, requeueAbandoned } from "../lib/server/queue.ts";
import { processRow, type WorkerContext } from "./process.ts";

const HEARTBEAT_MS = 10_000;
const PORT_CHECK_MS = 10 * 60_000;

const config = readWorkerConfig();
const db = createDb();
const dns = createDns(config.dnsServers);
await migrate(db);

let port25: "open" | "blocked" | "off" = "off";
let stopping = false;
const active = new Set<Promise<void>>();
const context: WorkerContext = { db, dns, config, canProbe: () => port25 === "open" };

async function checkPort() {
  if (config.probe === "off") return;
  const now = (await isPort25Open(dns)) ? "open" : "blocked";
  if (now !== port25) console.log(`Port 25 is ${now}. ${now === "open" ? "Mailbox checks are on." : "Mailbox checks are skipped."}`);
  port25 = now;
}

async function heartbeat() {
  await db.query(
    `insert into worker_status (id, last_seen, port25) values (1, now(), $1)
     on conflict (id) do update set last_seen = excluded.last_seen, port25 = excluded.port25`,
    [port25],
  );
  const count = await requeueAbandoned(db);
  if (count) console.log(`Put back ${count} unfinished address(es).`);
}

const logFailure = (error: Error) => console.error("Worker error:", error.message);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

await checkPort();
await heartbeat();
const timers = [
  setInterval(() => heartbeat().catch(logFailure), HEARTBEAT_MS),
  setInterval(() => checkPort().catch(logFailure), PORT_CHECK_MS),
];
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => (stopping = true));
console.log(`Worker ready as ${config.heloName}.`);

let idleMs = 250;
while (!stopping) {
  try {
    const row = active.size < config.concurrency ? await claimRow(db, config.serverGapMs) : null;
    if (row) {
      idleMs = 250;
      const task: Promise<void> = processRow(context, row).catch(logFailure).finally(() => active.delete(task));
      active.add(task);
      continue;
    }
    await sleep(idleMs);
    idleMs = Math.min(1000, idleMs * 1.5);
  } catch (error) {
    logFailure(error as Error);
    await sleep(3000);
  }
}

console.log("Stopping after the current checks finish.");
timers.forEach(clearInterval);
await Promise.allSettled(active);
await db.end();
