import { CsvError, MAX_FILE_BYTES, parseCsv } from "../../../lib/server/csv.ts";
import { errorResponse } from "../../../lib/server/http.ts";
import { getDb } from "../../../lib/server/jobs.ts";
import { createJob } from "../../../lib/server/queue.ts";

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 10_000) {
    return errorResponse(413, "The file is larger than 5 MB.");
  }
  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    file = null;
  }
  if (!(file instanceof File)) return errorResponse(400, 'Send the CSV as form data in a field named "file".');
  if (file.size > MAX_FILE_BYTES) return errorResponse(413, "The file is larger than 5 MB.");

  try {
    const { headers, rows } = parseCsv(await file.text());
    const fileName = file.name.slice(0, 200) || "upload.csv";
    const jobId = await createJob(getDb(), { kind: "file", fileName, headers, rows });
    return Response.json({ jobId, total: rows.length }, { status: 201 });
  } catch (error) {
    if (error instanceof CsvError) return errorResponse(400, error.message);
    throw error;
  }
}
