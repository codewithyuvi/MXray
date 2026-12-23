import Link from "next/link";
import { AutoRefresh } from "../components/auto-refresh.tsx";
import { CheckForm } from "../components/check-form.tsx";
import { UploadForm } from "../components/upload-form.tsx";
import { WorkerNotice } from "../components/worker-notice.tsx";
import { getDb, getWorkerState, listJobs } from "../lib/server/jobs.ts";

export const dynamic = "force-dynamic";

export default async function Home() {
  const db = getDb();
  const [worker, jobs] = await Promise.all([getWorkerState(db), listJobs(db)]);
  const isChanging = !worker.online || jobs.some((job) => job.status !== "done");
  return (
    <main>
      {isChanging && <AutoRefresh />}
      <WorkerNotice worker={worker} />
      <CheckForm />
      <section className="lists" aria-labelledby="list-title">
        <h2 id="list-title">Check a whole list</h2>
        <UploadForm />
        {jobs.length > 0 && (
          <ul className="jobs" aria-label="Recent lists">
            {jobs.map((job) => (
              <li key={job.id}>
                <Link href={`/jobs/${job.id}`}>
                  <span className="file">{job.fileName}</span>
                  <span className="muted">
                    {job.status === "done" ? `${job.total} checked` : `${job.done} of ${job.total} checked`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
