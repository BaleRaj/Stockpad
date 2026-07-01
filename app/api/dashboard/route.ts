// src/app/api/dashboard/route.ts
// Returns all key metrics for the dashboard in a single call

import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  const [inStock, sold, orders, damaged, lowStock] = await Promise.all([
    // All in-stock items
    db.item.findMany({ where: { status: "IN_STOCK" } }),

    // All sold items
    db.item.findMany({ where: { status: "SOLD" } }),

    // All orders with line items
    db.order.findMany({
      include: { order_items: { include: { item: true } } },
      orderBy: { createdAt: "desc" },
    }),

    // Damaged / under repair
    db.item.count({ where: { status: { in: ["DAMAGED", "UNDER_REPAIR"] } } }),

    // Low stock items (quantity below min_quantity)
    db.item.findMany({
      where: {
        stock_type: "BULK_QTY",
        status:     "IN_STOCK",
      },
    }),
  ]);

  const stockCostValue = inStock.reduce((a, i) => a + Number(i.cost_price) * i.quantity, 0);
  const stockSellValue = inStock.reduce((a, i) => a + Number(i.selling_price) * i.quantity, 0);
  const totalRevenue   = orders.reduce((a, o) => a + Number(o.total), 0);
  const totalProfit    = orders.reduce((a, o) =>
    a + o.order_items.reduce((b, li) =>
      b + (Number(li.unit_price) - Number(li.item.cost_price)) * li.quantity, 0), 0);

  const low = lowStock.filter(i => i.quantity <= i.min_quantity);

  return NextResponse.json({
    stockCostValue,
    stockSellValue,
    totalUnitsInStock: inStock.reduce((a, i) => a + i.quantity, 0),
    totalRevenue,
    totalProfit,
    totalOrders:   orders.length,
    damagedCount:  damaged,
    lowStockItems: low.map(i => ({
      sku:      i.sku,
      name:     `${i.brand} ${i.model_name}`,
      quantity: i.quantity,
      min:      i.min_quantity,
    })),
    recentOrders: orders.slice(0, 5).map(o => ({
      id:         o.id,
      invoice_no: o.invoice_no,
      total:      o.total,
      createdAt:  o.createdAt,
    })),
  });
}
