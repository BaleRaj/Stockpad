import { test } from "node:test";
import assert from "node:assert/strict";
import { isReplacementLine, lineMargin, currentLine, paidPerUnitOf, returnableQty, firstReturnableLine } from "../../lib/replacements.ts";

// A GST bill: A at 20000 and 2 Kingston at 1500 (subtotal 23000, total 27140 with 18% GST).
// Later: A replaced by B (r1), B replaced by C (r2), the 2 Kingston replaced by 2 of Q (r3).
const bill = {
  total: "27140",
  order_items: [
    { itemId: "A", quantity: 1, line_total: "20000", fromReturnId: null },
    { itemId: "K", quantity: 2, line_total: "3000", fromReturnId: null },
    { itemId: "B", quantity: 1, line_total: "0", fromReturnId: "r1" },
    { itemId: "C", quantity: 1, line_total: "0", fromReturnId: "r2" },
    { itemId: "Q", quantity: 2, line_total: "0", fromReturnId: "r3" },
  ],
  returns: [
    { id: "r1", items: [{ itemId: "A", quantity: 1 }] },
    { id: "r2", items: [{ itemId: "B", quantity: 1 }] },
    { id: "r3", items: [{ itemId: "K", quantity: 2 }] },
  ],
};

test("a line given as a replacement is marked by the return it came from", () => {
  assert.equal(isReplacementLine({ fromReturnId: "r1" }), true);
  assert.equal(isReplacementLine({ fromReturnId: null }), false);
  assert.equal(isReplacementLine({}), false);
});

test("a replacement line adds no margin: the return already counts its cost", () => {
  assert.equal(lineMargin({ itemId: "A", quantity: 1, line_total: "20000", fromReturnId: null, item: { cost_price: "12000" } }), 8000);
  assert.equal(lineMargin({ itemId: "K", quantity: 2, line_total: "3000", item: { cost_price: "1000" } }), 1000);
  assert.equal(lineMargin({ itemId: "B", quantity: 1, line_total: "0", fromReturnId: "r1", item: { cost_price: "15000" } }), 0);
});

test("a sold unit is worth what was paid for it, with its share of GST", () => {
  assert.equal(paidPerUnitOf(bill, "A"), 23600);
  assert.equal(paidPerUnitOf(bill, "K"), 1770);
});

test("a replacement is worth what was paid for the unit it replaced, along a chain", () => {
  assert.equal(paidPerUnitOf(bill, "B"), 23600);
  assert.equal(paidPerUnitOf(bill, "C"), 23600);
  assert.equal(paidPerUnitOf(bill, "Q"), 1770);
  assert.equal(paidPerUnitOf(bill, "X"), 0);
});

test("a unit swapped back onto the same bill uses its newest line, without looping", () => {
  const swapBack = {
    total: "23600",
    order_items: [
      { itemId: "A", quantity: 1, line_total: "20000", fromReturnId: null },
      { itemId: "B", quantity: 1, line_total: "0", fromReturnId: "r1" },
      { itemId: "A", quantity: 1, line_total: "0", fromReturnId: "r2" },
    ],
    returns: [
      { id: "r1", items: [{ itemId: "A", quantity: 1 }] },
      { id: "r2", items: [{ itemId: "B", quantity: 1 }] },
    ],
  };
  assert.equal(currentLine(swapBack, "A")?.fromReturnId, "r2");
  assert.equal(currentLine(swapBack, "B")?.fromReturnId, "r1");
  assert.equal(currentLine(bill, "A")?.fromReturnId, null);
  assert.equal(currentLine(bill, "X"), undefined);
  assert.equal(paidPerUnitOf(swapBack, "A"), 23600);
});

test("units still with the customer: given on the bill, sold or as replacements, less returned", () => {
  assert.equal(returnableQty(bill, "A"), 0);
  assert.equal(returnableQty(bill, "K"), 0);
  assert.equal(returnableQty(bill, "B"), 0);
  assert.equal(returnableQty(bill, "C"), 1);
  assert.equal(returnableQty(bill, "Q"), 2);
  assert.equal(returnableQty(bill, "X"), 0);
});

test("the Return shortcut opens the first unit the customer can still return", () => {
  assert.equal(firstReturnableLine(bill)?.itemId, "C");
  const untouched = { order_items: [{ itemId: "A", quantity: 1 }, { itemId: "K", quantity: 2 }], returns: [] };
  assert.equal(firstReturnableLine(untouched)?.itemId, "A");
  const allBack = { order_items: [{ itemId: "A", quantity: 1 }], returns: [{ items: [{ itemId: "A", quantity: 1 }] }] };
  assert.equal(firstReturnableLine(allBack), undefined);
});
