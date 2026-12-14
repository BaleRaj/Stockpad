// tests/e2e.mjs — end-to-end test of every money and stock flow, through the API.
// ONLY for an empty throwaway database: it creates sales, purchases, expenses and staff.
// See README, Testing.  Usage: npm run test:e2e   (or node tests/e2e.mjs http://localhost:3100)
import { execFileSync } from "node:child_process";
import { shortDate, warrantyUntil } from "../lib/item-text.ts";

const BASE = process.argv[2] ?? process.env.TEST_BASE_URL ?? "http://localhost:3100";
const EMAIL = process.env.TEST_EMAIL ?? "tester@example.com";
const PASSWORD = process.env.TEST_PASSWORD ?? "test-pass-123";
const TEST_DB = process.env.TEST_DATABASE_URL ?? "";
const PSQL = process.env.PSQL ?? "psql";
if (!/test/i.test(new URL(TEST_DB || "postgresql://x/none").pathname)) {
  console.error("Set TEST_DATABASE_URL to the throwaway test database (its name must contain \"test\"). See README, Testing.");
  process.exit(2);
}
let cookie = "";
let pass = 0, fail = 0;
const failures = [];

function check(name, cond, extra) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; failures.push(name); console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ""); }
}

async function req(path, { method, body, raw, noAuth } = {}) {
  const res = await fetch(BASE + path, {
    method: method ?? (body !== undefined ? "POST" : "GET"),
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(noAuth ? {} : { Cookie: cookie }) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return raw ? { res, text } : { status: res.status, data, headers: res.headers };
}

async function login() {
  const r1 = await fetch(BASE + "/api/auth/csrf");
  const set1 = r1.headers.getSetCookie().map(c => c.split(";")[0]);
  const { csrfToken } = await r1.json();
  const r2 = await fetch(BASE + "/api/auth/callback/credentials", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: set1.join("; ") },
    body: new URLSearchParams({ csrfToken, email: EMAIL, password: PASSWORD, json: "true" }),
    redirect: "manual",
  });
  const set2 = r2.headers.getSetCookie().map(c => c.split(";")[0]);
  cookie = [...set1, ...set2].join("; ");
  return cookie.includes("session-token");
}

const n = v => Number(v);
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();

// ── Auth (bug 8) ──
{
  const a = await req("/api/attendance", { noAuth: true });
  check("unauthenticated /api/attendance is 401", a.status === 401, a.status);
  const p = await req("/dashboard", { noAuth: true });
  check("unauthenticated page redirects to /login", p.status === 307 && (p.headers.get("location") ?? "").includes("/login"), p.status);
  const b = await req("/api/barcode/ITEM-001", { noAuth: true });
  check("unauthenticated barcode is 401", b.status === 401, b.status);
  // Paths ending in .png skip the proxy (its matcher excludes images), so these reach the handlers directly
  const i = await req("/api/items/x.png", { noAuth: true });
  check("API handler itself refuses requests without login", i.status === 401, i.status);
  const bc = await req("/api/barcode/ITEM-001.png", { noAuth: true });
  check("barcode handler itself refuses requests without login", bc.status === 401, bc.status);
}
check("login works", await login());

// Refuse to run against a database with real records
{
  const orders = await req("/api/orders");
  const items = await req("/api/items");
  const count = v => (Array.isArray(v) ? v.length : Array.isArray(v?.orders) ? v.orders.length : 0);
  if (count(orders.data) > 0 || count(items.data) > 0) {
    console.error("\nThis server's database already has bills or stock. The tests only run on an empty test database. Nothing was changed.");
    process.exit(2);
  }
}

// ── Settings ──
// Business details reused whenever a check saves Settings again.
const settingsBody = { business_name: "Test Traders", gst_number: "27aaapl1234c1z5", address: "Shop 4, Lamington Road", city: "Mumbai", state: "Maharashtra", phone: "9800000000", upi_id: "test@upi" };
const allWarranties = { LAPTOP: "3M", DESKTOP: "3M", MONITOR: "3M", SERVER: "3M", COMPONENT: "7D", PERIPHERAL: "7D" };
{
  const bad = await req("/api/settings", { method: "PUT", body: { business_name: "Test Traders", gst_number: "12345" } });
  check("settings rejects bad GSTIN", bad.status === 400, bad.data);
  const ok = await req("/api/settings", { method: "PUT", body: settingsBody });
  check("settings saved, GSTIN uppercased, state code derived", ok.status === 200 && ok.data.gst_number === "27AAAPL1234C1Z5" && ok.data.state_code === "27", ok.data);
  const w = await req("/api/settings", { method: "PUT", body: { ...settingsBody, warranty_defaults: allWarranties } });
  const got = (await req("/api/settings")).data;
  check("warranty defaults saved", w.status === 200 && Object.entries(allWarranties).every(([k, v]) => got.warranty_defaults?.[k] === v), [w.status, got.warranty_defaults]);
  const badCode = await req("/api/settings", { method: "PUT", body: { ...settingsBody, warranty_defaults: { LAPTOP: "5Y" } } });
  check("unknown warranty code refused", badCode.status === 400, badCode.data);
  await req("/api/settings", { method: "PUT", body: settingsBody });
  check("saving settings without warranty keeps the defaults", (await req("/api/settings")).data.warranty_defaults?.LAPTOP === "3M");
}

// ── Companies ──
const seller = (await req("/api/companies", { body: { name: "Raju Electronics", short_name: "RJE", type: "SELLER", location: "Delhi" } })).data;
const buyer = (await req("/api/companies", { body: { name: "Bangalore Systems", short_name: "BLR", type: "BUYER", gst_number: "29ABCDE1234F1Z5", location: "Bengaluru" } })).data;
check("companies created", seller?.id && buyer?.id, { seller, buyer });
{
  const bad = await req("/api/companies", { body: { name: "Bad GST Co", gst_number: "XYZ" } });
  check("company rejects bad GSTIN", bad.status === 400, bad.data);
}

