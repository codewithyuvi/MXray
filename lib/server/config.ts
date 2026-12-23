type Env = Record<string, string | undefined>;

function numberFrom(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a number from ${min} to ${max}, not "${raw}"`);
  }
  return value;
}

export interface WorkerConfig {
  heloName: string;
  mailFrom: string;
  probe: "auto" | "off";
  domainGapMs: number;
  serverGapMs: number;
  greylistRetryMs: number;
  trustBigProviders: boolean;
  dnsServers: string[];
  concurrency: number;
  /** QuickEmailVerification key, used for mailbox checks when port 25 is blocked. */
  helperKey: string | null;
}

export function readWorkerConfig(env: Env = process.env): WorkerConfig {
  const heloName = env.HELO_NAME?.trim() || "localhost.localdomain";
  if (!/^[a-z0-9.-]+$/i.test(heloName)) throw new Error("HELO_NAME must be a hostname");
  const mailFrom = env.MAIL_FROM?.trim() || `probe@${heloName}`;
  if (!/^[^\s<>@]+@[a-z0-9.-]+$/i.test(mailFrom)) throw new Error("MAIL_FROM must be an email address");
  const probe = env.SMTP_PROBE?.trim() || "auto";
  if (probe !== "auto" && probe !== "off") throw new Error('SMTP_PROBE must be "auto" or "off"');

  return {
    heloName,
    mailFrom,
    probe,
    domainGapMs: numberFrom(env, "DOMAIN_GAP_SECONDS", 5, 1, 3600) * 1000,
    serverGapMs: Math.ceil(60_000 / numberFrom(env, "SERVER_PROBES_PER_MINUTE", 6, 1, 20)),
    greylistRetryMs: numberFrom(env, "GREYLIST_RETRY_MINUTES", 10, 5, 15) * 60_000,
    trustBigProviders: env.TRUST_BIG_PROVIDERS?.trim() === "true",
    dnsServers: (env.DNS_SERVERS ?? "").split(",").map((server) => server.trim()).filter(Boolean),
    concurrency: numberFrom(env, "WORKER_CONCURRENCY", 8, 1, 50),
    helperKey: env.QEV_API_KEY?.trim() || null,
  };
}
