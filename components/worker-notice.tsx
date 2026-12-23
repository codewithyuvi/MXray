import type { WorkerState } from "../lib/server/jobs.ts";

/** Says what isn't working right now, or nothing at all. */
export function WorkerNotice({ worker }: { worker: WorkerState }) {
  if (!worker.online) {
    return (
      <p className="notice">
        The worker isn&apos;t running, so nothing is being checked. Start it with <span className="mono">npm run worker</span>.
      </p>
    );
  }
  if (worker.port25 === "open") return null;
  return (
    <p className="notice">
      {worker.port25 === "off" ? "Mailbox checks are turned off. " : "Port 25 is blocked where the worker runs. "}
      MXray can still catch bad formats, dead domains, shared inboxes and throwaway domains, but not whether a mailbox exists.
    </p>
  );
}
