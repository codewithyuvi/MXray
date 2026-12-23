import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import type { Dns, MxLookup } from "../lib/core/dns.ts";
import { readAnswer, type Helper, type HelperAnswer } from "../lib/core/helper.ts";
import { readWorkerConfig } from "../lib/server/config.ts";
import type { Db } from "../lib/server/db.ts";
import { isPublicAddress } from "../lib/server/network.ts";
import { claimRow, createJob, requeueAbandoned } from "../lib/server/queue.ts";
import { processRow, type WorkerContext } from "../worker/process.ts";
import { knows, startFakeSmtp, type FakeOptions, type FakeSmtp } from "./fake-smtp.ts";
import { createTestDb } from "./test-db.ts";

let db: Db;
let drop: () => Promise<void>;
let server: FakeSmtp | null = null;
let lookups: string[] = [];

const zones: Record<string, MxLookup> = {
  "acme.com": { state: "ok", hosts: ["mx.acme.com"] },
  "beta.com": { state: "ok", hosts: ["mx.acme.com"] },
  "gsuite.com": { state: "ok", hosts: ["aspmx.l.google.com"] },
  "mailinator.com": { state: "ok", hosts: ["mail.mailinator.com"] },
  "nomail.com": { state: "no_mx" },
  "flaky.com": { state: "error", message: "DNS lookup failed (ETIMEOUT)" },
};
const dns: Dns = {
  async mx(domain) {
    lookups.push(domain);
    return zones[domain] ?? { state: "no_domain" };
  },
  addresses: async () => ["127.0.0.1"],
};

before(async () => ({ db, drop } = await createTestDb()));
after(() => drop());
beforeEach(async () => {
  lookups = [];
  await db.query("delete from jobs; delete from checks; delete from domains; delete from throttles");
});
afterEach(async () => {
  await server?.close();
  server = null;
});

async function setup(options: FakeOptions = {}, extra: Partial<WorkerContext> = {}): Promise<WorkerContext> {
  server = await startFakeSmtp(options);
  return {
    db,
    dns,
    config: readWorkerConfig({ HELO_NAME: "probe.test" }),
    canProbe: () => true,
    smtp: { port: server.port, allowPrivate: true },
    ...extra,
  };
}

const addJob = (emails: string[], kind: "single" | "file" = "file", name: string | null = null) =>
  createJob(db, { kind, fileName: null, headers: null, rows: emails.map((email) => ({ cells: [email], email, name })) });

/** Works through the queue. skipWaits clears the rate limits between checks. */
async function drain(context: WorkerContext, skipWaits = true) {
  let count = 0;
  for (;;) {
    if (skipWaits) await db.query("delete from throttles");
    const row = await claimRow(db, context.config.serverGapMs);
    if (!row) return count;
    await processRow(context, row);
    count++;
  }
}

async function results(jobId: string) {
  const { rows } = await db.query(
    `select r.email, r.state, c.status, c.reason, c.score, c.pattern_match
       from job_rows r left join checks c on c.id = r.check_id where r.job_id = $1 order by r.row_no`,
    [jobId],
  );
  return rows;
}
const brief = async (jobId: string) => (await results(jobId)).map((row) => `${row.email} ${row.status} ${row.reason}`);

test("a mixed batch gets one result per address", async () => {
  const context = await setup({ rcpt: knows("asha@acme.com", "hr@acme.com") });
  const jobId = await addJob([
    "asha@acme.com", "ghost@acme.com", "hr@acme.com", "not an email", "x@gone.com", "x@nomail.com",
    "x@mailinator.com", "x@flaky.com",
  ]);
  await drain(context);
  assert.deepEqual(await brief(jobId), [
    "asha@acme.com valid mailbox_accepted",
    "ghost@acme.com invalid mailbox_rejected",
    "hr@acme.com risky role_account",
    "not an email invalid bad_syntax",
    "x@gone.com invalid no_domain",
    "x@nomail.com invalid no_mx",
    "x@mailinator.com risky disposable_domain",
    "x@flaky.com unknown dns_error",
  ]);
  const { rows } = await db.query("select done, total, status, finished_at from jobs");
  assert.deepEqual([rows[0].done, rows[0].total, rows[0].status], [8, 8, "done"]);
  assert.ok(rows[0].finished_at);
  assert.ok(!server!.commands.some((command) => /^DATA/i.test(command)));
});

