// app/api/attendance/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

// GET /api/attendance?date=2026-04-18
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date") || new Date().toISOString().slice(0, 10);

  const attendance = await db.workerAttendance.findMany({
    where: {
      date: {
        gte: new Date(date + "T00:00:00.000Z"),
        lte: new Date(date + "T23:59:59.999Z"),
      },
    },
    include: { worker: true },
  });

  return NextResponse.json(attendance);
}

// POST /api/attendance — mark present or absent
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { workerId, date, present } = body;

  if (!workerId || !date) {
    return NextResponse.json({ error: "workerId and date required" }, { status: 400 });
  }

  // Upsert — create if not exists, update if exists
  const record = await db.workerAttendance.upsert({
    where: {
      workerId_date: {
        workerId,
        date: new Date(date + "T00:00:00.000Z"),
      },
    },
    update:  { present },
    create:  { workerId, date: new Date(date + "T00:00:00.000Z"), present },
  });

  return NextResponse.json(record);
}
