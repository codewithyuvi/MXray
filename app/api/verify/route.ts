import { errorResponse, readJson } from "../../../lib/server/http.ts";
import { getDb, getWorkerState, waitForSingle } from "../../../lib/server/jobs.ts";
import { createJob } from "../../../lib/server/queue.ts";

export const maxDuration = 20;

/** Leaves room to answer inside the 15 second target. */
const WAIT_MS = 14_000;

export async function POST(request: Request) {
  const body = await readJson(request);
  const email = typeof body?.email === "string" ? body.email.replaceAll("\0", "").toWellFormed() : null;
  const name = typeof body?.name === "string" ? body.name.replaceAll("\0", "").toWellFormed().trim().slice(0, 200) || null : null;
  if (!email?.trim() || email.length > 500) {
    return errorResponse(400, 'Send an address as JSON: { "email": "someone@company.com" }.');
  }

  const db = getDb();
  if (!(await getWorkerState(db)).online) {
    return errorResponse(503, "The worker isn't running, so nothing can be checked. Start it with: npm run worker");
  }
  const jobId = await createJob(db, {
    kind: "single",
    fileName: null,
    headers: null,
    rows: [{ cells: [email], email, name }],
  });
  const row = await waitForSingle(db, jobId, WAIT_MS);
  if (!row?.result) return Response.json({ pending: true, jobId }, { status: 202 });
  return Response.json({ ...row.result, retrying: row.retrying });
}
