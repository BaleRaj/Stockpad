// app/api/bookings/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { MODE_WORD, rupees, round2 } from "@/lib/money";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { BOOKING_INCLUDE, bookingFigures } from "@/lib/bookings";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const Action = z.discriminatedUnion("action", [
  z.object({
    action:    z.literal("payment"),
    amount:    z.number().positive("Amount must be more than 0"),
    mode:      z.enum(["CASH", "GPAY", "BANK"]),
    reference: z.string().trim().optional().transform(v => v || undefined),
  }),
  z.object({
    action:        z.literal("cancel"),
    refund_amount: z.number().min(0).default(0),
    refund_mode:   z.enum(["CASH", "GPAY", "BANK"]).default("CASH"),
  }),
]);

async function handleGET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const booking = await db.booking.findUnique({ where: { id }, include: BOOKING_INCLUDE });
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  return NextResponse.json(bookingFigures(booking));
}

// PATCH /api/bookings/:id  { action: "payment", ... } | { action: "cancel", ... }
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }, auth: AuthContext) {
  try {
    const { id } = await params;
    const parsed = Action.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;
    // Cancelling gives money back, so it needs the returns permission (not staff).
    if (d.action === "cancel" && !auth.can("returns")) {
      return NextResponse.json({ error: "Your login can't cancel bookings. Ask the owner or a manager." }, { status: 403 });
    }

    const updated = await db.$transaction(async tx => {
      const booking = await tx.booking.findUnique({ where: { id }, include: BOOKING_INCLUDE });
      if (!booking) throw new HttpError(404, "Booking not found");
      if (booking.status !== "OPEN") throw new HttpError(400, `This booking is already ${booking.status.toLowerCase()}`);
      const { advance, balance } = bookingFigures(booking);

      if (d.action === "payment") {
        if (round2(d.amount) > balance) throw new HttpError(400, `Amount is more than the balance (₹${balance})`);
        await tx.payment.create({
          data: { bookingId: id, amount: round2(d.amount), mode: d.mode, reference: d.reference, note: "Booking advance" },
        });
      } else {
        if (d.refund_amount > advance) throw new HttpError(400, `Refund is more than the advance received (₹${advance})`);
        if (booking.itemId) {
          await tx.item.updateMany({ where: { id: booking.itemId, status: "RESERVED" }, data: { status: "IN_STOCK" } });
        }
        if (d.refund_amount > 0) {
          // Money given back is a negative payment, so cash totals stay right.
          await tx.payment.create({
            data: { bookingId: id, amount: -round2(d.refund_amount), mode: d.refund_mode, note: "Advance refunded (booking cancelled)" },
          });
        }
        await tx.booking.update({ where: { id }, data: { status: "CANCELLED" } });
      }
      return tx.booking.findUniqueOrThrow({ where: { id }, include: BOOKING_INCLUDE });
    });

    auth.log(d.action === "payment"
      ? {
        action: "booking.payment",
        summary: `Received ${rupees(d.amount)} advance for ${updated.booking_no} from ${updated.customer_name} (${MODE_WORD[d.mode]})`,
        entityType: "booking", entityId: id,
      }
      : {
        action: "booking.cancel",
        summary: `Cancelled booking ${updated.booking_no} for ${updated.customer_name}, ${d.refund_amount > 0 ? `refunded ${rupees(d.refund_amount)} (${MODE_WORD[d.refund_mode]})` : "no refund"}`,
        entityType: "booking", entityId: id,
      });
    return NextResponse.json(bookingFigures(updated));
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "sell");
export const PATCH = withAuth(handlePATCH, "sell");
