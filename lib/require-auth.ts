// lib/require-auth.ts — every API handler checks the login itself, and what that login may do.
// proxy.ts already turns away visitors who are not logged in; this is the second lock, so a proxy
// bug or a matcher change can never expose business data.
//
// withAuth(handler, access), in order:
//  1. blocks changes sent by another website (CSRF);
//  2. needs a login;
//  3. reloads a database login on every call, so a role change, password reset or switch-off
//     takes effect at once (the old login gets 401);
//  4. checks the role may do this (else 403);
//  5. runs the handler;
//  6. after a successful change, writes the activity log (the handler's own entries, or a generic one);
//  7. removes cost figures from JSON replies for logins that may not see them.

import { NextRequest, NextResponse } from "next/server";
import { getToken, type JWT } from "next-auth/jwt";
import { db } from "./db";
import { can, isRole, type Access } from "./permissions";
import { redactCosts } from "./redact";
import { clientIp, writeActivity, type ActivityEntry } from "./activity";
import { ENV_OWNER_ID, type Actor } from "./users";

export type AuthContext = {
  actor: Actor;
  can(access: Access): boolean;
  /** Adds an activity log entry, written only if the handler's reply is a success. */
  log(entry: ActivityEntry): void;
};

type Handler<C> = (req: NextRequest, ctx: C, auth: AuthContext) => Promise<Response>;
type Route<C> = (req: NextRequest, ctx: C) => Promise<Response>;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * True when a request that changes data was sent by a page of another website (CSRF).
 * Browsers always send Origin with POST, PUT, PATCH and DELETE; a request from StockPad's own
 * pages has the same host as the request. Requests without Origin (scripts, curl) still need
 * the login cookie, so they are allowed through to the login check.
 */
export function isCrossSite(req: Request): boolean {
  if (SAFE_METHODS.has(req.method)) return false;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return true; // "null" or garbage: sandboxed frames, file:// pages
  }
  const hosts = [req.headers.get("host"), req.headers.get("x-forwarded-host")].filter(Boolean);
  return !hosts.includes(originHost);
}

/** The person behind a login token, or null when the login no longer holds. */
async function actorFor(token: JWT): Promise<Actor | null> {
  if (!token.uid || !isRole(token.role)) return null; // a login from before staff logins existed
  if (token.uid === ENV_OWNER_ID) return { id: ENV_OWNER_ID, name: "Owner", role: "OWNER" };
  const user = await db.user.findUnique({
    where: { id: token.uid },
    select: { id: true, name: true, role: true, active: true, session_version: true, username: true },
  });
  if (!user || !user.active || user.session_version !== token.sv) return null;
  return { id: user.id, name: user.name, role: user.role, username: user.username };
}

export function withAuth<C>(handler: Handler<C>, access: Access): Route<C> {
  return async (req, ctx) => {
    if (isCrossSite(req)) {
      return NextResponse.json({ error: "Request blocked: it came from another website" }, { status: 403 });
    }
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
    if (!token) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
    const actor = await actorFor(token);
    if (!actor) return NextResponse.json({ error: "Your login was changed or switched off. Please log in again." }, { status: 401 });
    if (!can(actor.role, access)) return NextResponse.json({ error: "Your login can't do this. Ask the owner." }, { status: 403 });

    const entries: ActivityEntry[] = [];
    const auth: AuthContext = { actor, can: a => can(actor.role, a), log: e => { entries.push(e); } };
    const res = await handler(req, ctx, auth);

    if (res.ok) {
      const ip = clientIp(req.headers.get("x-forwarded-for"));
      const path = req.nextUrl.pathname;
      if (!entries.length && !SAFE_METHODS.has(req.method)) {
        entries.push({ action: `${req.method} ${path}`, summary: `Saved changes (${req.method} ${path})` });
      }
      for (const entry of entries) await writeActivity(actor, entry, ip);
    }

    if (!can(actor.role, "see_costs") && (res.headers.get("content-type") ?? "").includes("application/json")) {
      const body = await res.json();
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      return NextResponse.json(redactCosts(body), { status: res.status, headers });
    }
    return res;
  };
}
