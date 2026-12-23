export interface Reply {
  code: number;
  text: string;
}

/** What a server's answer to RCPT TO says about the mailbox. */
export type ReplyKind = "accepted" | "unsure" | "rejected" | "full" | "temporary" | "blocked";

const FULL = /mailbox (is )?full|over ?quota|quota exceeded|exceeded (its |the )?(storage|quota)/i;
const NO_USER =
  /user unknown|unknown (user|recipient|mailbox)|no such (user|recipient|mailbox|person)|does ?n[o']t exist|invalid (recipient|mailbox)|(mailbox|recipient|user|account)( address)? not found|no mailbox here/i;
const BLOCKED =
  /spam|block(ed|list)|black ?list|denylist|reputation|reverse dns|\bptr\b|\brbl\b|dnsbl|policy|helo|sender|relay|authenticat|starttls|not permitted|banned/i;

/**
 * A 550 can mean "no such mailbox" or "I don't like your server". Mixing them up
 * would mark good addresses invalid, so anything that looks like the second is "blocked".
 */
export function classifyReply({ code, text }: Reply): ReplyKind {
  const enhanced = text.match(/^([245]\.\d{1,3}\.\d{1,3})\b/)?.[1] ?? "";

  if (code === 252) return "unsure";
  if (code >= 200 && code < 300) return "accepted";
  if (enhanced.endsWith(".2.2") || FULL.test(text)) return "full";
  if (code < 500) return "temporary";

  if (NO_USER.test(text)) return "rejected";
  if (enhanced === "5.1.7" || enhanced === "5.1.8") return "blocked"; // about our sender address
  if (enhanced.startsWith("5.1.") || enhanced === "5.2.1") return "rejected";
  if (enhanced === "5.4.1") return "rejected"; // Microsoft 365: recipient not in the directory
  if (enhanced.startsWith("5.7.")) return "blocked";
  if (BLOCKED.test(text)) return "blocked";
  return code === 550 || code === 551 || code === 553 ? "rejected" : "blocked";
}
