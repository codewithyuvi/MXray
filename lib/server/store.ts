import type { Db } from "./db.ts";
import type { Provider, Reason, Status, Verdict } from "../core/types.ts";

export interface DomainRecord {
  domain: string;
  mxState: "ok" | "no_domain" | "no_mx";
  mxHosts: string[];
  provider: Provider;
  /** Null when it was never tested or the test is more than 7 days old. */
  isCatchAll: boolean | null;
}

/** Domain results stay fresh for 7 days. */
export async function getFreshDomain(db: Db, domain: string): Promise<DomainRecord | null> {
  const { rows } = await db.query(
    `select domain, mx_state, mx_hosts, provider,
            case when catch_all_checked_at > now() - interval '7 days' then is_catch_all end as is_catch_all
       from domains
      where domain = $1 and checked_at > now() - interval '7 days'`,
    [domain],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    domain: row.domain,
    mxState: row.mx_state,
    mxHosts: row.mx_hosts,
    provider: row.provider,
    isCatchAll: row.is_catch_all,
  };
}

export async function saveDomain(db: Db, record: Omit<DomainRecord, "isCatchAll">): Promise<void> {
  await db.query(
    `insert into domains (domain, mx_state, mx_hosts, provider) values ($1, $2, $3, $4)
     on conflict (domain) do update
        set mx_state = excluded.mx_state, mx_hosts = excluded.mx_hosts,
            provider = excluded.provider, checked_at = now()`,
    [record.domain, record.mxState, record.mxHosts, record.provider],
  );
}

export async function saveCatchAll(db: Db, domain: string, isCatchAll: boolean): Promise<void> {
  await db.query(
    `update domains set is_catch_all = $2, catch_all_checked_at = now() where domain = $1`,
    [domain, isCatchAll],
  );
}

/** A clear answer about this mailbox from the last 30 days. Unknown results are never reused. */
export async function findCachedCheck(db: Db, email: string, trustBigProviders: boolean): Promise<string | null> {
  const { rows } = await db.query(
    `select id from checks
      where email = $1 and checked_at > now() - interval '30 days'
        and (reason in ('mailbox_accepted', 'confirmed_by_reply', 'mailbox_rejected', 'full_inbox')
             or (reason = 'role_account' and smtp_code = 250)
             or (reason = 'provider_hides_result' and smtp_code = 250 and not $2))
      order by checked_at desc limit 1`,
    [email, trustBigProviders],
  );
  return rows[0]?.id ?? null;
}

/** The most common pattern among other confirmed addresses at the domain. */
export async function knownPattern(db: Db, domain: string, exceptEmail: string): Promise<string | null> {
  const { rows } = await db.query(
    `select pattern from checks
      where domain = $1 and status = 'valid' and pattern is not null and email <> $2
      group by pattern order by count(distinct email) desc, max(checked_at) desc limit 1`,
    [domain, exceptEmail],
  );
  return rows[0]?.pattern ?? null;
}

type Queryable = Pick<Db, "query">;

export async function insertCheck(db: Queryable, verdict: Verdict): Promise<string> {
  const { rows } = await db.query(
    `insert into checks (email, domain, status, reason, score, smtp_code, smtp_message, pattern, pattern_match)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [
      verdict.email, verdict.domain, verdict.status, verdict.reason, verdict.score,
      // Postgres text can't hold a NUL byte, and a mail server can send one.
      verdict.smtpCode, verdict.smtpMessage?.replaceAll("\0", "") ?? null, verdict.pattern, verdict.patternMatch,
    ],
  );
  if (verdict.status === "valid" && verdict.pattern && verdict.domain) {
    await db.query(
      `update domains set pattern = (
         select pattern from checks where domain = $1 and status = 'valid' and pattern is not null
         group by pattern order by count(distinct email) desc, max(checked_at) desc limit 1)
       where domain = $1`,
      [verdict.domain],
    );
  }
  return rows[0].id;
}

export interface CheckResult {
  email: string;
  status: Status;
  reason: Reason;
  score: number;
  checkedAt: string;
  smtpCode: number | null;
  smtpMessage: string | null;
  patternMatch: boolean;
}

export function toCheckResult(row: Record<string, any>): CheckResult {
  return {
    email: row.email,
    status: row.status,
    reason: row.reason,
    score: row.score,
    checkedAt: new Date(row.checked_at).toISOString(),
    smtpCode: row.smtp_code,
    smtpMessage: row.smtp_message,
    patternMatch: row.pattern_match,
  };
}
