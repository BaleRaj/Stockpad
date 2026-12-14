// app/api/returns/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { MODE_WORD, orderMoney, rupees, round2 } from "@/lib/money";
import { ORDER_INCLUDE } from "@/lib/orders";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";
import { dateOnly, localDateString } from "@/lib/dates";
import {
  REST_OF_ORIGINAL, WARRANTY_CODES, itemDetails, normalizeSerial, serialRequired, shortDate, warrantyState, warrantyText, warrantyUntil,
  type WarrantyCode,
} from "@/lib/item-text";
import { currentLine, paidPerUnitOf } from "@/lib/replacements";
import { getSettings } from "@/lib/settings";
import { assertSerialsFree } from "@/lib/serials";
import { skuList } from "@/lib/activity";
import type { Item, OrderItem, Prisma } from "@prisma/client";

/** The serial the unit was sold with on this bill line: the bill's copy, or for bills made before
 *  that copy existed, the serial on the unit's record. */
const billSerial = (line: OrderItem & { item: Item }) => line.serial_number ?? line.item.serial_number;

/** Units tracked one per SKU are checked against the machine whenever the bill has a serial, and
 *  always for laptops, desktops, monitors and servers. */
const needsSerialCheck = (line: OrderItem & { item: Item }) =>
  line.item.stock_type === "INDIVIDUAL" && (!!billSerial(line) || serialRequired(line.item));

type SerialCheck = { received: string; matched: boolean; soldWith: string | null };

function warrantyOf(line: OrderItem, today: string) {
  const until = line.warranty_until?.toISOString().slice(0, 10) ?? null;
  return { period: line.warranty_period, until, text: warrantyText(line.warranty_period, until), state: warrantyState(line.warranty_period, until, today) };
}

/** The warranty a replacement leaves with:
 *  - the one chosen at the counter: a fresh period from today, or the rest of the original warranty;
 *  - with no choice, the rest of the original warranty when the replaced line has an end date,
 *    No warranty when it was sold with none, else the Settings default for the replacement's category. */
function replacementWarranty(
  chosen: WarrantyCode | typeof REST_OF_ORIGINAL | undefined, replaced: OrderItem[], fallback: WarrantyCode | undefined, today: string,
): { period: string; until: string | null } {
  const ends = replaced.map(l => (l.warranty_period !== "NONE" && l.warranty_until ? l.warranty_until.toISOString().slice(0, 10) : null));
  // With several units replaced at once, the earliest end date is carried over.
  const carried = ends.every(Boolean) ? (ends as string[]).sort()[0] : null;
  if (chosen === REST_OF_ORIGINAL) {
    if (!carried) throw new HttpError(400, "The original bill has no warranty to carry over. Choose the warranty for the replacement");
    return { period: REST_OF_ORIGINAL, until: carried };
  }
  if (chosen) return { period: chosen, until: warrantyUntil(today, chosen) };
  if (carried) return { period: REST_OF_ORIGINAL, until: carried };
  if (replaced.every(l => l.warranty_period === "NONE")) return { period: "NONE", until: null };
  if (!fallback) throw new HttpError(400, "Choose the warranty for the replacement");
  return { period: fallback, until: warrantyUntil(today, fallback) };
}

const ReturnSchema = z.object({
  orderId:        z.string(),
  reason:         z.string().trim().min(1, "Enter the return reason"),
  resolution:     z.enum(["REPLACED", "REFUNDED", "DAMAGED"]),
  items: z.array(z.object({
    itemId:   z.string(),
    quantity: z.number().int().min(1),
    serial:   z.string().max(100, "A serial number can be at most 100 characters").optional(), // read off the machine brought back
  })).min(1),
  // Why the return is accepted although the serial doesn't match the bill, or the bill has none
  serial_note:       z.string().trim().max(500).optional().transform(v => v || undefined),
  replacementSerial: z.string().max(100, "A serial number can be at most 100 characters").optional(),
  refund_amount:  z.number().min(0).optional(),
  // CREDIT = adjust against what the customer still owes (no money paid out)
  refund_mode:    z.enum(["CASH", "GPAY", "BANK", "CREDIT"]).optional(),
  replacementSku: z.string().trim().optional().transform(v => v ? v.toUpperCase() : undefined),
  // Empty = the rest of the original warranty when the bill has one (see replacementWarranty)
  replacementWarranty: z.enum([...WARRANTY_CODES, REST_OF_ORIGINAL], { error: "Choose a warranty from the list" }).optional(),
  notes:          z.string().trim().optional().transform(v => v || undefined),
});

