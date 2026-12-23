import { cookies } from "next/headers";
import { isCorrectKey, SESSION_COOKIE, sessionValue } from "../../../lib/server/auth.ts";
import { errorResponse, readJson } from "../../../lib/server/http.ts";

export async function POST(request: Request) {
  const apiKey = process.env.API_KEY?.trim();
  const key = (await readJson(request))?.key;
  if (!apiKey || typeof key !== "string" || !isCorrectKey(key.trim(), apiKey)) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    return errorResponse(401, "That key isn't right. It is the API_KEY value in your .env file.");
  }
  const isHttps = (request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol).startsWith("https");
  (await cookies()).set(SESSION_COOKIE, sessionValue(apiKey), {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return Response.json({ ok: true });
}
