// lib/bookings.ts

import { round2 } from "./money";

export const BOOKING_INCLUDE = {
  item:     true,
  payments: { orderBy: { date: "asc" as const } },
  order:    { select: { id: true, invoice_no: true } },
};

/** advance = money received so far (refunds are negative payments); balance = still to pay. */
export function bookingFigures<T extends { total_price: unknown; payments: { amount: unknown }[] }>(b: T) {
  const advance = round2(b.payments.reduce((a, p) => a + Number(p.amount), 0));
  return { ...b, advance, balance: round2(Math.max(0, Number(b.total_price) - advance)) };
}
