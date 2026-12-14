// app/api/orders/[id]/payments/route.ts
// Receive money against a credit sale (full or part payment).

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { localNoon, localDateString } from "@/lib/dates";
import { MODE_WORD, orderMoney, rupees, round2 } from "@/lib/money";
import { ORDER_INCLUDE, withFigures } from "@/lib/orders";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const PaymentSchema = z.object({
  amount:    z.number().positive("Amount must be more than 0"),
  mode:      z.enum(["CASH", "GPAY", "BANK"]),
  reference: z.string().trim().optional().transform(v => v || undefined),
  note:      z.string().trim().optional().transform(v => v || undefined),
  date:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }, auth: AuthContext) {
  try {
    const { id } = await params;
    const parsed = PaymentSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;

    const order = await db.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!order) throw new HttpError(404, "Order not found");
    const { balance } = orderMoney(order);
    if (balance <= 0) throw new HttpError(400, "This bill is already fully paid");
    if (round2(d.amount) > balance) throw new HttpError(400, `Amount is more than the balance due (₹${balance})`);

    const today = localDateString();
    await db.payment.create({
      data: {
        orderId:   id,
        amount:    round2(d.amount),
        mode:      d.mode,
        reference: d.reference,
        note:      d.note ?? "Credit payment received",
        date:      d.date && d.date !== today ? localNoon(d.date) : new Date(),
      },
    });

    const updated = await db.order.findUniqueOrThrow({ where: { id }, include: ORDER_INCLUDE });
    const result = withFigures(updated);
    auth.log({
      action: "payment.receive",
      summary: `Received ${rupees(d.amount)} for ${order.invoice_no} from ${order.company?.name ?? order.customer.name} (${MODE_WORD[d.mode]}${result.money.balance > 0 ? `, ${rupees(result.money.balance)} still due` : ", now fully paid"})`,
      entityType: "order", entityId: id,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

export const POST = withAuth(handlePOST, "sell");
