import { disposableEmailBlocklistSet } from "disposable-email-domains-js";

const ROLE_NAMES = new Set([
  "abuse", "accounts", "admin", "administrator", "billing", "career", "careers", "contact", "contactus",
  "customercare", "customerservice", "enquiries", "enquiry", "feedback", "finance", "hello", "help",
  "helpdesk", "hi", "hiring", "hr", "humanresources", "info", "inquiries", "inquiry", "internship",
  "internships", "job", "jobs", "legal", "mail", "marketing", "media", "no-reply", "noreply", "office",
  "partners", "partnerships", "people", "postmaster", "press", "privacy", "recruit", "recruiter",
  "recruiting", "recruitment", "resume", "resumes", "sales", "security", "service", "support",
  "talent", "team", "webmaster", "work", "workwithus",
]);

/** True for shared inboxes such as hr@, careers.india@ or jobs+eng@. */
export function isRoleAccount(local: string): boolean {
  const base = local.split("+")[0]!;
  if (ROLE_NAMES.has(base)) return true;
  return ROLE_NAMES.has(base.split(/[._-]/)[0]!) || ROLE_NAMES.has(base.replace(/[._-]/g, ""));
}

const disposable = disposableEmailBlocklistSet();

/** Matches the domain itself and any parent, so x.mailinator.com counts. */
export function isDisposableDomain(domain: string): boolean {
  const labels = domain.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    if (disposable.has(labels.slice(i).join("."))) return true;
  }
  return false;
}
