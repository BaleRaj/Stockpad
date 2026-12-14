import { test } from "node:test";
import assert from "node:assert/strict";
import { labelSheetHtml } from "../../lib/labels.ts";

const unit = {
  sku: "ITEM-0104", brand: "Dell", model_name: "Latitude 5490", grade: "A", serial_number: "5CD123",
  processor: "i5-8350U", ram_size: "8GB", storage: "256GB SSD", display_size: "14 inch", selling_price: "26000",
};

test("a label carries the shop, SKU, model, grade, configuration, serial and barcode", () => {
  const html = labelSheetHtml([unit], { showPrice: true, shopName: "Test Traders" });
  assert.match(html, /<div class="shop">Test Traders<\/div>/);
  assert.match(html, /<div class="sku">ITEM-0104<\/div>/);
  assert.match(html, /<div class="name">Dell Latitude 5490<\/div>/);
  assert.match(html, /<div class="grade">Grade A<\/div>/);
  assert.ok(html.includes("i5-8350U · 8GB · 256GB SSD · 14 inch"));
  assert.match(html, /S\/N 5CD123/);
  assert.match(html, /<img src="\/api\/barcode\/ITEM-0104"/);
  assert.match(html, /₹26,000/);
});

test("price left off when asked; units without serial or grade skip those lines", () => {
  const html = labelSheetHtml([{ sku: "ITEM-0007", brand: "Kingston", model_name: "8GB DDR4", selling_price: 2000 }], { showPrice: false, shopName: "Test Traders" });
  assert.doesNotMatch(html, /₹/);
  assert.doesNotMatch(html, /S\/N/);
  assert.doesNotMatch(html, /class="grade"/);
});

test("text from the stock list is escaped", () => {
  const html = labelSheetHtml([{ ...unit, model_name: "<script>alert(1)</script>" }], { showPrice: true, shopName: "A & B <Traders>" });
  assert.doesNotMatch(html, /<script>/);
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("A &amp; B &lt;Traders&gt;"));
});

test("one label per unit, in order", () => {
  const html = labelSheetHtml([unit, { ...unit, sku: "ITEM-0105", serial_number: "5CD124" }], { showPrice: true, shopName: "S" });
  assert.equal(html.match(/class="label"/g).length, 2);
  assert.ok(html.indexOf("5CD123") < html.indexOf("5CD124"));
});
