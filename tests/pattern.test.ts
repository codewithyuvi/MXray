import assert from "node:assert/strict";
import { test } from "node:test";
import { findPattern } from "../lib/core/pattern.ts";

test("uses the name when there is one", () => {
  assert.equal(findPattern("asha", "Asha Rao"), "first");
  assert.equal(findPattern("arao", "Asha Rao"), "flast");
  assert.equal(findPattern("asha.rao", "Asha Rao"), "first.last");
  assert.equal(findPattern("rao.asha", "Asha Rao"), "last.first");
  assert.equal(findPattern("ashar", "Asha Rao"), "firstl");
  assert.equal(findPattern("jose_nunez", "José Núñez"), "first_last");
});

test("falls back to the shape of the address", () => {
  assert.equal(findPattern("asha.rao"), "first.last");
  assert.equal(findPattern("a.rao"), "f.last");
  assert.equal(findPattern("asha_r"), "first_l");
});

test("doesn't guess when the shape is ambiguous", () => {
  assert.equal(findPattern("asha"), null);
  assert.equal(findPattern("arao"), null);
  assert.equal(findPattern("asha.rao.k"), null);
  assert.equal(findPattern("asha", "Vikram Shah"), null);
});
