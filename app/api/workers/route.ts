// app/api/workers/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";
import { rupees } from "@/lib/money";

const WorkerSchema = z.object({
  name:       z.string().trim().min(1, "Enter the worker's name"),
  phone:      z.string().trim().optional().transform(v => v || undefined),
  role:       z.string().trim().optional().transform(v => v || undefined),
  daily_wage: z.number().min(0).optional(),
});

async function handleGET() {
  const workers = await db.worker.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  return NextResponse.json(workers);
}

async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = WorkerSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const worker = await db.worker.create({ data: parsed.data });
    auth.log({
      action: "worker.create",
      summary: `Added worker ${worker.name}${worker.daily_wage != null ? ` (daily wage ${rupees(Number(worker.daily_wage))})` : ""}`,
      entityType: "worker", entityId: worker.id,
    });
    return NextResponse.json(worker, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "money");
export const POST = withAuth(handlePOST, "money");
