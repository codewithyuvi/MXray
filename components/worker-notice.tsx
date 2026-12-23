import type { WorkerState } from "../lib/server/jobs.ts";

/** Says how mailbox checks are limited right now, or nothing at all. */
export function WorkerNotice({ worker }: { worker: WorkerState }) {
  if (!worker.online) {
    return (
      <p className="notice">
        The worker isn&apos;t running, so nothing is being checked. Start it with <span className="mono">npm run worker</span>.
      </p>
    );
  }
  if (worker.port25 === "open") return null;
  if (worker.helper === "on") {
    return <p className="muted">Port 25 is blocked here, so mailbox checks go through QuickEmailVerification.</p>;
  }
  if (worker.helper === "limit") {
    return (
      <p className="notice">
        Today&apos;s free mailbox checks are used up. Lists carry on by themselves when they renew, as long as the worker is running.
      </p>
    );
  }
  if (worker.helper === "bad_key") {
    return (
      <p className="notice">
        QuickEmailVerification refused the key. Fix <span className="mono">QEV_API_KEY</span> in{" "}
        <span className="mono">.env</span>, then restart the worker.
      </p>
    );
  }
  return (
    <p className="notice">
      {worker.port25 === "off" ? "Mailbox checks are turned off. " : "Port 25 is blocked where the worker runs. "}
      MXray can still catch bad formats, dead domains, shared inboxes and throwaway domains, but not whether a mailbox
      exists. To check that too, get a free key from{" "}
      <a href="https://quickemailverification.com" target="_blank" rel="noreferrer">QuickEmailVerification</a> and add it to{" "}
      <span className="mono">.env</span> as <span className="mono">QEV_API_KEY</span>.
    </p>
  );
}
