"use client";

import { useState, type FormEvent } from "react";
import { messageOf, postJson } from "./request.ts";

export function LoginForm() {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/login", { key });
      window.location.assign("/");
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="key">API key</label>
      <input
        id="key" type="password" autoComplete="current-password" required value={key}
        onChange={(event) => setKey(event.target.value)}
      />
      <button className="button" disabled={busy}>Sign in</button>
      <p role="alert" className="error">{error}</p>
    </form>
  );
}
