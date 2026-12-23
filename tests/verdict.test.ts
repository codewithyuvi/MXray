import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProbeOutcome } from "../lib/core/smtp.ts";
import { verdictFromProbe, type Subject } from "../lib/core/verdict.ts";

const asha: Subject = { email: "asha@acme.com", domain: "acme.com", role: false, pattern: null, patternMatch: false };
const hr: Subject = { ...asha, email: "hr@acme.com", role: true };
const other = { provider: "other", trustBigProviders: false } as const;
const outcome = (kind: "accepted" | "catch_all" | "rejected" | "temporary" | "full" | "blocked"): ProbeOutcome => ({
  kind, catchAll: kind === "catch_all", reply: { code: 250, text: "ok" },
});
const brief = (subject: Subject, kind: Parameters<typeof outcome>[0], options: Parameters<typeof verdictFromProbe>[2] = other) => {
  const { status, reason, score } = verdictFromProbe(subject, outcome(kind), options);
  return [status, reason, score];
};

test("maps each probe outcome to a status", () => {
  assert.deepEqual(brief(asha, "accepted"), ["valid", "mailbox_accepted", 90]);
  assert.deepEqual(brief(asha, "catch_all"), ["catch_all", "accept_all", 50]);
  assert.deepEqual(brief(asha, "rejected"), ["invalid", "mailbox_rejected", 0]);
  assert.deepEqual(brief(asha, "temporary"), ["unknown", "greylisted", 30]);
  assert.deepEqual(brief(asha, "full"), ["risky", "full_inbox", 50]);
  assert.deepEqual(brief(asha, "blocked"), ["unknown", "blocked_by_server", 30]);
});

test("role accounts stay risky unless the mailbox doesn't exist", () => {
  assert.deepEqual(brief(hr, "accepted"), ["risky", "role_account", 60]);
  assert.deepEqual(brief(hr, "catch_all"), ["risky", "role_account", 30]);
  assert.deepEqual(brief(hr, "rejected"), ["invalid", "mailbox_rejected", 0]);
});

test("Google and Microsoft acceptance counts only when trusted", () => {
  const google = { provider: "google", trustBigProviders: false } as const;
  assert.deepEqual(brief(asha, "accepted", google), ["unknown", "provider_hides_result", 30]);
  assert.deepEqual(brief(asha, "rejected", google), ["invalid", "mailbox_rejected", 0]);
  assert.deepEqual(brief(asha, "accepted", { ...google, trustBigProviders: true }), ["valid", "mailbox_accepted", 90]);
});
