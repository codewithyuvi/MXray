import { errorResponse } from "../../../../../lib/server/http.ts";
import { getDb, getJobRows, isJobId } from "../../../../../lib/server/jobs.ts";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rows = isJobId(id) ? await getJobRows(getDb(), id) : [];
  return rows.length ? Response.json({ rows }) : errorResponse(404, "There is no job with that id.");
}
