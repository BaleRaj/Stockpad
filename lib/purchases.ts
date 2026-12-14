// lib/purchases.ts — what is still owed to a supplier on a purchase.

import { round2 } from "./money";

type Num = number | string | { toString(): string };

/** Only purchases made "On credit" can have a balance; the rest were paid when bought. */
export function purchaseDue(p: { total_cost: Num; payment_type: string; payments?: { amount: Num }[] }) {
  const total = Number(p.total_cost);
  if (p.payment_type !== "CREDIT") return { total, paid: total, due: 0 };
  const paid = round2((p.payments ?? []).reduce((a, x) => a + Number(x.amount), 0));
  return { total, paid, due: Math.max(0, round2(total - paid)) };
}
