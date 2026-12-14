// app/api/purchases/[id]/payments/route.ts
// Pay a supplier (in full or in part) for a purchase that was made on credit.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { localDateString, localNoon } from "@/lib/dates";
import { MODE_WORD, rupees, round2 } from "@/lib/money";
import { purchaseDue } from "@/lib/purchases";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const PaySchema = z.object({
  amount:    z.number().positive("Amount must be more than 0"),
  mode:      z.enum(["CASH", "GPAY", "BANK"]),
  reference: z.string().trim().optional().transform(v => v || undefined),
  note:      z.string().trim().optional().transform(v => v || undefined),
  date:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }, auth: AuthContext) {
  try {
    const { id } = await params;
    const parsed = PaySchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;

    let supplier = "", stillDue = 0;
    const payment = await db.$transaction(async tx => {
      const purchase = await tx.bulkPurchase.findUnique({ where: { id }, include: { payments: true, company: true } });
      if (!purchase) throw new HttpError(404, "Purchase not found");
      const { due } = purchaseDue(purchase);
      if (purchase.payment_type !== "CREDIT") throw new HttpError(400, "This purchase was already paid at the time");
      if (due <= 0) throw new HttpError(400, "This purchase is already fully paid");
      if (round2(d.amount) > due) throw new HttpError(400, `Amount is more than what is due (₹${due})`);
      supplier = purchase.company?.name ?? purchase.supplier_name ?? "the supplier";
      stillDue = round2(due - d.amount);
      const today = localDateString();
      return tx.supplierPayment.create({
        data: {
          purchaseId: id,
          amount:     round2(d.amount),
          mode:       d.mode,
          reference:  d.reference,
          note:       d.note,
          date:       d.date && d.date !== today ? localNoon(d.date) : new Date(),
        },
      });
    });
    auth.log({
      action: "supplier.payment",
      summary: `Paid ${rupees(d.amount)} to ${supplier} (${MODE_WORD[d.mode]}), ${stillDue > 0 ? `${rupees(stillDue)} still owed` : "now fully paid"}`,
      entityType: "purchase", entityId: id,
    });
    return NextResponse.json(payment, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

export const POST = withAuth(handlePOST, "purchases");
