import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JobView } from "../../../components/job-view.tsx";
import { getDb, getJob, getJobRows } from "../../../lib/server/jobs.ts";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Results" };

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const job = await getJob(db, id);
  if (!job) notFound();
  return <JobView initialJob={job} initialRows={await getJobRows(db, id)} />;
}
