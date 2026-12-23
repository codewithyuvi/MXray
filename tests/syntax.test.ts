import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSyntax, normalizeEmail } from "../lib/core/syntax.ts";

test("accepts normal addresses", () => {
  for (const email of ["asha@acme.com", "asha.rao+jobs@mail.acme.co.in", "o'neil@acme.io", "a_b-c@x1.dev"]) {
    assert.equal(checkSyntax(email).ok, true, email);
  }
});

test("rejects malformed addresses", () => {
  const bad = [
    "", "asha", "asha@", "@acme.com", "asha@acme", "a b@acme.com", "a..b@acme.com", ".a@acme.com",
    "a.@acme.com", "a@b@acme.com", "a@-acme.com", "a@acme..com", "a@127.0.0.1", "a@acme.c",
    `${"x".repeat(65)}@acme.com`,
  ];
  for (const email of bad) assert.equal(checkSyntax(email).ok, false, JSON.stringify(email));
});

test("never lets a line break or angle bracket reach the mail server", () => {
  assert.equal(checkSyntax("a@acme.com\r\nDATA").ok, false);
  assert.equal(checkSyntax("a>\r\nRCPT@acme.com").ok, false);
});

test("cleans up copied addresses", () => {
  assert.equal(normalizeEmail("  mailto:Asha@Acme.com "), "asha@acme.com");
  assert.equal(normalizeEmail("Asha Rao <asha@acme.com>"), "asha@acme.com");
});

test("converts international domains", () => {
  const result = checkSyntax("info@bücher.de");
  assert.equal(result.ok && result.domain, "xn--bcher-kva.de");
});

test("suggests a fix for common typos", () => {
  const result = checkSyntax("asha@gmial.com");
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.message : "", /asha@gmail\.com/);
});
