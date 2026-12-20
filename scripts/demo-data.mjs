// scripts/demo-data.mjs — fills an EMPTY demo copy of StockPad with realistic sample data, for showing
// the app to clients: stock with serial numbers, suppliers, a week of bills (cash, UPI, credit and GST),
// dues, a booking, a return, expenses, staff attendance, and two logins (a manager and a staff member).
//
// Everything goes in through StockPad itself, as the owner, the manager and the staff member would
// enter it, so stock, payments, invoices and the activity log are exactly what the app makes. Only the
// dates are then moved back over the last nine days, so the dashboard and day closing have history.
//
// Run it in a window where DATABASE_URL points at the demo database, while StockPad is running against
// that same database (README, section "Demo copy for showing clients"):
//   npm run demo-data
// It refuses to run unless the database name contains "demo", the database is empty, and the running
// StockPad is using that same database. Optional: STOCKPAD_URL (default http://localhost:3000),
// STOCKPAD_OWNER_EMAIL and STOCKPAD_OWNER_PASSWORD (otherwise it asks).

import { createInterface } from "node:readline";
import { existsSync, readFileSync } from "node:fs";

const BASE = (process.env.STOCKPAD_URL ?? "http://localhost:3000").replace(/\/$/, "");
const MANAGER = { name: "Priya Nair", username: "priya", password: "Manager#2026" };
const STAFF = { name: "Ravi Kumar", username: "ravi", password: "Counter#2026" };

let started = false; // true once anything has been written: a failure then leaves part of the data

function fail(message) {
  console.error(`\n${message}`);
  if (started) console.error("\nThe demo database now holds only part of the sample data. Recreate it (README, section 'Demo copy for showing clients') and run this again.");
  process.exit(1);
}

// ── Safety: only an empty database whose name contains "demo" ──
// Read before Prisma loads: Prisma fills in DATABASE_URL from .env, which is the shop's own database.
const DB_URL = process.env.DATABASE_URL;
if (!DB_URL) {
  fail('Set DATABASE_URL in this window to the demo database first, for example:\n  $env:DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/stockpad_demo"');
}
let dbName = "";
try { dbName = decodeURIComponent(new URL(DB_URL).pathname.slice(1)); } catch { /* reported below */ }
if (!/demo/i.test(dbName)) {
  fail(`DATABASE_URL points at the database "${dbName || "?"}". This script only fills a database whose name contains "demo", so real shop data can never be touched.`);
}
const { PrismaClient } = (await import("@prisma/client")).default;
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

// ── Dates: "n days ago at hh:mm", local time, never later than now ──
function at(daysAgo, hh = 12, mm = 0) {
  const now = new Date();
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hh, mm, 0, 0);
  return d > now ? now : d;
}
/** The date n days ago as YYYY-MM-DD; a negative n is in the future (due dates). */
function day(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const rupees = n => `₹${Number(n).toLocaleString("en-IN")}`;

// ── Talking to StockPad ──
async function ask(question, hidden = false) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = s => { if (s.includes(question)) process.stdout.write(question); };
  const answer = await new Promise(resolve => rl.question(question, resolve));
  rl.close();
  if (hidden) process.stdout.write("\n");
  return answer.trim();
}

function ownerEmailFromEnvFile() {
  if (!existsSync(".env")) return "";
  const line = readFileSync(".env", "utf8").split(/\r?\n/).find(l => /^\s*ADMIN_EMAIL\s*=/.test(l));
  return line ? line.replace(/^\s*ADMIN_EMAIL\s*=\s*/, "").replace(/^["']|["']$/g, "").trim() : "";
}

async function logIn(login, password) {
  let r1;
  try { r1 = await fetch(`${BASE}/api/auth/csrf`); } catch {
    fail(`Can't reach StockPad at ${BASE}. Start it first (npm run start) in a window where DATABASE_URL points at the demo database.`);
  }
  const first = r1.headers.getSetCookie().map(c => c.split(";")[0]);
  const { csrfToken } = await r1.json();
  const r2 = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: first.join("; ") },
    body: new URLSearchParams({ csrfToken, email: login, password, json: "true" }),
    redirect: "manual",
  });
  const cookie = [...first, ...r2.headers.getSetCookie().map(c => c.split(";")[0])].join("; ");
  return cookie.includes("session-token") ? cookie : null;
}

