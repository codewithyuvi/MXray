import { createHash } from "node:crypto";
import { detectProvider, mailServerGroup, type Dns } from "../lib/core/dns.ts";
import { HELPER_NAME, type Helper } from "../lib/core/helper.ts";
import { isDisposableDomain, isRoleAccount } from "../lib/core/lists.ts";
import { findPattern } from "../lib/core/pattern.ts";
import { probeMailbox } from "../lib/core/smtp.ts";
import { checkSyntax } from "../lib/core/syntax.ts";
import { makeVerdict, verdictFromProbe, type Subject } from "../lib/core/verdict.ts";
import type { WorkerConfig } from "../lib/server/config.ts";
import type { Db } from "../lib/server/db.ts";
import { findTargets } from "../lib/server/network.ts";
import {
  finishRow, HELPER_KEY, isHelperPaused, pauseHelper, postponeRow, releaseThrottle, sendToProbe, type QueueRow,
} from "../lib/server/queue.ts";
import {
  findCachedCheck, getFreshDomain, knownPattern, saveCatchAll, saveDomain, type DomainRecord,
} from "../lib/server/store.ts";

export interface WorkerContext {
  db: Db;
  dns: Dns;
  config: WorkerConfig;
  canProbe: () => boolean;
  /** Checks mailboxes for us while port 25 is blocked. Null when it isn't set up or its key was refused. */
  helper?: () => Helper | null;
  onHelperRefused?: () => void;
  /** For tests, which talk to a mail server on this machine. */
  smtp?: { port: number; allowPrivate: boolean };
}

async function lookUpDomain({ db, dns }: WorkerContext, domain: string): Promise<DomainRecord | { error: string }> {
  const saved = await getFreshDomain(db, domain);
  if (saved) return saved;
  const mx = await dns.mx(domain);
  if (mx.state === "error") return { error: mx.message };
  const mxHosts = mx.state === "ok" ? mx.hosts : [];
  const record = { domain, mxState: mx.state, mxHosts, provider: detectProvider(mxHosts) };
  await saveDomain(db, record);
  return { ...record, isCatchAll: null };
}

/** The same made-up address every time, so a greylisting server recognises the retry. */
function randomAddress(domain: string, heloName: string): string {
  const id = createHash("sha256").update(`${heloName}|${domain}`).digest("hex").slice(0, 16);
  return `mxray-${id}@${domain}`;
}

async function work(context: WorkerContext, row: QueueRow, onProbe: () => void): Promise<void> {
  const { db, config } = context;

  const syntax = checkSyntax(row.email);
  if (!syntax.ok) {
    const subject = { email: syntax.email, domain: null, role: false, pattern: null, patternMatch: false };
    const verdict = makeVerdict(subject, "invalid", "bad_syntax", { smtpMessage: syntax.message });
    return finishRow(db, row, { verdict });
  }

  const { email, local, domain } = syntax;
  const cached = await findCachedCheck(db, email, config.trustBigProviders);
  if (cached) return finishRow(db, row, { checkId: cached });

  const pattern = findPattern(local, row.name);
  const role = isRoleAccount(local);
  const subject: Subject = {
    email, domain, role, pattern,
    patternMatch: !role && pattern !== null && pattern === (await knownPattern(db, domain, email)),
  };
  const finish = (...result: [Parameters<typeof makeVerdict>[1], Parameters<typeof makeVerdict>[2], Parameters<typeof makeVerdict>[3]?]) =>
    finishRow(db, row, { verdict: makeVerdict(subject, ...result) });

  const record = await lookUpDomain(context, domain);
  if ("error" in record) return finish("unknown", "dns_error", { smtpMessage: record.error });
  if (record.mxState !== "ok") return finish("invalid", record.mxState);
  if (isDisposableDomain(domain)) return finish("risky", "disposable_domain");
  if (record.isCatchAll) return finish("catch_all", "accept_all", { catchAll: true });

  // Helper credits are scarce, so shared inboxes don't get one: they are risky either way.
  const helper = context.canProbe() || role ? null : (context.helper?.() ?? null);
  if (!context.canProbe() && !helper) return finish("unknown", "port_25_blocked");
  if (helper && row.urgent && (await isHelperPaused(db))) return finish("unknown", "daily_limit");

  const serverKey = helper ? HELPER_KEY : mailServerGroup(record.mxHosts, record.provider);
  if (row.stage === "offline" || row.serverKey !== serverKey) return sendToProbe(db, row, domain, serverKey);
  if (helper) return askHelper(context, row, subject, helper, onProbe);

  const targets = await findTargets(context.dns, record.mxHosts, context.smtp?.allowPrivate);
  if (targets.length) onProbe();
  const outcome = await probeMailbox({
    targets,
    port: context.smtp?.port,
    email,
    randomEmail: record.isCatchAll === false ? null : randomAddress(domain, config.heloName),
    heloName: config.heloName,
    mailFrom: config.mailFrom,
  });
  if (outcome.catchAll !== null) await saveCatchAll(db, domain, outcome.catchAll);

  const verdict = verdictFromProbe(subject, outcome, {
    provider: record.provider,
    trustBigProviders: config.trustBigProviders,
  });
  const retry = outcome.kind === "temporary" && row.attempts === 0 ? config.greylistRetryMs : undefined;
  return finishRow(db, row, { verdict }, retry);
}

