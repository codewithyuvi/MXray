export type Status = "valid" | "catch_all" | "risky" | "unknown" | "invalid";

export type Reason =
  | "mailbox_accepted"
  | "confirmed_by_reply"
  | "accept_all"
  | "role_account"
  | "disposable_domain"
  | "full_inbox"
  | "greylisted"
  | "timeout"
  | "port_25_blocked"
  | "daily_limit"
  | "provider_hides_result"
  | "blocked_by_server"
  | "dns_error"
  | "internal_error"
  | "bad_syntax"
  | "no_domain"
  | "no_mx"
  | "mailbox_rejected";

export type Provider = "google" | "microsoft" | "other";

/** The final answer for one address. */
export interface Verdict {
  email: string;
  domain: string | null;
  status: Status;
  reason: Reason;
  score: number;
  smtpCode: number | null;
  smtpMessage: string | null;
  /** Address shape, such as "first.last". Null when it can't be told. */
  pattern: string | null;
  /** True when another confirmed address at the domain has the same shape. */
  patternMatch: boolean;
}
