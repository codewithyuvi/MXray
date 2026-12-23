import assert from "node:assert/strict";
import { test } from "node:test";
import { isDisposableDomain, isRoleAccount } from "../lib/core/lists.ts";

test("flags role accounts", () => {
  for (const local of ["hr", "careers", "info", "jobs", "careers.india", "jobs+eng", "human-resources"]) {
    assert.equal(isRoleAccount(local), true, local);
  }
});

test("leaves people alone", () => {
  for (const local of ["asha", "asha.rao", "hrithik", "jobin", "infanta.m", "salesh"]) {
    assert.equal(isRoleAccount(local), false, local);
  }
});

test("flags disposable domains and their subdomains", () => {
  assert.equal(isDisposableDomain("mailinator.com"), true);
  assert.equal(isDisposableDomain("inbox.mailinator.com"), true);
  assert.equal(isDisposableDomain("gmail.com"), false);
  assert.equal(isDisposableDomain("acme.co.in"), false);
});