// ── Bulk purchase (bug 1, 9) ──
let laptops = [], ram;
{
  const r = await req("/api/purchases", { body: {
    kind: "BULK", companyId: seller.id, location: "Delhi", date: today, payment_type: "CASH",
    lines: [
      { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "Dell", model_name: "Latitude 5490", specs_summary: "i5 8GB 256GB", grade: "A", quantity: 3, serial_numbers: ["dl 5490 a1", "DL5490A2", ""], cost_price: 20000, selling_price: 26000 },
      { category: "COMPONENT", stock_type: "BULK_QTY", brand: "Kingston", model_name: "8GB DDR4", quantity: 50, min_quantity: 5, cost_price: 1500, selling_price: 2000 },
    ],
  } });
  check("bulk purchase saved (201)", r.status === 201, r.data);
  check("purchase record has company, total and mode", r.data?.purchase?.companyId === seller.id && n(r.data.purchase.total_cost) === 135000 && r.data.purchase.payment_type === "CASH", r.data?.purchase);
  check("3 laptop units + 1 RAM lot created", r.data?.items?.length === 4, r.data?.items?.length);
  laptops = r.data.items.filter(i => i.category === "LAPTOP");
  ram = r.data.items.find(i => i.category === "COMPONENT");
  check("all items linked to the purchase", r.data.items.every(i => i.bulkPurchaseId === r.data.purchase.id));
  check("each laptop unit gets its own serial, normalised", JSON.stringify(laptops.map(l => l.serial_number)) === JSON.stringify(["DL5490A1", "DL5490A2", null]), laptops.map(l => l.serial_number));
  const laptopLine = (extra) => ({ kind: "BULK", supplier_name: "X", lines: [{ category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "HP", model_name: "ProBook", quantity: 1, cost_price: 1, selling_price: 2, ...extra }] });
  const twice = await req("/api/purchases", { body: laptopLine({ quantity: 2, serial_numbers: ["ab 12", "AB12"] }) });
  check("serial entered twice in one purchase is refused", twice.status === 400 && /AB12/.test(twice.data?.error), twice.data);
  const taken = await req("/api/purchases", { body: laptopLine({ serial_numbers: ["dl5490a1"] }) });
  check("serial already on a unit in stock is refused at purchase", taken.status === 409 && taken.data?.error?.includes(laptops[0].sku), taken.data);
  const tooMany = await req("/api/purchases", { body: laptopLine({ serial_numbers: ["Q1", "Q2"] }) });
  check("more serials than units is refused", tooMany.status === 400, tooMany.data);
  const bulkSerial = await req("/api/purchases", { body: { kind: "BULK", supplier_name: "X", lines: [{ category: "COMPONENT", stock_type: "BULK_QTY", brand: "Crucial", model_name: "SSD", quantity: 5, serial_numbers: ["S1"], cost_price: 1, selling_price: 2 }] } });
  check("quantity items take no serial numbers", bulkSerial.status === 400, bulkSerial.data);
  const bad = await req("/api/purchases", { body: { kind: "BULK", lines: [{ category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "HP", model_name: "x", cost_price: 1, selling_price: 2 }] } });
  check("purchase without supplier is rejected", bad.status === 400, bad.data);
  const badLine = await req("/api/purchases", { body: { kind: "BULK", supplier_name: "X", lines: [
    { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "HP", model_name: "ok", cost_price: 1, selling_price: 2 },
    { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "", model_name: "bad", cost_price: 1, selling_price: 2 },
  ] } });
  check("purchase with one bad line saves nothing", badLine.status === 400, badLine.data);
}
{
  const a = await req(`/api/analysis?from=${today}&to=${today}`);
  const row = a.data.find(x => x.company.id === seller.id);
  check("analysis shows purchase from supplier", row && row.purchases.total === 135000 && row.purchases.items === 53, row?.purchases);
}

// ── Buyback (bug 2) ──
let buybackItem;
{
  const r = await req("/api/purchases", { body: {
    kind: "BUYBACK", seller: { name: "Suresh Kumar", phone: "9811111111" }, payment_type: "GPAY",
    item: { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "HP", model_name: "EliteBook 840", grade: "C", cost_price: 9000, selling_price: 14000 },
  } });
  check("buyback saved", r.status === 201, r.data);
  buybackItem = r.data.items[0];
  check("buyback seller linked to item", !!buybackItem.boughtFromId);
  const items = (await req(`/api/items?sku=${buybackItem.sku}`)).data;
  check("buyback seller name/phone stored", items[0]?.bought_from?.name === "Suresh Kumar" && items[0]?.bought_from?.phone === "9811111111", items[0]?.bought_from);
}

// ── SKU after ITEM-999 (bug 3) ──
{
  const created = await req("/api/items", { body: { category: "PERIPHERAL", stock_type: "BULK_QTY", brand: "Logi", model_name: "Mouse", quantity: 10, cost_price: 100, selling_price: 200 } });
  check("inventory add (opening stock) works", created.status === 201, created.data);
  // Simulate a shop that already has 999 items: rename this item to ITEM-999
  execFileSync(PSQL, [TEST_DB, "-q", "-c", `UPDATE "Item" SET sku='ITEM-999' WHERE id='${created.data.id}'`]);
  const a = await req("/api/items", { body: { category: "PERIPHERAL", stock_type: "BULK_QTY", brand: "Logi", model_name: "Keyboard", quantity: 5, cost_price: 300, selling_price: 500 } });
  const b = await req("/api/items", { body: { category: "PERIPHERAL", stock_type: "BULK_QTY", brand: "Logi", model_name: "Webcam", quantity: 5, cost_price: 900, selling_price: 1500 } });
  check("SKU after ITEM-999 is ITEM-1000", a.status === 201 && a.data.sku === "ITEM-1000", a.data);
  check("next SKU is ITEM-1001 (no duplicate)", b.status === 201 && b.data.sku === "ITEM-1001", b.data);
}

// ── Inventory edit (bug 4) ──
{
  const it = (await req(`/api/items/${laptops[0].id}`)).data;
  const formLike = { ...it, srcName: "Raju", bulk_purchase: null, bought_from: null, cost_price: 20500, selling_price: 27000, serial_number: "SN-123" };
  const r = await req(`/api/items/${laptops[0].id}`, { method: "PATCH", body: formLike });
  check("inventory edit with full form payload succeeds", r.status === 200 && n(r.data.selling_price) === 27000 && r.data.serial_number === "SN-123", r.data);
  const sneaky = await req(`/api/items/${laptops[0].id}`, { method: "PATCH", body: { status: "SOLD" } });
  const after = (await req(`/api/items/${laptops[0].id}`)).data;
  check("PATCH cannot change status directly", sneaky.status === 200 && after.status === "IN_STOCK", after.status);
  const clash = await req(`/api/items/${laptops[2].id}`, { method: "PATCH", body: { serial_number: "dl5490a2" } });
  check("editing an item to another unit's serial is refused", clash.status === 409 && clash.data?.error?.includes(laptops[1].sku), clash.data);
  const own = await req(`/api/items/${laptops[1].id}`, { method: "PATCH", body: { serial_number: "dl 5490 a2" } });
  check("saving a unit with its own serial is fine", own.status === 200 && own.data.serial_number === "DL5490A2", own.data);
  const addClash = await req("/api/items", { body: { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "Dell", model_name: "Z", serial_number: "sn-123", cost_price: 1, selling_price: 2 } });
  check("adding an item with another unit's serial is refused", addClash.status === 409 && addClash.data?.error?.includes(laptops[0].sku), addClash.data);
}

// ── Sales ──
let gstOrder;
{
  const r = await req("/api/orders", { body: {
    customer: { name: "Bangalore Systems", phone: "9822222222" }, companyId: buyer.id, payment_type: "CASH",
    is_gst: true, buyer_gst: "29ABCDE1234F1Z5",
    lines: [{ itemId: laptops[0].id, quantity: 1, unit_price: 27000 }, { itemId: ram.id, quantity: 2, unit_price: 2000 }],
  } });
  check("GST cash sale created", r.status === 201, r.data);
  gstOrder = r.data;
  check("server computes GST 18%", n(gstOrder.gst_amount) === 5580 && n(gstOrder.total) === 36580, { gst: gstOrder.gst_amount, total: gstOrder.total });
  check("cash sale has a payment row for the full amount", gstOrder.payments.length === 1 && n(gstOrder.payments[0].amount) === 36580 && gstOrder.money.balance === 0, gstOrder.payments);
  const again = await req("/api/orders", { body: { customer: { name: "X" }, payment_type: "CASH", lines: [{ itemId: laptops[0].id, quantity: 1, unit_price: 1 }] } });
  check("same laptop cannot be sold twice", again.status === 409, again.data);
  const ramNow = (await req(`/api/items/${ram.id}`)).data;
  check("RAM stock decremented to 48", ramNow.quantity === 48, ramNow.quantity);
  const badGst = await req("/api/orders", { body: { customer: { name: "X" }, is_gst: true, buyer_gst: "bad", lines: [{ itemId: ram.id, quantity: 1, unit_price: 2000 }] } });
  check("bad buyer GSTIN rejected", badGst.status === 400, badGst.data);
}

