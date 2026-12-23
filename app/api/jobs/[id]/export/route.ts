import { buildCsv } from "../../../../../lib/server/csv.ts";
import { errorResponse } from "../../../../../lib/server/http.ts";
import { getDb, getHeaders, getJobRows } from "../../../../../lib/server/jobs.ts";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const job = await getHeaders(db, id);
  if (!job) return errorResponse(404, "There is no job with that id.");

  const csv = buildCsv(job.headers, await getJobRows(db, id));
  const base = (job.fileName ?? "results").replace(/\.[^.]*$/, "");
  const ascii = base.replace(/[^\w .-]/g, "_") || "results";
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition":
        `attachment; filename="${ascii}-checked.csv"; filename*=UTF-8''${encodeURIComponent(`${base}-checked.csv`)}`,
      "cache-control": "no-store",
    },
  });
}