function as(cookie) {
  return async (path, { method, body } = {}) => {
    const verb = method ?? (body !== undefined ? "POST" : "GET");
    const res = await fetch(BASE + path, {
      method: verb,
      headers: { Cookie: cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    if (!res.ok) fail(`${verb} ${path} failed (${res.status}): ${data?.error ?? String(text).slice(0, 200)}`);
    return data;
  };
}

// ── Moving what a step made back to the day it "happened" ──
async function latestLog() {
  return (await prisma.activityLog.aggregate({ _max: { at: true } }))._max.at ?? new Date(0);
}
/** Runs one step, then dates the activity entries it wrote to `when`. */
async function on(when, step) {
  const since = await latestLog();
  const result = await step();
  await prisma.activityLog.updateMany({ where: { at: { gt: since } }, data: { at: when } });
  return result;
}
async function datePurchase(purchaseId, when) {
  await prisma.bulkPurchase.update({ where: { id: purchaseId }, data: { date: when, createdAt: when } });
  await prisma.item.updateMany({ where: { bulkPurchaseId: purchaseId }, data: { createdAt: when } });
}
async function dateOrder(order, when, daysAgo) {
  await prisma.order.update({ where: { id: order.id }, data: { createdAt: when } });
  await prisma.payment.updateMany({ where: { orderId: order.id }, data: { date: when, createdAt: when } });
  await prisma.invoice.updateMany({ where: { orderId: order.id }, data: { createdAt: when } });
  // Warranty end dates were worked out from today; the sale was daysAgo earlier.
  await prisma.$executeRaw`UPDATE "OrderItem" SET "warranty_until" = "warranty_until" - ${daysAgo}::int WHERE "orderId" = ${order.id} AND "warranty_until" IS NOT NULL`;
}

// ── The sample data ──
const settings = {
  business_name: "Laptop Hub (Demo)",
  tagline: "Refurbished laptops, desktops and parts",
  address: "Shop 12, Lamington Road",
  city: "Mumbai",
  state: "Maharashtra",
  pincode: "400007",
  phone: "9800000000",
  gst_number: "27AAAPL1234C1Z5",
  bank_name: "HDFC Bank",
  bank_account: "50100012345678",
  bank_ifsc: "HDFC0001234",
  upi_id: "laptophub@upi",
  invoice_terms: "Warranty as printed against each item. It does not cover physical or liquid damage, a broken seal, the battery or the charger.",
  warranty_defaults: { LAPTOP: "3M", DESKTOP: "3M", MONITOR: "3M", SERVER: "3M", COMPONENT: "7D", PERIPHERAL: "7D" },
};

const laptop = (brand, model_name, processor, ram_size, storage, grade, serial_numbers, cost_price, selling_price, condition_notes) => ({
  category: "LAPTOP", stock_type: "INDIVIDUAL", brand, model_name, processor, ram_size, storage, display_size: "14 inch",
  operating_system: "Windows 10 Pro", grade, quantity: serial_numbers.length, serial_numbers, cost_price, selling_price,
  ...(condition_notes ? { condition_notes } : {}),
});
const part = (category, brand, model_name, quantity, min_quantity, cost_price, selling_price) =>
  ({ category, stock_type: "BULK_QTY", brand, model_name, quantity, min_quantity, cost_price, selling_price });

async function main() {
  console.log(`StockPad demo data: database "${dbName}", StockPad at ${BASE}\n`);

  const [items, orders, users, companies] = await Promise.all([prisma.item.count(), prisma.order.count(), prisma.user.count(), prisma.company.count()]);
  if (items + orders + users + companies > 0) {
    fail(`The database "${dbName}" already has data (${items} items, ${orders} bills, ${users} logins, ${companies} companies). The demo data only goes into an empty database: recreate it (README, section 'Demo copy for showing clients') and run this again.`);
  }

  // Owner login (the one in .env), then proof that the running StockPad uses this same database.
  const email = process.env.STOCKPAD_OWNER_EMAIL || (await ask(`Owner email [${ownerEmailFromEnvFile()}]: `)) || ownerEmailFromEnvFile();
  const password = process.env.STOCKPAD_OWNER_PASSWORD || (await ask("Owner password: ", true));
  const ownerCookie = await logIn(email, password);
  if (!ownerCookie) fail("That owner email and password didn't log in. Use the owner login from .env.");
  const owner = as(ownerCookie);

  const marker = `Demo check ${Math.random().toString(36).slice(2, 10)}`;
  const probe = await prisma.company.create({ data: { name: marker } });
  const seen = (await owner("/api/companies")).some(c => c.name === marker);
  await prisma.company.delete({ where: { id: probe.id } });
  if (!seen) fail(`The StockPad running at ${BASE} is not using the database "${dbName}". Start it from a window where DATABASE_URL points at the demo database, then run this again.`);

  started = true;
  console.log("Shop details, logins and companies...");
  await owner("/api/settings", { method: "PUT", body: settings });
  await owner("/api/users", { body: { ...MANAGER, role: "MANAGER" } });
  await owner("/api/users", { body: { ...STAFF, role: "STAFF" } });
  const company = body => owner("/api/companies", { body });
  const shreeGanesh = await company({ name: "Shree Ganesh IT Traders", short_name: "SGIT", type: "SELLER", location: "Pune", phone: "9822001100" });
  const metroLease = await company({ name: "Metro Lease Returns", short_name: "MLR", type: "SELLER", location: "Thane", phone: "9833002200" });
  const delhiRefurb = await company({ name: "Delhi Refurb Supply", short_name: "DRS", type: "SELLER", location: "Delhi", phone: "9811003300" });
  const andheri = await company({ name: "Andheri Coaching Classes", short_name: "ACC", type: "BUYER", location: "Mumbai", phone: "9821098765", gst_number: "27AAACA4321K1Z5" });
  const bangalore = await company({ name: "Bangalore Systems", short_name: "BLS", type: "BUYER", location: "Bengaluru", phone: "9845012345", gst_number: "29ABCDE1234F1Z5" });

  const managerCookie = await logIn(MANAGER.username, MANAGER.password);
  const staffCookie = await logIn(STAFF.username, STAFF.password);
  if (!managerCookie || !staffCookie) fail("The new manager and staff logins didn't log in.");
  const priya = as(managerCookie), ravi = as(staffCookie);

  console.log("Staff and attendance...");
  const sunil = await priya("/api/workers", { body: { name: "Sunil More", daily_wage: 900 } });
  const ajay = await priya("/api/workers", { body: { name: "Ajay Pawar", daily_wage: 550 } });
  for (let n = 6; n >= 0; n--) {
    for (const w of [sunil, ajay]) {
      await on(at(n, 10, 0), () => priya("/api/attendance", { body: { workerId: w.id, date: day(n), present: !(w === ajay && n === 3) } }));
    }
  }

  const expense = (n, hh, description, category, rate, quantity, payment_type, paid_by, remark) =>
    on(at(n, hh, 30), () => priya("/api/expenses", { body: { description, category, rate, quantity, amount: rate * quantity, payment_type, paid_by, remark, date: day(n) } }));
  const purchase = async (n, hh, body) => {
    const r = await on(at(n, hh, 15), () => priya("/api/purchases", { body: { ...body, date: day(n) } }));
    await datePurchase(r.purchase.id, at(n, hh, 15));
    return r;
  };
  const sell = async (who, n, hh, mm, body) => {
    const o = await on(at(n, hh, mm), () => who("/api/orders", { body }));
    await dateOrder(o, at(n, hh, mm), n);
    return o;
  };
  const bySerial = (r, serial) => r.items.find(i => i.serial_number === serial);
  const byModel = (r, model) => r.items.find(i => i.model_name === model);

  console.log("A week of buying, selling and expenses...");
  // 9 days ago: laptops from Pune, paid in cash
  const p1 = await purchase(9, 11, { kind: "BULK", companyId: shreeGanesh.id, location: "Pune", payment_type: "CASH", lines: [
    laptop("Dell", "Latitude 5490", "Intel Core i5-8350U", "8GB", "256GB SSD", "A", ["4KQ8XN2", "9FJ2LM2", "2BV7TP2"], 14500, 21000),
    laptop("HP", "EliteBook 840 G5", "Intel Core i5-8250U", "8GB", "256GB SSD", "A", ["5CG8241X7Q", "5CG8241X9D", "5CG8250K3L"], 15500, 22500),
  ] });
  await expense(8, 10, "Shop rent for the month", "Rent", 35000, 1, "BANK", "Owner", "Paid to the landlord by NEFT");

  // 7 days ago: lease-return laptops from Thane, on credit
  const p2 = await purchase(7, 12, { kind: "BULK", companyId: metroLease.id, location: "Thane", payment_type: "CREDIT", lines: [
    laptop("Lenovo", "ThinkPad T480", "Intel Core i5-8350U", "8GB", "256GB SSD", "A", ["PF1KXR4A", "PF1KXR5B", "PF1KXR6C"], 16000, 23500),
    laptop("Lenovo", "ThinkPad T480", "Intel Core i5-8350U", "8GB", "256GB SSD", "B", ["PF1KXT9D"], 15000, 21500, "Small scratch on the lid"),
    laptop("Dell", "Latitude 7490", "Intel Core i7-8650U", "16GB", "512GB SSD", "A", ["6WQ3HN2", "8ZR4KP2"], 18500, 26500),
  ] });

  // 6 days ago: parts, monitors and desktops from Delhi, paid by UPI; the first sale
  const p3 = await purchase(6, 11, { kind: "BULK", companyId: delhiRefurb.id, location: "Delhi", payment_type: "GPAY", lines: [
    part("COMPONENT", "Kingston", "8GB DDR4 RAM", 20, 5, 1100, 1600),
    part("COMPONENT", "Crucial", "MX500 250GB SSD", 15, 5, 1300, 1900),
    part("PERIPHERAL", "Dell", "65W charger", 12, 4, 450, 800),
    part("PERIPHERAL", "HP", "65W charger", 4, 5, 450, 800),
    { category: "MONITOR", stock_type: "INDIVIDUAL", brand: "Dell", model_name: "P2219H 22 inch monitor", grade: "A", quantity: 3, serial_numbers: ["CN0KW14V1", "CN0KW14V2", "CN0KW14V3"], cost_price: 4200, selling_price: 6500 },
    { category: "DESKTOP", stock_type: "INDIVIDUAL", brand: "HP", model_name: "EliteDesk 800 G3 SFF", processor: "Intel Core i5-6500", ram_size: "8GB", storage: "500GB HDD", operating_system: "Windows 10 Pro", grade: "A", quantity: 3, serial_numbers: ["SGH712QW1", "SGH712QW2", "SGH712QW3"], cost_price: 7500, selling_price: 11000 },
  ] });
  const kingston = byModel(p3, "8GB DDR4 RAM"), crucial = byModel(p3, "MX500 250GB SSD");
  const dellCharger = p3.items.find(i => i.brand === "Dell" && i.model_name === "65W charger");
  const hpCharger = p3.items.find(i => i.brand === "HP" && i.model_name === "65W charger");
  const amit = await sell(ravi, 6, 15, 20, { customer: { name: "Amit Shah", phone: "9819012345" }, payment_type: "CASH", lines: [
    { itemId: bySerial(p1, "4KQ8XN2").id, quantity: 1, unit_price: 21000 },
    { itemId: kingston.id, quantity: 1, unit_price: 1600 },
  ] });
  await expense(6, 17, "Tea and snacks", "Food / tea", 20, 15, "CASH", "Ravi", "");

  // 5 days ago: a GST bill on credit to a coaching class in Mumbai, due in 3 days, so it is overdue now
  const coaching = await sell(priya, 5, 12, 40, {
    customer: { name: "Sanjay Joshi", phone: "9821098765" }, companyId: andheri.id, payment_type: "CREDIT",
    paid_now: 25000, paid_now_mode: "BANK", due_date: day(2), is_gst: true, buyer_gst: andheri.gst_number,
    lines: [
      { itemId: bySerial(p2, "PF1KXR4A").id, quantity: 1, unit_price: 23000, warranty: "6M" },
      { itemId: bySerial(p2, "PF1KXR5B").id, quantity: 1, unit_price: 23000, warranty: "6M" },
    ],
  });
  await expense(5, 16, "Courier of documents to Pune", "Courier / delivery", 350, 1, "GPAY", "Priya", "Purchase papers for Shree Ganesh IT");

  // 4 days ago: a MacBook bought back from a walk-in seller; a UPI sale; a staff advance
  const buyback = await on(at(4, 11, 30), () => priya("/api/purchases", { body: {
    kind: "BUYBACK", seller: { name: "Suresh Patil", phone: "9820011122" }, payment_type: "CASH", date: day(4),
    item: { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "Apple", model_name: "MacBook Air 13 (2017)", processor: "Intel Core i5", ram_size: "8GB", storage: "128GB SSD", display_size: "13.3 inch", operating_system: "macOS", grade: "B", serial_number: "FVFX21ABHV29", cost_price: 18000, selling_price: 26000, condition_notes: "Battery health 86%" },
  } }));
  await datePurchase(buyback.purchase.id, at(4, 11, 30));
  const macbook = buyback.items[0];
  await sell(ravi, 4, 16, 5, { customer: { name: "Neha Kulkarni", phone: "9867054321" }, payment_type: "GPAY", payment_ref: "UPI 4471 0923", lines: [
    { itemId: bySerial(p1, "5CG8241X7Q").id, quantity: 1, unit_price: 22500 },
  ] });
  await on(at(4, 18, 0), () => priya(`/api/workers/${sunil.id}`, { method: "PATCH", body: { advance_amount: 2000, payment_type: "CASH", date: day(4) } }));
  await expense(4, 12, "Bubble wrap and boxes", "Packing material", 60, 10, "CASH", "Ajay", "");

  // 3 days ago: an inter-state GST sale (IGST), a charger sale, part payment to the Thane supplier
  await sell(priya, 3, 13, 30, {
    customer: { name: "Kiran Rao", phone: "9845012345" }, companyId: bangalore.id, payment_type: "BANK", payment_ref: "NEFT 88213",
    is_gst: true, buyer_gst: bangalore.gst_number,
    lines: [
      { itemId: bySerial(p2, "6WQ3HN2").id, quantity: 1, unit_price: 26500, warranty: "6M" },
      { itemId: dellCharger.id, quantity: 1, unit_price: 800 },
    ],
  });
  const farhan = await sell(ravi, 3, 17, 10, { customer: { name: "Farhan Qureshi", phone: "9930011223" }, payment_type: "CASH", lines: [
    { itemId: hpCharger.id, quantity: 2, unit_price: 800 },
  ] });
  await on(at(3, 15, 0), () => priya(`/api/purchases/${p2.purchase.id}/payments`, { body: { amount: 40000, mode: "BANK", date: day(3) } }));
  await expense(3, 11, "Laptop batteries for refurbishing", "Repair parts", 1800, 2, "GPAY", "Sunil", "For two ThinkPads");

  // 2 days ago: a credit sale with part payment; a charger brought back and refunded
  const rohan = await sell(ravi, 2, 11, 50, { customer: { name: "Rohan Desai", phone: "9821123456" }, payment_type: "CREDIT",
    paid_now: 10000, paid_now_mode: "CASH", due_date: day(-5), lines: [
      { itemId: bySerial(p1, "5CG8241X9D").id, quantity: 1, unit_price: 22500, discount: 500 },
    ] });
  const ret = await on(at(2, 12, 15), () => priya("/api/returns", { body: {
    orderId: farhan.id, reason: "Wrong pin size for the customer's laptop", resolution: "REFUNDED",
    items: [{ itemId: hpCharger.id, quantity: 1 }], refund_amount: 800, refund_mode: "CASH",
  } }));
  await prisma.return.update({ where: { id: ret.id }, data: { createdAt: at(2, 12, 15) } });
  await expense(2, 10, "Electricity bill", "Electricity", 4200, 1, "BANK", "Owner", "");

  // Yesterday: dues collected, a desktop set sold, a booking with an advance
  await on(at(1, 11, 0), () => priya(`/api/orders/${coaching.id}/payments`, { body: { amount: 10000, mode: "BANK", date: day(1) } }));
  await on(at(1, 14, 0), () => ravi(`/api/orders/${rohan.id}/payments`, { body: { amount: 5000, mode: "GPAY", date: day(1) } }));
  await sell(ravi, 1, 15, 30, { customer: { name: "Kavita Rao", phone: "9833345678" }, payment_type: "CASH", lines: [
    { itemId: bySerial(p3, "SGH712QW1").id, quantity: 1, unit_price: 11000 },
    { itemId: bySerial(p3, "CN0KW14V1").id, quantity: 1, unit_price: 6500 },
  ] });
  const t480 = bySerial(p2, "PF1KXR6C");
  const booking = await on(at(1, 18, 0), () => ravi("/api/bookings", { body: {
    customer_name: "Imran Shaikh", phone: "9876501234", description: "ThinkPad T480 for his daughter's college",
    itemSku: t480.sku, total_price: 23500, due_date: day(0), advance_amount: 5000, advance_mode: "GPAY",
  } }));
  await prisma.booking.update({ where: { id: booking.id }, data: { createdAt: at(1, 18, 0) } });
  await prisma.payment.updateMany({ where: { bookingId: booking.id }, data: { date: at(1, 18, 0), createdAt: at(1, 18, 0) } });
  await expense(1, 13, "Petrol for delivery", "Transport / petrol", 110, 4, "CASH", "Ajay", "Delivery to Andheri Coaching Classes");

  // Today
  await ravi("/api/orders", { body: { customer: { name: "Walk-in customer" }, payment_type: "CASH", lines: [
    { itemId: crucial.id, quantity: 1, unit_price: 1900 },
    { itemId: kingston.id, quantity: 2, unit_price: 1600 },
  ] } });
  await priya("/api/expenses", { body: { description: "Broadband recharge", category: "Internet / phone", rate: 999, quantity: 1, amount: 999, payment_type: "GPAY", paid_by: "Priya", remark: "", date: day(0) } });

  // ── What to use in the demo ──
  const spare5490 = bySerial(p1, "9FJ2LM2");
  const amitLaptop = bySerial(p1, "4KQ8XN2");
  const inStock5490 = bySerial(p1, "2BV7TP2");
  const rohanNow = (await owner(`/api/orders?q=${rohan.invoice_no}`)).find(o => o.id === rohan.id);
  const coachingNow = (await owner(`/api/orders?q=${coaching.invoice_no}`)).find(o => o.id === coaching.id);
  const line = (label, text) => console.log(`  ${label.padEnd(18)} ${text}`);

  console.log(`\nDemo data is ready.\n\nLog in at ${BASE} with:`);
  line("Owner", "your own owner login");
  line("Manager", `${MANAGER.username} / ${MANAGER.password}   (${MANAGER.name})`);
  line("Staff", `${STAFF.username} / ${STAFF.password}   (${STAFF.name})`);
  console.log("\nFor the demo plan (docs/demo-plan.html):");
  line("Purchases", `type serial ${inStock5490.serial_number} to show a serial already in stock is refused (it is on ${inStock5490.sku})`);
  line("New sale", `${macbook.sku} Apple MacBook Air, serial ${macbook.serial_number}, ${rupees(26000)}`);
  line("Bills & dues", `Rohan Desai, ${rohan.invoice_no}: ${rupees(rohanNow.money.balance)} still due`);
  line("", `Andheri Coaching Classes, ${coaching.invoice_no}: ${rupees(coachingNow.money.balance)} still due, overdue since ${at(2).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`);
  line("Bookings", `Imran Shaikh, ${booking.booking_no}: ThinkPad T480 ${t480.sku}, ${rupees(booking.balance)} to collect`);
  line("Returns & damage", `Amit Shah, ${amit.invoice_no}: Dell Latitude 5490 ${amitLaptop.sku}, serial ${amitLaptop.serial_number}`);
  line("", `replace it with ${spare5490.sku} (serial ${spare5490.serial_number})`);
  console.log("\nThe dates are relative to today. On the day of each demo, recreate the database and run this again (README, section 'Demo copy for showing clients').");
}

main()
  .catch(e => fail(`Stopped: ${e instanceof Error ? e.message : e}`))
  .finally(() => prisma.$disconnect());
