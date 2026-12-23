"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { explainReason, sendAdvice, STATUS_LABEL, STATUS_ORDER } from "../lib/core/explain.ts";
import type { Status } from "../lib/core/types.ts";
import type { JobProgress, JobRow } from "../lib/server/jobs.ts";
import { messageOf, request } from "./request.ts";
import { WorkerNotice } from "./worker-notice.tsx";

const POLL_MS = 2000;

export function JobView({ initialJob, initialRows }: { initialJob: JobProgress; initialRows: JobRow[] }) {
  const [job, setJob] = useState(initialJob);
  const [rows, setRows] = useState(initialRows);
  const [filter, setFilter] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const finished = job.status === "done";

  useEffect(() => {
    if (finished) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function poll() {
      try {
        const next = await request<JobProgress>(`/api/jobs/${initialJob.id}`);
        const latest = await request<{ rows: JobRow[] }>(`/api/jobs/${initialJob.id}/rows`);
        if (stopped) return;
        setRows(latest.data.rows);
        setJob(next.data);
        setError(null);
      } catch (failure) {
        if (!stopped) setError(messageOf(failure));
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    }
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [finished, initialJob.id]);

  const shown = filter ? rows.filter((row) => row.result?.status === filter && !row.retrying) : rows;
  const percent = Math.round((job.done / job.total) * 100);

  return (
    <main>
      <div className="page-head">
        <div>
          <Link href="/">All lists</Link>
          <h1>{job.fileName}</h1>
        </div>
        <a className={finished ? "button" : "button quiet"} href={`/api/jobs/${job.id}/export`} download>
          {finished ? "Download CSV" : "Download results so far"}
        </a>
      </div>

      {!finished && <WorkerNotice worker={job.worker} />}
      <div className="progress-block">
        <p role="status">
          {finished ? `All ${job.total} checked.` : `${job.done} of ${job.total} checked.`}
          {job.retrying > 0 && ` ${job.retrying} will be tried again in a few minutes.`}
        </p>
        {!finished && (
          <>
            <div className="progress" aria-hidden="true"><div style={{ width: `${percent}%` }} /></div>
            <p className="muted">
              {job.worker.helper === "on" || job.worker.helper === "limit"
                ? "The free mailbox checks are limited to 100 a day, so a long list can take a few days. You can close this page, but keep the worker running."
                : "Checks to the same mail server are spaced out, so a long list can take up to an hour. You can close this page."}
            </p>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      <div className="filters" role="group" aria-label="Filter by status">
        <button aria-pressed={filter === null} onClick={() => setFilter(null)}>
          All <span className="count">{job.total}</span>
        </button>
        {STATUS_ORDER.map((status) => (
          <button key={status} aria-pressed={filter === status} onClick={() => setFilter(filter === status ? null : status)}>
            <span className="status" data-status={status}>{STATUS_LABEL[status]}</span>
            <span className="count">{job.counts[status]}</span>
          </button>
        ))}
      </div>

      <div className="table" tabIndex={0} role="region" aria-label="Results">
        <table>
          <thead>
            <tr>
              <th className="num">Row</th><th>Address</th><th>Status</th><th>Why</th><th className="num">Score</th><th>What to do</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ rowNo, input, result, retrying }) => (
              <tr key={rowNo}>
                <td className="num muted">{rowNo}</td>
                <td className="address mono">{input || <span className="muted">(empty)</span>}</td>
                {result ? (
                  <>
                    <td><span className="status" data-status={result.status}>{STATUS_LABEL[result.status]}</span></td>
                    <td className="why">
                      {result.reason === "bad_syntax" && result.smtpMessage ? result.smtpMessage : explainReason(result.reason)}
                    </td>
                    <td className="num">{result.score}</td>
                    <td>{retrying ? "Wait for the retry" : sendAdvice(result.status, result.patternMatch)}</td>
                  </>
                ) : (
                  <td colSpan={4} className="muted">Waiting</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="empty muted">No addresses with this status{finished ? "" : " yet"}.</p>}
      </div>
    </main>
  );
}
