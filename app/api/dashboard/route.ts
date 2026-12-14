// app/api/dashboard/route.ts
// Key figures for the dashboard in one call.

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { localDateString, localDayRange } from "@/lib/dates";
import { byMode, orderMoney, round2 } from "@/lib/money";
import { ORDER_INCLUDE, orderProfit } from "@/lib/orders";
import { purchaseDue } from "@/lib/purchases";
import { CATEGORIES } from "@/lib/catalog";
import { withAuth, type AuthContext } from "@/lib/require-auth";

async function handleGET(_req: unknown, _ctx: unknown, auth: AuthContext) {
  const now = new Date();
  const today = localDateString(now);
  const todayRange = localDayRange(today);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const trendStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 13);
  const since = monthStart < trendStart ? monthStart : trendStart;

  const [stock, orders, todayPayments, monthExpenses, creditOrders, damagedItems, openLogs, openBookings, lowStock, creditPurchases] = await Promise.all([
    db.item.findMany({
      where:  { status: { in: ["IN_STOCK", "RESERVED"] } },
      select: { category: true, quantity: true, cost_price: true, selling_price: true, status: true },
    }),
    db.order.findMany({ where: { createdAt: { gte: since } }, include: ORDER_INCLUDE, orderBy: { createdAt: "desc" } }),
    db.payment.findMany({ where: { date: todayRange } }),
    db.expense.aggregate({ where: { date: { gte: new Date(`${today.slice(0, 8)}01T00:00:00.000Z`) } }, _sum: { amount: true } }),
    db.order.findMany({
      where:   { payment_type: "CREDIT" },
      include: { customer: true, company: true, payments: true, returns: { include: { items: { include: { item: true } } } } },
    }),
    db.item.count({ where: { status: { in: ["DAMAGED", "UNDER_REPAIR", "RETURNED"] } } }),
    db.damageLog.aggregate({ where: { resolved_at: null, item: { stock_type: "BULK_QTY", status: { notIn: ["DAMAGED", "UNDER_REPAIR", "RETURNED"] } } }, _sum: { quantity: true } }),
    db.booking.count({ where: { status: "OPEN" } }),
    db.item.findMany({ where: { stock_type: "BULK_QTY", status: "IN_STOCK" }, orderBy: { quantity: "asc" } }),
    db.bulkPurchase.findMany({ where: { payment_type: "CREDIT" }, include: { payments: { select: { amount: true } } } }),
  ]);

  // Stock by category (laptop count, desktop count, ...)
  const byCategory = CATEGORIES.map(c => {
    const rows = stock.filter(s => s.category === c.value);
    return {
      category: c.value,
      label:    c.label,
      units:    rows.reduce((a, r) => a + r.quantity, 0),
      reserved: rows.filter(r => r.status === "RESERVED").reduce((a, r) => a + r.quantity, 0),
      value:    round2(rows.reduce((a, r) => a + Number(r.cost_price) * r.quantity, 0)),
    };
  });

  const inRange = (d: Date, from: Date) => d >= from;
  const todayOrders = orders.filter(o => inRange(o.createdAt, todayRange.gte));
  const monthOrders = orders.filter(o => inRange(o.createdAt, monthStart));
  const net = (list: typeof orders) => round2(list.reduce((a, o) => a + Number(o.total) - orderMoney(o).refunds, 0));
  const profit = (list: typeof orders) => round2(list.reduce((a, o) => a + orderProfit(o), 0));

  // Sales per day for the last 14 days
  const trend = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(trendStart.getFullYear(), trendStart.getMonth(), trendStart.getDate() + i);
    const key = localDateString(d);
    const r = localDayRange(key);
    const dayOrders = orders.filter(o => o.createdAt >= r.gte && o.createdAt < r.lt);
    return { date: key, sales: net(dayOrders), orders: dayOrders.length };
  });

  const dues = creditOrders
    .map(o => ({ id: o.id, invoice_no: o.invoice_no, customer: o.company?.name ?? o.customer.name, phone: o.customer.phone, due_date: o.due_date, createdAt: o.createdAt, balance: orderMoney(o).balance }))
    .filter(d => d.balance > 0)
    .sort((a, b) => new Date(a.due_date ?? a.createdAt).getTime() - new Date(b.due_date ?? b.createdAt).getTime());

  const figures = {
    today: {
      sales:    net(todayOrders),
      orders:   todayOrders.length,
      received: byMode(todayPayments, p => p.mode, p => Number(p.amount)),
      profit:   profit(todayOrders),
    },
    month: {
      sales:    net(monthOrders),
      orders:   monthOrders.length,
      profit:   profit(monthOrders),
      expenses: round2(Number(monthExpenses._sum.amount ?? 0)),
    },
    stock: {
      units:     stock.reduce((a, s) => a + s.quantity, 0),
      costValue: round2(stock.reduce((a, s) => a + Number(s.cost_price) * s.quantity, 0)),
      sellValue: round2(stock.reduce((a, s) => a + Number(s.selling_price) * s.quantity, 0)),
      byCategory,
    },
    dues: { total: round2(dues.reduce((a, d) => a + d.balance, 0)), count: dues.length, top: dues.slice(0, 5) },
    payables: (() => {
      const owed = creditPurchases.map(p => purchaseDue(p).due).filter(d => d > 0);
      return { total: round2(owed.reduce((a, d) => a + d, 0)), count: owed.length };
    })(),
    attention: {
      damaged:      damagedItems + Number(openLogs._sum.quantity ?? 0),
      openBookings,
      lowStock:     lowStock.filter(i => i.quantity <= i.min_quantity).map(i => ({
        id: i.id, sku: i.sku, name: `${i.brand} ${i.model_name}`, quantity: i.quantity, min: i.min_quantity,
      })),
    },
    trend,
    recentOrders: orders.slice(0, 6).map(o => ({
      id: o.id, invoice_no: o.invoice_no, customer: o.company?.name ?? o.customer.name, total: Number(o.total),
      payment_type: o.payment_type, status: orderMoney(o).status, createdAt: o.createdAt,
    })),
  };

  // Staff see today's selling and the customer dues, never profit, the month result, what the shop
  // owes suppliers or what the stock is worth.
  // A list of what staff may see, so a figure added later stays hidden from them by default.
  if (!auth.can("see_costs")) {
    return NextResponse.json({
      today:        { sales: figures.today.sales, orders: figures.today.orders, received: figures.today.received },
      stock:        { units: figures.stock.units, byCategory: byCategory.map(({ category, label, units, reserved }) => ({ category, label, units, reserved })) },
      dues:         figures.dues,
      attention:    figures.attention,
      trend:        figures.trend,
      recentOrders: figures.recentOrders,
    });
  }
  return NextResponse.json(figures);
}

export const GET = withAuth(handleGET, "sell");
