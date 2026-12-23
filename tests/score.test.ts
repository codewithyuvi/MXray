import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreFor } from "../lib/core/score.ts";

test("matches the ranges in the status table", () => {
  assert.equal(scoreFor({ status: "valid", accepted: true }), 90);
  assert.equal(scoreFor({ status: "valid", accepted: true, patternMatch: true }), 100);
  assert.equal(scoreFor({ status: "invalid" }), 0);
  assert.equal(scoreFor({ status: "invalid", role: true, patternMatch: true }), 0);
  assert.equal(scoreFor({ status: "risky", role: true, accepted: true }), 60);
  assert.equal(scoreFor({ status: "risky", role: true, catchAll: true }), 30);
  assert.equal(scoreFor({ status: "unknown" }), 30);
});

test("a known pattern lifts a catch-all address", () => {
  assert.equal(scoreFor({ status: "catch_all", catchAll: true }), 50);
  assert.equal(scoreFor({ status: "catch_all", catchAll: true, patternMatch: true }), 60);
});
