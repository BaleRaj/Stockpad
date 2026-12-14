// app/api/items/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { generateSKU, withUniqueRetry } from "@/lib/ids";
import { CATEGORY_VALUES } from "@/lib/catalog";
import { jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";
import { rupees } from "@/lib/money";
import { normalizeSerial } from "@/lib/item-text";
import { assertSerialsFree, quantityItemSerialError } from "@/lib/serials";

const text = z.string().trim().optional().transform(v => v || undefined);

// Direct add from the Inventory page (opening stock, corrections). Supplier purchases
// and buybacks go through /api/purchases so the purchase and seller are recorded.
const ItemSchema = z.object({
  category:         z.enum(CATEGORY_VALUES),
  stock_type:       z.enum(["INDIVIDUAL", "BULK_QTY"]),
  brand:            z.string().trim().min(1, "Brand is required"),
  model_name:       z.string().trim().min(1, "Model is required"),
  serial_number:    text,
  processor:        text,
  ram_size:         text,
  storage:          text,
  display_size:     text,
  operating_system: text,
  specs_summary:    text,
  hsn_code:         text,
  grade:            z.enum(["A", "B", "C"]).optional(),
  condition_notes:  text,
  quantity:         z.number().int().min(1).default(1),
  min_quantity:     z.number().int().min(0).default(1),
  cost_price:       z.number().positive("Cost price must be more than 0"),
  selling_price:    z.number().positive("Selling price must be more than 0"),
  source_type:      z.enum(["BULK", "BUYBACK"]).default("BULK"),
});

const STATUSES = ["IN_STOCK", "RESERVED", "SOLD", "DAMAGED", "UNDER_REPAIR", "RETURNED"] as const;

// GET /api/items?status=IN_STOCK&category=LAPTOP&q=dell&sku=ITEM-001
async function handleGET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status");
  const category = sp.get("category");
  const q = sp.get("q")?.trim();
  const sku = sp.get("sku")?.trim().toUpperCase();

  const where: Prisma.ItemWhereInput = {
    ...(status && (STATUSES as readonly string[]).includes(status) ? { status: status as (typeof STATUSES)[number] } : {}),
    ...(category && (CATEGORY_VALUES as readonly string[]).includes(category) ? { category: category as (typeof CATEGORY_VALUES)[number] } : {}),
    ...(sku ? { sku } : {}),
    ...(q ? {
      OR: [
        { sku:           { contains: q, mode: "insensitive" } },
        { brand:         { contains: q, mode: "insensitive" } },
        { model_name:    { contains: q, mode: "insensitive" } },
        { serial_number: { contains: q, mode: "insensitive" } },
        { specs_summary: { contains: q, mode: "insensitive" } },
      ],
    } : {}),
  };

  const items = await db.item.findMany({
    where,
    include: {
      bulk_purchase: { include: { supplier: true, company: true } },
      bought_from:   true,
    },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(items);
}

// POST /api/items
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = ItemSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = { ...parsed.data, serial_number: normalizeSerial(parsed.data.serial_number) };
    const individual = d.stock_type === "INDIVIDUAL";
    if (d.serial_number) {
      if (!individual) throw quantityItemSerialError(`${d.brand} ${d.model_name}`);
      await assertSerialsFree(db, [d.serial_number]);
    }

    const item = await withUniqueRetry(async () =>
      db.item.create({
        data: {
          ...d,
          quantity:     individual ? 1 : d.quantity,
          min_quantity: individual ? 1 : d.min_quantity,
          grade:        individual ? d.grade : undefined,
          sku:          await generateSKU(),
        },
      }),
    );
    auth.log({
      action: "item.create",
      summary: `Added ${item.sku} (${item.brand} ${item.model_name})${item.stock_type === "INDIVIDUAL" ? "" : `, ${item.quantity} in stock`}, cost ${rupees(Number(item.cost_price))}, price ${rupees(Number(item.selling_price))}`,
      entityType: "item", entityId: item.id,
    });
    return NextResponse.json(item, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "view_stock");
export const POST = withAuth(handlePOST, "manage_stock");