let creditOrder;
{
  const r = await req("/api/orders", { body: {
    customer: { name: "Priya Sharma", phone: "9833333333" }, payment_type: "CREDIT", paid_now: 5000, paid_now_mode: "GPAY", due_date: today,
    lines: [{ itemId: laptops[1].id, quantity: 1, unit_price: 26000 }],
  } });
  creditOrder = r.data;
  check("credit sale with part payment", r.status === 201 && creditOrder.money.paid === 5000 && creditOrder.money.balance === 21000, r.data?.money ?? r.data);
  const p = await req(`/api/orders/${creditOrder.id}/payments`, { body: { amount: 3000, mode: "CASH" } });
  check("receive credit payment", p.status === 201 && p.data.money.balance === 18000, p.data?.money ?? p.data);
  const over = await req(`/api/orders/${creditOrder.id}/payments`, { body: { amount: 999999, mode: "CASH" } });
  check("overpayment rejected", over.status === 400, over.data);
  const due = (await req("/api/orders?status=due")).data;
  check("dues list contains the credit bill", due.some(o => o.id === creditOrder.id));
}

// ── Damage (bug 5, 9) ──
{
  const r = await req("/api/damage", { body: { itemId: ram.id, quantity: 2, reason: "Dead on test", disposition: "SCRAP" } });
  check("damage 2 RAM units logged", r.status === 201 && r.data.quantity === 2, r.data);
  const ramNow = (await req(`/api/items/${ram.id}`)).data;
  check("only 2 units leave stock (46 left, still IN_STOCK)", ramNow.quantity === 46 && ramNow.status === "IN_STOCK", { q: ramNow.quantity, s: ramNow.status });
  const list = (await req("/api/damage")).data;
  const log = list.find(x => x.kind === "log" && x.item.id === ram.id);
  check("damaged list shows the RAM entry", !!log && log.quantity === 2, list);
  const restore = await req("/api/damage", { method: "PATCH", body: { kind: "log", id: log.id } });
  const ramBack = (await req(`/api/items/${ram.id}`)).data;
  check("restore puts 2 units back", restore.status === 200 && ramBack.quantity === 48, ramBack.quantity);
  const lap = await req("/api/damage", { body: { itemId: laptops[2].id, reason: "Hinge broken", disposition: "REPAIR" } });
  const lapNow = (await req(`/api/items/${laptops[2].id}`)).data;
  check("laptop sent for repair", lap.status === 201 && lapNow.status === "UNDER_REPAIR", lapNow.status);
  await req("/api/damage", { method: "PATCH", body: { kind: "item", id: laptops[2].id } });
  check("laptop restored", (await req(`/api/items/${laptops[2].id}`)).data.status === "IN_STOCK");
  const tooMany = await req("/api/damage", { body: { itemId: ram.id, quantity: 999, reason: "x", disposition: "SCRAP" } });
  check("cannot damage more units than in stock", tooMany.status === 409, tooMany.data);
}

// ── Returns (bug 5, 7) ──
{
  const look = await req(`/api/returns?sku=${ram.sku}`);
  check("quantity item can be looked up for return", look.status === 200 && look.data.bills.length === 1 && look.data.bills[0].returnable === 2, look.data);
  const perUnit = look.data.bills[0].paidPerUnit;
  check("paid per unit includes GST share", perUnit === 2360, perUnit);
  const r = await req("/api/returns", { body: { orderId: gstOrder.id, reason: "Not compatible", resolution: "REFUNDED", items: [{ itemId: ram.id, quantity: 1 }], refund_amount: 2360, refund_mode: "CASH" } });
  check("refund 1 RAM", r.status === 201, r.data);
  check("refunded RAM back on shelf (49)", (await req(`/api/items/${ram.id}`)).data.quantity === 49);
  const tooMany = await req("/api/returns", { body: { orderId: gstOrder.id, reason: "x", resolution: "REFUNDED", items: [{ itemId: ram.id, quantity: 5 }], refund_amount: 1, refund_mode: "CASH" } });
  check("cannot return more than sold minus returned", tooMany.status === 400, tooMany.data);
  const repBody = { orderId: gstOrder.id, reason: "Screen flicker", resolution: "REPLACED", items: [{ itemId: laptops[0].id, quantity: 1, serial: "sn-123" }], replacementSku: laptops[2].sku };
  const repNoSerial = await req("/api/returns", { body: repBody });
  check("replacement without a serial needs one", repNoSerial.status === 400 && repNoSerial.data?.error?.includes(laptops[2].sku), repNoSerial.data);
  const rep = await req("/api/returns", { body: { ...repBody, replacementSerial: "dl5490a3" } });
  check("replacement return", rep.status === 201, rep.data);
  check("replacement's serial stored on the return and the unit", rep.data?.replacement_serial === "DL5490A3" && (await req(`/api/items/${laptops[2].id}`)).data.serial_number === "DL5490A3", rep.data?.replacement_serial);
  check("returned laptop back in stock", (await req(`/api/items/${laptops[0].id}`)).data.status === "IN_STOCK");
  check("replacement laptop taken out of stock", (await req(`/api/items/${laptops[2].id}`)).data.status === "SOLD");
  const cn = await req("/api/returns", { body: { orderId: creditOrder.id, reason: "Changed mind", resolution: "REFUNDED", items: [{ itemId: laptops[1].id, quantity: 1, serial: "DL5490A2" }], refund_amount: 18000, refund_mode: "CREDIT" } });
  check("credit note on unpaid bill", cn.status === 201, cn.data);
  const co = (await req(`/api/orders?q=${creditOrder.invoice_no}`)).data[0];
  check("credit note clears balance", co.money.balance === 0, co.money);
  check("refunded laptop marked RETURNED and listed for checking", (await req("/api/damage")).data.some(x => x.item.id === laptops[1].id && x.status === "RETURNED"));
}

// ── Expenses (new fields) ──
{
  const r = await req("/api/expenses", { body: { description: "Petrol", rate: 100, quantity: 5, amount: 1, payment_type: "CASH", category: "Transport / petrol", paid_by: "Ramesh", remark: "Delivery to Andheri", date: today } });
  check("expense with rate x qty: amount = 500", r.status === 201 && n(r.data.amount) === 500 && n(r.data.rate) === 100 && n(r.data.quantity) === 5, r.data);
  check("paid through and remark saved", r.data.paid_by === "Ramesh" && r.data.remark === "Delivery to Andheri" && r.data.category === "Transport / petrol");
  const r2 = await req("/api/expenses", { body: { description: "Tea", amount: 120, payment_type: "GPAY", date: today } });
  check("expense with amount only", r2.status === 201 && n(r2.data.amount) === 120 && r2.data.rate === null);
  const bad = await req("/api/expenses", { body: { description: "Nothing" } });
  check("expense without amount rejected", bad.status === 400, bad.data);
  const list = (await req(`/api/expenses?date=${today}`)).data;
  check("expenses listed for today", list.length === 2, list.length);
}

// ── Worker advance ──
{
  const w = (await req("/api/workers", { body: { name: "Ramesh", daily_wage: 600 } })).data;
  await req("/api/attendance", { body: { workerId: w.id, date: today, present: true } });
  const a = await req(`/api/workers/${w.id}`, { method: "PATCH", body: { advance_amount: 1000, payment_type: "CASH", date: today } });
  check("advance recorded with mode", a.status === 201 && a.data.payment_type === "CASH", a.data);
}

