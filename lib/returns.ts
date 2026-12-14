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

/**
 * refund: money paid back to the customer (reduces revenue and cash).
 * profit: change to profit compared with the original sale:
 *  - REPLACED: returned units go back to stock (+their cost), the replacement leaves stock (-its cost)
 *  - REFUNDED: returned units come back to us (+their cost), minus the refund
 *  - DAMAGED:  returned units are worth nothing (loss is in the damage log), minus any refund
 */
export function returnImpact(r: ReturnForImpact): { refund: number; profit: number } {
  const refund = Number(r.refund_amount ?? 0);
  const qty = r.items.reduce((a, ri) => a + ri.quantity, 0);
  const returnedCost = r.items.reduce((a, ri) => a + Number(ri.item.cost_price) * ri.quantity, 0);

  switch (r.resolution) {
    case "REPLACED": {
      const replacementCost = r.replacement ? Number(r.replacement.cost_price) * qty : 0;
      return { refund, profit: returnedCost - replacementCost - refund };
    }
    case "REFUNDED":
      return { refund, profit: returnedCost - refund };
    case "DAMAGED":
      return { refund, profit: -refund };
  }
}

export function sumReturns(returns: ReturnForImpact[]): { refund: number; profit: number } {
  return returns.reduce(
    (acc, r) => {
      const i = returnImpact(r);
      return { refund: acc.refund + i.refund, profit: acc.profit + i.profit };
    },
    { refund: 0, profit: 0 },
  );
}