test("catch-all is tested once per domain, then remembered", async () => {
  const context = await setup();
  const jobId = await addJob(["a@acme.com", "b@acme.com", "c@acme.com"]);
  await drain(context);
  assert.ok((await brief(jobId)).every((line) => line.endsWith("catch_all accept_all")));
  assert.equal(server!.connections, 1);
  assert.deepEqual(lookups, ["acme.com"]);
});

test("the made-up address is sent only once to a normal domain", async () => {
  const context = await setup({ rcpt: knows("a@acme.com", "b@acme.com") });
  await addJob(["a@acme.com", "b@acme.com"]);
  await drain(context);
  assert.equal(server!.commands.filter((command) => command.includes("mxray-")).length, 1);
});

test("clear mailbox results are reused, unknown ones are not", async () => {
  const context = await setup({ rcpt: knows("a@acme.com") });
  await addJob(["a@acme.com"]);
  await drain(context);
  const again = await addJob(["A@acme.com"]);
  await drain(context);
  assert.equal(server!.connections, 1);
  assert.equal((await results(again))[0].status, "valid");

  await addJob(["x@flaky.com"]);
  await addJob(["x@flaky.com"]);
  await drain(context);
  assert.equal(lookups.filter((domain) => domain === "flaky.com").length, 2);
});

test("results older than 30 days are checked again", async () => {
  const context = await setup({ rcpt: knows("a@acme.com") });
  await addJob(["a@acme.com"]);
  await drain(context);
  await db.query("update checks set checked_at = now() - interval '31 days'");
  await addJob(["a@acme.com"]);
  await drain(context);
  assert.equal(server!.connections, 2);
});

test("probes to one mail server are spaced out, across domains", async () => {
  const context = await setup({ rcpt: knows() });
  await addJob(["a@acme.com", "b@acme.com", "c@beta.com"]);
  // Three offline steps and one probe. The rest must wait their turn.
  assert.equal(await drain(context, false), 4);
  assert.equal(server!.connections, 1);
  await db.query("update throttles set next_at = now() where key like 'server:%'");
  await db.query("update throttles set next_at = now() + interval '5 seconds' where key = 'domain:acme.com'");
  const next = await claimRow(db, context.config.serverGapMs);
  assert.equal(next?.email, "c@beta.com");
});

test("two workers never claim the same row or the same mail server", async () => {
  const context = await setup();
  await addJob(["a@acme.com", "b@beta.com"]);
  const offline = await Promise.all([claimRow(db, 10_000), claimRow(db, 10_000), claimRow(db, 10_000)]);
  const claimed = offline.filter((row) => row !== null);
  assert.equal(new Set(claimed.map((row) => row.id)).size, 2);
  await Promise.all(claimed.map((row) => processRow(context, row)));
  const probes = await Promise.all([claimRow(db, 10_000), claimRow(db, 10_000)]);
  assert.equal(probes.filter(Boolean).length, 1);
});

test("a single check goes ahead of a batch", async () => {
  await setup();
  await addJob(["a@acme.com", "b@acme.com"]);
  await addJob(["now@acme.com"], "single");
  assert.equal((await claimRow(db, 10_000))?.email, "now@acme.com");
});

test("greylisted addresses are retried once, later", async () => {
  let attempts = 0;
  const context = await setup({
    rcpt: (email) => {
      if (email.startsWith("mxray-")) attempts++;
      if (attempts <= 1) return "450 4.2.0 Greylisted";
      return knows("a@acme.com")(email);
    },
  });
  const jobId = await addJob(["a@acme.com"]);
  await drain(context);
  assert.deepEqual((await results(jobId)).map((row) => [row.state, row.reason]), [["queued", "greylisted"]]);
  const { rows } = await db.query("select extract(epoch from run_at - now()) / 60 as minutes from job_rows");
  assert.ok(rows[0].minutes > 9 && rows[0].minutes <= 10);

  await db.query("update job_rows set run_at = now()");
  await drain(context);
  assert.deepEqual((await results(jobId)).map((row) => [row.state, row.status]), [["done", "valid"]]);
});

