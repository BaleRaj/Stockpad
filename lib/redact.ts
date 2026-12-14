// lib/redact.ts — removes cost figures and stock sources from replies sent to logins that may not
// see them (staff).
// withAuth applies it to every JSON reply as a safety net, so a route that forgets cannot leak.
// No imports: also used by unit tests.

/**
 * Keys whose values reveal what the shop paid or earns, or where its stock came from: the
 * purchase record (supplier, payment terms, notes that may hold prices) and the buyback seller
 * (a private person's name and phone). Purchases and buybacks are for owners and managers.
 */
export const COST_KEYS: ReadonlySet<string> = new Set([
  "cost_price", "total_cost", "cost", "costValue", "cost_value", "profit", "margin", "repair_cost",
  "bulk_purchase", "bought_from",
]);

export function redactCosts<T>(value: T): T {
  if (Array.isArray(value)) return value.map(v => redactCosts(v)) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (!COST_KEYS.has(k)) out[k] = redactCosts(v);
    }
    return out as T;
  }
  return value;
}
