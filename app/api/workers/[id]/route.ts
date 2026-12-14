// app/api/workers/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { dateOnly, localDateString } from "@/lib/dates";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";
import { MODE_WORD, rupees } from "@/lib/money";

const AdvanceSchema = z.object({
  advance_amount: z.number().positive("Amount must be more than 0"),
  advance_note:   z.string().trim().optional().transform(v => v || undefined),
  payment_type:   z.enum(["CASH", "GPAY", "BANK"]).default("CASH"),
  date:           z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const WorkerUpdate = z.object({
  name:       z.string().trim().min(1),
  phone:      z.string().trim().nullish().transform(v => v || null),
  role:       z.string().trim().nullish().transform(v => v || null),
  daily_wage: z.number().min(0).nullish(),
  active:     z.boolean(),
}).partial();

// GET /api/workers/:id — worker with advances and attendance (for salary)
async function handleGET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const worker = await db.worker.findUnique({
    where: { id },
    include: { advances: { orderBy: { date: "desc" } }, attendance: { orderBy: { date: "desc" }, take: 62 } },
  });
  if (!worker) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(worker);
}

// PATCH /api/workers/:id — give an advance ({ advance_amount }) or update details
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }, auth: AuthContext) {
  try {
    const { id } = await params;
    const body = await readJson(req);
    const before = await db.worker.findUnique({ where: { id } });
    if (!before) throw new HttpError(404, "Worker not found");

    if (body && typeof body === "object" && "advance_amount" in body) {
      const parsed = AdvanceSchema.safeParse(body);
      if (!parsed.success) return validationError(parsed.error);
      const d = parsed.data;
      const advance = await db.workerAdvance.create({
        data: {
          workerId:     id,
          amount:       d.advance_amount,
          note:         d.advance_note,
          payment_type: d.payment_type,
          date:         dateOnly(d.date ?? localDateString()),
        },
      });
      auth.log({
        action: "worker.advance",
        summary: `Gave ${rupees(d.advance_amount)} advance to ${before.name} (${MODE_WORD[d.payment_type]}${d.advance_note ? `, ${d.advance_note}` : ""})`,
        entityType: "worker", entityId: id,
      });
      return NextResponse.json(advance, { status: 201 });
    }

    const parsed = WorkerUpdate.safeParse(body);
    if (!parsed.success) return validationError(parsed.error);
    const worker = await db.worker.update({ where: { id }, data: parsed.data });
    const LABEL: Record<string, string> = { name: "name", phone: "phone", role: "job", daily_wage: "daily wage", active: "active" };
    const changes = Object.keys(parsed.data).filter(k => {
      const a = before[k as keyof typeof before], b = worker[k as keyof typeof worker];
      return String(a ?? "") !== String(b ?? "");
    });
    auth.log({
      action: "worker.update",
      summary: changes.length ? `Edited worker ${worker.name}: ${changes.map(k => LABEL[k] ?? k).join(", ")}` : `Saved worker ${worker.name} with no changes`,
      entityType: "worker", entityId: id,
      details: Object.fromEntries(changes.map(k => [k, { from: before[k as keyof typeof before], to: worker[k as keyof typeof worker] }])),
    });
    return NextResponse.json(worker);
  } catch (e) {
    return jsonError(e);
  }
}

// DELETE /api/workers/:id — deactivate (history is kept)
async function handleDELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }, auth: AuthContext) {
  try {
    const { id } = await params;
    const worker = await db.worker.update({ where: { id }, data: { active: false } });
    auth.log({ action: "worker.remove", summary: `Removed worker ${worker.name} (history kept)`, entityType: "worker", entityId: id });
    return NextResponse.json({ success: true });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "money");
export const PATCH = withAuth(handlePATCH, "money");
export const DELETE = withAuth(handleDELETE, "money");
