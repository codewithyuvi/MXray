import { errorResponse } from "../../../../lib/server/http.ts";
import { getDb, getJob } from "../../../../lib/server/jobs.ts";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const job = await getJob(getDb(), (await params).id);
  return job ? Response.json(job) : errorResponse(404, "There is no job with that id.");
}
