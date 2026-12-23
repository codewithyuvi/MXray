import assert from "node:assert/strict";
import { test } from "node:test";
import { detectProvider, mailServerGroup } from "../lib/core/dns.ts";

test("recognises Google and Microsoft mail servers", () => {
  assert.equal(detectProvider(["aspmx.l.google.com"]), "google");
  assert.equal(detectProvider(["smtp.google.com"]), "google");
  assert.equal(detectProvider(["acme-com.mail.protection.outlook.com"]), "microsoft");
  assert.equal(detectProvider(["mx.zoho.in"]), "other");
  assert.equal(detectProvider(["mx.notgoogle.com"]), "other");
});

test("groups hosts that belong to the same mail server", () => {
  assert.equal(mailServerGroup(["a-com.mail.protection.outlook.com"], "microsoft"), "microsoft");
  assert.equal(mailServerGroup(["mx2.zoho.in"], "other"), "zoho.in");
  assert.equal(mailServerGroup(["mx1.host.co.in"], "other"), "host.co.in");
  assert.equal(mailServerGroup(["in1-smtp.messagingengine.com"], "other"), "messagingengine.com");
});
