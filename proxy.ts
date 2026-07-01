import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";

export async function proxy(req: NextRequest) {
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  const { pathname } = req.nextUrl;

  // Allow login and auth API
  if (pathname.startsWith("/login") || pathname.startsWith("/api/auth")) {
    return NextResponse.next();
  }

  // Redirect to login if not authenticated
  if (!token) {
    const loginUrl = new URL("/login", req.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/masters/:path*",
    "/inventory/:path*",
    "/purchase/:path*",
    "/sale/:path*",
    "/orders/:path*",
    "/returns/:path*",
    "/expenses/:path*",
    "/summary/:path*",
    "/api/items/:path*",
    "/api/orders/:path*",
    "/api/returns/:path*",
    "/api/dashboard/:path*",
    "/api/companies/:path*",
    "/api/expenses/:path*",
    "/api/workers/:path*",
    "/analysis/:path*",
    "/api/analysis/:path*",
  ],
};
