// app/api/orders/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { generateInvoiceNo, withUniqueRetry } from "@/lib/ids";
import { dateOnly, isDateString, localDateString, localDayRange, localNoon } from "@/lib/dates";
import { GST_RATE, isValidGstin } from "@/lib/gst";
import { MODE_WORD, rupees, round2 } from "@/lib/money";
import { ORDER_INCLUDE, withFigures } from "@/lib/orders";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";
import { skuList } from "@/lib/activity";
import { getSettings } from "@/lib/settings";
import { WARRANTY_CODES, itemDetails, normalizeSerial, serialRequired, warrantyUntil } from "@/lib/item-text";
import { assertSerialsFree } from "@/lib/serials";

const text = z.string().trim().optional().transform(v => v || undefined);

const OrderSchema = z.object({
  customer:      z.object({ name: z.string().trim().min(1, "Customer name is required"), phone: text }),
  companyId:     text,
  payment_type:  z.enum(["CASH", "GPAY", "BANK", "CREDIT"]).default("CASH"),
  payment_ref:   text,
  paid_now:      z.number().min(0).optional(),               // CREDIT sale: part paid at the counter
  paid_now_mode: z.enum(["CASH", "GPAY", "BANK"]).optional(),
  due_date:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  is_gst:        z.boolean().default(false),
  buyer_gst:     text,
  bookingId:     text,
  lines: z.array(z.object({
    itemId:     z.string(),
    quantity:   z.number().int().min(1),
    unit_price: z.number().positive("Price must be more than 0"),
    discount:   z.number().min(0).default(0),
    // For a unit with no serial on record (laptops, desktops, monitors and servers need one)
    serial_number: z.string().max(100, "A serial number can be at most 100 characters").optional(),
    // Left out: the default for the item's category from Settings
    warranty:   z.enum(WARRANTY_CODES, { error: "Choose a warranty from the list" }).optional(),
  })).min(1, "Cart is empty"),
  notes: text,
});

// GET /api/orders?from=&to=&q=&status=due|paid
async function handleGET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const from = sp.get("from"), to = sp.get("to"), q = sp.get("q")?.trim(), status = sp.get("status");

  const where: Prisma.OrderWhereInput = {
    ...(isDateString(from) || isDateString(to) ? {
      createdAt: {
        ...(isDateString(from) ? { gte: localDayRange(from).gte } : {}),
        ...(isDateString(to) ? { lt: localDayRange(to).lt } : {}),
      },
    } : {}),
    ...(q ? {
      OR: [
        { invoice_no: { contains: q, mode: "insensitive" } },
        { customer:   { name:  { contains: q, mode: "insensitive" } } },
        { customer:   { phone: { contains: q } } },
        { company:    { name:  { contains: q, mode: "insensitive" } } },
      ],
    } : {}),
  };

  const orders = (await db.order.findMany({ where, include: ORDER_INCLUDE, orderBy: { createdAt: "desc" } }))
    .map(withFigures)
    .filter(o => status === "due" ? o.money.balance > 0 : status === "paid" ? o.money.balance <= 0 : true);

  return NextResponse.json(orders);
}

