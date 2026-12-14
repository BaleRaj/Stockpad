// lib/item-text.ts — the rules for serial numbers, unit descriptions and warranty, shared by the
// pages, the API routes and the tests. No imports, so the unit tests can load it directly.

/** Categories whose units (tracked one per SKU) can't be sold without a serial number. */
export const SERIAL_CATEGORIES: readonly string[] = ["LAPTOP", "DESKTOP", "MONITOR", "SERVER"];

/** Serials are stored without spaces and in upper case, so a scan and a typed entry agree. */
export function normalizeSerial(s: string | null | undefined): string | null {
  return s?.replace(/\s+/g, "").toUpperCase() || null;
}

export function serialRequired(item: { category: string; stock_type: string }): boolean {
  return item.stock_type === "INDIVIDUAL" && SERIAL_CATEGORIES.includes(item.category);
}

/** What a bill line records about the unit sold. Never holds costs or where the unit came from. */
export type ItemDetails = {
  brand: string;
  model_name: string;
  specs_summary?: string | null;
  processor?: string | null;
  ram_size?: string | null;
  storage?: string | null;
  display_size?: string | null;
  grade?: string | null;
  condition_notes?: string | null;
};

export function itemDetails(item: ItemDetails): ItemDetails {
  return {
    brand:           item.brand,
    model_name:      item.model_name,
    specs_summary:   item.specs_summary ?? null,
    processor:       item.processor ?? null,
    ram_size:        item.ram_size ?? null,
    storage:         item.storage ?? null,
    display_size:    item.display_size ?? null,
    grade:           item.grade ?? null,
    condition_notes: item.condition_notes ?? null,
  };
}

/** "i5-8350U · 8GB · 256GB SSD · 14 inch"; the free-text summary when none of those is filled in. */
export function configText(d: Partial<ItemDetails>): string {
  const parts = [d.processor, d.ram_size, d.storage, d.display_size].map(v => v?.trim()).filter(Boolean);
  return parts.length ? parts.join(" · ") : (d.specs_summary?.trim() ?? "");
}

export const WARRANTY_CODES = ["NONE", "7D", "15D", "1M", "2M", "3M", "6M", "12M"] as const;
export type WarrantyCode = (typeof WARRANTY_CODES)[number];

const WARRANTY_LABEL: Record<WarrantyCode, string> = {
  NONE: "No warranty", "7D": "7 days", "15D": "15 days", "1M": "1 month",
  "2M": "2 months", "3M": "3 months", "6M": "6 months", "12M": "1 year",
};

export const WARRANTY_OPTIONS: readonly { value: WarrantyCode; label: string }[] =
  WARRANTY_CODES.map(value => ({ value, label: WARRANTY_LABEL[value] }));

export function isWarrantyCode(v: unknown): v is WarrantyCode {
  return typeof v === "string" && (WARRANTY_CODES as readonly string[]).includes(v);
}

// Dates are calendar days written YYYY-MM-DD. The arithmetic runs on UTC so no time zone can move a day.
const pad = (n: number) => String(n).padStart(2, "0");
const parseDay = (day: string) => day.split("-").map(Number) as [number, number, number];
const dayNumber = (day: string) => { const [y, m, d] = parseDay(day); return Date.UTC(y, m - 1, d) / 86_400_000; };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Last day the warranty covers, counted from the sale day: calendar months clamped to the month's
 *  end (31 Jan + 1 month = 28 or 29 Feb), or days. Null for no warranty. */
export function warrantyUntil(saleDay: string, code: WarrantyCode): string | null {
  if (code === "NONE") return null;
  const [y, m, d] = parseDay(saleDay);
  const n = parseInt(code, 10);
  if (code.endsWith("D")) {
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  }
  const months = m - 1 + n;
  const ty = y + Math.floor(months / 12);
  const tm = (months % 12) + 1;
  const lastDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `${ty}-${pad(tm)}-${pad(Math.min(d, lastDay))}`;
}

/** "13 Mar 2027" */
export function shortDate(day: string): string {
  const [y, m, d] = parseDay(day);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** A replacement that keeps the rest of the original warranty (stored on its bill line, never offered
 *  at a sale or in Settings). */
export const REST_OF_ORIGINAL = "REST";

/** The warranty line printed on a bill. Empty for bills made before warranties were recorded. */
export function warrantyText(code: string | null | undefined, until: string | null | undefined): string {
  if (!code) return "";
  if (code === "NONE") return "No warranty";
  if (code === REST_OF_ORIGINAL) {
    return until ? `Warranty until ${shortDate(until)} (rest of the original warranty)` : "Rest of the original warranty";
  }
  const label = isWarrantyCode(code) ? WARRANTY_LABEL[code] : code;
  return until ? `Warranty ${label}, until ${shortDate(until)}` : `Warranty ${label}`;
}

export type WarrantyState =
  | { kind: "unknown" }
  | { kind: "none" }
  | { kind: "active"; until: string; daysLeft: number }
  | { kind: "ended"; until: string; daysAgo: number };

/** Whether the warranty still covers the unit on `today`. The end day itself is still covered. */
export function warrantyState(code: string | null | undefined, until: string | null | undefined, today: string): WarrantyState {
  if (!code) return { kind: "unknown" };
  if (code === "NONE") return { kind: "none" };
  if (!until) return { kind: "unknown" };
  const diff = dayNumber(until) - dayNumber(today);
  return diff >= 0 ? { kind: "active", until, daysLeft: diff } : { kind: "ended", until, daysAgo: -diff };
}
