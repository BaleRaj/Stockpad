// app/api/attendance/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { dateOnly, isDateString, localDateString, dayText } from "@/lib/dates";
import { jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const AttendanceSchema = z.object({
  workerId: z.string(),
  date:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  present:  z.boolean(),
});

// GET /api/attendance?date=2026-04-18
async function handleGET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("date");
  const date = isDateString(q) ? q : localDateString();
  const attendance = await db.workerAttendance.findMany({
    where:   { date: dateOnly(date) },
    include: { worker: true },
  });
  return NextResponse.json(attendance);
}

// POST /api/attendance — mark present or absent (create or update)
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = AttendanceSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const { workerId, date, present } = parsed.data;
    const record = await db.workerAttendance.upsert({
      where:  { workerId_date: { workerId, date: dateOnly(date) } },
      update: { present },
      create: { workerId, date: dateOnly(date), present },
      include: { worker: { select: { name: true } } },
    });
    auth.log({
      action: "attendance.mark",
      summary: `Marked ${record.worker.name} ${present ? "present" : "absent"} on ${dayText(date)}`,
      entityType: "worker", entityId: workerId,
    });
    return NextResponse.json(record);
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "money");
export const POST = withAuth(handlePOST, "money");
