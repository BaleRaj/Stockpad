// lib/returns.ts
// Effect of a customer return on revenue and profit, used by the dashboard,
// orders, day summary and analysis so every screen agrees.

type Num = number | string | { toString(): string };

export type ReturnForImpact = {
  resolution: "REPLACED" | "REFUNDED" | "DAMAGED";
  refund_amount: Num | null;
  items: { quantity: number; item: { cost_price: Num } }[];
  replacement?: { cost_price: Num } | null;
};

/** The bill the return was made against: what it came to, and how much of that was GST. */
export type BillForImpact = { total: Num; gst_amount?: Num | null };

/**
 * refund: money paid back to the customer, GST included (reduces revenue and cash).
 * profit: change to profit compared with the original sale. Margins are counted before GST, so only
 * the refund's value before GST comes off profit: the GST in it was never the shop's money.
 *  - REPLACED: returned units go back to stock (+their cost), the replacement leaves stock (-its cost)
 *  - REFUNDED: returned units come back to us (+their cost), minus the refund
 *  - DAMAGED:  returned units are worth nothing (loss is in the damage log), minus any refund
 */
export function returnImpact(r: ReturnForImpact, bill: BillForImpact): { refund: number; profit: number } {
  const refund = Number(r.refund_amount ?? 0);
  const total = Number(bill.total);
  const value = total > 0 ? Math.round((refund * (total - Number(bill.gst_amount ?? 0))) / total * 100) / 100 : refund;
  const qty = r.items.reduce((a, ri) => a + ri.quantity, 0);
  const returnedCost = r.items.reduce((a, ri) => a + Number(ri.item.cost_price) * ri.quantity, 0);

  switch (r.resolution) {
    case "REPLACED": {
      const replacementCost = r.replacement ? Number(r.replacement.cost_price) * qty : 0;
      return { refund, profit: returnedCost - replacementCost - value };
    }
    case "REFUNDED":
      return { refund, profit: returnedCost - value };
    case "DAMAGED":
      return { refund, profit: -value };
  }
}