// POST /api/orders — complete a sale
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = OrderSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;

    const buyerGst = d.buyer_gst?.toUpperCase();
    // A GST invoice to a walk-in customer (B2C) has no buyer GSTIN; a business buyer's GSTIN must be valid.
    if (d.is_gst && buyerGst && !isValidGstin(buyerGst)) {
      throw new HttpError(400, "Buyer GSTIN looks wrong. It should be 15 characters, like 27ABCDE1234F1Z5");
    }

    const items = await db.item.findMany({ where: { id: { in: d.lines.map(l => l.itemId) } } });
    for (const line of d.lines) {
      const item = items.find(i => i.id === line.itemId);
      if (!item) throw new HttpError(400, "An item in the cart no longer exists");
      if (item.stock_type === "INDIVIDUAL" && line.quantity !== 1) throw new HttpError(400, `${item.sku} is a single unit`);
      if (line.discount > line.unit_price * line.quantity) throw new HttpError(400, `Discount on ${item.sku} is more than its price`);
    }

    // Every unit leaves with its serial number and every line with a warranty, copied onto the bill.
    const warrantyDefaults = (await getSettings()).warranty_defaults;
    const saleDay = localDateString();
    const prepared = d.lines.map(line => {
      const item = items.find(i => i.id === line.itemId)!;
      const typedSerial = item.stock_type === "INDIVIDUAL" && !item.serial_number ? normalizeSerial(line.serial_number) : null;
      const serial = item.serial_number ?? typedSerial;
      if (!serial && serialRequired(item)) throw new HttpError(400, `Scan or type the serial number of ${item.sku}`);
      const warranty = line.warranty ?? warrantyDefaults[item.category];
      if (!warranty) throw new HttpError(400, `Choose the warranty for ${item.sku}`);
      const until = warrantyUntil(saleDay, warranty);
      return { line, item, typedSerial, serial, warranty, until };
    });

    const subtotal = round2(d.lines.reduce((s, l) => s + l.unit_price * l.quantity - l.discount, 0));
    const gstAmount = d.is_gst ? round2(subtotal * GST_RATE) : 0;
    const total = round2(subtotal + gstAmount);

    const order = await withUniqueRetry(() => db.$transaction(async tx => {
      const booking = d.bookingId
        ? await tx.booking.findUnique({ where: { id: d.bookingId }, include: { payments: true } })
        : null;
      if (d.bookingId && (!booking || booking.status !== "OPEN")) throw new HttpError(400, "This booking is not open any more");
      const advance = round2((booking?.payments ?? []).reduce((a, p) => a + Number(p.amount), 0));
      if (advance > total) throw new HttpError(400, `The advance (₹${advance}) is more than the bill (₹${total})`);

      await assertSerialsFree(tx, prepared.flatMap(p => p.typedSerial ? [p.typedSerial] : []));

      // Take items out of stock. The conditions make a second sale of the same unit fail.
      for (const { line, item, typedSerial } of prepared) {
        if (item.stock_type === "INDIVIDUAL") {
          const allowed: ("IN_STOCK" | "RESERVED")[] = booking?.itemId === item.id ? ["IN_STOCK", "RESERVED"] : ["IN_STOCK"];
          const r = await tx.item.updateMany({
            where: { id: item.id, status: { in: allowed } },
            data:  { status: "SOLD", ...(typedSerial ? { serial_number: typedSerial } : {}) },
          });
          if (r.count === 0) throw new HttpError(409, `${item.sku} is no longer available (${item.status.replace("_", " ").toLowerCase()})`);
        } else {
          const r = await tx.item.updateMany({
            where: { id: item.id, status: "IN_STOCK", quantity: { gte: line.quantity } },
            data:  { quantity: { decrement: line.quantity } },
          });
          if (r.count === 0) throw new HttpError(409, `Not enough stock for ${item.sku}`);
        }
      }

      let customer = d.customer.phone ? await tx.customer.findFirst({ where: { phone: d.customer.phone } }) : null;
      if (!customer) customer = await tx.customer.create({ data: { name: d.customer.name, phone: d.customer.phone } });

      const created = await tx.order.create({
        data: {
          invoice_no:   await generateInvoiceNo(tx),
          customerId:   customer.id,
          companyId:    d.companyId,
          payment_type: d.payment_type,
          payment_ref:  d.payment_ref,
          is_gst:       d.is_gst,
          buyer_gst:    d.is_gst ? buyerGst : undefined,
          gst_amount:   d.is_gst ? gstAmount : undefined,
          due_date:     d.payment_type === "CREDIT" && d.due_date ? localNoon(d.due_date) : undefined,
          total,
          notes:        d.notes,
          order_items: {
            create: prepared.map(({ line: l, item, serial, warranty, until }) => ({
              itemId:     l.itemId,
              quantity:   l.quantity,
              unit_price: l.unit_price,
              discount:   l.discount,
              line_total: round2(l.unit_price * l.quantity - l.discount),
              serial_number:   serial,
              warranty_period: warranty,
              warranty_until:  until ? dateOnly(until) : null,
              item_details:    itemDetails(item),
            })),
          },
        },
      });

      // Money received
      const due = round2(total - advance);
      if (booking) {
        await tx.payment.updateMany({ where: { bookingId: booking.id }, data: { orderId: created.id } });
        await tx.booking.update({ where: { id: booking.id }, data: { status: "DELIVERED", orderId: created.id } });
      }
      if (d.payment_type !== "CREDIT" && due > 0) {
        await tx.payment.create({
          data: { orderId: created.id, amount: due, mode: d.payment_type, reference: d.payment_ref, note: "Paid at sale" },
        });
      }
      if (d.payment_type === "CREDIT" && d.paid_now && d.paid_now > 0) {
        if (d.paid_now >= due) throw new HttpError(400, "Amount paid now covers the whole bill. Choose Cash, UPI or Bank instead of Credit");
        await tx.payment.create({
          data: { orderId: created.id, amount: round2(d.paid_now), mode: d.paid_now_mode ?? "CASH", note: "Part paid at sale" },
        });
      }

      await tx.invoice.create({ data: { orderId: created.id } });
      return tx.order.findUniqueOrThrow({ where: { id: created.id }, include: ORDER_INCLUDE });
    }, { timeout: 30000 }));

    const result = withFigures(order);
    const paid = order.payment_type === "CREDIT"
      ? (result.money.paid > 0 ? `credit, ${rupees(result.money.paid)} paid` : "credit")
      : MODE_WORD[order.payment_type];
    auth.log({
      action: "sale.create",
      summary: `Sold ${skuList(order.order_items)} to ${order.company?.name ?? order.customer.name} for ${rupees(Number(order.total))} (${order.invoice_no}, ${paid}${order.booking ? `, booking ${order.booking.booking_no}` : ""})`,
      entityType: "order", entityId: order.id,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "sell");
export const POST = withAuth(handlePOST, "sell");