// ── Bookings ──
let booking;
{
  const r = await req("/api/bookings", { body: { customer_name: "Amit", phone: "9844444444", description: "HP EliteBook i5", itemSku: buybackItem.sku, total_price: 14000, advance_amount: 4000, advance_mode: "CASH" } });
  booking = r.data;
  check("booking created with advance", r.status === 201 && booking.advance === 4000 && booking.balance === 10000, r.data);
  check("reserved item status RESERVED", (await req(`/api/items/${buybackItem.id}`)).data.status === "RESERVED");
  const sneak = await req("/api/orders", { body: { customer: { name: "Other" }, payment_type: "CASH", lines: [{ itemId: buybackItem.id, quantity: 1, unit_price: 14000, serial_number: "hp 840 x9" }] } });
  check("reserved item cannot be sold to someone else", sneak.status === 409, sneak.data);
  const sale = await req("/api/orders", { body: { customer: { name: "Amit", phone: "9844444444" }, payment_type: "GPAY", payment_ref: "UPI123", bookingId: booking.id, lines: [{ serial_number: "hp 840 x9", itemId: buybackItem.id, quantity: 1, unit_price: 14000 }] } });
  check("booking converted to sale", sale.status === 201 && sale.data.money.paid === 14000 && sale.data.payments.length === 2, sale.data?.payments ?? sale.data);
  const b2 = (await req(`/api/bookings/${booking.id}`)).data;
  check("booking marked delivered", b2.status === "DELIVERED" && b2.order?.id === sale.data.id, b2.status);
  const c = (await req("/api/bookings", { body: { customer_name: "Neha", description: "Any i7 laptop", total_price: 30000, advance_amount: 3000, advance_mode: "GPAY" } })).data;
  const cancel = await req(`/api/bookings/${c.id}`, { method: "PATCH", body: { action: "cancel", refund_amount: 3000, refund_mode: "GPAY" } });
  check("booking cancelled with advance refund", cancel.status === 200 && cancel.data.status === "CANCELLED" && cancel.data.advance === 0, cancel.data);
}

// ── Day summary (bug 6) ──
{
  const s = (await req(`/api/summary?date=${today}`)).data;
  // Cash in: GST sale 36580 + credit payment 3000 + booking advance 4000 = 43580
  // Cash out: purchase 135000 + expense 500 + advance 1000 + refund 2360 = 138860
  check("cash received today", s.received.byMode.CASH === 43580, s.received.byMode);
  check("cash out includes purchases, expenses, advances, refunds",
    s.out.purchases.CASH === 135000 && s.out.expenses.CASH === 500 && s.out.advances.CASH === 1000 && s.out.refunds.CASH === 2360, s.out);
  check("cash closing = in - out", s.closing.CASH === 43580 - 138860, s.closing);
  // UPI in: part payment 5000 + booking sale 10000 + cancelled booking advance 3000 - refund 3000 = 15000; out: buyback 9000 + tea 120
  check("UPI closing", s.received.byMode.GPAY === 15000 && s.closing.GPAY === 15000 - 9000 - 120, { in: s.received.byMode.GPAY, closing: s.closing.GPAY });
  check("outstanding is real dues (0 after credit note)", s.outstanding === 0, s.outstanding);
  check("expenses grouped by nature", s.expenses.byNature["Transport / petrol"] === 500, s.expenses.byNature);
}

// ── Dashboard ──
{
  const d = (await req("/api/dashboard")).data;
  const lap = d.stock.byCategory.find(c => c.category === "LAPTOP");
  check("dashboard laptop count by category (1 left after sales/returns)", lap && lap.units === 1 && d.stock.byCategory.find(c => c.category === "COMPONENT").units === 49, d.stock.byCategory);
  check("dashboard today's sales are net of refunds", d.today.sales === 36580 + 26000 + 14000 - 2360 - 18000, d.today);
}

// ── Invoice ──
{
  const inv = await req(`/api/orders/${gstOrder.id}/invoice`, { raw: true });
  check("GST invoice renders", inv.res.status === 200 && inv.text.includes("TAX INVOICE"));
  check("inter-state sale uses IGST", inv.text.includes("IGST @ 18%") && !inv.text.includes("CGST @ 9%"));
  check("invoice shows HSN and amount in words", inv.text.includes(">8471<") && inv.text.includes("Rupees Only"));
  const x = await req("/api/orders", { body: { customer: { name: "<script>alert(1)</script>" }, payment_type: "CASH", lines: [{ itemId: ram.id, quantity: 1, unit_price: 2000 }] } });
  const inv2 = await req(`/api/orders/${x.data.id}/invoice`, { raw: true });
  check("invoice escapes HTML in names", !inv2.text.includes("<script>alert(1)</script>") && inv2.text.includes("&lt;script&gt;"));
}

// ── Exports ──
{
  const c = await req(`/api/export/expenses?from=${today}&to=${today}`, { raw: true });
  check("expenses CSV export", c.res.status === 200 && c.text.startsWith("Date,Expense name,Nature of expense,Rate,Quantity,Amount") && c.text.includes("Ramesh"), c.text.slice(0, 200));
  for (const k of ["sales", "gst", "purchases", "payments", "stock"]) {
    const r = await req(`/api/export/${k}`, { raw: true });
    check(`${k} CSV export`, r.res.status === 200 && r.text.length > 10);
  }
}

{
  const r = await fetch(BASE + "/api/export/stock", { headers: { Cookie: cookie } });
  const bytes = new Uint8Array(await r.arrayBuffer());
  check("CSV starts with UTF-8 BOM for Excel", bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF);
}

// ── Company delete protection ──
{
  const del = await req(`/api/companies/${seller.id}`, { method: "DELETE" });
  check("company with history cannot be deleted", del.status === 409, del.data);
}

// ── B2C GST invoice (no buyer GSTIN) ──
{
  const r = await req("/api/orders", { body: { customer: { name: "Walk-in Customer" }, payment_type: "CASH", is_gst: true, lines: [{ itemId: ram.id, quantity: 1, unit_price: 1000 }] } });
  check("GST sale to walk-in customer without GSTIN allowed", r.status === 201 && n(r.data.gst_amount) === 180 && n(r.data.total) === 1180, r.data);
  const inv = await req(`/api/orders/${r.data.id}/invoice`, { raw: true });
  check("B2C GST invoice uses CGST + SGST", inv.text.includes("CGST @ 9%") && inv.text.includes("SGST @ 9%") && !inv.text.includes("IGST @ 18%"));
}

// ── Monthly salary ──
{
  const w = await req("/api/workers", { body: { name: "Suresh Test", daily_wage: 500 } });
  check("worker created", w.status === 201, w.data);
  await req("/api/attendance", { body: { workerId: w.data.id, date: today, present: true } });
  await req(`/api/workers/${w.data.id}`, { method: "PATCH", body: { advance_amount: 300, payment_type: "CASH" } });
  const month = today.slice(0, 7);
  const s1 = await req(`/api/workers/salary?month=${month}`);
  const row = s1.data.rows?.find(x => x.id === w.data.id);
  check("salary: 1 day x 500 - 300 advance = 200 payable", row && row.present === 1 && row.earned === 500 && row.advances === 300 && row.payable === 200 && row.paid === 0, row);
  const e = await req("/api/expenses", { body: { description: row.label, category: "Salary / wages", amount: 200, payment_type: "CASH", paid_by: "Owner" } });
  check("salary payment saved as expense", e.status === 201, e.data);
  const s2 = await req(`/api/workers/salary?month=${month}`);
  check("salary statement shows it as paid", s2.data.rows.find(x => x.id === w.data.id)?.paid === 200);
  const bad = await req("/api/workers/salary?month=garbage");
  check("salary with bad month falls back to current month", bad.status === 200 && bad.data.month === month, bad.data.month);
}