// GET /api/returns?sku=ITEM-001 — find the item and the bills it can be returned against
// GET /api/returns                — recent returns
async function handleGET(req: NextRequest) {
  const sku = req.nextUrl.searchParams.get("sku")?.trim().toUpperCase();

  if (!sku) {
    const returns = await db.return.findMany({
      include: { order: { include: { customer: true } }, items: { include: { item: true } }, replacement: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return NextResponse.json(returns);
  }

  const item = await db.item.findUnique({ where: { sku } });
  if (!item) return NextResponse.json({ error: `No item with SKU ${sku}` }, { status: 404 });

  const orders = await db.order.findMany({
    where: { order_items: { some: { itemId: item.id } } },
    include: ORDER_INCLUDE,
    orderBy: { createdAt: "desc" },
  });

  const today = localDateString();
  const bills = orders.map(o => {
    // A unit can be on a bill twice: sold, then given back as a replacement. Its current line is the latest.
    const sold = o.order_items.filter(li => li.itemId === item.id).reduce((a, li) => a + li.quantity, 0);
    const returned = o.returns.flatMap(r => r.items).filter(ri => ri.itemId === item.id).reduce((a, ri) => a + ri.quantity, 0);
    const line = currentLine(o, item.id);
    return {
      orderId:     o.id,
      invoice_no:  o.invoice_no,
      customer:    o.customer.name,
      phone:       o.customer.phone,
      createdAt:   o.createdAt,
      sold,
      returned,
      returnable:  Math.max(0, sold - returned),
      paidPerUnit: paidPerUnitOf(o, item.id), // with its share of GST; a replacement at the price of the unit it replaced
      balanceDue:  orderMoney(o).balance,
      serial:      line ? billSerial(line) : null,
      needsSerial: line ? needsSerialCheck(line) : false,
      warranty:    line ? warrantyOf(line, today) : null,
    };
  }).filter(b => b.returnable > 0);

  return NextResponse.json({ item, bills });
}

// POST /api/returns
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = ReturnSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;

    const refund = round2(d.refund_amount ?? 0);
    if (d.resolution === "REFUNDED" && refund <= 0) throw new HttpError(400, "Enter the refund amount");
    if (refund > 0 && !d.refund_mode) throw new HttpError(400, "Choose how the refund is given");
    if (d.resolution === "REPLACED" && refund > 0) throw new HttpError(400, "A replacement has no refund. Use Refund instead");
    if (d.resolution === "REPLACED" && !d.replacementSku) throw new HttpError(400, "Scan or type the replacement item's SKU");

    const warrantyDefaults = d.resolution === "REPLACED" ? (await getSettings()).warranty_defaults : {};
    let invoiceNo = "";
    let given = ""; // the replacement's warranty, for the activity log
    const checks: string[] = []; // serial and warranty findings, for the activity log
    const ret = await db.$transaction(async tx => {
      const order = await tx.order.findUnique({ where: { id: d.orderId }, include: ORDER_INCLUDE });
      if (!order) throw new HttpError(404, "Bill not found");
      invoiceNo = order.invoice_no;
      if (refund > Number(order.total)) throw new HttpError(400, "Refund is more than the bill total");
      if (d.refund_mode === "CREDIT" && refund > orderMoney(order).balance) {
        throw new HttpError(400, `Only ₹${orderMoney(order).balance} is due on this bill; refund the rest in cash, UPI or bank`);
      }

      // Validate quantities against what was sold on this bill minus earlier returns
      const today = localDateString();
      const returnedItems: { item: Item; line: OrderItem; quantity: number; serialCheck: SerialCheck | null; warrantyEnded: string | null }[] = [];
      for (const ri of d.items) {
        const sold = order.order_items.filter(li => li.itemId === ri.itemId).reduce((a, li) => a + li.quantity, 0);
        if (!sold) throw new HttpError(400, "This item is not on the selected bill");
        const already = order.returns.flatMap(r => r.items).filter(x => x.itemId === ri.itemId).reduce((a, x) => a + x.quantity, 0);
        if (ri.quantity > sold - already) throw new HttpError(400, `Only ${sold - already} unit(s) of this item can still be returned on this bill`);
        const line = currentLine(order, ri.itemId)!;
        const item = line.item;

        // Is this the unit that was sold? Compare the serial on the machine with the bill.
        let serialCheck: SerialCheck | null = null;
        if (needsSerialCheck(line)) {
          const received = normalizeSerial(ri.serial);
          if (!received) throw new HttpError(400, `Scan or type the serial number on the machine for ${item.sku}`);
          const soldWith = billSerial(line);
          const matched = received === soldWith;
          if (!matched && !d.serial_note) {
            throw new HttpError(400, soldWith
              ? `Serial number ${received} does not match the bill: ${item.sku} was sold with ${soldWith}. Write why you are accepting it`
              : `No serial number was recorded when ${item.sku} was sold. Write why you are accepting it`);
          }
          // The unit's record follows the machine actually in hand; the bill keeps what was sold.
          if (received !== item.serial_number) {
            await assertSerialsFree(tx, [received], [item.id]);
            await tx.item.update({ where: { id: item.id }, data: { serial_number: received } });
          }
          serialCheck = { received, matched, soldWith };
        }
        const w = warrantyOf(line, today).state;
        returnedItems.push({ item, line, quantity: ri.quantity, serialCheck, warrantyEnded: w.kind === "ended" ? w.until : null });
      }
      const anyMismatch = returnedItems.some(r => r.serialCheck && !r.serialCheck.matched);
      for (const { item, serialCheck: c, warrantyEnded } of returnedItems) {
        const words = [];
        if (c) {
          words.push(c.matched ? "serial matches the bill"
            : c.soldWith ? `serial ${c.received} does not match the bill (sold with ${c.soldWith})`
            : `no serial on the bill, received ${c.received}`);
        }
        if (warrantyEnded) words.push(`warranty ended on ${shortDate(warrantyEnded)}`);
        if (words.length) checks.push(`${item.sku}: ${words.join(", ")}`);
      }
      if (anyMismatch) checks.push(`Accepted because: ${d.serial_note}`);
      const totalQty = returnedItems.reduce((a, r) => a + r.quantity, 0);

      // 1. Returned units
      for (const { item, quantity } of returnedItems) {
        if (item.stock_type === "INDIVIDUAL") {
          const status = d.resolution === "REPLACED" ? "IN_STOCK" : d.resolution === "REFUNDED" ? "RETURNED" : "DAMAGED";
          await tx.item.update({ where: { id: item.id }, data: { status } });
        } else if (d.resolution !== "DAMAGED") {
          // Quantity items go back on the shelf
          await tx.item.update({ where: { id: item.id }, data: { quantity: { increment: quantity }, status: "IN_STOCK" } });
        }
        if (d.resolution === "DAMAGED") {
          await tx.damageLog.create({
            data: { itemId: item.id, quantity, reason: `Customer return (${order.invoice_no}): ${d.reason}`, disposition: "SCRAP" },
          });
        }
      }

      // 2. Replacement given to the customer leaves stock and goes on this bill at no charge
      let replacementItemId: string | undefined;
      let replacementSerial: string | null = null;
      let replacementLine: Prisma.OrderItemUncheckedCreateWithoutFromReturnInput | undefined;
      if (d.resolution === "REPLACED" && d.replacementSku) {
        const rep = await tx.item.findUnique({ where: { sku: d.replacementSku } });
        if (!rep) throw new HttpError(400, `No item with SKU ${d.replacementSku}`);
        const w = replacementWarranty(d.replacementWarranty, returnedItems.map(r => r.line), warrantyDefaults[rep.category], today);
        given = warrantyText(w.period, w.until);
        if (rep.stock_type === "INDIVIDUAL") {
          if (totalQty !== 1) throw new HttpError(400, "A single-unit replacement can only replace one returned unit");
          // The replacement leaves the shop with its serial number on record, like any sale.
          const typed = rep.serial_number ? null : normalizeSerial(d.replacementSerial);
          if (!rep.serial_number && !typed && serialRequired(rep)) throw new HttpError(400, `Scan or type the serial number of ${rep.sku}, the replacement`);
          if (typed) await assertSerialsFree(tx, [typed], [rep.id]);
          replacementSerial = rep.serial_number ?? typed;
          const r = await tx.item.updateMany({ where: { id: rep.id, status: "IN_STOCK" }, data: { status: "SOLD", ...(typed ? { serial_number: typed } : {}) } });
          if (r.count === 0) throw new HttpError(409, `${rep.sku} is not in stock`);
        } else {
          const r = await tx.item.updateMany({
            where: { id: rep.id, status: "IN_STOCK", quantity: { gte: totalQty } },
            data:  { quantity: { decrement: totalQty } },
          });
          if (r.count === 0) throw new HttpError(409, `Not enough stock of ${rep.sku} for the replacement`);
        }
        replacementItemId = rep.id;
        replacementLine = {
          orderId:         order.id,
          itemId:          rep.id,
          quantity:        rep.stock_type === "INDIVIDUAL" ? 1 : totalQty,
          unit_price:      0,
          discount:        0,
          line_total:      0,
          serial_number:   rep.stock_type === "INDIVIDUAL" ? replacementSerial : null,
          warranty_period: w.period,
          warranty_until:  w.until ? dateOnly(w.until) : null,
          item_details:    itemDetails(rep),
        };
      }

      return tx.return.create({
        data: {
          orderId:       d.orderId,
          reason:        d.reason,
          resolution:    d.resolution,
          refund_amount: refund > 0 ? refund : undefined,
          refund_mode:   refund > 0 ? d.refund_mode : undefined,
          replacementItemId,
          replacement_serial: replacementSerial,
          serial_note:   anyMismatch ? d.serial_note : undefined,
          notes:         d.notes,
          replacementLines: replacementLine ? { create: replacementLine } : undefined,
          items: {
            create: d.items.map(i => {
              const check = returnedItems.find(r => r.item.id === i.itemId)?.serialCheck;
              return { itemId: i.itemId, quantity: i.quantity, serial_received: check?.received, serial_matched: check?.matched };
            }),
          },
        },
        include: { items: { include: { item: true } }, replacement: true },
      });
    });

    const outcome = d.resolution === "REFUNDED"
      ? (d.refund_mode === "CREDIT" ? `${rupees(refund)} taken off the amount due` : `refunded ${rupees(refund)} (${MODE_WORD[d.refund_mode ?? "CASH"]})`)
      : d.resolution === "REPLACED"
        ? `replaced with ${ret.replacement?.sku ?? d.replacementSku}, added to ${invoiceNo} at no charge, ${given.charAt(0).toLowerCase()}${given.slice(1)}`
      : "kept as damaged stock";
    auth.log({
      action: "return.create",
      summary: `Return on ${invoiceNo} of ${skuList(ret.items)}: ${outcome}. Reason: ${d.reason}${checks.map(c => `. ${c}`).join("")}`,
      entityType: "order", entityId: d.orderId,
    });
    return NextResponse.json(ret, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "returns");
export const POST = withAuth(handlePOST, "returns");
