// app/api/users/route.ts
// Logins for the people in the shop (owner only). The owner login in .env is listed but lives in .env.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { hashPassword, userPasswordError } from "@/lib/password";
import { USER_SELECT, normalizeUsername, usernameProblem } from "@/lib/users";
import { ROLE_LABEL } from "@/lib/permissions";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const NewUser = z.object({
  name:     z.string().trim().min(1, "Enter the person's name").max(60, "Name can be at most 60 characters"),
  username: z.string().max(100),
  role:     z.enum(["OWNER", "MANAGER", "STAFF"], { error: "Choose a role: owner, manager or staff" }),
  password: z.string().max(200, "Password can be at most 200 characters"),
});

// GET /api/users
async function handleGET() {
  const users = await db.user.findMany({ select: USER_SELECT, orderBy: [{ active: "desc" }, { name: "asc" }] });
  return NextResponse.json({ envOwner: { email: process.env.ADMIN_EMAIL?.trim() ?? "" }, users });
}

// POST /api/users  { name, username, role, password }
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = NewUser.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;
    const username = normalizeUsername(d.username);
    const nameProblem = usernameProblem(username);
    if (nameProblem) throw new HttpError(400, nameProblem);
    const passwordProblem = userPasswordError(d.password, username);
    if (passwordProblem) throw new HttpError(400, passwordProblem);

    const user = await db.user.create({
      data: { name: d.name, username, role: d.role, password_hash: hashPassword(d.password) },
      select: USER_SELECT,
    });
    auth.log({
      action: "user.create",
      summary: `Created ${user.role === "OWNER" ? "an" : "a"} ${ROLE_LABEL[user.role].toLowerCase()} login "${user.username}" for ${user.name}`,
      entityType: "user", entityId: user.id,
    });
    return NextResponse.json(user, { status: 201 });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return NextResponse.json({ error: "That username is already taken. Choose another." }, { status: 409 });
    }
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "users");
export const POST = withAuth(handlePOST, "users");
