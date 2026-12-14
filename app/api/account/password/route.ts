// app/api/account/password/route.ts
// Anyone with a database login changes their own password here. Afterwards every device logged in
// with it, this one included, has to log in again with the new password.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashPassword, userPasswordError, verifyPassword } from "@/lib/password";
import { ENV_OWNER_ID } from "@/lib/users";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const Change = z.object({
  current: z.string().max(200),
  next:    z.string().max(200, "Password can be at most 200 characters"),
});

// A stolen, still-open login must not be able to guess the current password without limit.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_WRONG = 5;
const wrong = new Map<string, { count: number; first: number }>();

// POST /api/account/password  { current, next }
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    if (auth.actor.id === ENV_OWNER_ID) {
      throw new HttpError(400, "The owner password is set in the .env file: run npm run hash-password");
    }
    const parsed = Change.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;

    const now = Date.now();
    const rec = wrong.get(auth.actor.id);
    if (rec && now - rec.first <= WINDOW_MS && rec.count >= MAX_WRONG) {
      const mins = Math.ceil((rec.first + WINDOW_MS - now) / 60000);
      throw new HttpError(429, `Too many wrong attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
    }

    const user = await db.user.findUnique({ where: { id: auth.actor.id } });
    if (!user) throw new HttpError(404, "Login not found");
    if (!verifyPassword(d.current, user.password_hash)) {
      const fresh = !rec || now - rec.first > WINDOW_MS;
      wrong.set(user.id, { count: fresh ? 1 : rec.count + 1, first: fresh ? now : rec.first });
      throw new HttpError(400, "Your current password is wrong");
    }
    wrong.delete(user.id);
    if (d.next === d.current) throw new HttpError(400, "The new password is the same as the current one");
    const problem = userPasswordError(d.next, user.username);
    if (problem) throw new HttpError(400, problem);

    await db.user.update({
      where: { id: user.id },
      data: { password_hash: hashPassword(d.next), session_version: { increment: 1 } },
    });
    auth.log({ action: "account.password", summary: `${user.name} changed their own password`, entityType: "user", entityId: user.id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}

export const POST = withAuth(handlePOST, "signed_in");
