// lib/orders.ts
// Shared Prisma include + derived figures for orders, so every screen computes them the same way.

import { Prisma } from "@prisma/client";
import { orderMoney } from "./money";
import { returnImpact } from "./returns";

export const ORDER_INCLUDE = {
  customer:    true,
  company:     true,
  order_items: { include: { item: true } },
  payments:    { orderBy: { date: "asc" } },
  returns:     { include: { items: { include: { item: true } }, replacement: true }, orderBy: { createdAt: "asc" } },
  booking:     { select: { id: true, booking_no: true } },
} satisfies Prisma.OrderInclude;

export type OrderFull = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

export function orderSubtotal(o: Pick<OrderFull, "order_items">): number {
  return o.order_items.reduce((a, li) => a + Number(li.line_total), 0);
}

/** Margin on the lines (price - discount - cost), adjusted for any returns. */
export function orderProfit(o: Pick<OrderFull, "order_items" | "returns">): number {
  const margin = o.order_items.reduce(
    (a, li) => a + Number(li.line_total) - Number(li.item.cost_price) * li.quantity, 0);
  const returns = o.returns.reduce((a, r) => a + returnImpact(r).profit, 0);
  return Math.round((margin + returns) * 100) / 100;
}

export function withFigures(o: OrderFull) {
  return { ...o, money: orderMoney(o), profit: orderProfit(o), subtotal: orderSubtotal(o) };
}
