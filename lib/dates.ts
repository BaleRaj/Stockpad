// lib/dates.ts
// Day handling in the shop's local time (IST), shared by pages and API routes.
// toISOString() gives the UTC date, which is still "yesterday" in India until 5:30 AM.

/** YYYY-MM-DD for the local day. */
export function localDateString(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isDateString(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/** Start (inclusive) and end (exclusive) of a local day, for timestamp columns such as Order.createdAt. */
export function localDayRange(date: string): { gte: Date; lt: Date } {
  const [y, m, d] = date.split("-").map(Number);
  return { gte: new Date(y, m - 1, d), lt: new Date(y, m - 1, d + 1) };
}

/** Value for date-only (@db.Date) columns: Expense.date, WorkerAdvance.date, WorkerAttendance.date. */
export function dateOnly(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

/** Noon local time on a picked day; stays on the same calendar day in any time zone near IST. */
export function localNoon(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

/** "13 Dec 2026", for sentences such as the activity log. Takes YYYY-MM-DD or a Date. */
export function dayText(date: string | Date): string {
  const d = typeof date === "string" ? localNoon(date) : date;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