test("a server that keeps greylisting ends as unknown", async () => {
  const context = await setup({ rcpt: () => "450 4.2.0 Greylisted" });
  const jobId = await addJob(["a@acme.com"]);
  await drain(context);
  await db.query("update job_rows set run_at = now()");
  await drain(context);
  assert.deepEqual((await results(jobId)).map((row) => [row.state, row.reason]), [["done", "greylisted"]]);
});

test("with port 25 blocked, only the offline checks run", async () => {
  const context = await setup({}, { canProbe: () => false });
  const jobId = await addJob(["a@acme.com", "x@gone.com", "hr@acme.com"]);
  await drain(context);
  assert.deepEqual(await brief(jobId), [
    "a@acme.com unknown port_25_blocked",
    "x@gone.com invalid no_domain",
    "hr@acme.com risky role_account",
  ]);
  assert.equal(server!.connections, 0);
});

/** A stand-in for the helper service, with a limited number of credits. */
function fakeHelper(credits = 100) {
  const asked: string[] = [];
  const state = { credits, asked, answer: null as HelperAnswer | null };
  const helper: Helper = {
    async check(email) {
      if (state.answer) return state.answer;
      if (state.credits <= 0) return { kind: "no_credits" };
      state.credits--;
      asked.push(email);
      if (email.endsWith("@beta.com")) return readAnswer({ result: "valid", reason: "accepted_email", accept_all: "true" });
      return email.startsWith("ghost")
        ? readAnswer({ result: "invalid", reason: "rejected_email" })
        : readAnswer({ result: "valid", reason: "accepted_email", accept_all: "false", safe_to_send: "true" });
    },
  };
  return { state, helper };
}

test("with port 25 blocked, the helper checks mailboxes and no credit is wasted", async () => {
  const { state, helper } = fakeHelper();
  const context = await setup({}, { canProbe: () => false, helper: () => helper });
  const jobId = await addJob([
    "asha@acme.com", "ghost@acme.com", "a@beta.com", "b@beta.com", "sam@gsuite.com",
    "hr@acme.com", "x@gone.com", "bad", "x@mailinator.com", "asha@acme.com",
  ]);
  await drain(context);
  assert.deepEqual(await brief(jobId), [
    "asha@acme.com valid mailbox_accepted",
    "ghost@acme.com invalid mailbox_rejected",
    "a@beta.com catch_all accept_all",
    "b@beta.com catch_all accept_all",
    "sam@gsuite.com valid mailbox_accepted",
    "hr@acme.com risky role_account",
    "x@gone.com invalid no_domain",
    "bad invalid bad_syntax",
    "x@mailinator.com risky disposable_domain",
    "asha@acme.com valid mailbox_accepted",
  ]);
  assert.deepEqual(state.asked.sort(), ["a@beta.com", "asha@acme.com", "ghost@acme.com", "sam@gsuite.com"]);
  assert.equal(server!.connections, 0);
});

test("a list waits when the daily credits run out, then carries on", async () => {
  const { state, helper } = fakeHelper(1);
  const context = await setup({}, { canProbe: () => false, helper: () => helper });
  const jobId = await addJob(["a@acme.com", "b@gsuite.com", "x@gone.com"]);
  const step = async () => {
    // Clears the short gaps but keeps an hour-long pause, as waiting a moment would.
    await db.query("update throttles set next_at = now() where next_at < now() + interval '2 minutes'");
    const row = await claimRow(db, 10_000);
    if (row) await processRow(context, row);
    return row !== null;
  };
  while (await step());
  assert.deepEqual((await results(jobId)).map((row) => [row.state, row.reason]), [
    ["done", "mailbox_accepted"], ["queued", null], ["done", "no_domain"],
  ]);
  const { rows } = await db.query("select extract(epoch from next_at - now()) / 60 as minutes from throttles where key = 'server:helper'");
  assert.ok(rows[0].minutes > 55 && rows[0].minutes <= 60);

  // Someone checking one address gets an answer now instead of waiting.
  const single = await addJob(["c@acme.com", "x@gone.com"], "single");
  while (await step());
  assert.deepEqual(await brief(single), ["c@acme.com unknown daily_limit", "x@gone.com invalid no_domain"]);

  state.credits = 5;
  await db.query("update throttles set next_at = now()");
  while (await step());
  assert.deepEqual(await brief(jobId), [
    "a@acme.com valid mailbox_accepted", "b@gsuite.com valid mailbox_accepted", "x@gone.com invalid no_domain",
  ]);
});

