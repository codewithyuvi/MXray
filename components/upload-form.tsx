"use client";

import { useRouter } from "next/navigation";
import { useState, type DragEvent } from "react";
import { messageOf, request } from "./request.ts";

export function UploadForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const { data } = await request<{ jobId: string }>("/api/jobs", { method: "POST", body });
      router.push(`/jobs/${data.jobId}`);
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    void upload(event.dataTransfer.files[0]);
  }

  return (
    <>
      <label
        className="drop" data-over={over}
        onDragOver={(event) => { event.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <p>
          Drop a CSV here, up to 1,000 rows. It needs an email column. A name column helps MXray learn
          address patterns. You get the same file back with the results added.
        </p>
        <span className="button" aria-hidden="true">{busy ? "Uploading…" : "Choose CSV file"}</span>
        <input
          className="visually-hidden" type="file" accept=".csv,text/csv" aria-label="Choose CSV file" disabled={busy}
          onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }}
        />
      </label>
      <p role="alert" className="error">{error}</p>
    </>
  );
}
