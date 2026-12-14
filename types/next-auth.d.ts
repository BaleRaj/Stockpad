// Adds StockPad's login details to NextAuth's session and token types.
import type { Role } from "@/lib/permissions";
import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: { id: string; name: string; email?: string | null; role?: Role; username?: string };
  }
  interface User {
    role: Role;
    sv: number;        // the login's session_version when it logged in
    username?: string; // database logins only
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    role?: Role;
    sv?: number;
    username?: string;
  }
}
