import { findPattern } from "../../../lib/core/pattern.ts";
import { checkSyntax } from "../../../lib/core/syntax.ts";
import { makeVerdict } from "../../../lib/core/verdict.ts";
import { errorResponse, readJson } from "../../../lib/server/http.ts";
import { getDb } from "../../../lib/server/jobs.ts";
import { insertCheck } from "../../../lib/server/store.ts";

/** Records an address known to work, for example because the person replied. */
export async function POST(request: Request) {
  const body = await readJson(request);
  if (typeof body?.email !== "string") return errorResponse(400, 'Send an address as JSON: { "email": "someone@company.com" }.');
  const syntax = checkSyntax(body.email);
  if (!syntax.ok) return errorResponse(400, `${syntax.message}.`);

  const { email, domain, local } = syntax;
  const pattern = findPattern(local, typeof body.name === "string" ? body.name : null);
  const verdict = makeVerdict(
    { email, domain, role: false, pattern, patternMatch: false },
    "valid",
    "confirmed_by_reply",
    { accepted: true },
  );
  await insertCheck(getDb(), verdict);
  return Response.json({ email, domain, pattern });
}
