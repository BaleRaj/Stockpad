// Roles and what each may do. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { can, pageAccess, ROLE_LABEL, ROLE_HELP } from "../../lib/permissions.ts";

test("staff can sell and view stock, nothing else", () => {
  assert.equal(can("STAFF", "sell"), true);
  assert.equal(can("STAFF", "view_stock"), true);
  for (const p of ["see_costs", "manage_stock", "returns", "purchases", "money", "companies", "settings", "users"]) {
    assert.equal(can("STAFF", p), false, p);
  }
});

test("managers can do everything except settings and users", () => {
  for (const p of ["sell", "view_stock", "see_costs", "manage_stock", "returns", "purchases", "money", "companies"]) {
    assert.equal(can("MANAGER", p), true, p);
  }
  assert.equal(can("MANAGER", "settings"), false);
  assert.equal(can("MANAGER", "users"), false);
});

test("owners can do everything", () => {
  for (const p of ["sell", "view_stock", "see_costs", "manage_stock", "returns", "purchases", "money", "companies", "settings", "users", "signed_in"]) {
    assert.equal(can("OWNER", p), true, p);
  }
});

test("no role means no access, and signed_in needs a role", () => {
  assert.equal(can(null, "signed_in"), false);
  assert.equal(can(undefined, "sell"), false);
  assert.equal(can("STAFF", "signed_in"), true);
  assert.equal(can("NOT_A_ROLE", "sell"), false);
});

test("each page maps to the permission that opens it", () => {
  assert.equal(pageAccess("/dashboard"), "sell");
  assert.equal(pageAccess("/sale"), "sell");
  assert.equal(pageAccess("/bookings"), "sell");
  assert.equal(pageAccess("/orders"), "sell");
  assert.equal(pageAccess("/inventory"), "view_stock");
  assert.equal(pageAccess("/returns"), "returns");
  assert.equal(pageAccess("/purchase"), "purchases");
  assert.equal(pageAccess("/summary"), "money");
  assert.equal(pageAccess("/expenses"), "money");
  assert.equal(pageAccess("/analysis"), "money");
  assert.equal(pageAccess("/reports"), "money");
  assert.equal(pageAccess("/masters"), "companies");
  assert.equal(pageAccess("/settings"), "settings");
  assert.equal(pageAccess("/users"), "users");
  assert.equal(pageAccess("/activity"), "users");
  assert.equal(pageAccess("/account"), "signed_in");
  assert.equal(pageAccess("/login"), null);
  assert.equal(pageAccess("/"), "sell");
  assert.equal(pageAccess("/purchase/anything"), "purchases");
  assert.equal(pageAccess("/purchases-report"), "sell", "prefix must match a whole path segment");
});

test("every role has a label and a description", () => {
  for (const r of ["OWNER", "MANAGER", "STAFF"]) {
    assert.ok(ROLE_LABEL[r]);
    assert.ok(ROLE_HELP[r]);
  }
});

test("activity entries get a short type label, failed logins stand out", async () => {
  const { actionLabel, ACTIVITY_GROUPS, actionInGroup } = await import("../../lib/activity-groups.ts");
  assert.deepEqual(actionLabel("sale.create"), { label: "Sale" });
  assert.deepEqual(actionLabel("login.failed"), { label: "Failed login", alert: true });
  assert.deepEqual(actionLabel("login.locked"), { label: "Login paused", alert: true });
  assert.equal(actionLabel("POST /api/something").label, "Other");
  const sales = ACTIVITY_GROUPS.find(g => g.key === "sales");
  assert.equal(actionInGroup("booking.create", sales), true);
  assert.equal(actionInGroup("booking.cancel", sales), false, "a cancellation is a return, not a sale");
  assert.equal(actionInGroup("booking.cancel", ACTIVITY_GROUPS.find(g => g.key === "returns")), true);
});
