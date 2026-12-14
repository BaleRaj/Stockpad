// app/api/expenses/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { dateOnly, isDateString, localDateString, dayText } from "@/lib/dates";
import { round2, MODE_WORD, rupees } from "@/lib/money";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const text = z.string().trim().optional().transform(v => v || undefined);

const ExpenseSchema = z.object({
  description:  z.string().trim().min(1, "Enter the expense name"),
  rate:         z.number().positive().optional(),
  quantity:     z.number().positive().optional(),
  amount:       z.number().positive("Amount must be more than 0").optional(),
  payment_type: z.enum(["CASH", "GPAY", "BANK"]).default("CASH"),
  category:     text, // nature of expense
  paid_by:      text, // paid through
  remark:       text,
  date:         z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

// GET /api/expenses?date=2026-04-18  or  ?from=2026-04-01&to=2026-04-30
async function handleGET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const date = sp.get("date"), from = sp.get("from"), to = sp.get("to");

  const expenses = await db.expense.findMany({
    where: isDateString(date)
      ? { date: dateOnly(date) }
      : isDateString(from) || isDateString(to)
        ? { date: { ...(isDateString(from) ? { gte: dateOnly(from) } : {}), ...(isDateString(to) ? { lte: dateOnly(to) } : {}) } }
        : {},
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
  return NextResponse.json(expenses);
}

// POST /api/expenses
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = ExpenseSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = parsed.data;

    // Rate x quantity wins when both are given, so the amount always matches them.
    const amount = d.rate && d.quantity ? round2(d.rate * d.quantity) : d.amount;
    if (!amount) throw new HttpError(400, "Enter the amount, or the rate and quantity");

    const expense = await db.expense.create({
      data: {
        description:  d.description,
        rate:         d.rate && d.quantity ? d.rate : undefined,
        quantity:     d.rate && d.quantity ? d.quantity : undefined,
        amount,
        payment_type: d.payment_type,
        category:     d.category,
        paid_by:      d.paid_by,
        remark:       d.remark,
        date:         dateOnly(d.date ?? localDateString()),
      },
    });
    auth.log({
      action: "expense.create",
      summary: `Added expense ${expense.description}, ${rupees(amount)} (${[expense.category, MODE_WORD[expense.payment_type] ?? expense.payment_type, expense.paid_by && `paid by ${expense.paid_by}`].filter(Boolean).join(", ")})`,
      entityType: "expense", entityId: expense.id,
    });
    return NextResponse.json(expense, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

// DELETE /api/expenses?id=xxx
async function handleDELETE(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) throw new HttpError(400, "ID required");
    const gone = await db.expense.delete({ where: { id } });
    auth.log({
      action: "expense.delete",
      summary: `Deleted expense ${gone.description}, ${rupees(Number(gone.amount))} (${dayText(gone.date.toISOString().slice(0, 10))})`,
      entityType: "expense", entityId: gone.id,
      details: { description: gone.description, amount: Number(gone.amount), category: gone.category, date: gone.date },
    });
    return NextResponse.json({ success: true });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "money");
export const POST = withAuth(handlePOST, "money");
export const DELETE = withAuth(handleDELETE, "money");