// ── Supplier dues (purchase on credit, paid later) ──
{
  const before = (await req(`/api/summary?date=${today}`)).data;
  const p = await req("/api/purchases", { body: { kind: "BULK", companyId: seller.id, payment_type: "CREDIT", date: today,
    lines: [{ category: "MONITOR", stock_type: "INDIVIDUAL", brand: "Dell", model_name: "P2219H", quantity: 2, cost_price: 4000, selling_price: 6000 }] } });
  check("credit purchase of 2 monitors creates 2 SKUs", p.status === 201 && p.data.items.length === 2, p.data);
  const mid = (await req(`/api/summary?date=${today}`)).data;
  check("credit purchase does not reduce today's cash", mid.out.purchases.CASH === before.out.purchases.CASH, [before.out.purchases, mid.out.purchases]);
  const dues = (await req("/api/purchases?due=1")).data;
  const row = dues.find(x => x.id === p.data.purchase.id);
  check("purchase listed in supplier dues with 8000 owed", row && row.due === 8000 && row.paid === 0, row);
  const dash1 = (await req("/api/dashboard")).data;
  check("dashboard shows what you owe suppliers", dash1.payables.total >= 8000, dash1.payables);
  const tooMuch = await req(`/api/purchases/${row.id}/payments`, { body: { amount: 9000, mode: "CASH" } });
  check("cannot pay supplier more than owed", tooMuch.status === 400, tooMuch.data);
  const part = await req(`/api/purchases/${row.id}/payments`, { body: { amount: 3000, mode: "CASH" } });
  check("part payment to supplier saved", part.status === 201, part.data);
  const after = (await req(`/api/summary?date=${today}`)).data;
  check("supplier payment reduces today's cash in day closing", after.out.purchases.CASH === mid.out.purchases.CASH + 3000 && after.purchases.supplierPayments.length >= 1, after.out.purchases);
  const dues2 = (await req("/api/purchases?due=1")).data.find(x => x.id === row.id);
  check("5000 still owed after part payment", dues2 && dues2.due === 5000 && dues2.paid === 3000, dues2);
  const an = (await req(`/api/analysis?companyId=${seller.id}`)).data;
  check("analysis shows 5000 still owed to supplier", an[0]?.purchases.credit === 5000, an[0]?.purchases);
  await req(`/api/purchases/${row.id}/payments`, { body: { amount: 5000, mode: "BANK", reference: "NEFT123" } });
  const dues3 = (await req("/api/purchases?due=1")).data.find(x => x.id === row.id);
  check("fully paid purchase leaves supplier dues", !dues3);
  const cashBuy = (await req("/api/purchases")).data.find(x => x.payment_type === "CASH");
  const payCash = await req(`/api/purchases/${cashBuy.id}/payments`, { body: { amount: 1, mode: "CASH" } });
  check("cannot pay against a purchase already paid in cash", payCash.status === 400, payCash.data);
  const csv = await req(`/api/export/purchases`, { raw: true });
  check("purchases CSV has paid and owed columns", csv.text.includes("Paid,Still owed"));
}

// ── Stock counts for inventory chips ──
{
  const c = await req("/api/items/counts");
  check("stock counts by category", c.status === 200 && typeof c.data.COMPONENT === "number" && c.data.COMPONENT > 0, c.data);
}

// ── Serial numbers and warranty ──
{
  const inStock = await req("/api/purchases", { body: { kind: "BUYBACK", seller: { name: "Imran", phone: "9877777777" }, payment_type: "CASH",
    item: { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "Dell", model_name: "Latitude 5490", serial_number: "sn-123", cost_price: 5000, selling_price: 9000 } } });
  check("buyback with the serial of a unit in stock is refused", inStock.status === 409 && inStock.data?.error?.includes(laptops[0].sku), inStock.data);
  const soldBefore = await req("/api/purchases", { body: { kind: "BUYBACK", seller: { name: "Amit", phone: "9844444444" }, payment_type: "CASH",
    item: { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "HP", model_name: "EliteBook 840", serial_number: "hp 840 x9", cost_price: 8000, selling_price: 13000 } } });
  check("buyback with the serial of a sold unit is allowed", soldBefore.status === 201 && soldBefore.data.items[0].serial_number === "HP840X9", soldBefore.data);
}

// A fresh batch of laptops for the serial and warranty checks
let swA, swB, swC, swD, warrantyOrder, noneOrder, oldOrder;
{
  const p = await req("/api/purchases", { body: { kind: "BULK", supplier_name: "Warranty Test", payment_type: "CASH", lines: [
    { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "Lenovo", model_name: "ThinkPad T480", processor: "i5-8350U", ram_size: "8GB", storage: "256GB SSD", display_size: "14 inch",
      grade: "A", condition_notes: "Small dent on lid", quantity: 4, serial_numbers: ["SW-A001", "", "", "SW-D004"], cost_price: 15000, selling_price: 22000 },
  ] } });
  [swA, swB, swC, swD] = p.data?.items ?? [];
  check("warranty test laptops bought", p.status === 201 && swA?.serial_number === "SW-A001" && swB?.serial_number === null, p.data);
  const sale = (lines) => req("/api/orders", { body: { customer: { name: "Kiran", phone: "9866666666" }, payment_type: "CASH", lines } });

  const noSerial = await sale([{ itemId: swB.id, quantity: 1, unit_price: 22000 }]);
  check("laptop without a serial can't be sold", noSerial.status === 400 && noSerial.data?.error?.includes(swB.sku) && /serial/i.test(noSerial.data.error), noSerial.data);
  const taken = await sale([{ itemId: swB.id, quantity: 1, unit_price: 22000, serial_number: "sw-a 001" }]);
  check("serial already on another unit in stock is refused at sale", taken.status === 409 && taken.data?.error?.includes(swA.sku), taken.data);
  const badCode = await sale([{ itemId: swB.id, quantity: 1, unit_price: 22000, serial_number: "SW-B002", warranty: "5Y" }]);
  check("unknown warranty code at sale is refused", badCode.status === 400, badCode.data);

  const ok = await sale([{ itemId: swA.id, quantity: 1, unit_price: 22000, warranty: "6M" }, { itemId: swB.id, quantity: 1, unit_price: 22000, serial_number: "sw-b 002" }]);
  warrantyOrder = ok.data;
  const lineA = ok.data?.order_items?.find(li => li.itemId === swA.id);
  const lineB = ok.data?.order_items?.find(li => li.itemId === swB.id);
  check("sale with serial and warranty saved", ok.status === 201, ok.data);
  check("serial typed at the sale is saved on the unit and the bill line",
    (await req(`/api/items/${swB.id}`)).data.serial_number === "SW-B002" && lineB?.serial_number === "SW-B002" && lineA?.serial_number === "SW-A001", [lineA?.serial_number, lineB?.serial_number]);
  check("default warranty applied", lineB?.warranty_period === "3M" && lineB?.warranty_until?.slice(0, 10) === warrantyUntil(today, "3M"), [lineB?.warranty_period, lineB?.warranty_until]);
  check("chosen warranty wins", lineA?.warranty_period === "6M" && lineA?.warranty_until?.slice(0, 10) === warrantyUntil(today, "6M"), [lineA?.warranty_period, lineA?.warranty_until]);
  check("sale line keeps a copy of the unit's description",
    lineA?.item_details?.processor === "i5-8350U" && lineA.item_details.condition_notes === "Small dent on lid" && lineA.item_details.display_size === "14 inch" && !("cost_price" in lineA.item_details), lineA?.item_details);

  const none = await sale([{ itemId: swC.id, quantity: 1, unit_price: 20000, serial_number: "SW-C003", warranty: "NONE" }]);
  noneOrder = none.data;
  const lineC = none.data?.order_items?.[0];
  check("No warranty can be chosen", none.status === 201 && lineC?.warranty_period === "NONE" && lineC?.warranty_until === null, [none.status, lineC]);

  await req("/api/settings", { method: "PUT", body: { ...settingsBody, warranty_defaults: { LAPTOP: "3M" } } });
  const noDefault = await sale([{ itemId: ram.id, quantity: 1, unit_price: 2000 }]);
  check("no default and no choice is refused", noDefault.status === 400 && /Choose the warranty/.test(noDefault.data?.error ?? "") && noDefault.data.error.includes(ram.sku), noDefault.data);
  await req("/api/settings", { method: "PUT", body: { ...settingsBody, warranty_defaults: allWarranties } });
}