const CREDIT_CHECK_MS = 60 * 60_000;

async function askHelper(
  context: WorkerContext, row: QueueRow, subject: Subject, helper: Helper, onProbe: () => void,
): Promise<void> {
  const { db, config } = context;
  onProbe();
  const answer = await helper.check(subject.email);

  switch (answer.kind) {
    case "no_credits":
      await pauseHelper(db, CREDIT_CHECK_MS);
      if (row.urgent) return finishRow(db, row, { verdict: makeVerdict(subject, "unknown", "daily_limit") });
      return postponeRow(db, row, 0, false);
    case "bad_key":
      context.onHelperRefused?.();
      return finishRow(db, row, { verdict: makeVerdict(subject, "unknown", "port_25_blocked") });
    case "too_fast":
      await pauseHelper(db, 60_000);
      return postponeRow(db, row, 0, false);
    case "failed":
      if (row.attempts === 0 && !row.urgent) return postponeRow(db, row, 60_000, true);
      return finishRow(db, row, { verdict: makeVerdict(subject, "unknown", "timeout", { smtpMessage: answer.message }) });
    case "invalid":
      return finishRow(db, row, { verdict: makeVerdict(subject, "invalid", answer.reason, { smtpMessage: `Checked by ${HELPER_NAME}` }) });
  }

  const { outcome } = answer;
  if (outcome.catchAll !== null) await saveCatchAll(db, subject.domain!, outcome.catchAll);
  // The service weighs up Google and Microsoft itself, so its "safe to send" is taken as it is.
  const verdict = verdictFromProbe(subject, outcome, { provider: "other", trustBigProviders: true });
  verdict.smtpMessage ??= `Checked by ${HELPER_NAME}`;
  const retry = outcome.kind === "temporary" && row.attempts === 0 ? config.greylistRetryMs : undefined;
  return finishRow(db, row, { verdict }, retry);
}

export async function processRow(context: WorkerContext, row: QueueRow): Promise<void> {
  let probed = false;
  try {
    await work(context, row, () => (probed = true));
  } catch (error) {
    console.error(`Check failed for row ${row.id}:`, error);
    const subject = { email: row.email, domain: row.domain, role: false, pattern: null, patternMatch: false };
    await finishRow(context.db, row, { verdict: makeVerdict(subject, "unknown", "internal_error") });
  } finally {
    if (row.stage === "probe") await releaseThrottle(context.db, row, probed, context.config.domainGapMs);
  }
}
