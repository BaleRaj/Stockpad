import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { can, isRole, pageAccess } from "./lib/permissions";

// 1. Every page and API route needs a login, except the login page and NextAuth itself.
//    (API handlers check again with withAuth, so this is not the only lock.)
//    A page the login's role may not open sends it to the dashboard (lib/permissions.ts).
// 2. Every page gets a Content Security Policy with a fresh nonce: the browser then runs only
//    the scripts StockPad itself sent, so text typed into a form can never run as code, and
//    pages cannot send data to any other server or be shown inside another site's frame.
//    Next.js adds the nonce to its own scripts by reading the policy from the request headers.

function contentSecurityPolicy(nonce: string) {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // React style={...} attributes; styles cannot run code
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function withPolicy(req: NextRequest, nonce: string) {
  const csp = contentSecurityPolicy(nonce);
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");

  if (pathname === "/login" || pathname.startsWith("/api/auth")) {
    return isApi ? NextResponse.next() : withPolicy(req, nonce);
  }

  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  if (token && isApi) return NextResponse.next();
  if (token && isRole(token.role)) {
    const access = pageAccess(pathname);
    if (access && !can(token.role, access)) return NextResponse.redirect(new URL("/dashboard", req.url));
    return withPolicy(req, nonce);
  }
  // No login, or one from before staff logins existed (no role): log in again.

  if (isApi) {
    return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  }
  const loginUrl = new URL("/login", req.url);
  if (pathname !== "/") loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  // All routes except Next.js build files and public images/icons
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