// The bill
{
  const bill = (await req(`/api/orders/${warrantyOrder.id}/invoice`, { raw: true })).text;
  check("bill shows serial, configuration, grade and condition",
    bill.includes("S/N SW-B002") && bill.includes("i5-8350U · 8GB · 256GB SSD · 14 inch") && bill.includes("Grade A") && bill.includes("Condition: Small dent on lid"), bill.slice(0, 200));
  check("bill shows the warranty and its end date",
    bill.includes(`Warranty 6 months, until ${shortDate(warrantyUntil(today, "6M"))}`) && bill.includes(`Warranty 3 months, until ${shortDate(warrantyUntil(today, "3M"))}`));
  check("bill says No warranty", (await req(`/api/orders/${noneOrder.id}/invoice`, { raw: true })).text.includes("No warranty"));

  // The unit comes back, is restocked and edited: the old bill must not change.
  const ret = await req("/api/returns", { body: { orderId: warrantyOrder.id, reason: "Customer changed mind", resolution: "REFUNDED", items: [{ itemId: swA.id, quantity: 1, serial: "SW-A001" }], refund_amount: 1000, refund_mode: "CASH" } });
  const row = (await req("/api/damage")).data.find(x => x.item.id === swA.id);
  const restored = row && await req("/api/damage", { method: "PATCH", body: { kind: row.kind, id: row.id } });
  const edited = await req(`/api/items/${swA.id}`, { method: "PATCH", body: { processor: "i7-8650U", serial_number: "SW-A001-NEW" } });
  const after = (await req(`/api/orders/${warrantyOrder.id}/invoice`, { raw: true })).text;
  check("bill keeps the unit as sold after a return, restock and edit",
    ret.status === 201 && restored?.status === 200 && edited.status === 200 && after.includes("i5-8350U") && after.includes("S/N SW-A001 ·") && !after.includes("i7-8650U") && !after.includes("SW-A001-NEW"),
    [ret.status, restored?.status, edited.status]);

  // A bill made before serials and warranties were recorded on bill lines
  const o = await req("/api/orders", { body: { customer: { name: "Old Customer" }, payment_type: "CASH", lines: [{ itemId: swD.id, quantity: 1, unit_price: 21000 }] } });
  oldOrder = o.data;
  execFileSync(PSQL, [TEST_DB, "-q", "-c", `UPDATE "OrderItem" SET serial_number=NULL, warranty_period=NULL, warranty_until=NULL, item_details=NULL WHERE "orderId"='${oldOrder?.id}'`]);
  const old = await req(`/api/orders/${oldOrder?.id}/invoice`, { raw: true });
  check("bill made before this change still prints", o.status === 201 && old.res.status === 200 && old.text.includes("S/N SW-D004") && !/Warranty (\d|1 year)|No warranty/.test(old.text), [o.status, old.res.status]);
}

// Returns check the serial on the machine
{
  const lookup = async (sku) => (await req(`/api/returns?sku=${sku}`)).data?.bills?.[0];
  const ret = (orderId, item, extra) => req("/api/returns", { body: { orderId, reason: "Faulty keyboard", resolution: "REFUNDED", items: [{ itemId: item.id, quantity: 1, ...extra.item }], refund_amount: 500, refund_mode: "CASH", ...extra.body } });
  const logged = async (text) => ((await req("/api/activity?limit=50")).data?.entries ?? []).some(e => e.action === "return.create" && e.summary.includes(text));

  const b = await lookup(swB.sku);
  check("return lookup shows the bill's serial and warranty",
    b?.serial === "SW-B002" && b.needsSerial === true && b.warranty?.state?.kind === "active" && b.warranty.text === `Warranty 3 months, until ${shortDate(warrantyUntil(today, "3M"))}`, b);
  const [y, m, d] = today.split("-").map(Number);
  const tenDaysAgo = new Date(Date.UTC(y, m - 1, d - 10)).toISOString().slice(0, 10);
  execFileSync(PSQL, [TEST_DB, "-q", "-c", `UPDATE "OrderItem" SET warranty_until='${tenDaysAgo}' WHERE "orderId"='${warrantyOrder.id}' AND "itemId"='${swB.id}'`]);
  const ended = await lookup(swB.sku);
  check("an ended warranty shows as ended", ended?.warranty?.state?.kind === "ended" && ended.warranty.state.daysAgo === 10, ended?.warranty);
  const noSerial = await ret(warrantyOrder.id, swB, {});
  check("return without the machine's serial is refused", noSerial.status === 400 && /serial/i.test(noSerial.data?.error ?? ""), noSerial.data);
  const ok = await ret(warrantyOrder.id, swB, { item: { serial: "sw-b 002" } });
  check("matching serial accepted, typed in lower case with spaces", ok.status === 201 && ok.data.items?.[0]?.serial_matched === true && ok.data.items[0].serial_received === "SW-B002", ok.data);
  check("the activity log says the serial matched and the warranty had ended", await logged("serial matches the bill") && await logged(`warranty ended on ${shortDate(tenDaysAgo)}`));

  const c = await lookup(swC.sku);
  check("No warranty bill shows state none", c?.warranty?.state?.kind === "none" && c.warranty.text === "No warranty" && c.serial === "SW-C003", c);
  const wrong = await ret(noneOrder.id, swC, { item: { serial: "WRONG1" } });
  check("wrong serial without a reason is refused", wrong.status === 400 && wrong.data?.error?.includes("SW-C003"), wrong.data);
  const why = "Motherboard replaced by HP service";
  const accepted = await ret(noneOrder.id, swC, { item: { serial: "wrong1" }, body: { serial_note: why } });
  check("wrong serial with a reason is accepted and logged",
    accepted.status === 201 && accepted.data.serial_note === why && accepted.data.items?.[0]?.serial_matched === false && await logged(why), accepted.data);
  check("the unit now carries the serial received", (await req(`/api/items/${swC.id}`)).data.serial_number === "WRONG1");

  execFileSync(PSQL, [TEST_DB, "-q", "-c", `UPDATE "Item" SET serial_number=NULL WHERE id='${swD.id}'`]);
  const od = await lookup(swD.sku);
  check("bill made before this change: lookup works with no serial and warranty unknown", od?.serial === null && od.needsSerial === true && od.warranty?.state?.kind === "unknown", od);
  const odNoReason = await ret(oldOrder.id, swD, { item: { serial: "SW-D004" } });
  check("a sale with no serial on record needs a reason to return", odNoReason.status === 400 && /No serial number was recorded/.test(odNoReason.data?.error ?? ""), odNoReason.data);
  const odOk = await ret(oldOrder.id, swD, { item: { serial: "SW-D004" }, body: { serial_note: "Old bill, checked the label and condition" } });
  check("with a reason it is accepted and the serial recorded", odOk.status === 201 && (await req(`/api/items/${swD.id}`)).data.serial_number === "SW-D004", odOk.data);
}

