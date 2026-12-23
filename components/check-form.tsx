"use client";

import { useRef, useState, type FormEvent } from "react";
import { explainReason, sendAdvice, STATUS_LABEL, traceSteps, type Step } from "../lib/core/explain.ts";
import type { CheckResult } from "../lib/server/store.ts";
import { messageOf, postJson, request } from "./request.ts";

type Result = CheckResult & { retrying: boolean };
type Reply = Result | { pending: true; jobId: string };

const IDLE_STEPS: Step[] = [
  { name: "Format", state: "skip", note: "Is it written correctly?" },
  { name: "Domain", state: "skip", note: "Does it receive mail?" },
  { name: "Lists", state: "skip", note: "Shared or throwaway?" },
  { name: "Catch-all", state: "skip", note: "Does it accept anything?" },
  { name: "Mailbox", state: "skip", note: "Does this one exist?" },
];
const SYMBOL = { pass: "✓", warn: "!", fail: "×", skip: "" };
const STATE_LABEL = { pass: "passed", warn: "warning", fail: "failed", skip: "not checked" };

async function followUp(jobId: string, isCurrent: () => boolean): Promise<Result | null> {
  while (isCurrent()) {
    const { data } = await request<{ rows: { result: CheckResult | null; retrying: boolean }[] }>(`/api/jobs/${jobId}/rows`);
    const row = data.rows[0];
    if (row?.result) return { ...row.result, retrying: row.retrying };
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return null;
}

export function CheckForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<"checking" | "waiting" | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) return setError("Type an email address first.");
    const id = ++run.current;
    setBusy("checking");
    setError(null);
    setResult(null);
    try {
      const { data } = await postJson<Reply>("/api/verify", { email });
      if ("pending" in data) setBusy("waiting");
      const final = "pending" in data ? await followUp(data.jobId, () => run.current === id) : data;
      if (run.current === id) setResult(final);
    } catch (failure) {
      if (run.current === id) setError(messageOf(failure));
    } finally {
      if (run.current === id) setBusy(null);
    }
  }

  const steps = result ? traceSteps(result) : IDLE_STEPS;
  return (
    <section className="film" aria-labelledby="check-title">
      <div>
        <h1 id="check-title">Will this address bounce?</h1>
        <p className="lead">MXray asks the mail server directly. No email is ever sent.</p>
      </div>
      <form onSubmit={submit} noValidate>
        <label className="visually-hidden" htmlFor="email">Email address</label>
        <input
          id="email" type="email" inputMode="email" autoComplete="off" spellCheck={false}
          placeholder="name@company.com" value={email} onChange={(event) => setEmail(event.target.value)}
        />
        <button className="button" disabled={busy !== null}>{busy ? "Checking…" : "Check address"}</button>
      </form>

      <div role="status" className={result || busy === "waiting" || error ? undefined : "visually-hidden"}>
        {busy === "waiting" && <p>Waiting for a turn with this mail server. The result will show up here.</p>}
        {error && <p className="error">{error}</p>}
        {result && <Verdict result={result} />}
      </div>

      <ol className={busy ? "trace scanning" : "trace"} aria-label="The five checks">
        {steps.map((step) => (
          <li key={step.name} data-state={step.state}>
            <span className="node" aria-hidden="true">{SYMBOL[step.state]}</span>
            <span className="name">
              {step.name}
              {result && <span className="visually-hidden"> {STATE_LABEL[step.state]}</span>}
            </span>
            <span className="note">{step.note}</span>
          </li>
        ))}
      </ol>
      {result && result.status !== "invalid" && result.reason !== "confirmed_by_reply" && (
        <Confirm key={result.email} email={result.email} />
      )}
    </section>
  );
}

function Verdict({ result }: { result: Result }) {
  return (
    <div className="verdict">
      <div className="verdict-line">
        <span className="verdict-status">{STATUS_LABEL[result.status]}</span>
        <span className="verdict-email mono">{result.email}</span>
      </div>
      <p>
        {explainReason(result.reason)}
        {result.retrying && " MXray will try once more in a few minutes. Check the address again after that."}
      </p>
      <div className="facts">
        <span>Score <strong>{result.score}</strong></span>
        <span>What to do <strong>{sendAdvice(result.status, result.patternMatch)}</strong></span>
        <span>Checked <strong>{new Date(result.checkedAt).toLocaleString()}</strong></span>
      </div>
    </div>
  );
}

function Confirm({ email }: { email: string }) {
  const [name, setName] = useState("");
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await postJson<{ domain: string; pattern: string | null }>("/api/confirm", { email, name });
      setMessage({
        failed: false,
        text: data.pattern
          ? `Saved. Other ${data.pattern} addresses at ${data.domain} will now score higher.`
          : "Saved. Add the person's full name to also learn the pattern for this domain.",
      });
    } catch (failure) {
      setMessage({ failed: true, text: messageOf(failure) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="confirm">
      <p>Did this person reply to you? Confirm the address, and MXray learns how their company writes addresses.</p>
      <form onSubmit={submit}>
        <label className="visually-hidden" htmlFor="person">Person&apos;s full name (optional)</label>
        <input id="person" placeholder="Full name (optional)" value={name} onChange={(event) => setName(event.target.value)} />
        <button className="button quiet" disabled={saving}>Confirm address</button>
      </form>
      <p role="status" className={message?.failed ? "error" : undefined}>{message?.text}</p>
    </div>
  );
}
