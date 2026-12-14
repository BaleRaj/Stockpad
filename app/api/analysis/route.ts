// app/api/analysis/route.ts
// Company-wise purchases and sales for a date range.

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isDateString, localDayRange } from "@/lib/dates";
import { orderMoney, round2 } from "@/lib/money";
import { ORDER_INCLUDE, orderProfit } from "@/lib/orders";
import { purchaseDue } from "@/lib/purchases";
import { isReplacementLine } from "@/lib/replacements";
import { withAuth } from "@/lib/require-auth";

async function handleGET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const from = sp.get("from"), to = sp.get("to"), companyId = sp.get("companyId");

  const range = {
    ...(isDateString(from) ? { gte: localDayRange(from).gte } : {}),
    ...(isDateString(to) ? { lt: localDayRange(to).lt } : {}),
  };
  const hasRange = Object.keys(range).length > 0;

  const [companies, purchases, orders] = await Promise.all([
    db.company.findMany({ where: companyId ? { id: companyId } : {}, orderBy: { name: "asc" } }),
    db.bulkPurchase.findMany({
      where:   { companyId: companyId ? companyId : { not: null }, ...(hasRange ? { date: range } : {}) },
      include: { items: { select: { quantity: true } }, payments: { select: { amount: true } } },
      orderBy: { date: "desc" },
    }),
    db.order.findMany({
      where:   { companyId: companyId ? companyId : { not: null }, ...(hasRange ? { createdAt: range } : {}) },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const summary = companies.map(company => {
    const compPurchases = purchases.filter(p => p.companyId === company.id);
    const compOrders = orders.filter(o => o.companyId === company.id);
    const money = compOrders.map(o => ({ o, m: orderMoney(o) }));

    const totalPurchased = round2(compPurchases.reduce((a, p) => a + Number(p.total_cost), 0));
    // Still owed to this supplier: credit purchases less what has been paid since
    const purchaseCredit = round2(compPurchases.reduce((a, p) => a + purchaseDue(p).due, 0));
    const totalSold = round2(money.reduce((a, x) => a + x.m.total - x.m.refunds, 0));
    const byType = (t: string) => round2(compOrders.filter(o => o.payment_type === t).reduce((a, o) => a + Number(o.total), 0));

    return {
      company,
      purchases: {
        total:  totalPurchased,
        credit: purchaseCredit,
        count:  compPurchases.length,
        items:  compPurchases.reduce((a, p) => a + p.items.reduce((b, i) => b + i.quantity, 0), 0),
        breakdown: compPurchases.map(p => ({
          id: p.id, date: p.date, cost: Number(p.total_cost), payment_type: p.payment_type,
          items: p.items.reduce((b, i) => b + i.quantity, 0), notes: p.notes,
        })),
      },
      sales: {
        total:   totalSold,
        count:   compOrders.length,
        // Units sold: replacement units given against returns are not sales
        items:   compOrders.reduce((a, o) => a + o.order_items.filter(li => !isReplacementLine(li)).reduce((b, li) => b + li.quantity, 0), 0),
        cash:    byType("CASH"),
        gpay:    byType("GPAY"),
        bank:    byType("BANK"),
        credit:  byType("CREDIT"),
        due:     round2(money.reduce((a, x) => a + x.m.balance, 0)),
        refunds: round2(money.reduce((a, x) => a + x.m.refunds, 0)),
        profit:  round2(compOrders.reduce((a, o) => a + orderProfit(o), 0)),
        breakdown: money.map(({ o, m }) => ({
          id: o.id, invoice_no: o.invoice_no, date: o.createdAt, total: m.total, balance: m.balance,
          refunds: m.refunds, payment_type: o.payment_type, payment_ref: o.payment_ref,
        })),
      },
      net: round2(totalSold - totalPurchased), // positive = sold more to them than bought from them
    };
  });

  return NextResponse.json(summary.filter(s => s.purchases.count > 0 || s.sales.count > 0));
}

export const GET = withAuth(handleGET, "money");
