import type { ProbeOutcome } from "./smtp.ts";
import { scoreFor } from "./score.ts";
import type { Provider, Reason, Status, Verdict } from "./types.ts";

export interface Subject {
  email: string;
  domain: string | null;
  role: boolean;
  pattern: string | null;
  patternMatch: boolean;
}

interface Detail {
  smtpCode?: number | null;
  smtpMessage?: string | null;
  accepted?: boolean;
  catchAll?: boolean;
}

export function makeVerdict(subject: Subject, status: Status, reason: Reason, detail: Detail = {}): Verdict {
  // A shared inbox stays risky however the server answers, unless it doesn't exist.
  const role = subject.role && status !== "invalid" && reason !== "disposable_domain";
  const finalStatus = role ? "risky" : status;
  return {
    email: subject.email,
    domain: subject.domain,
    status: finalStatus,
    reason: role ? "role_account" : reason,
    score: scoreFor({
      status: finalStatus,
      role: subject.role,
      accepted: detail.accepted,
      catchAll: detail.catchAll,
      disposable: reason === "disposable_domain",
      patternMatch: subject.patternMatch,
    }),
    smtpCode: detail.smtpCode ?? null,
    smtpMessage: detail.smtpMessage?.slice(0, 500) ?? null,
    pattern: subject.pattern,
    patternMatch: subject.patternMatch,
  };
}

export function verdictFromProbe(
  subject: Subject,
  outcome: ProbeOutcome,
  options: { provider: Provider; trustBigProviders: boolean },
): Verdict {
  const smtp = { smtpCode: outcome.reply?.code, smtpMessage: outcome.reply?.text };

  switch (outcome.kind) {
    case "accepted":
      if (options.provider !== "other" && !options.trustBigProviders) {
        return makeVerdict(subject, "unknown", "provider_hides_result", smtp);
      }
      return makeVerdict(subject, "valid", "mailbox_accepted", { ...smtp, accepted: true });
    case "catch_all":
      return makeVerdict(subject, "catch_all", "accept_all", { ...smtp, catchAll: true });
    case "rejected":
      return makeVerdict(subject, "invalid", "mailbox_rejected", smtp);
    case "full":
      return makeVerdict(subject, "risky", "full_inbox", smtp);
    case "temporary":
      return makeVerdict(subject, "unknown", "greylisted", smtp);
    case "unsure":
      return makeVerdict(subject, "unknown", "provider_hides_result", smtp);
    case "blocked":
      return makeVerdict(subject, "unknown", "blocked_by_server", smtp);
    case "timeout":
    case "unreachable":
      return makeVerdict(subject, "unknown", "timeout", { smtpMessage: outcome.message });
  }
}
