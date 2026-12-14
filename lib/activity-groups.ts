// lib/activity-groups.ts — the types the activity log can be filtered by. Used by the activity API
// (to filter) and the activity page (for the list). No imports.

export type ActivityGroup = { key: string; label: string; prefixes: string[] };

// A prefix ending in "." matches every action of that kind ("sale." matches "sale.create");
// any other prefix matches that exact action.
export const ACTIVITY_GROUPS: ActivityGroup[] = [
  { key: "sales", label: "Sales and payments", prefixes: ["sale.", "payment.", "booking.create", "booking.payment"] },
  { key: "returns", label: "Returns and refunds", prefixes: ["return.", "booking.cancel"] },
  { key: "stock", label: "Stock", prefixes: ["item."] },
  { key: "purchases", label: "Purchases", prefixes: ["purchase.", "supplier."] },
  { key: "money", label: "Money and staff", prefixes: ["expense.", "worker.", "attendance.", "export."] },
  { key: "logins", label: "Logins", prefixes: ["login.", "logout", "account."] },
  { key: "setup", label: "Users, companies and settings", prefixes: ["user.", "company.", "settings."] },
];

export function actionInGroup(action: string, group: ActivityGroup): boolean {
  return group.prefixes.some(p => (p.endsWith(".") ? action.startsWith(p) : action === p));
}

/** A short label for an entry's type, and whether it needs the owner's attention. */
export function actionLabel(action: string): { label: string; alert?: boolean } {
  if (action === "login.failed") return { label: "Failed login", alert: true };
  if (action === "login.locked") return { label: "Login paused", alert: true };
  if (action === "booking.cancel") return { label: "Booking cancelled" };
  const LABELS: Record<string, string> = {
    sale: "Sale", payment: "Payment", booking: "Booking", return: "Return", item: "Stock", purchase: "Purchase",
    supplier: "Supplier payment", expense: "Expense", worker: "Staff", attendance: "Attendance", export: "Download",
    login: "Login", logout: "Logout", account: "Password", user: "Users", company: "Company", settings: "Settings",
  };
  return { label: LABELS[action.split(".")[0]] ?? "Other" };
}
