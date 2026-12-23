import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyReply, type ReplyKind } from "../lib/core/reply.ts";

const cases: [number, string, ReplyKind][] = [
  [250, "2.1.5 OK", "accepted"],
  [252, "2.1.5 Cannot verify user", "unsure"],
  [550, "5.1.1 The email account that you tried to reach does not exist.", "rejected"],
  [550, "5.4.1 Recipient address rejected: Access denied.", "rejected"],
  [550, "No such user here", "rejected"],
  [550, "Requested action not taken", "rejected"],
  [554, "5.7.1 user unknown", "rejected"],
  [550, "5.7.1 Service unavailable, client host blocked using Spamhaus", "blocked"],
  [550, "Your IP has a poor reputation", "blocked"],
  [550, "5.1.8 Sender address rejected: domain not found", "blocked"],
  [530, "5.7.0 Must issue a STARTTLS command first", "blocked"],
  [554, "Transaction failed", "blocked"],
  [450, "4.2.0 Greylisted, please try again later", "temporary"],
  [451, "4.7.1 Try again", "temporary"],
  [452, "4.2.2 The email account is over quota", "full"],
  [552, "5.2.2 Mailbox full", "full"],
];

for (const [code, text, kind] of cases) {
  test(`${code} ${text} -> ${kind}`, () => assert.equal(classifyReply({ code, text }), kind));
}
