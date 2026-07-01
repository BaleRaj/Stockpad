// app/api/expenses/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

// GET /api/expenses?date=2026-04-18
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const date  = searchParams.get("date");
  const month = searchParams.get("month"); // format: 2026-04

  const expenses = await db.expense.findMany({
    where: {
      ...(date ? {
        date: {
          gte: new Date(date + "T00:00:00.000Z"),
          lte: new Date(date + "T23:59:59.999Z"),
        },
      } : {}),
      ...(month ? {
        date: {
          gte: new Date(month + "-01T00:00:00.000Z"),
          lte: new Date(new Date(month + "-01").getFullYear(), new Date(month + "-01").getMonth() + 1, 0, 23, 59, 59),
        },
      } : {}),
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(expenses);
}

// POST /api/expenses
export async function POST(req: NextRequest) {
  const body = await req.json();
  if (!body.description || !body.amount) {
    return NextResponse.json({ error: "Description and amount required" }, { status: 400 });
  }

  const expense = await db.expense.create({
    data: {
      description:  body.description,
      amount:       Number(body.amount),
      payment_type: body.payment_type || "CASH",
      category:     body.category || undefined,
      date:         body.date ? new Date(body.date) : new Date(),
    },
  });

  return NextResponse.json(expense, { status: 201 });
}

// DELETE /api/expenses?id=xxx
export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "ID required" }, { status: 400 });
  await db.expense.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
