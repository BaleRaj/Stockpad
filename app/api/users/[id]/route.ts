// app/api/users/[id]/route.ts
// Change a login: rename it, change its role, reset its password, or switch it off or on (owner only).
// Logins are never deleted, so the activity log keeps meaning. A change of role, password or
// switched-off state logs the person out everywhere at once (session_version goes up).

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashPassword, userPasswordError } from "@/lib/password";
import { USER_SELECT } from "@/lib/users";
import { ROLE_LABEL } from "@/lib/permissions";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const UserUpdate = z.object({
  name:     z.string().trim().min(1, "Enter the person's name").max(60, "Name can be at most 60 characters").optional(),
  role:     z.enum(["OWNER", "MANAGER", "STAFF"], { error: "Choose a role: owner, manager or staff" }).optional(),
  active:   z.boolean().optional(),
  password: z.string().max(200, "Password can be at most 200 characters").optional(),
});

// PATCH /api/users/:id  { name?, role?, active?, password? }
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }, auth: AuthContext) {
  try {
    const { id } = await params;
    const parsed = UserUpdate.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;

    const user = await db.user.findUnique({ where: { id } });
    if (!user) throw new HttpError(404, "Login not found");
    const roleChanged = d.role !== undefined && d.role !== user.role;
    const activeChanged = d.active !== undefined && d.active !== user.active;
    if (auth.actor.id === user.id && (roleChanged || activeChanged)) {
      throw new HttpError(400, "You can't change your own role or switch off your own login");
    }
    if (auth.actor.id === user.id && d.password !== undefined) {
      throw new HttpError(400, "Change your own password on the My account page");
    }
    if (d.password !== undefined) {
      const problem = userPasswordError(d.password, user.username);
      if (problem) throw new HttpError(400, problem);
    }

    const loggedOut = roleChanged || activeChanged || d.password !== undefined;
    const updated = await db.user.update({
      where: { id },
      data: {
        name:            d.name,
        role:            d.role,
        active:          d.active,
        password_hash:   d.password !== undefined ? hashPassword(d.password) : undefined,
        session_version: loggedOut ? { increment: 1 } : undefined,
      },
      select: USER_SELECT,
    });

    const who = `"${user.username}" (${updated.name})`;
    if (d.name !== undefined && d.name !== user.name) {
      auth.log({ action: "user.update", summary: `Renamed login "${user.username}" from ${user.name} to ${updated.name}`, entityType: "user", entityId: id });
    }
    if (roleChanged) {
      auth.log({
        action: "user.update",
        summary: `Changed ${who} from ${ROLE_LABEL[user.role]} to ${ROLE_LABEL[updated.role]}`,
        entityType: "user", entityId: id, details: { role: { from: user.role, to: updated.role } },
      });
    }
    if (activeChanged) {
      auth.log(updated.active
        ? { action: "user.activate", summary: `Switched on login ${who}`, entityType: "user", entityId: id }
        : { action: "user.deactivate", summary: `Switched off login ${who}`, entityType: "user", entityId: id });
    }
    if (d.password !== undefined) {
      auth.log({ action: "user.password_reset", summary: `Reset the password of ${who}`, entityType: "user", entityId: id });
    }
    return NextResponse.json(updated);
  } catch (e) {
    return jsonError(e);
  }
}

export const PATCH = withAuth(handlePATCH, "users");
