// app/api/summary/route.ts
// Day closing: what came in, what went out, by mode (cash / UPI / bank), for one local day.

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { dateOnly, isDateString, localDateString, localDayRange } from "@/lib/dates";
import { byMode, MONEY_MODES, orderMoney, round2 } from "@/lib/money";
import { ORDER_INCLUDE } from "@/lib/orders";
import { returnImpact } from "@/lib/returns";
import { lineMargin } from "@/lib/replacements";
import { withAuth } from "@/lib/require-auth";

async function handleGET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("date");
  const date = isDateString(q) ? q : localDateString();
  const day = localDayRange(date);
  const dayOnly = dateOnly(date);

  const [orders, payments, expenses, purchases, advances, returns, workers, attendance, creditOrders, supplierPayments] = await Promise.all([
    db.order.findMany({ where: { createdAt: day }, include: ORDER_INCLUDE, orderBy: { createdAt: "asc" } }),
    db.payment.findMany({
      where:   { date: day },
      include: { order: { select: { invoice_no: true, customer: { select: { name: true } } } }, booking: { select: { booking_no: true, customer_name: true } } },
      orderBy: { date: "asc" },
    }),
    db.expense.findMany({ where: { date: dayOnly }, orderBy: { createdAt: "asc" } }),
    db.bulkPurchase.findMany({ where: { date: day }, include: { company: true, items: { select: { quantity: true, source_type: true } } }, orderBy: { date: "asc" } }),
    db.workerAdvance.findMany({ where: { date: dayOnly }, include: { worker: true } }),
    db.return.findMany({
      where:   { createdAt: day },
      include: {
        order: { select: { invoice_no: true, total: true, gst_amount: true, customer: { select: { name: true } } } },
        items: { include: { item: true } }, replacement: true,
      },
    }),
    db.worker.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.workerAttendance.findMany({ where: { date: dayOnly } }),
    db.order.findMany({ where: { payment_type: "CREDIT" }, include: { payments: true, returns: { include: { items: { include: { item: true } } } } } }),
    db.supplierPayment.findMany({ where: { date: day }, include: { purchase: { include: { company: true } } }, orderBy: { date: "asc" } }),
  ]);

  // ── Sales ──
  const salesByType = { CASH: 0, GPAY: 0, BANK: 0, CREDIT: 0 } as Record<string, number>;
  for (const o of orders) salesByType[o.payment_type] = round2((salesByType[o.payment_type] ?? 0) + Number(o.total));
  const salesTotal = round2(orders.reduce((a, o) => a + Number(o.total), 0));
  const gstCollected = round2(orders.reduce((a, o) => a + Number(o.gst_amount ?? 0), 0));
  // Replacement lines add nothing: the return that gave them counts their cost (returnProfit below).
  const margin = orders.reduce((a, o) => a + o.order_items.reduce((b, li) => b + lineMargin(li), 0), 0);
  const creditGivenToday = round2(orders.reduce((a, o) => a + orderMoney(o).balance, 0));

  // ── Money in ──
  const received = byMode(payments, p => p.mode, p => Number(p.amount));

  // ── Money out ──
  const expenseOut = byMode(expenses, e => e.payment_type, e => Number(e.amount));
  // Purchases paid on the day, plus money paid to suppliers today for earlier credit purchases
  const purchaseOut = byMode(
    [...purchases.map(p => ({ mode: p.payment_type as string, amount: Number(p.total_cost) })),
     ...supplierPayments.map(p => ({ mode: p.mode as string, amount: Number(p.amount) }))],
    p => p.mode, p => p.amount);
  const advanceOut = byMode(advances, a => a.payment_type, a => Number(a.amount));
  const refundOut = byMode(returns, r => r.refund_mode, r => Number(r.refund_amount ?? 0));

  const closing = Object.fromEntries(MONEY_MODES.map(m => [m,
    round2(received[m] - expenseOut[m] - purchaseOut[m] - advanceOut[m] - refundOut[m])])) as Record<(typeof MONEY_MODES)[number], number>;

  const returnProfit = returns.reduce((a, r) => a + returnImpact(r, r.order).profit, 0);
  const salesProfit = round2(margin + returnProfit);
  const expenseTotal = round2(expenses.reduce((a, e) => a + Number(e.amount), 0));

  const outstanding = round2(creditOrders.reduce((a, o) => a + orderMoney(o).balance, 0));

  // ── Expenses by nature ──
  const byNature: Record<string, number> = {};
  for (const e of expenses) {
    const k = e.category || "Other";
    byNature[k] = round2((byNature[k] ?? 0) + Number(e.amount));
  }

  // ── Workers ──
  const status = (id: string) => {
    const rec = attendance.find(a => a.workerId === id);
    return rec ? (rec.present ? "present" : "absent") : "unmarked";
  };
  const present = workers.filter(w => status(w.id) === "present");

  return NextResponse.json({
    date,
    sales: {
      count: orders.length,
      total: salesTotal,
      gst: gstCollected,
      byType: salesByType,
      creditGivenToday,
      orders: orders.map(o => {
        const m = orderMoney(o);
        return { id: o.id, invoice_no: o.invoice_no, customer: o.company?.name ?? o.customer.name, payment_type: o.payment_type, total: m.total, balance: m.balance, createdAt: o.createdAt };
      }),
    },
    received: {
      byMode: received,
      total: round2(MONEY_MODES.reduce((a, m) => a + received[m], 0)),
      rows: payments.map(p => ({
        id: p.id, amount: Number(p.amount), mode: p.mode, note: p.note, reference: p.reference, date: p.date,
        against: p.order ? `${p.order.invoice_no}, ${p.order.customer.name}` : p.booking ? `${p.booking.booking_no}, ${p.booking.customer_name}` : "",
      })),
    },
    out: {
      expenses:  expenseOut,
      purchases: purchaseOut,
      advances:  advanceOut,
      refunds:   refundOut,
    },
    expenses: { total: expenseTotal, byNature, rows: expenses },
    purchases: {
      total:    round2(purchases.reduce((a, p) => a + Number(p.total_cost), 0)),
      onCredit: round2(purchases.filter(p => p.payment_type === "CREDIT").reduce((a, p) => a + Number(p.total_cost), 0)),
      rows: purchases.map(p => ({
        id: p.id, supplier: p.company?.name ?? p.supplier_name ?? "—", total: Number(p.total_cost), payment_type: p.payment_type,
        units: p.items.reduce((a, i) => a + i.quantity, 0), buyback: p.items.some(i => i.source_type === "BUYBACK"),
      })),
      supplierPayments: supplierPayments.map(p => ({
        id: p.id, supplier: p.purchase.company?.name ?? p.purchase.supplier_name ?? "Supplier", amount: Number(p.amount), mode: p.mode,
        purchaseDate: p.purchase.date, reference: p.reference,
      })),
    },
    advances: advances.map(a => ({ id: a.id, worker: a.worker.name, amount: Number(a.amount), payment_type: a.payment_type, note: a.note })),
    refunds: returns.filter(r => Number(r.refund_amount ?? 0) > 0).map(r => ({
      id: r.id, invoice_no: r.order.invoice_no, customer: r.order.customer.name, amount: Number(r.refund_amount), mode: r.refund_mode,
    })),
    closing,
    profit: { sales: salesProfit, afterExpenses: round2(salesProfit - expenseTotal) },
    outstanding,
    workers: {
      present:      present.map(w => ({ id: w.id, name: w.name, role: w.role, daily_wage: Number(w.daily_wage ?? 0) })),
      absent:       workers.filter(w => status(w.id) === "absent").map(w => ({ id: w.id, name: w.name })),
      unmarked:     workers.filter(w => status(w.id) === "unmarked").length,
      wagesEarned:  round2(present.reduce((a, w) => a + Number(w.daily_wage ?? 0), 0)),
    },
  });
}

export const GET = withAuth(handleGET, "money");
