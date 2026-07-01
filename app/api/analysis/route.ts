// app/api/analysis/route.ts
// Returns company-wise purchase and sale summary

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const from      = searchParams.get("from");
  const to        = searchParams.get("to");
  const companyId = searchParams.get("companyId");

  const dateFilter = (field: string) => ({
    ...(from ? { gte: new Date(from + "T00:00:00.000Z") } : {}),
    ...(to   ? { lte: new Date(to   + "T23:59:59.999Z") } : {}),
  });

  // Get all companies
  const companies = await db.company.findMany({
    where:   companyId ? { id: companyId } : {},
    orderBy: { name: "asc" },
  });

  // Get all bulk purchases linked to companies
  const purchases = await db.bulkPurchase.findMany({
    where: {
      companyId: { not: null },
      ...(companyId ? { companyId } : {}),
      ...(from || to ? { date: dateFilter("date") } : {}),
    },
    include: { items: true, company: true },
  });

  // Get all orders linked to companies
  const orders = await db.order.findMany({
    where: {
      companyId: { not: null },
      ...(companyId ? { companyId } : {}),
      ...(from || to ? { createdAt: dateFilter("createdAt") } : {}),
    },
    include: {
      order_items: { include: { item: true } },
      company:     true,
      customer:    true,
    },
  });

  // Build per-company summary
  const summary = companies.map(company => {
    const compPurchases = purchases.filter(p => p.companyId === company.id);
    const compOrders    = orders.filter(o => o.companyId === company.id);

    const totalPurchased   = compPurchases.reduce((a, p) => a + Number(p.total_cost), 0);
    const itemsPurchased   = compPurchases.reduce((a, p) => a + p.items.length, 0);

    const totalSold        = compOrders.reduce((a, o) => a + Number(o.total), 0);
    const itemsSold        = compOrders.reduce((a, o) => a + o.order_items.reduce((b, li) => b + li.quantity, 0), 0);

    const cashSales        = compOrders.filter(o => o.payment_type === "CASH").reduce((a, o) => a + Number(o.total), 0);
    const gpaySales        = compOrders.filter(o => o.payment_type === "GPAY").reduce((a, o) => a + Number(o.total), 0);
    const creditSales      = compOrders.filter(o => o.payment_type === "CREDIT").reduce((a, o) => a + Number(o.total), 0);

    const profit           = compOrders.reduce((a, o) =>
      a + o.order_items.reduce((b, li) =>
        b + (Number(li.unit_price) - Number(li.item.cost_price)) * li.quantity, 0), 0);

    return {
      company,
      purchases: {
        total:     totalPurchased,
        count:     compPurchases.length,
        items:     itemsPurchased,
        breakdown: compPurchases.map(p => ({
          date:  p.date,
          cost:  Number(p.total_cost),
          items: p.items.length,
          notes: p.notes,
        })),
      },
      sales: {
        total:       totalSold,
        count:       compOrders.length,
        items:       itemsSold,
        cash:        cashSales,
        gpay:        gpaySales,
        credit:      creditSales,
        profit,
        breakdown: compOrders.map(o => ({
          invoice_no:   o.invoice_no,
          date:         o.createdAt,
          total:        Number(o.total),
          payment_type: o.payment_type,
          payment_ref:  o.payment_ref,
        })),
      },
      net: totalSold - totalPurchased, // positive = we made money, negative = we owe them
    };
  });

  // Filter out companies with no activity
  const active = summary.filter(s => s.purchases.count > 0 || s.sales.count > 0);

  return NextResponse.json(active);
}
