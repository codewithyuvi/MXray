import type { Reason, Status } from "./types.ts";

export const STATUS_LABEL: Record<Status, string> = {
  valid: "Valid",
  catch_all: "Catch-all",
  risky: "Risky",
  unknown: "Unknown",
  invalid: "Invalid",
};

export const STATUS_ORDER: Status[] = ["valid", "catch_all", "risky", "unknown", "invalid"];

const REASON_TEXT: Record<Reason, string> = {
  mailbox_accepted: "The mail server accepts this mailbox and rejects a made-up one.",
  confirmed_by_reply: "You marked this address as confirmed.",
  accept_all: "This domain accepts every address, so the mailbox can't be confirmed.",
  role_account: "This is a shared inbox, not a person.",
  disposable_domain: "This domain hands out throwaway addresses.",
  full_inbox: "The mailbox exists but is full.",
  greylisted: "The mail server asked us to try again later.",
  timeout: "The mail server couldn't be reached or didn't answer in time.",
  port_25_blocked: "The worker can't use port 25, so the mailbox wasn't checked.",
  daily_limit: "Today's free mailbox checks are used up. Try again tomorrow.",
  provider_hides_result: "The mail provider doesn't reliably say whether a mailbox exists.",
  blocked_by_server: "The mail server refused to talk to us, which says nothing about the mailbox.",
  dns_error: "The domain lookup failed. Try again later.",
  internal_error: "Something went wrong during the check. Try again.",
  bad_syntax: "The address isn't written correctly.",
  no_domain: "The domain doesn't exist.",
  no_mx: "The domain doesn't receive email.",
  mailbox_rejected: "The mail server says this mailbox doesn't exist.",
};

export const explainReason = (reason: Reason): string => REASON_TEXT[reason];

export function sendAdvice(status: Status, patternMatch: boolean): string {
  switch (status) {
    case "valid":
      return "Send";
    case "catch_all":
      return patternMatch ? "Send, the pattern is known" : "Only if you know the pattern";
    case "risky":
      return "Decide case by case";
    case "unknown":
      return "Check again or skip";
    case "invalid":
      return "Don't send";
  }
}

export type StepState = "pass" | "warn" | "fail" | "skip";
export interface Step {
  name: string;
  state: StepState;
  note: string;
}

/** Rebuilds what happened at each of the five checks from the final result. */
export function traceSteps(result: { status: Status; reason: Reason; smtpCode: number | null; smtpMessage: string | null }): Step[] {
  const { status, reason, smtpCode, smtpMessage } = result;
  const names = ["Format", "Domain", "Lists", "Catch-all", "Mailbox"];
  const states: StepState[] = ["pass", "pass", "pass", "skip", "skip"];
  const notes = ["Written correctly", "Has a mail server", "No warnings", "Not checked", "Not checked"];
  const set = (index: number, state: StepState, note: string) => {
    states[index] = state;
    notes[index] = note;
  };
  const reply = [smtpCode, smtpMessage].filter(Boolean).join(" ");

  switch (reason) {
    case "bad_syntax":
      set(0, "fail", smtpMessage ?? "Not written correctly");
      set(1, "skip", "Not checked");
      set(2, "skip", "Not checked");
      break;
    case "no_domain":
    case "no_mx":
      set(1, "fail", reason === "no_domain" ? "Doesn't exist" : "No mail server");
      set(2, "skip", "Not checked");
      break;
    case "dns_error":
      set(1, "warn", smtpMessage ?? "Lookup failed");
      set(2, "skip", "Not checked");
      break;
    case "disposable_domain":
      set(2, "warn", "Throwaway domain");
      break;
    case "accept_all":
      set(3, "warn", "Accepts any address");
      break;
    case "mailbox_accepted":
      set(3, "pass", "Rejects made-up addresses");
      set(4, "pass", reply || "Accepted");
      break;
    case "mailbox_rejected":
      set(3, "pass", "Not a catch-all");
      set(4, "fail", reply || "Rejected");
      break;
    case "confirmed_by_reply":
      set(4, "pass", "Confirmed by you");
      break;
    case "role_account":
      set(2, "warn", "Shared inbox");
      if (smtpCode) set(4, "warn", reply);
      break;
    case "port_25_blocked":
      set(3, "skip", "Port 25 is blocked");
      set(4, "skip", "Port 25 is blocked");
      break;
    case "daily_limit":
      set(3, "skip", "No free checks left today");
      set(4, "skip", "No free checks left today");
      break;
    default:
      set(4, status === "invalid" ? "fail" : "warn", reply || explainReason(reason));
  }
  return names.map((name, index) => ({ name, state: states[index]!, note: notes[index]! }));
}
