import assert from "node:assert/strict";
import { test } from "node:test";
import { hasAccess, isForeignOrigin, sessionValue } from "../lib/server/auth.ts";

const KEY = "test-key";

test("lets in the right key or session, and nothing else", () => {
  assert.equal(hasAccess(KEY, new Headers({ authorization: "Bearer test-key" }), undefined), true);
  assert.equal(hasAccess(KEY, new Headers({ "x-api-key": "test-key" }), undefined), true);
  assert.equal(hasAccess(KEY, new Headers(), sessionValue(KEY)), true);
  assert.equal(hasAccess(KEY, new Headers(), undefined), false);
  assert.equal(hasAccess(KEY, new Headers(), KEY), false);
  assert.equal(hasAccess(KEY, new Headers({ authorization: "Bearer nope" }), sessionValue(KEY)), false);
});

test("spots requests from other sites", () => {
  const from = (origin?: string) => new Headers({ host: "mxray.test", ...(origin && { origin }) });
  assert.equal(isForeignOrigin("POST", from("https://evil.test")), true);
  assert.equal(isForeignOrigin("POST", from("null")), true);
  assert.equal(isForeignOrigin("POST", from("https://mxray.test")), false);
  assert.equal(isForeignOrigin("POST", from()), false);
  const proxied = new Headers({ host: "localhost:3000", "x-forwarded-host": "mxray.test", origin: "https://mxray.test" });
  assert.equal(isForeignOrigin("POST", proxied), false);
  assert.equal(isForeignOrigin("GET", from("https://evil.test")), false);
});
