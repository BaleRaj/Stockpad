// app/api/companies/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body    = await req.json();
  const company = await db.company.update({ where: { id }, data: body });
  return NextResponse.json(company);
}

export async function DELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await db.company.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
