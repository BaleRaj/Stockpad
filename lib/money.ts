// lib/money.ts
// Payment modes and order balances, shared by API routes and pages.

import type { ReturnForImpact } from "./returns";

type Num = number | string | { toString(): string };

/** Modes in which money actually moves. CREDIT means "pay later" and never moves money. */
export const MONEY_MODES = ["CASH", "GPAY", "BANK"] as const;
export type MoneyMode = (typeof MONEY_MODES)[number];

export const MODE_LABEL: Record<string, string> = {
  CASH: "Cash",
  GPAY: "UPI / GPay",
  BANK: "Bank / cheque",
  CREDIT: "Credit",
};

/** How a payment was made, as a word inside a sentence (activity log). */
export const MODE_WORD: Record<string, string> = { CASH: "cash", GPAY: "UPI", BANK: "bank", CREDIT: "credit" };

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function byMode<T>(rows: T[], mode: (r: T) => string | null | undefined, amount: (r: T) => number) {
  const out: Record<MoneyMode, number> = { CASH: 0, GPAY: 0, BANK: 0 };
  for (const r of rows) {
    const m = mode(r);
    if (m === "CASH" || m === "GPAY" || m === "BANK") out[m] = round2(out[m] + amount(r));
  }
  return out;
}

export type OrderForMoney = {
  total: Num;
  payments?: { amount: Num }[];
  returns?: (ReturnForImpact & { refund_mode?: string | null })[];
};

/**
 * paid:     money received for the order (at sale, later collections, booking advance)
 * refunds:  value given back on returns (cash refunds and credit notes)
 * balance:  what the customer still owes. A refund paid in cash does not change it;
 *           a refund "adjusted against dues" (refund_mode CREDIT) reduces it.
 */
export function orderMoney(o: OrderForMoney) {
  const total = Number(o.total);
  const paid = round2((o.payments ?? []).reduce((a, p) => a + Number(p.amount), 0));
  const returns = o.returns ?? [];
  const refunds = round2(returns.reduce((a, r) => a + Number(r.refund_amount ?? 0), 0));
  const creditNotes = round2(
    returns.filter(r => r.refund_mode === "CREDIT").reduce((a, r) => a + Number(r.refund_amount ?? 0), 0),
  );
  const balance = Math.max(0, round2(total - paid - creditNotes));
  const status: "PAID" | "PARTIAL" | "DUE" = balance <= 0 ? "PAID" : paid > 0 ? "PARTIAL" : "DUE";
  return { total, paid, refunds, creditNotes, balance, status };
}

export function rupees(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  const s = "₹" + Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return v < 0 ? "−" + s : s;
}
