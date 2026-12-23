import { domainToASCII } from "node:url";

export type SyntaxResult =
  | { ok: true; email: string; local: string; domain: string }
  | { ok: false; email: string; message: string };

const LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD = /^([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/** Misspellings that are never what the sender meant. */
const TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com",
  "hotmial.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
};

/** Trims wrappers that come along when addresses are copied from a sheet. */
export function normalizeEmail(raw: string): string {
  let value = raw.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  value = value.replace(/^mailto:/i, "");
  const wrapped = value.match(/^[^<>]*<([^<>]*)>$/);
  if (wrapped) value = wrapped[1]!.trim();
  return value.toLowerCase();
}

export function checkSyntax(raw: string): SyntaxResult {
  const email = normalizeEmail(raw);
  const fail = (message: string): SyntaxResult => ({ ok: false, email, message });

  if (!email) return fail("The address is empty");
  if (/\s/.test(email)) return fail("The address contains a space");

  const at = email.lastIndexOf("@");
  if (at === -1) return fail("There is no @ sign");
  const local = email.slice(0, at);
  if (local.includes("@")) return fail("There is more than one @ sign");
  if (!local) return fail("Nothing comes before the @ sign");
  if (local.length > 64) return fail("The part before the @ sign is too long");
  if (!LOCAL.test(local)) return fail("The part before the @ sign has a character or dot that isn't allowed");

  const domain = domainToASCII(email.slice(at + 1));
  const labels = domain.split(".");
  if (!domain || labels.length < 2) return fail("The domain is incomplete");
  if (!labels.every((label) => LABEL.test(label)) || !TLD.test(labels.at(-1)!)) {
    return fail("The domain isn't written correctly");
  }
  const full = `${local}@${domain}`;
  if (full.length > 254) return fail("The address is too long");

  const meant = TYPOS[domain];
  if (meant) return fail(`Looks like a typo. Did you mean ${local}@${meant}?`);

  return { ok: true, email: full, local, domain };
}
