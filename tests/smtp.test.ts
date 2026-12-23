import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { probeMailbox, type ProbeRequest } from "../lib/core/smtp.ts";
import { knows, startFakeSmtp, type FakeOptions, type FakeSmtp } from "./fake-smtp.ts";

let server: FakeSmtp;
afterEach(() => server.close());

async function probe(options: FakeOptions, extra: Partial<ProbeRequest> = {}) {
  server = await startFakeSmtp(options);
  return probeMailbox({
    targets: ["127.0.0.1"],
    port: server.port,
    email: "asha@acme.com",
    randomEmail: "random-1@acme.com",
    heloName: "probe.test",
    mailFrom: "probe@probe.test",
    ...extra,
  });
}

test("accepted mailbox on a server that rejects random ones", async () => {
  const outcome = await probe({ rcpt: knows("asha@acme.com") });
  assert.equal(outcome.kind, "accepted");
  assert.equal(outcome.catchAll, false);
});

test("rejected mailbox", async () => {
  const outcome = await probe({ rcpt: knows() });
  assert.equal(outcome.kind, "rejected");
  assert.equal(outcome.reply?.code, 550);
});

test("catch-all stops before asking about the real address", async () => {
  const outcome = await probe({});
  assert.equal(outcome.kind, "catch_all");
  assert.ok(!server.commands.some((command) => command.includes("asha@")));
});

test("never sends a message", async () => {
  await probe({ rcpt: knows("asha@acme.com") });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(server.commands, [
    "EHLO probe.test",
    "MAIL FROM:<probe@probe.test>",
    "RCPT TO:<random-1@acme.com>",
    "RCPT TO:<asha@acme.com>",
    "QUIT",
  ]);
});

test("greylisting is temporary, and both addresses are asked", async () => {
  const outcome = await probe({ rcpt: () => "450 4.2.0 Greylisted" });
  assert.equal(outcome.kind, "temporary");
  assert.equal(server.commands.filter((command) => command.startsWith("RCPT")).length, 2);
});

test("doesn't call a mailbox valid when the random check was greylisted", async () => {
  const outcome = await probe({
    rcpt: (email) => (email === "asha@acme.com" ? "250 OK" : "450 4.2.0 Greylisted"),
  });
  assert.equal(outcome.kind, "temporary");
});

test("a server that blocks us says nothing about the mailbox", async () => {
  const outcome = await probe({ rcpt: () => "550 5.7.1 Client host blocked using Spamhaus" });
  assert.equal(outcome.kind, "blocked");
});

test("a refusal in the greeting is a block, a 421 is temporary", async () => {
  assert.equal((await probe({ greeting: "554 No thanks" })).kind, "blocked");
  await server.close();
  assert.equal((await probe({ greeting: "421 Too busy" })).kind, "temporary");
});

test("falls back to HELO", async () => {
  const outcome = await probe({ ehlo: "502 Not implemented", rcpt: knows("asha@acme.com") });
  assert.equal(outcome.kind, "accepted");
});

test("copes with replies that arrive in pieces", async () => {
  const outcome = await probe({ drip: true, rcpt: knows("asha@acme.com") });
  assert.equal(outcome.kind, "accepted");
});

test("gives up on a silent server", async () => {
  const started = Date.now();
  const outcome = await probe({ rcpt: () => null }, { totalTimeoutMs: 300 });
  assert.equal(outcome.kind, "timeout");
  assert.ok(Date.now() - started < 1500);
});

test("tries the next server when the first refuses the connection", async () => {
  const outcome = await probe({ rcpt: knows("asha@acme.com") }, { targets: ["127.0.0.2", "127.0.0.1"] });
  assert.equal(outcome.kind, "accepted");
});

test("reports a server that can't be reached", async () => {
  const outcome = await probe({}, { targets: [] });
  assert.equal(outcome.kind, "unreachable");
});
