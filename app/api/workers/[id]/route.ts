// app/api/workers/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

// PATCH /api/workers/:id — update or give advance
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body    = await req.json();

  // If giving advance
  if (body.advance_amount) {
    const advance = await db.workerAdvance.create({
      data: {
        workerId: id,
        amount:   Number(body.advance_amount),
        note:     body.advance_note || undefined,
        date:     new Date(),
      },
    });
    return NextResponse.json(advance, { status: 201 });
  }

  // Otherwise update worker details
  const worker = await db.worker.update({
    where: { id },
    data:  {
      name:       body.name,
      phone:      body.phone,
      role:       body.role,
      daily_wage: body.daily_wage ? Number(body.daily_wage) : undefined,
      active:     body.active,
    },
  });

  return NextResponse.json(worker);
}

// DELETE /api/workers/:id — deactivate (soft delete)
export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await db.worker.update({ where: { id }, data: { active: false } });
  return NextResponse.json({ success: true });
}
