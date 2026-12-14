import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeSerial, serialRequired, itemDetails, configText,
  WARRANTY_OPTIONS, isWarrantyCode, warrantyUntil, shortDate, warrantyText, warrantyState, REST_OF_ORIGINAL,
} from "../../lib/item-text.ts";

test("serial numbers lose spaces and become upper case; blank means none", () => {
  assert.equal(normalizeSerial(" 5cd 12\t3ab "), "5CD123AB");
  assert.equal(normalizeSerial("PF-2abc"), "PF-2ABC");
  assert.equal(normalizeSerial("   "), null);
  assert.equal(normalizeSerial(""), null);
  assert.equal(normalizeSerial(null), null);
  assert.equal(normalizeSerial(undefined), null);
});

test("laptops, desktops, monitors and servers tracked one per SKU need a serial", () => {
  assert.equal(serialRequired({ category: "LAPTOP", stock_type: "INDIVIDUAL" }), true);
  assert.equal(serialRequired({ category: "DESKTOP", stock_type: "INDIVIDUAL" }), true);
  assert.equal(serialRequired({ category: "MONITOR", stock_type: "INDIVIDUAL" }), true);
  assert.equal(serialRequired({ category: "SERVER", stock_type: "INDIVIDUAL" }), true);
  assert.equal(serialRequired({ category: "COMPONENT", stock_type: "INDIVIDUAL" }), false);
  assert.equal(serialRequired({ category: "PERIPHERAL", stock_type: "BULK_QTY" }), false);
  assert.equal(serialRequired({ category: "LAPTOP", stock_type: "BULK_QTY" }), false);
});

test("the copy kept on a bill holds the unit's description and nothing else", () => {
  const copy = itemDetails({
    id: "x1", sku: "ITEM-0001", cost_price: 20000, selling_price: 26000, bulkPurchaseId: "p1",
    brand: "Dell", model_name: "Latitude 5490", specs_summary: "i5 8GB 256GB", processor: "i5-8350U",
    ram_size: "8GB", storage: "256GB SSD", display_size: "14 inch", grade: "A", condition_notes: "Small dent",
    serial_number: "ABC",
  });
  assert.deepEqual(copy, {
    brand: "Dell", model_name: "Latitude 5490", specs_summary: "i5 8GB 256GB", processor: "i5-8350U",
    ram_size: "8GB", storage: "256GB SSD", display_size: "14 inch", grade: "A", condition_notes: "Small dent",
  });
  const sparse = itemDetails({ brand: "HP", model_name: "EliteBook 840", processor: null });
  assert.deepEqual(sparse, {
    brand: "HP", model_name: "EliteBook 840", specs_summary: null, processor: null, ram_size: null,
    storage: null, display_size: null, grade: null, condition_notes: null,
  });
});

test("configuration text lists processor, RAM, storage and screen, else the summary", () => {
  assert.equal(configText({ processor: "i5-8350U", ram_size: "8GB", storage: "256GB SSD", display_size: "14 inch" }),
    "i5-8350U · 8GB · 256GB SSD · 14 inch");
  assert.equal(configText({ processor: "i7", ram_size: " ", storage: null, display_size: "15.6 inch", specs_summary: "ignored" }),
    "i7 · 15.6 inch");
  assert.equal(configText({ specs_summary: "i5 8GB 256GB" }), "i5 8GB 256GB");
  assert.equal(configText({}), "");
});

test("warranty choices are the eight agreed periods", () => {
  assert.deepEqual(WARRANTY_OPTIONS.map(o => [o.value, o.label]), [
    ["NONE", "No warranty"], ["7D", "7 days"], ["15D", "15 days"], ["1M", "1 month"],
    ["2M", "2 months"], ["3M", "3 months"], ["6M", "6 months"], ["12M", "1 year"],
  ]);
  assert.equal(isWarrantyCode("3M"), true);
  assert.equal(isWarrantyCode("5Y"), false);
  assert.equal(isWarrantyCode(undefined), false);
});

test("warranty end counts calendar months from the sale day, clamped to the month's end", () => {
  assert.equal(warrantyUntil("2026-12-13", "3M"), "2027-03-13");
  assert.equal(warrantyUntil("2027-01-31", "1M"), "2027-02-28");
  assert.equal(warrantyUntil("2028-01-31", "1M"), "2028-02-29");
  assert.equal(warrantyUntil("2026-08-31", "6M"), "2027-02-28");
  assert.equal(warrantyUntil("2026-10-31", "2M"), "2026-12-31");
  assert.equal(warrantyUntil("2026-12-14", "12M"), "2027-12-14");
  assert.equal(warrantyUntil("2026-12-14", "7D"), "2026-12-21");
  assert.equal(warrantyUntil("2026-12-30", "15D"), "2027-01-14");
  assert.equal(warrantyUntil("2026-12-14", "NONE"), null);
});

test("dates print as day, short month and year", () => {
  assert.equal(shortDate("2027-03-13"), "13 Mar 2027");
  assert.equal(shortDate("2026-01-05"), "5 Jan 2026");
});

test("warranty text for the bill", () => {
  assert.equal(warrantyText("3M", "2027-03-13"), "Warranty 3 months, until 13 Mar 2027");
  assert.equal(warrantyText("12M", "2027-12-14"), "Warranty 1 year, until 14 Dec 2027");
  assert.equal(warrantyText("7D", "2026-12-21"), "Warranty 7 days, until 21 Dec 2026");
  assert.equal(warrantyText("NONE", null), "No warranty");
  assert.equal(warrantyText(null, null), "");
  assert.equal(warrantyText(undefined, undefined), "");
});

test("warranty state on a given day", () => {
  assert.deepEqual(warrantyState("3M", "2027-03-13", "2026-12-14"), { kind: "active", until: "2027-03-13", daysLeft: 89 });
  assert.deepEqual(warrantyState("3M", "2027-03-13", "2027-03-13"), { kind: "active", until: "2027-03-13", daysLeft: 0 });
  assert.deepEqual(warrantyState("3M", "2027-03-13", "2027-03-14"), { kind: "ended", until: "2027-03-13", daysAgo: 1 });
  assert.deepEqual(warrantyState("NONE", null, "2026-12-14"), { kind: "none" });
  assert.deepEqual(warrantyState(null, null, "2026-12-14"), { kind: "unknown" });
});

test("a replacement can keep the rest of the original warranty", () => {
  assert.equal(REST_OF_ORIGINAL, "REST");
  assert.equal(isWarrantyCode("REST"), false); // never offered at a sale or in Settings
  assert.equal(warrantyText("REST", "2027-03-14"), "Warranty until 14 Mar 2027 (rest of the original warranty)");
  assert.deepEqual(warrantyState("REST", "2027-03-14", "2026-12-20"), { kind: "active", until: "2027-03-14", daysLeft: 84 });
});
