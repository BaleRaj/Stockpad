// app/api/bookings/route.ts
// Advance bookings: a customer pays an advance for an item (optionally a reserved unit)
// and pays the balance when it is delivered through New sale.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { generateBookingNo, withUniqueRetry } from "@/lib/ids";
import { localNoon } from "@/lib/dates";
import { MODE_WORD, rupees, round2 } from "@/lib/money";
import { BOOKING_INCLUDE, bookingFigures } from "@/lib/bookings";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const text = z.string().trim().optional().transform(v => v || undefined);

const BookingSchema = z.object({
  customer_name:  z.string().trim().min(1, "Enter the customer's name"),
  phone:          text,
  description:    z.string().trim().min(1, "Describe what the customer wants"),
  itemSku:        z.string().trim().optional().transform(v => v ? v.toUpperCase() : undefined),
  total_price:    z.number().positive("Enter the agreed price"),
  due_date:       z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  advance_amount: z.number().min(0).default(0),
  advance_mode:   z.enum(["CASH", "GPAY", "BANK"]).default("CASH"),
  reference:      text,
  notes:          text,
});

// GET /api/bookings?status=OPEN
async function handleGET(req: NextRequest) {
  const status = req.nextUrl.searchParams.get("status");
  const bookings = await db.booking.findMany({
    where:   status === "OPEN" || status === "DELIVERED" || status === "CANCELLED" ? { status } : {},
    include: BOOKING_INCLUDE,
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take:    300,
  });
  return NextResponse.json(bookings.map(bookingFigures));
}

// POST /api/bookings
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = BookingSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;
    if (d.advance_amount > d.total_price) throw new HttpError(400, "Advance is more than the agreed price");

    const booking = await withUniqueRetry(() => db.$transaction(async tx => {
      let itemId: string | undefined;
      if (d.itemSku) {
        const item = await tx.item.findUnique({ where: { sku: d.itemSku } });
        if (!item) throw new HttpError(400, `No item with SKU ${d.itemSku}`);
        if (item.stock_type !== "INDIVIDUAL") throw new HttpError(400, "Only single units (laptops, monitors...) can be reserved");
        const r = await tx.item.updateMany({ where: { id: item.id, status: "IN_STOCK" }, data: { status: "RESERVED" } });
        if (r.count === 0) throw new HttpError(409, `${item.sku} is not in stock`);
        itemId = item.id;
      }

      const created = await tx.booking.create({
        data: {
          booking_no:    await generateBookingNo(tx),
          customer_name: d.customer_name,
          phone:         d.phone,
          description:   d.description,
          itemId,
          total_price:   d.total_price,
          due_date:      d.due_date ? localNoon(d.due_date) : undefined,
          notes:         d.notes,
        },
      });

      if (d.advance_amount > 0) {
        await tx.payment.create({
          data: { bookingId: created.id, amount: round2(d.advance_amount), mode: d.advance_mode, reference: d.reference, note: "Booking advance" },
        });
      }
      return tx.booking.findUniqueOrThrow({ where: { id: created.id }, include: BOOKING_INCLUDE });
    }));

    const advance = d.advance_amount > 0 ? `advance ${rupees(d.advance_amount)} ${MODE_WORD[d.advance_mode]}` : "no advance";
    auth.log({
      action: "booking.create",
      summary: `Booked "${booking.description}" for ${booking.customer_name}, ${rupees(Number(booking.total_price))} (${booking.booking_no}, ${advance}${booking.item ? `, reserves ${booking.item.sku}` : ""})`,
      entityType: "booking", entityId: booking.id,
    });
    return NextResponse.json(bookingFigures(booking), { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "sell");
export const POST = withAuth(handlePOST, "sell");
