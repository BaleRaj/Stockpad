// src/app/api/items/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generateSKU } from "@/lib/ids";
import { z } from "zod";

// ── Validation schema ─────────────────────────────────────
const ItemSchema = z.object({
  category:         z.enum(["LAPTOP", "SERVER", "COMPONENT", "PERIPHERAL"]),
  stock_type:       z.enum(["INDIVIDUAL", "BULK_QTY"]),
  brand:            z.string().min(1),
  model_name:       z.string().min(1),
  serial_number:    z.string().optional(),
  processor:        z.string().optional(),
  ram_size:         z.string().optional(),
  storage:          z.string().optional(),
  display_size:     z.string().optional(),
  operating_system: z.string().optional(),
  specs_summary:    z.string().optional(),
  grade:            z.enum(["A", "B", "C"]).optional(),
  condition_notes:  z.string().optional(),
  quantity:         z.number().int().min(1).default(1),
  min_quantity:     z.number().int().min(1).default(1),
  cost_price:       z.number().positive(),
  selling_price:    z.number().positive(),
  source_type:      z.enum(["BULK", "BUYBACK"]),
  bulkPurchaseId:   z.string().optional(),
  boughtFromId:     z.string().optional(),
});

// ── GET /api/items ────────────────────────────────────────
// Query params: ?status=IN_STOCK&category=LAPTOP&q=dell
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const status   = searchParams.get("status");
  const category = searchParams.get("category");
  const q        = searchParams.get("q");

  const items = await db.item.findMany({
    where: {
      ...(status   ? { status:   status   as any } : {}),
      ...(category ? { category: category as any } : {}),
      ...(q ? {
        OR: [
          { sku:           { contains: q, mode: "insensitive" } },
          { brand:         { contains: q, mode: "insensitive" } },
          { model_name:    { contains: q, mode: "insensitive" } },
          { serial_number: { contains: q, mode: "insensitive" } },
        ],
      } : {}),
    },
    include: {
      bulk_purchase: { include: { supplier: true } },
      bought_from:   true,
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(items);
}

// ── POST /api/items ───────────────────────────────────────
export async function POST(req: NextRequest) {
  const body   = await req.json();
  const parsed = ItemSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const sku  = await generateSKU();
  const item = await db.item.create({
    data: { ...parsed.data, sku },
  });

  return NextResponse.json(item, { status: 201 });
}
