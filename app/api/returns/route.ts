// src/app/api/returns/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { z } from "zod";

const ReturnSchema = z.object({
  orderId:    z.string(),
  reason:     z.string().min(1),
  resolution: z.enum(["REPLACED", "REFUNDED", "DAMAGED"]),
  items: z.array(z.object({
    itemId:   z.string(),
    quantity: z.number().int().min(1),
  })),
  notes: z.string().optional(),
});

// ── POST /api/returns ─────────────────────────────────────
export async function POST(req: NextRequest) {
  const body   = await req.json();
  const parsed = ReturnSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { orderId, reason, resolution, items, notes } = parsed.data;

  const ret = await db.$transaction(async (tx) => {
    const ret = await tx.return.create({
      data: {
        orderId,
        reason,
        resolution,
        notes,
        items: {
          create: items.map(i => ({
            itemId:   i.itemId,
            quantity: i.quantity,
          })),
        },
      },
    });

    // Update item status based on resolution
    for (const ri of items) {
      const newStatus =
        resolution === "REPLACED" ? "IN_STOCK" :
        resolution === "REFUNDED" ? "RETURNED" : "DAMAGED";

      await tx.item.update({
        where: { id: ri.itemId },
        data:  { status: newStatus },
      });
    }

    return ret;
  });

  return NextResponse.json(ret, { status: 201 });
}
