// lib/permissions.ts — who may do what. One map, used by proxy.ts (pages), withAuth (API) and the
// menu, so the three can never disagree. No imports: safe in the browser, the proxy and unit tests.

export type Role = "OWNER" | "MANAGER" | "STAFF";

export type Permission =
  | "sell"          // new sale, bookings (create, take payment), bills (view, receive payment), invoices
  | "view_stock"    // inventory list, item history, stock counts, labels
  | "see_costs"     // cost price, margin, profit and stock value in replies
  | "manage_stock"  // add, edit, damage and restore items
  | "returns"       // returns, refunds, cancelling a booking
  | "purchases"     // purchases, buybacks, supplier payments
  | "money"         // expenses, staff wages and attendance, day closing, analysis, reports and exports
  | "companies"     // add, edit and delete companies (searching them is part of selling)
  | "settings"      // business settings and the security checklist
  | "users";        // logins and the activity log

/** A permission, or "signed_in" for anything every logged-in person may do. */
export type Access = Permission | "signed_in";

export const ROLES: Role[] = ["OWNER", "MANAGER", "STAFF"];

const ALL: Permission[] = ["sell", "view_stock", "see_costs", "manage_stock", "returns", "purchases", "money", "companies", "settings", "users"];

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  OWNER: new Set(ALL),
  MANAGER: new Set(ALL.filter(p => p !== "settings" && p !== "users")),
  STAFF: new Set<Permission>(["sell", "view_stock"]),
};

export function isRole(value: unknown): value is Role {
  return value === "OWNER" || value === "MANAGER" || value === "STAFF";
}

export function can(role: string | null | undefined, access: Access): boolean {
  if (!isRole(role)) return false;
  return access === "signed_in" || ROLE_PERMISSIONS[role].has(access);
}

export const ROLE_LABEL: Record<Role, string> = { OWNER: "Owner", MANAGER: "Manager", STAFF: "Staff" };

export const ROLE_HELP: Record<Role, string> = {
  OWNER: "Everything, including logins, settings and the activity log.",
  MANAGER: "Everything except logins, settings and the activity log. Sees costs and profit.",
  STAFF: "Sales, bookings, taking payments, viewing stock and printing labels. Never sees costs or suppliers.",
};

// Pages and the permission that opens them. Longer paths first is not needed: each prefix
// matches a whole path segment.
const PAGES: [string, Access][] = [
  ["/dashboard", "sell"],
  ["/sale", "sell"],
  ["/bookings", "sell"],
  ["/orders", "sell"],
  ["/inventory", "view_stock"],
  ["/returns", "returns"],
  ["/purchase", "purchases"],
  ["/summary", "money"],
  ["/expenses", "money"],
  ["/analysis", "money"],
  ["/reports", "money"],
  ["/masters", "companies"],
  ["/settings", "settings"],
  ["/users", "users"],
  ["/activity", "users"],
  ["/account", "signed_in"],
];

/** What opening a page needs; null for public pages (the login page). */
export function pageAccess(pathname: string): Access | null {
  if (pathname === "/login") return null;
  for (const [prefix, access] of PAGES) {
    if (pathname === prefix || pathname.startsWith(prefix + "/")) return access;
  }
  return "sell";
}
