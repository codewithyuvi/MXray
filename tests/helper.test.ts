import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, test } from "node:test";
import { createHelper, readAnswer } from "../lib/core/helper.ts";

let server: Server | null = null;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

/** Starts a stand-in for the service and returns its address. */
async function serve(status: number, body: string, seen: string[] = []): Promise<string> {
  server = createServer((request, response) => {
    seen.push(request.url ?? "");
    response.writeHead(status, { "content-type": "application/json", connection: "close" }).end(body);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/verify`;
}

const kindOf = (body: Record<string, unknown>) => {
  const answer = readAnswer(body);
  return answer.kind === "outcome" ? answer.outcome.kind : answer.kind === "invalid" ? answer.reason : answer.kind;
};

test("understands every documented reason", () => {
  assert.equal(kindOf({ result: "valid", reason: "accepted_email", accept_all: "false", safe_to_send: "true" }), "accepted");
  assert.equal(kindOf({ result: "valid", reason: "accepted_email", accept_all: false, safe_to_send: true }), "accepted");
  assert.equal(kindOf({ result: "valid", reason: "accepted_email", accept_all: "true", safe_to_send: "false" }), "catch_all");
  assert.equal(kindOf({ result: "valid", reason: "accepted_email", accept_all: "false", safe_to_send: "false" }), "unsure");
  assert.equal(kindOf({ result: "invalid", reason: "rejected_email" }), "rejected");
  assert.equal(kindOf({ result: "invalid", reason: "exceeded_storage" }), "full");
  assert.equal(kindOf({ result: "invalid", reason: "invalid_domain" }), "no_domain");
  assert.equal(kindOf({ result: "invalid", reason: "no_mx_record" }), "no_mx");
  assert.equal(kindOf({ result: "invalid", reason: "invalid_email" }), "bad_syntax");
  assert.equal(kindOf({ result: "unknown", reason: "temporarily_blocked" }), "temporary");
  for (const reason of ["timeout", "no_connect", "unavailable_smtp", "unexpected_error"]) {
    assert.equal(kindOf({ result: "unknown", reason }), "timeout");
  }
  assert.equal(kindOf({ hello: "world" }), "failed");
});

test("sends the address and key, safely encoded", async () => {
  const seen: string[] = [];
  const url = await serve(200, '{"result":"invalid","reason":"rejected_email"}', seen);
  await createHelper("k&y", url).check("a+b@acme.com");
  assert.deepEqual(seen, ["/v1/verify?email=a%2Bb%40acme.com&apikey=k%26y"]);
});

for (const [status, body, kind] of [
  [402, "{}", "no_credits"],
  [200, '{"success":"false","message":"Low credit. Payment required"}', "no_credits"],
  [401, "{}", "bad_key"],
  [403, "{}", "bad_key"],
  [429, "{}", "too_fast"],
  [500, "oops", "failed"],
  [200, "<html>", "failed"],
] as const) {
  test(`${status} ${body} -> ${kind}`, async () => {
    assert.equal((await createHelper("key", await serve(status, body)).check("a@acme.com")).kind, kind);
  });
}

test("a failed connection never reveals the key", async () => {
  const answer = await createHelper("secret-key", "http://127.0.0.1:1/v1/verify").check("a@acme.com");
  assert.equal(answer.kind, "failed");
  assert.doesNotMatch(JSON.stringify(answer), /secret-key/);
});
