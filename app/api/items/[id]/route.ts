import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = await db.item.findUnique({
    where: { id },
    include: {
      bulk_purchase:  { include: { supplier: true } },
      bought_from:    true,
      order_items:    { include: { order: { include: { customer: true } } } },
      damage_logs:    true,
      return_items:   true,
    },
  });
  if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(item);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json();
  const item = await db.item.update({
    where: { id },
    data: body,
  });
  return NextResponse.json(item);
}