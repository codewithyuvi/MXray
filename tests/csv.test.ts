import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCsv, parseCsv } from "../lib/server/csv.ts";

const result = {
  email: "asha@acme.com", status: "catch_all", reason: "accept_all", score: 50,
  checkedAt: "2026-12-23T10:00:00.000Z", smtpCode: 250, smtpMessage: "OK", patternMatch: false,
} as const;

test("reads the outreach sheet and keeps every column", () => {
  const { headers, rows } = parseCsv('\uFEFFrow,company,email\r\n12,"Acme, Inc",asha@acme.com\r\n13,Beta,x@beta.com\r\n');
  assert.deepEqual(headers, ["row", "company", "email"]);
  assert.deepEqual(rows[0], { cells: ["12", "Acme, Inc", "asha@acme.com"], email: "asha@acme.com", name: null });
  assert.equal(
    buildCsv(headers, [{ cells: rows[0]!.cells, result }, { cells: rows[1]!.cells, result: null }]),
    'row,company,email,status,reason,score,checked_at\r\n' +
      '12,"Acme, Inc",asha@acme.com,catch-all,accept_all,50,2026-12-23T10:00:00.000Z\r\n' +
      "13,Beta,x@beta.com,,,,\r\n",
  );
});

test("picks the column that holds addresses", () => {
  assert.equal(parseCsv("Email sent?,Contact email\nyes,a@acme.com\n").rows[0]!.email, "a@acme.com");
  assert.equal(parseCsv("who,where\nAsha,a@acme.com\n").rows[0]!.email, "a@acme.com");
});

test("works without a header row", () => {
  const { headers, rows } = parseCsv("a@acme.com\nb@acme.com\n");
  assert.equal(headers, null);
  assert.equal(rows.length, 2);
  assert.equal(buildCsv(null, [{ cells: ["a@acme.com"], result }]).split(",")[1], "catch-all");
});

test("reads names from one column or two", () => {
  assert.equal(parseCsv("Name,Email\nAsha Rao,a@acme.com\n").rows[0]!.name, "Asha Rao");
  assert.equal(parseCsv("First Name,Last Name,Email\nAsha,Rao,a@acme.com\n").rows[0]!.name, "Asha Rao");
});

test("doesn't overwrite columns that are already there", () => {
  assert.match(buildCsv(["email", "Status"], []), /^email,Status,mxray_status,reason,/);
});

test("handles short rows, semicolons and blank lines", () => {
  const { headers, rows } = parseCsv("email;company\na@acme.com\n\nb@acme.com;Beta\n");
  assert.equal(rows.length, 2);
  assert.match(buildCsv(headers, [{ cells: rows[0]!.cells, result }]), /\r\na@acme\.com,,catch-all/);
});

test("explains files it can't use", () => {
  assert.throws(() => parseCsv(""), /empty/);
  assert.throws(() => parseCsv("email\n"), /no rows/);
  assert.throws(() => parseCsv("a,b\n1,2\n"), /No email column/);
  assert.throws(() => parseCsv("PK\x03\x04\0\0"), /isn't a CSV/);
  assert.throws(() => parseCsv("email\n" + "a@acme.com\n".repeat(1001)), /1001 rows/);
  assert.equal(parseCsv("email\n" + "a@acme.com\n".repeat(1000)).rows.length, 1000);
});
