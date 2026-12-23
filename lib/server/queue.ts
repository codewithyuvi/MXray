import { transaction, type Db } from "./db.ts";
import { insertCheck } from "./store.ts";
import type { Verdict } from "../core/types.ts";

export interface NewRow {
  cells: string[];
  email: string;
  name: string | null;
}

export interface QueueRow {
  id: string;
  jobId: string;
  email: string;
  name: string | null;
  stage: "offline" | "probe";
  attempts: number;
  domain: string | null;
  serverKey: string | null;
  /** True for a single check, where someone is waiting for the answer. */
  urgent: boolean;
}

/** Stands in for the mail server on rows that the helper service will check. */
export const HELPER_KEY = "helper";
const HELPER_GAP_MS = 1000;

/** Longest a domain stays reserved while one of its addresses is being probed. */
const DOMAIN_LEASE_MS = 60_000;

export async function createJob(
  db: Db,
  job: { kind: "single" | "file"; fileName: string | null; headers: string[] | null; rows: NewRow[] },
): Promise<string> {
  return transaction(db, async (client) => {
    const { rows } = await client.query(
      `insert into jobs (kind, file_name, headers, total) values ($1, $2, $3, $4) returning id`,
      [job.kind, job.fileName, job.headers && JSON.stringify(job.headers), job.rows.length],
    );
    const jobId: string = rows[0].id;
    await client.query(
      `insert into job_rows (job_id, row_no, input_json, email, person_name, priority)
       select $1, item.ordinality, item.value -> 'cells', item.value ->> 'email', item.value ->> 'name', $3
         from jsonb_array_elements($2::jsonb) with ordinality as item`,
      [jobId, JSON.stringify(job.rows), job.kind === "single" ? 10 : 0],
    );
    return jobId;
  });
}

/**
 * Takes the next address that may be worked on now. A probe is only handed out
 * when both its domain and its mail server are past their waiting time, so the
 * limits hold across restarts and even with more than one worker.
 */
export async function claimRow(db: Db, serverGapMs: number): Promise<QueueRow | null> {
  return transaction(db, async (client) => {
    await client.query("select pg_advisory_xact_lock(72111)");
    const { rows } = await client.query(
      `select r.id, r.job_id, r.email, r.person_name, r.stage, r.attempts, r.domain, r.server_key, r.priority
         from job_rows r
         left join throttles d on d.key = 'domain:' || r.domain
         left join throttles s on s.key = 'server:' || r.server_key
        where r.state = 'queued' and r.run_at <= now()
          and (r.stage = 'offline'
               or (coalesce(d.next_at, '-infinity') <= now() and coalesce(s.next_at, '-infinity') <= now()))
        order by r.priority desc, r.run_at, r.id
        limit 1`,
    );
    const row = rows[0];
    if (!row) return null;

    await client.query(`update job_rows set state = 'running', claimed_at = now() where id = $1`, [row.id]);
    await client.query(`update jobs set status = 'running' where id = $1 and status = 'queued'`, [row.job_id]);
    if (row.stage === "probe") {
      await client.query(
        `insert into throttles (key, next_at)
         values ($1, now() + $2 * interval '1 ms'), ($3, now() + $4 * interval '1 ms')
         on conflict (key) do update set next_at = excluded.next_at`,
        [`domain:${row.domain}`, DOMAIN_LEASE_MS, `server:${row.server_key}`,
          row.server_key === HELPER_KEY ? HELPER_GAP_MS : serverGapMs],
      );
    }
    return {
      id: row.id,
      jobId: row.job_id,
      email: row.email,
      name: row.person_name,
      stage: row.stage,
      attempts: row.attempts,
      domain: row.domain,
      serverKey: row.server_key,
      urgent: row.priority > 0,
    };
  });
}

/** Ends the domain's reservation. If no server was contacted, nobody has to wait. */
export async function releaseThrottle(db: Db, row: QueueRow, probed: boolean, domainGapMs: number): Promise<void> {
  await db.query(`update throttles set next_at = now() + $2 * interval '1 ms' where key = $1`, [
    `domain:${row.domain}`,
    probed ? domainGapMs : 0,
  ]);
  if (!probed) await db.query(`update throttles set next_at = now() where key = $1`, [`server:${row.serverKey}`]);
}

export async function sendToProbe(db: Db, row: QueueRow, domain: string, serverKey: string): Promise<void> {
  await db.query(
    `update job_rows set state = 'queued', stage = 'probe', domain = $2, server_key = $3
      where id = $1 and state = 'running'`,
    [row.id, domain, serverKey],
  );
}

/** Stops all helper checks for a while, for example until the daily credits renew. */
export async function pauseHelper(db: Db, forMs: number): Promise<void> {
  await db.query(
    `insert into throttles (key, next_at) values ($1, now() + $2 * interval '1 ms')
     on conflict (key) do update set next_at = excluded.next_at`,
    [`server:${HELPER_KEY}`, forMs],
  );
}

/** True when the pause is too long for someone to wait through. */
export async function isHelperPaused(db: Db): Promise<boolean> {
  const { rowCount } = await db.query(
    `select 1 from throttles where key = $1 and next_at > now() + interval '2 minutes'`,
    [`server:${HELPER_KEY}`],
  );
  return Boolean(rowCount);
}

/** Puts a row back without a result. */
export async function postponeRow(db: Db, row: QueueRow, forMs: number, countAttempt: boolean): Promise<void> {
  await db.query(
    `update job_rows set state = 'queued', run_at = now() + $2 * interval '1 ms', attempts = attempts + $3
      where id = $1 and state = 'running'`,
    [row.id, forMs, countAttempt ? 1 : 0],
  );
}

/** Stores a result. With retryInMs the row goes back in the queue and keeps this result until then. */
export async function finishRow(
  db: Db,
  row: QueueRow,
  result: { verdict: Verdict } | { checkId: string },
  retryInMs?: number,
): Promise<void> {
  await transaction(db, async (client) => {
    const held = await client.query(`select 1 from job_rows where id = $1 and state = 'running' for update`, [row.id]);
    if (!held.rowCount) return;
    const checkId = "checkId" in result ? result.checkId : await insertCheck(client, result.verdict);

    if (retryInMs !== undefined) {
      await client.query(
        `update job_rows set state = 'queued', check_id = $2, attempts = attempts + 1,
                run_at = now() + $3 * interval '1 ms' where id = $1`,
        [row.id, checkId, retryInMs],
      );
      return;
    }
    await client.query(`update job_rows set state = 'done', check_id = $2 where id = $1`, [row.id, checkId]);
    await client.query(
      `update jobs set done = done + 1,
              status = case when done + 1 >= total then 'done' else status end,
              finished_at = case when done + 1 >= total then now() end
        where id = $1`,
      [row.jobId],
    );
  });
}

/** Puts back rows whose worker stopped halfway. */
export async function requeueAbandoned(db: Db): Promise<number> {
  const { rowCount } = await db.query(
    `update job_rows set state = 'queued' where state = 'running' and claimed_at < now() - interval '2 minutes'`,
  );
  return rowCount ?? 0;
}
