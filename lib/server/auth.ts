import { createHash, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "mxray_session";

const hash = (value: string) => createHash("sha256").update(value).digest();
const same = (a: string, b: string) => timingSafeEqual(hash(a), hash(b));

/** The cookie holds a value derived from the key, never the key itself. */
export const sessionValue = (apiKey: string) => hash(`mxray-session:${apiKey}`).toString("hex");

export function hasAccess(apiKey: string, headers: Headers, cookie: string | undefined): boolean {
  const bearer = headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const given = bearer ?? headers.get("x-api-key");
  if (given) return same(given, apiKey);
  return cookie !== undefined && same(cookie, sessionValue(apiKey));
}

export const isCorrectKey = (given: string, apiKey: string) => same(given, apiKey);

/** Stops other websites from sending requests through the visitor's browser. */
export function isForeignOrigin(method: string, headers: Headers): boolean {
  if (method === "GET" || method === "HEAD") return false;
  const origin = headers.get("origin");
  if (!origin) return false;
  try {
    const { host } = new URL(origin);
    return host !== headers.get("host") && host !== headers.get("x-forwarded-host");
  } catch {
    return true;
  }
}
