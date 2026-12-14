// The cost filter applied to every reply sent to a login that may not see costs. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { redactCosts, COST_KEYS } from "../../lib/redact.ts";

test("removes cost keys at any depth, in objects and arrays", () => {
  const out = redactCosts({ a: 1, cost_price: "5", items: [{ profit: 2, item: { cost_price: "9", sku: "X" } }] });
  assert.deepEqual(out, { a: 1, items: [{ item: { sku: "X" } }] });
});

test("covers every cost key the replies use", () => {
  for (const k of ["cost_price", "total_cost", "cost", "costValue", "cost_value", "profit", "margin", "repair_cost"]) {
    assert.ok(COST_KEYS.has(k), k);
  }
});

test("removes where stock came from: the purchase record and the buyback seller", () => {
  const out = redactCosts({
    sku: "ITEM-1",
    bulk_purchase: { notes: "10 laptops at 18,000 each", company: { name: "Raju Electronics" } },
    bought_from: { name: "Suresh Kumar", phone: "9811111111" },
  });
  assert.deepEqual(out, { sku: "ITEM-1" });
});

test("leaves other values untouched, including null, dates and numbers", () => {
  const when = "2026-12-13T10:00:00.000Z";
  assert.deepEqual(redactCosts({ total: 100, note: null, at: when, list: [1, "two"] }), { total: 100, note: null, at: when, list: [1, "two"] });
  assert.equal(redactCosts(null), null);
  assert.equal(redactCosts(42), 42);
  assert.deepEqual(redactCosts([{ cost: 1 }, { sku: "A" }]), [{}, { sku: "A" }]);
});

test("does not change the object it was given", () => {
  const input = { cost_price: 1, sku: "A" };
  redactCosts(input);
  assert.deepEqual(input, { cost_price: 1, sku: "A" });
});
