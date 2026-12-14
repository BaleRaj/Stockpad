// app/api/items/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { CATEGORY_VALUES } from "@/lib/catalog";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { rupees } from "@/lib/money";
import { withAuth, type AuthContext } from "@/lib/require-auth";
import { normalizeSerial } from "@/lib/item-text";
import { assertSerialsFree, quantityItemSerialError } from "@/lib/serials";

// Blank text becomes null so a field can be cleared.
const text = z.string().trim().nullish().transform(v => v || null);

// Only these fields can be edited. Status changes go through sales, returns and
// /api/damage so they are always logged; prices and stock are checked here.
const ItemUpdate = z.object({
  category:         z.enum(CATEGORY_VALUES),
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
  grade:            z.enum(["A", "B", "C"]).nullish(),
  condition_notes:  text,
  quantity:         z.number().int().min(0),
  min_quantity:     z.number().int().min(0),
  cost_price:       z.number().positive("Cost price must be more than 0"),
  selling_price:    z.number().positive("Selling price must be more than 0"),
}).partial();

// Field names in plain words, for the activity log.
const FIELD_LABEL: Record<string, string> = {
  category: "category", brand: "brand", model_name: "model", serial_number: "serial number", processor: "processor",
  ram_size: "RAM", storage: "storage", display_size: "screen size", operating_system: "operating system",
  specs_summary: "specs", hsn_code: "HSN code", grade: "grade", condition_notes: "condition notes",
  quantity: "quantity", min_quantity: "low-stock level", cost_price: "cost price", selling_price: "selling price",
};
const PRICE_FIELDS = new Set(["cost_price", "selling_price"]);

async function handleGET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = await db.item.findUnique({
    where: { id },
    include: {
      bulk_purchase: { include: { supplier: true, company: true } },
      bought_from:   true,
      order_items:   { include: { order: { include: { customer: true } }, fromReturn: { select: { createdAt: true } } } },
      damage_logs:   { orderBy: { createdAt: "desc" } },
      return_items:  { include: { return: true } },
    },
  });
  if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(item);
}

async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }, auth: AuthContext) {
  try {
    const { id } = await params;
    const parsed = ItemUpdate.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);

    const current = await db.item.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, "Item not found");
    if (current.status === "SOLD") throw new HttpError(400, "Sold items cannot be edited");

    const d = parsed.data;
    if (d.serial_number !== undefined) {
      d.serial_number = normalizeSerial(d.serial_number);
      if (d.serial_number && current.stock_type !== "INDIVIDUAL") throw quantityItemSerialError(`${current.brand} ${current.model_name}`);
      if (d.serial_number && d.serial_number !== current.serial_number) await assertSerialsFree(db, [d.serial_number], [id]);
    }
    if (current.stock_type === "INDIVIDUAL") {
      delete d.quantity; // always 1
      delete d.min_quantity;
    } else {
      d.grade = null;
    }

    const item = await db.item.update({ where: { id }, data: d });

    // What changed, with before and after values.
    const details: Record<string, { from: unknown; to: unknown }> = {};
    const words: string[] = [];
    for (const [key, value] of Object.entries(d)) {
      const raw = current[key as keyof typeof current];
      const before = PRICE_FIELDS.has(key) ? Number(raw) : raw ?? null;
      const after = value ?? null;
      if (before === after) continue;
      details[key] = { from: before, to: after };
      const label = FIELD_LABEL[key] ?? key;
      if (PRICE_FIELDS.has(key)) words.push(`${label} ${rupees(Number(before))} to ${rupees(Number(after))}`);
      else if (typeof after === "number" || typeof before === "number") words.push(`${label} ${before ?? 0} to ${after ?? 0}`);
      else if (!after) words.push(`${label} cleared`);
      else if (String(after).length > 40) words.push(`${label} changed`);
      else if (!before) words.push(`${label} set to "${after}"`);
      else if (String(before).length <= 40) words.push(`${label} "${before}" to "${after}"`);
      else words.push(`${label} changed to "${after}"`);
    }
    auth.log({
      action: "item.update",
      summary: words.length ? `Edited ${item.sku}: ${words.join(", ")}` : `Saved ${item.sku} with no changes`,
      entityType: "item", entityId: item.id,
      details: words.length ? details : undefined,
    });
    return NextResponse.json(item);
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "view_stock");
export const PATCH = withAuth(handlePATCH, "manage_stock");
