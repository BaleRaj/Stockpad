import { test } from "node:test";
import assert from "node:assert/strict";
import { returnImpact } from "../../lib/returns.ts";

const unit = cost => ({ quantity: 1, item: { cost_price: String(cost) } });
// The same 20000 sale with 18% GST (3600) and without GST.
const gstBill = { total: "23600", gst_amount: "3600" };
const plainBill = { total: "20000", gst_amount: null };

test("a refund on a GST bill takes only its value before GST off profit", () => {
  const r = { resolution: "REFUNDED", refund_amount: "23600", items: [unit(15000)] };
  assert.deepEqual(returnImpact(r, gstBill), { refund: 23600, profit: -5000 });
});

test("a refund on a bill without GST takes the whole refund off profit", () => {
  const r = { resolution: "REFUNDED", refund_amount: "20000", items: [unit(15000)] };
  assert.deepEqual(returnImpact(r, plainBill), { refund: 20000, profit: -5000 });
});

test("a part refund on a GST bill counts in proportion", () => {
  // 3540 back on a 27140 bill that carried 4140 GST: 3000 of it was the sale's own value.
  const r = { resolution: "REFUNDED", refund_amount: "3540", items: [unit(2500)] };
  assert.deepEqual(returnImpact(r, { total: "27140", gst_amount: "4140" }), { refund: 3540, profit: -500 });
});

test("a damaged return refunded on a GST bill loses only the refund's value before GST", () => {
  const r = { resolution: "DAMAGED", refund_amount: "1180", items: [unit(600)] };
  assert.deepEqual(returnImpact(r, { total: "1180", gst_amount: "180" }), { refund: 1180, profit: -1000 });
});

test("a replacement with nothing refunded counts the two units' costs", () => {
  const r = { resolution: "REPLACED", refund_amount: null, items: [unit(12000)], replacement: { cost_price: "15000" } };
  assert.deepEqual(returnImpact(r, gstBill), { refund: 0, profit: -3000 });
});
