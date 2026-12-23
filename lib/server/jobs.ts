import type { Status } from "../core/types.ts";
import { createDb, type Db } from "./db.ts";
import { isHelperPaused } from "./queue.ts";
import { toCheckResult, type CheckResult } from "./store.ts";

const globalStore = globalThis as typeof globalThis & { mxrayDb?: Db };
/** One connection pool, kept across hot reloads in development. */
export const getDb = (): Db => (globalStore.mxrayDb ??= createDb());

export interface WorkerState {
  online: boolean;
  port25: "open" | "blocked" | "off" | null;
  /** "limit" means today's free checks are used up. */
  helper: "off" | "on" | "limit" | "bad_key";
}

export async function getWorkerState(db: Db): Promise<WorkerState> {
  const { rows } = await db.query(
    `select port25, helper, last_seen > now() - interval '30 seconds' as online from worker_status`,
  );
  const helper = rows[0]?.helper ?? "off";
  return {
    online: rows[0]?.online ?? false,
    port25: rows[0]?.port25 ?? null,
    helper: helper === "on" && (await isHelperPaused(db)) ? "limit" : helper,
  };
}

export interface JobSummary {
  id: string;
  fileName: string | null;
  total: number;
  done: number;
  status: "queued" | "running" | "done";
  createdAt: string;
}

const toSummary = (row: Record<string, any>): JobSummary => ({
  id: row.id,
  fileName: row.file_name,
  total: row.total,
  done: row.done,
  status: row.status,
  createdAt: new Date(row.created_at).toISOString(),
});

export async function listJobs(db: Db): Promise<JobSummary[]> {
  const { rows } = await db.query(`select * from jobs where kind = 'file' order by created_at desc limit 20`);
  return rows.map(toSummary);
}

export interface JobProgress extends JobSummary {
  counts: Record<Status, number>;
  /** Addresses waiting for their second try after a "try again later" reply. */
  retrying: number;
  worker: WorkerState;
}

export async function getJob(db: Db, id: string): Promise<JobProgress | null> {
  if (!isJobId(id)) return null;
  const [job, tally, worker] = await Promise.all([
    db.query(`select * from jobs where id = $1`, [id]),
    db.query(
      `select c.status, r.state = 'done' as finished, count(*)::int as count
         from job_rows r join checks c on c.id = r.check_id where r.job_id = $1 group by 1, 2`,
      [id],
    ),
    getWorkerState(db),
  ]);
  if (!job.rows[0]) return null;
  const counts: Record<Status, number> = { valid: 0, catch_all: 0, risky: 0, unknown: 0, invalid: 0 };
  let retrying = 0;
  for (const { status, finished, count } of tally.rows) {
    if (finished) counts[status as Status] += count;
    else retrying += count;
  }
  return { ...toSummary(job.rows[0]), counts, retrying, worker };
}

export interface JobRow {
  rowNo: number;
  cells: string[];
  input: string;
  result: CheckResult | null;
  retrying: boolean;
}

export async function getJobRows(db: Db, id: string): Promise<JobRow[]> {
  const { rows } = await db.query(
    `select r.row_no, r.input_json, r.email as input, r.state, c.*
       from job_rows r left join checks c on c.id = r.check_id
      where r.job_id = $1 order by r.row_no`,
    [id],
  );
  return rows.map((row) => ({
    rowNo: row.row_no,
    cells: row.input_json,
    input: row.input,
    result: row.status ? toCheckResult(row) : null,
    retrying: Boolean(row.status) && row.state !== "done",
  }));
}

export const isJobId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

export async function getHeaders(db: Db, id: string): Promise<{ headers: string[] | null; fileName: string | null } | null> {
  if (!isJobId(id)) return null;
  const { rows } = await db.query(`select headers, file_name from jobs where id = $1`, [id]);
  return rows[0] ? { headers: rows[0].headers, fileName: rows[0].file_name } : null;
}

/** Waits for the only address in a single check. Null means it is still in progress. */
export async function waitForSingle(db: Db, jobId: string, timeoutMs: number): Promise<JobRow | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [row] = await getJobRows(db, jobId);
    if (row?.result) return row;
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
