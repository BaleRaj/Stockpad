// app/api/workers/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  const workers = await db.worker.findMany({
    where:   { active: true },
    orderBy: { name: "asc" },
  });
  return NextResponse.json(workers);
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  if (!body.name) return NextResponse.json({ error: "Name required" }, { status: 400 });

  const worker = await db.worker.create({
    data: {
      name:       body.name,
      phone:      body.phone || undefined,
      role:       body.role  || undefined,
      daily_wage: body.daily_wage ? Number(body.daily_wage) : undefined,
    },
  });

  return NextResponse.json(worker, { status: 201 });
}