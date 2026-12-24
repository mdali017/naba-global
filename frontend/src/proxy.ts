import { type NextRequest, NextResponse } from "next/server";
import { apiUrl } from "@/lib/api-url";

/** Names set by the API: the second one is used in production. */
const sessionCookies = ["naba_session", "__Host-naba_session"];

/** Pages that open without signing in. */
const publicPaths = ["/login", "/set-password"];

/**
 * Sends API calls to the backend, so the browser talks to one address only, and
 * sends visitors without a session cookie to sign in. The API checks the session itself.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith("/api/v1/")) {
    return NextResponse.rewrite(new URL(pathname + search, apiUrl()));
  }

  const signedIn = sessionCookies.some((name) => request.cookies.has(name));
  if (!signedIn && !publicPaths.includes(pathname)) {
    const login = new URL("/login", request.url);
    if (pathname !== "/") login.searchParams.set("next", pathname + search);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

export const config = { matcher: ["/api/v1/:path*", "/((?!api/|_next/|icon.svg).*)"] };