test("a refused key turns the helper off", async () => {
  const { state, helper } = fakeHelper();
  state.answer = { kind: "bad_key" };
  let current: Helper | null = helper;
  const context = await setup({}, { canProbe: () => false, helper: () => current, onHelperRefused: () => (current = null) });
  const jobId = await addJob(["a@acme.com", "b@acme.com"]);
  await drain(context);
  assert.equal(current, null);
  assert.ok((await brief(jobId)).every((line) => line.endsWith("unknown port_25_blocked")));
});

test("a helper failure is tried once more", async () => {
  const { state, helper } = fakeHelper();
  state.answer = { kind: "failed", message: "down" };
  const context = await setup({}, { canProbe: () => false, helper: () => helper });
  const jobId = await addJob(["a@acme.com"]);
  await drain(context);
  assert.equal((await results(jobId))[0].state, "queued");
  await db.query("update job_rows set run_at = now()");
  await drain(context);
  assert.deepEqual(await brief(jobId), ["a@acme.com unknown timeout"]);
});

test("rows waiting for the helper use port 25 once it opens", async () => {
  const { state, helper } = fakeHelper();
  let open = false;
  const context = await setup({ rcpt: knows("a@acme.com") }, { canProbe: () => open, helper: () => helper });
  const jobId = await addJob(["a@acme.com"]);
  await processRow(context, (await claimRow(db, 10_000))!);
  open = true;
  await drain(context);
  assert.deepEqual(await brief(jobId), ["a@acme.com valid mailbox_accepted"]);
  assert.deepEqual([state.asked.length, server!.connections], [0, 1]);
});

test("an accepted Google address is unknown unless Google is trusted", async () => {
  const context = await setup({ rcpt: knows("a@gsuite.com") });
  const first = await addJob(["a@gsuite.com"]);
  await drain(context);
  assert.deepEqual(await brief(first), ["a@gsuite.com unknown provider_hides_result"]);

  const trusting = { ...context, config: { ...context.config, trustBigProviders: true } };
  const second = await addJob(["a@gsuite.com"]);
  await drain(trusting);
  assert.deepEqual(await brief(second), ["a@gsuite.com valid mailbox_accepted"]);
});

test("a confirmed address teaches the pattern for its domain", async () => {
  const context = await setup({ rcpt: knows("asha.rao@acme.com", "vik.shah@acme.com") });
  const jobId = await addJob(["asha.rao@acme.com", "vik.shah@acme.com"]);
  await drain(context);
  assert.deepEqual((await results(jobId)).map((row) => [row.score, row.pattern_match]), [[90, false], [100, true]]);
  const { rows } = await db.query("select pattern from domains where domain = 'acme.com'");
  assert.equal(rows[0].pattern, "first.last");
});

test("rows left by a stopped worker go back in the queue", async () => {
  await setup();
  await addJob(["a@acme.com"]);
  await claimRow(db, 10_000);
  assert.equal(await requeueAbandoned(db), 0);
  await db.query("update job_rows set claimed_at = now() - interval '3 minutes'");
  assert.equal(await requeueAbandoned(db), 1);
});

test("private addresses are never contacted", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1"]) {
    assert.equal(isPublicAddress(address), false, address);
  }
  for (const address of ["8.8.8.8", "142.250.4.27", "2404:6800:4003:c00::1a"]) {
    assert.equal(isPublicAddress(address), true, address);
  }
});
