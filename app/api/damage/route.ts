// app/api/damage/route.ts
// Damaged, under-repair and returned stock. Every damage is written to DamageLog.
// Single units change status; quantity items have the damaged units taken off the
// shelf count, so one bad RAM stick no longer takes the whole lot out of stock.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const DamageSchema = z.object({
  itemId:      z.string(),
  quantity:    z.number().int().min(1).default(1),
  reason:      z.string().trim().min(1, "Enter the damage reason"),
  disposition: z.enum(["SCRAP", "REPAIR"]),
});

const RestoreSchema = z.object({
  kind: z.enum(["item", "log"]),
  id:   z.string(),
});

// GET /api/damage — everything that is out of sellable stock and needs a decision
async function handleGET() {
  const [items, logs] = await Promise.all([
    db.item.findMany({
      where:   { status: { in: ["DAMAGED", "UNDER_REPAIR", "RETURNED"] } },
      include: { damage_logs: { where: { resolved_at: null }, orderBy: { createdAt: "desc" } } },
      orderBy: { updatedAt: "desc" },
    }),
    db.damageLog.findMany({
      where:   { resolved_at: null, item: { stock_type: "BULK_QTY", status: { notIn: ["DAMAGED", "UNDER_REPAIR", "RETURNED"] } } },
      include: { item: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const rows = [
    ...items.map(i => ({
      kind:     "item" as const,
      id:       i.id,
      item:     i,
      quantity: i.quantity,
      status:   i.status,
      reason:   i.damage_logs[0]?.reason ?? i.condition_notes ?? (i.status === "RETURNED" ? "Returned by customer (refunded)" : null),
      since:    i.damage_logs[0]?.createdAt ?? i.updatedAt,
    })),
    ...logs.map(l => ({
      kind:     "log" as const,
      id:       l.id,
      item:     l.item,
      quantity: l.quantity,
      status:   l.disposition === "REPAIR" ? "UNDER_REPAIR" : "DAMAGED",
      reason:   l.reason,
      since:    l.createdAt,
    })),
  ].sort((a, b) => new Date(b.since).getTime() - new Date(a.since).getTime());

  return NextResponse.json(rows);
}

// POST /api/damage — log damage found in stock
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = DamageSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;

    let sku = "";
    const log = await db.$transaction(async tx => {
      const item = await tx.item.findUnique({ where: { id: d.itemId } });
      if (!item) throw new HttpError(404, "Item not found");
      sku = item.sku;

      if (item.stock_type === "INDIVIDUAL") {
        const r = await tx.item.updateMany({
          where: { id: item.id, status: "IN_STOCK" },
          data:  { status: d.disposition === "REPAIR" ? "UNDER_REPAIR" : "DAMAGED", condition_notes: d.reason },
        });
        if (r.count === 0) throw new HttpError(409, `${item.sku} is not in stock`);
      } else {
        const r = await tx.item.updateMany({
          where: { id: item.id, status: "IN_STOCK", quantity: { gte: d.quantity } },
          data:  { quantity: { decrement: d.quantity } },
        });
        if (r.count === 0) throw new HttpError(409, `Only ${item.quantity} unit(s) of ${item.sku} in stock`);
      }

      return tx.damageLog.create({
        data: {
          itemId:      item.id,
          quantity:    item.stock_type === "INDIVIDUAL" ? 1 : d.quantity,
          reason:      d.reason,
          disposition: d.disposition,
        },
      });
    });
    auth.log({
      action: "item.damage",
      summary: `${d.disposition === "REPAIR" ? "Sent" : "Marked"} ${log.quantity > 1 ? `${log.quantity} × ` : ""}${sku} ${d.disposition === "REPAIR" ? "for repair" : "as damaged"}: ${d.reason}`,
      entityType: "item", entityId: d.itemId,
    });
    return NextResponse.json(log, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

// PATCH /api/damage — restore to sellable stock (repaired, or returned item checked OK)
async function handlePATCH(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = RestoreSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const { kind, id } = parsed.data;

    const restored = await db.$transaction(async tx => {
      if (kind === "item") {
        const r = await tx.item.updateMany({
          where: { id, status: { in: ["DAMAGED", "UNDER_REPAIR", "RETURNED"] } },
          data:  { status: "IN_STOCK" },
        });
        if (r.count === 0) throw new HttpError(409, "Item is not in damaged or returned stock");
        await tx.damageLog.updateMany({ where: { itemId: id, resolved_at: null }, data: { resolved_at: new Date() } });
        const item = await tx.item.findUniqueOrThrow({ where: { id }, select: { id: true, sku: true } });
        return { itemId: item.id, sku: item.sku, quantity: 1 };
      } else {
        const log = await tx.damageLog.findUnique({ where: { id } });
        if (!log || log.resolved_at) throw new HttpError(409, "This damage entry is already closed");
        await tx.item.update({ where: { id: log.itemId }, data: { quantity: { increment: log.quantity }, status: "IN_STOCK" } });
        await tx.damageLog.update({ where: { id }, data: { resolved_at: new Date() } });
        const item = await tx.item.findUniqueOrThrow({ where: { id: log.itemId }, select: { id: true, sku: true } });
        return { itemId: item.id, sku: item.sku, quantity: log.quantity };
      }
    });
    auth.log({
      action: "item.restore",
      summary: `Put ${restored.quantity > 1 ? `${restored.quantity} × ` : ""}${restored.sku} back in stock`,
      entityType: "item", entityId: restored.itemId,
    });
    return NextResponse.json({ success: true });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "manage_stock");
export const POST = withAuth(handlePOST, "manage_stock");
export const PATCH = withAuth(handlePATCH, "manage_stock");
