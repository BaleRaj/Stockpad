// lib/replacements.ts — a replacement unit goes on the original bill as a no-charge line, linked to
// the return that gave it (OrderItem.fromReturnId). These rules decide which line stands for a unit
// now, what a replacement is worth (what was paid for the unit it replaced), and that its cost is
// not counted twice: lib/returns.ts returnImpact already counts it.

type Num = number | string | { toString(): string };

export type BillLine = { itemId: string; quantity: number; line_total: Num; fromReturnId?: string | null };
export type BillForValue = {
  total: Num;
  order_items: BillLine[];
  /** In the order they were made (ORDER_INCLUDE sorts them by createdAt). */
  returns: { id: string; items: { itemId: string; quantity: number }[] }[];
};
type Lines<T extends BillLine> = { order_items: T[]; returns: { id: string }[] };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function isReplacementLine(li: { fromReturnId?: string | null }): boolean {
  return !!li.fromReturnId;
}

/** Price less discount less cost. 0 for a replacement line: the return already counts its cost. */
export function lineMargin(li: BillLine & { item: { cost_price: Num } }): number {
  if (isReplacementLine(li)) return 0;
  return Number(li.line_total) - Number(li.item.cost_price) * li.quantity;
}

/** -1 for a sale line, else the position of the return that gave the line. */
function lineRank(order: { returns: { id: string }[] }, li: BillLine): number {
  return li.fromReturnId ? order.returns.findIndex(r => r.id === li.fromReturnId) : -1;
}

/** The item's newest line among those made before return number `before` (all lines when omitted). */
function newestLine<T extends BillLine>(order: Lines<T>, itemId: string, before = Infinity): T | undefined {
  let best: T | undefined;
  let bestRank = -Infinity;
  for (const li of order.order_items) {
    if (li.itemId !== itemId) continue;
    const rank = lineRank(order, li);
    if (rank < before && rank > bestRank) { best = li; bestRank = rank; }
  }
  return best;
}

type Counted = { order_items: { itemId: string; quantity: number }[]; returns: { items: { itemId: string; quantity: number }[] }[] };

/** Units of the item the customer still has from this bill: given (sold or as replacements) less returned. */
export function returnableQty(order: Counted, itemId: string): number {
  const given = order.order_items.filter(li => li.itemId === itemId).reduce((a, li) => a + li.quantity, 0);
  const back = order.returns.flatMap(r => r.items).filter(ri => ri.itemId === itemId).reduce((a, ri) => a + ri.quantity, 0);
  return Math.max(0, given - back);
}

/** The first line on the bill whose unit the customer can still return, for a shortcut to Returns. */
export function firstReturnableLine<T extends { itemId: string; quantity: number }>(order: { order_items: T[]; returns: Counted["returns"] }): T | undefined {
  return order.order_items.find(li => returnableQty(order, li.itemId) > 0);
}

/** The line that stands for the unit on this bill now: the replacement line from the latest return
 *  that gave it, else its sale line. */
export function currentLine<T extends BillLine>(order: Lines<T>, itemId: string): T | undefined {
  return newestLine(order, itemId);
}

/** What the customer paid for one unit of the item on this bill, with its share of GST.
 *  A replacement is worth what was paid for the unit it replaced, back along any chain. */
export function paidPerUnitOf(order: BillForValue, itemId: string): number {
  const subtotal = order.order_items.reduce((a, li) => a + Number(li.line_total), 0);
  const gstShare = subtotal ? Number(order.total) / subtotal : 1;

  const saleValue = (id: string): number => {
    const sale = order.order_items.filter(li => li.itemId === id && !isReplacementLine(li));
    const qty = sale.reduce((a, li) => a + li.quantity, 0);
    return qty ? (sale.reduce((a, li) => a + Number(li.line_total), 0) / qty) * gstShare : 0;
  };

  // Each step goes back to a line made before the return that gave this one, so it always ends.
  const valueOf = (li: BillLine | undefined): number => {
    if (!li) return 0;
    if (!isReplacementLine(li)) return saleValue(li.itemId);
    const k = lineRank(order, li);
    const ret = order.returns[k];
    const qty = ret ? ret.items.reduce((a, ri) => a + ri.quantity, 0) : 0;
    if (!ret || !qty) return 0;
    return ret.items.reduce((a, ri) => a + valueOf(newestLine(order, ri.itemId, k)) * ri.quantity, 0) / qty;
  };

  return round2(valueOf(currentLine(order, itemId)));
}
