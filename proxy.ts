import { NextResponse, type NextRequest } from "next/server";
import { hasAccess, isForeignOrigin, SESSION_COOKIE } from "./lib/server/auth.ts";

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg).*)"],
};

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");
  const deny = (status: number, error: string) =>
    isApi ? NextResponse.json({ error }, { status }) : new NextResponse(error, { status });

  if (isForeignOrigin(request.method, request.headers)) return deny(403, "Requests from other sites aren't allowed.");

  const apiKey = process.env.API_KEY?.trim();
  if (!apiKey) {
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    return deny(503, "MXray is locked until API_KEY is set. Add it to .env and restart.");
  }
  if (pathname === "/login" || pathname === "/api/login") return NextResponse.next();
  if (hasAccess(apiKey, request.headers, request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (isApi) return deny(401, "Send your API key in the Authorization header: Bearer <key>.");
  // Not a redirect: behind a reverse proxy, the app doesn't know its public address.
  return NextResponse.rewrite(new URL("/login", request.url));
}