// ── Replacements go on the bill ──
// A replacement unit is added to the original bill as a no-charge line with its own serial and warranty.
{
  const lookup = async (sku) => (await req(`/api/returns?sku=${sku}`)).data?.bills ?? [];
  const logged = async (...texts) => ((await req("/api/activity?limit=200")).data?.entries ?? [])
    .some(e => e.action === "return.create" && texts.every(t => e.summary.includes(t)));
  const unit = (serial, cost) => ({ category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "HP", model_name: "EliteBook 840 G5", processor: "i5-8350U",
    ram_size: "8GB", storage: "256GB SSD", grade: "A", quantity: 1, serial_numbers: [serial], cost_price: cost, selling_price: 20000 });
  const company = (await req("/api/companies", { body: { name: "Replacement Buyers", short_name: "RPB", type: "BUYER", location: "Mumbai" } })).data;
  const p = await req("/api/purchases", { body: { kind: "BULK", supplier_name: "Replacement Test", payment_type: "CASH", lines: [
    unit("REP-A1", 12000), unit("REP-B1", 15000), unit("REP-C1", 9000), unit("REP-D1", 9000), unit("REP-E1", 9500),
    { category: "COMPONENT", stock_type: "BULK_QTY", brand: "Kingston", model_name: "8GB DDR4", quantity: 10, cost_price: 1000, selling_price: 1500 },
    { category: "COMPONENT", stock_type: "BULK_QTY", brand: "Crucial", model_name: "8GB DDR4", quantity: 10, cost_price: 1100, selling_price: 1500 },
  ] } });
  const items = p.data?.items ?? [];
  const [A, B, C, D, E] = ["REP-A1", "REP-B1", "REP-C1", "REP-D1", "REP-E1"].map(s => items.find(i => i.serial_number === s));
  const kingston = items.find(i => i.brand === "Kingston"), crucial = items.find(i => i.brand === "Crucial");
  check("replacement test stock bought", p.status === 201 && company?.id && A && B && C && D && E && kingston && crucial, p.data);

  const ordersBefore = (await req("/api/dashboard")).data?.today?.orders;
  const profitToday = async () => (await req(`/api/summary?date=${today}`)).data?.profit?.sales;
  const profitBefore = await profitToday();
  const sale = await req("/api/orders", { body: {
    customer: { name: "Replacement Buyers", phone: "9812312312" }, companyId: company.id, payment_type: "CREDIT", is_gst: true,
    lines: [{ itemId: A.id, quantity: 1, unit_price: 20000, warranty: "3M" }, { itemId: kingston.id, quantity: 2, unit_price: 1500 }],
  } });
  const rOrder = sale.data;
  check("replacement test bill: a GST credit sale of 27140", sale.status === 201 && n(rOrder.total) === 27140 && rOrder.money?.balance === 27140, sale.data);
  const billOf = async (o) => (await req(`/api/orders?q=${o.invoice_no}`)).data?.find?.(x => x.id === o.id);
  const lineOf = (bill, item) => bill?.order_items?.find(li => li.itemId === item.id);

  // A is replaced with B. No warranty is chosen, so B keeps the rest of A's.
  const r1 = await req("/api/returns", { body: { orderId: rOrder.id, reason: "Battery not charging", resolution: "REPLACED",
    items: [{ itemId: A.id, quantity: 1, serial: "REP-A1" }], replacementSku: B.sku } });
  const b1 = await billOf(rOrder);
  const lineB = lineOf(b1, B);
  check("the replacement goes on the bill as a no-charge line",
    r1.status === 201 && lineB && n(lineB.unit_price) === 0 && n(lineB.discount) === 0 && n(lineB.line_total) === 0 && lineB.fromReturnId === r1.data.id
    && lineB.serial_number === "REP-B1" && lineB.item_details?.model_name === "EliteBook 840 G5", [r1.status, r1.data?.error, lineB]);
  check("by default the replacement keeps the rest of the original warranty",
    lineB?.warranty_period === "REST" && lineB.warranty_until?.slice(0, 10) === warrantyUntil(today, "3M"), [lineB?.warranty_period, lineB?.warranty_until]);
  check("the bill's total and balance don't change", n(b1?.total) === 27140 && b1?.money?.balance === 27140, b1?.money);
  const lb = (await lookup(B.sku))[0];
  check("the replacement can be found for a return on the same bill",
    lb?.orderId === rOrder.id && lb.returnable === 1 && lb.serial === "REP-B1" && lb.needsSerial === true && lb.paidPerUnit === 23600
    && lb.warranty?.text === `Warranty until ${shortDate(warrantyUntil(today, "3M"))} (rest of the original warranty)` && lb.warranty.state?.kind === "active", lb);
  check("the replaced unit can't be returned again on that bill", (await lookup(A.sku)).length === 0);
  check("a replacement is not a new bill", (await req("/api/dashboard")).data?.today?.orders === ordersBefore + 1);
  check("the bill's profit counts the replacement's cost once", b1?.profit === 6000, b1?.profit);
  const profitAfter = await profitToday();
  check("the day closing counts the replacement's cost once", Math.round((profitAfter - profitBefore) * 100) / 100 === 6000, [profitBefore, profitAfter]);

  // B is replaced with C, with a fresh 6-month warranty chosen.
  const r2 = await req("/api/returns", { body: { orderId: rOrder.id, reason: "Screen flicker", resolution: "REPLACED",
    items: [{ itemId: B.id, quantity: 1, serial: "REP-B1" }], replacementSku: C.sku, replacementWarranty: "6M" } });
  const lineC = lineOf(await billOf(rOrder), C);
  check("a replacement can itself be replaced, with a fresh warranty",
    r2.status === 201 && lineC?.fromReturnId === r2.data?.id && lineC.warranty_period === "6M" && lineC.warranty_until?.slice(0, 10) === warrantyUntil(today, "6M"),
    [r2.status, r2.data?.error, lineC]);
  const lc = (await lookup(C.sku))[0];
  check("the second replacement is valued at what was paid for the first unit", lc?.orderId === rOrder.id && lc.returnable === 1 && lc.paidPerUnit === 23600, lc);
  check("the first replacement can't be returned again", (await lookup(B.sku)).length === 0);

  // Quantity items: 2 Kingston are replaced with 2 Crucial.
  const r3 = await req("/api/returns", { body: { orderId: rOrder.id, reason: "Not detected", resolution: "REPLACED",
    items: [{ itemId: kingston.id, quantity: 2 }], replacementSku: crucial.sku } });
  const lineQ = lineOf(await billOf(rOrder), crucial);
  check("a quantity replacement takes the returned quantity and no serial",
    r3.status === 201 && lineQ?.quantity === 2 && lineQ.serial_number === null && lineQ.warranty_period === "REST"
    && lineQ.warranty_until?.slice(0, 10) === warrantyUntil(today, "7D"), [r3.status, r3.data?.error, lineQ]);
  const lq = (await lookup(crucial.sku))[0];
  check("the quantity replacement can be returned at the price paid", lq?.orderId === rOrder.id && lq.returnable === 2 && lq.paidPerUnit === 1770, lq);

  // Refunding a replacement on a credit bill takes it off what the customer owes.
  const r4 = await req("/api/returns", { body: { orderId: rOrder.id, reason: "Changed mind", resolution: "REFUNDED",
    items: [{ itemId: C.id, quantity: 1, serial: "REP-C1" }], refund_amount: 23600, refund_mode: "CREDIT" } });
  check("refunding a replacement as credit lowers the bill's balance", r4.status === 201 && (await billOf(rOrder))?.money?.balance === 3540, [r4.status, r4.data?.error]);

  // A bill line with no warranty recorded, like a bill made before warranties were kept.
  const dSale = await req("/api/orders", { body: { customer: { name: "Old Bill Customer" }, payment_type: "CASH", lines: [{ itemId: D.id, quantity: 1, unit_price: 11000, warranty: "3M" }] } });
  const dOrder = dSale.data;
  execFileSync(PSQL, [TEST_DB, "-q", "-c", `UPDATE "OrderItem" SET warranty_period=NULL, warranty_until=NULL WHERE "orderId"='${dOrder?.id}'`]);
  const replaceD = (extra) => req("/api/returns", { body: { orderId: dOrder.id, reason: "Hinge broken", resolution: "REPLACED",
    items: [{ itemId: D.id, quantity: 1, serial: "REP-D1" }], replacementSku: E.sku, ...extra } });
  const rest = await replaceD({ replacementWarranty: "REST" });
  check("the rest of the warranty can't be chosen when the bill has none", rest.status === 400 && /no warranty to carry over/.test(rest.data?.error ?? ""), rest.data);
  await req("/api/settings", { method: "PUT", body: { ...settingsBody, warranty_defaults: { COMPONENT: "7D" } } });
  const noDefault = await replaceD({});
  check("with no warranty on the bill and no default, the counter must choose", noDefault.status === 400 && noDefault.data?.error === "Choose the warranty for the replacement", noDefault.data);
  await req("/api/settings", { method: "PUT", body: { ...settingsBody, warranty_defaults: allWarranties } });
  const withDefault = await replaceD({});
  const lineE = lineOf(await billOf(dOrder), E);
  check("with no warranty on the bill, the replacement gets the default for its category",
    withDefault.status === 201 && lineE?.warranty_period === "3M" && lineE.warranty_until?.slice(0, 10) === warrantyUntil(today, "3M"), [withDefault.status, withDefault.data?.error, lineE]);

  check("the activity log says the replacement was added to the bill", await logged(`added to ${rOrder.invoice_no} at no charge`, "rest of the original warranty"));

  // The printed bill keeps its items and totals as issued and lists the replacements below them.
  const inv = (await req(`/api/orders/${rOrder.id}/invoice`, { raw: true })).text;
  const itemsTable = inv.match(/<table class="items">[\s\S]*?<\/table>/)?.[0] ?? "";
  check("the bill's item table shows only what was sold",
    itemsTable.includes(A.sku) && itemsTable.includes(kingston.sku) && ![B, C, crucial].some(i => itemsTable.includes(i.sku)), itemsTable.length);
  check("the bill lists each replacement with its serial and warranty",
    inv.includes("Replacements") && inv.includes("S/N REP-B1") && inv.includes(`replaces ${A.sku}`) && inv.includes("(rest of the original warranty)")
    && inv.includes("No charge") && inv.includes("Warranty 6 months, until"));
  check("the bill's total is unchanged", inv.includes("₹27,140.00"));

  // Reports: the replacements are not sales.
  const an = (await req(`/api/analysis?companyId=${company.id}`)).data?.find?.(x => x.company.id === company.id);
  check("units sold to a company don't count replacements", an?.sales?.items === 3, an?.sales);
  const salesRow = (await req("/api/export/sales", { raw: true })).text.split("\n").find(l => l.includes(rOrder.invoice_no));
  check("the sales export marks replacement items", salesRow?.includes(`(${B.sku}) x1 (replacement)`), salesRow);
  const gstRows = (await req("/api/export/gst", { raw: true })).text.split("\n").filter(l => l.includes(rOrder.invoice_no));
  check("the GST export leaves replacements out", gstRows.length === 2, gstRows);

  // The unit's history says when, and on which bill, it was given as a replacement.
  const hist = (await req(`/api/items/${B.id}`)).data;
  check("a unit's history shows it was given as a replacement",
    typeof hist?.order_items?.[0]?.fromReturn?.createdAt === "string" && hist.order_items[0].order?.invoice_no === rOrder.invoice_no, hist?.order_items);
}

