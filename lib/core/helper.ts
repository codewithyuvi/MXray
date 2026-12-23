import type { ProbeOutcome } from "./smtp.ts";
import type { Reason } from "./types.ts";

/**
 * QuickEmailVerification checks a mailbox for us when port 25 is blocked here.
 * API: https://docs.quickemailverification.com/email-verification-api/verify-an-email-address
 */
const API_URL = "https://api.quickemailverification.com/v1/verify";
export const HELPER_NAME = "QuickEmailVerification";

export type HelperAnswer =
  | { kind: "outcome"; outcome: ProbeOutcome }
  | { kind: "invalid"; reason: Extract<Reason, "bad_syntax" | "no_domain" | "no_mx"> }
  | { kind: "no_credits" | "bad_key" | "too_fast" }
  | { kind: "failed"; message: string };

export interface Helper {
  check(email: string): Promise<HelperAnswer>;
}

// Their docs show booleans both as true and as "true".
const isTrue = (value: unknown) => value === true || value === "true";

export function readAnswer(body: Record<string, unknown>): HelperAnswer {
  const reply = null;
  const failed = (message: string): HelperAnswer => ({ kind: "outcome", outcome: { kind: "timeout", catchAll: null, reply, message } });

  switch (body.reason) {
    case "accepted_email":
      if (isTrue(body.accept_all)) return { kind: "outcome", outcome: { kind: "catch_all", catchAll: true, reply } };
      return {
        kind: "outcome",
        outcome: { kind: body.result === "valid" && isTrue(body.safe_to_send) ? "accepted" : "unsure", catchAll: false, reply },
      };
    case "rejected_email":
      return { kind: "outcome", outcome: { kind: "rejected", catchAll: false, reply } };
    case "exceeded_storage":
      return { kind: "outcome", outcome: { kind: "full", catchAll: null, reply } };
    case "temporarily_blocked":
      return { kind: "outcome", outcome: { kind: "temporary", catchAll: null, reply } };
    case "invalid_email":
      return { kind: "invalid", reason: "bad_syntax" };
    case "invalid_domain":
      return { kind: "invalid", reason: "no_domain" };
    case "no_mx_record":
      return { kind: "invalid", reason: "no_mx" };
    case "timeout":
    case "no_connect":
    case "unavailable_smtp":
    case "unexpected_error":
      return failed(`${HELPER_NAME} couldn't reach the mail server`);
    default:
      return { kind: "failed", message: `${HELPER_NAME} sent an answer MXray doesn't understand` };
  }
}

export function createHelper(apiKey: string, url = API_URL): Helper {
  return {
    async check(email) {
      let response: Response;
      let body: Record<string, unknown> | null;
      try {
        response = await fetch(`${url}?${new URLSearchParams({ email, apikey: apiKey })}`, {
          signal: AbortSignal.timeout(30_000),
          redirect: "error",
        });
        body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      } catch {
        // The error itself isn't passed on, because the address it names holds the key.
        return { kind: "failed", message: `Couldn't reach ${HELPER_NAME}` };
      }
      if (response.status === 402) return { kind: "no_credits" };
      if (response.status === 401 || response.status === 403) return { kind: "bad_key" };
      if (response.status === 429) return { kind: "too_fast" };
      if (!response.ok || !body) return { kind: "failed", message: `${HELPER_NAME} returned error ${response.status}` };
      if (/low credit/i.test(String(body.message ?? ""))) return { kind: "no_credits" };
      return readAnswer(body);
    },
  };
}