// ── Refunds on GST bills, and the name on a bill ──
{
  const p = await req("/api/purchases", { body: { kind: "BULK", supplier_name: "Fix Test", payment_type: "CASH", lines: [
    { category: "COMPONENT", stock_type: "BULK_QTY", brand: "Samsung", model_name: "4GB DDR4", quantity: 10, cost_price: 500, selling_price: 1000 },
  ] } });
  const stick = p.data?.items?.[0];
  check("fix test stock bought", p.status === 201 && stick?.id, p.data);

  // The GST on a refunded bill was never the shop's money, so a bill refunded in full made no profit.
  const dayProfit = async () => (await req(`/api/summary?date=${today}`)).data?.profit?.sales;
  const before = await dayProfit();
  const sale = await req("/api/orders", { body: { customer: { name: "Refund Test" }, payment_type: "CASH", is_gst: true,
    lines: [{ itemId: stick.id, quantity: 2, unit_price: 1000 }] } });
  check("refund test: a GST cash sale of 2360", sale.status === 201 && n(sale.data?.total) === 2360, sale.data);
  const ref = await req("/api/returns", { body: { orderId: sale.data.id, reason: "Not compatible", resolution: "REFUNDED",
    items: [{ itemId: stick.id, quantity: 2 }], refund_amount: 2360, refund_mode: "CASH" } });
  check("refund test: the whole bill refunded", ref.status === 201, ref.data);
  const bill = (await req(`/api/orders?q=${sale.data.invoice_no}`)).data?.find?.(x => x.id === sale.data.id);
  check("a GST bill refunded in full shows no profit", bill?.profit === 0, bill?.profit);
  const after = await dayProfit();
  check("a GST sale refunded in full the same day leaves the day's profit unchanged", Math.round((after - before) * 100) / 100 === 0, [before, after]);
  const refunds = (await req(`/api/summary?date=${today}`)).data?.refunds;
  check("the refund still counts in full as money paid out", refunds?.some(r => r.invoice_no === sale.data.invoice_no && r.amount === 2360), refunds);

  // A bill carries the name typed at the sale, even when the phone number is already a customer's.
  const sell = name => req("/api/orders", { body: { customer: { name, phone: "9800000001" }, payment_type: "CASH",
    lines: [{ itemId: stick.id, quantity: 1, unit_price: 1000 }] } });
  const s1 = await sell("Mohan Lal");
  const s2 = await sell("Rahul Lal");
  check("a bill carries the name typed, even on a known phone number",
    s1.status === 201 && s2.status === 201 && s2.data?.customer?.name === "Rahul Lal" && s2.data.customerId !== s1.data.customerId,
    [s1.data?.customer, s2.data?.customer]);
  const inv = (await req(`/api/orders/${s2.data?.id}/invoice`, { raw: true })).text;
  check("the printed bill shows the name typed", inv.includes("Rahul Lal") && !inv.includes("Mohan Lal"));
  const s3 = await sell("  mohan   LAL ");
  check("the same name and phone, typed differently, stays one customer",
    s3.status === 201 && s3.data?.customerId === s1.data?.customerId, [s1.data?.customerId, s3.data?.customerId]);
  const bb = await req("/api/purchases", { body: { kind: "BUYBACK", seller: { name: "Ravi Lal", phone: "9800000001" }, payment_type: "CASH",
    item: { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "Lenovo", model_name: "ThinkPad T480", grade: "B", cost_price: 8000, selling_price: 12000 } } });
  const bbItem = (await req(`/api/items?sku=${bb.data?.items?.[0]?.sku}`)).data?.[0];
  check("a buyback records the seller's name as typed, even on a known phone number",
    bb.status === 201 && bbItem?.bought_from?.name === "Ravi Lal", bbItem?.bought_from);
}

// ── Labels ──
{
  const r = await req("/api/barcode/ITEM-0104", { raw: true });
  check("barcode is a sharp SVG with a quiet zone", r.res.status === 200 && /^image\/svg\+xml/.test(r.res.headers.get("content-type") ?? "")
    && r.text.startsWith("<svg") && /\swidth="\d+"/.test(r.text) && !/<script/i.test(r.text), [r.res.status, r.res.headers.get("content-type"), r.text.slice(0, 80)]);
}

// ── Every page renders for a signed-in user ──
for (const p of ["/purchase?tab=due", "/orders?view=due", "/dashboard", "/sale", "/bookings", "/orders", "/returns", "/inventory", "/purchase", "/summary", "/expenses", "/analysis", "/reports", "/masters", "/settings", "/login"]) {
  const r = await req(p, { raw: true });
  check(`page ${p} renders`, r.res.status === 200, r.res.status);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log("Failures:\n - " + failures.join("\n - ")); process.exit(1); }
