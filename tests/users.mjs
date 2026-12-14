// tests/users.mjs — staff logins, roles, cost hiding and the activity log, against a running test server.
// Run it after tests/e2e.mjs, on the same throwaway database: it adds logins, a test item, sales and a
// booking. Its last checks pause logins for "ravi" and for one faked address for 15 minutes.
// Usage: npm run test:users   (or node tests/users.mjs http://localhost:3100)
import { COST_KEYS } from "../lib/redact.ts";

const BASE = process.argv[2] ?? process.env.TEST_BASE_URL ?? "http://localhost:3100";
const EMAIL = process.env.TEST_EMAIL ?? "tester@example.com";
const PASSWORD = process.env.TEST_PASSWORD ?? "test-pass-123";
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ""); }
}

// Each simulated device sends its own address, so the lockout checks at the end block only themselves.
async function login(identifier, password, ip) {
  const r1 = await fetch(BASE + "/api/auth/csrf");
  const set1 = r1.headers.getSetCookie().map(c => c.split(";")[0]);
  const { csrfToken } = await r1.json();
  const r2 = await fetch(BASE + "/api/auth/callback/credentials", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: set1.join("; "), "X-Forwarded-For": ip },
    body: new URLSearchParams({ csrfToken, email: identifier, password, json: "true" }),
    redirect: "manual",
  });
  const setCookies = r2.headers.getSetCookie();
  const ok = setCookies.some(c => c.includes("session-token="));
  const body = await r2.text();
  let error = "";
  try { error = new URL(JSON.parse(body).url).searchParams.get("error") ?? ""; } catch { /* not JSON */ }
  return { ok, error, cookie: [...set1, ...setCookies.map(c => c.split(";")[0])].join("; ") };
}

// A logged-in device: its cookie, and the address it sends from (like a phone on the shop Wi-Fi).
function as(cookie, ip) {
  const send = async (method, path, body) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { Cookie: cookie, ...(ip ? { "X-Forwarded-For": ip } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
  return {
    get: path => send("GET", path),
    post: (path, body = {}) => send("POST", path, body),
    patch: (path, body = {}) => send("PATCH", path, body),
    put: (path, body = {}) => send("PUT", path, body),
  };
}

function costKeysIn(value, path = "") {
  const found = [];
  if (Array.isArray(value)) value.forEach((v, i) => found.push(...costKeysIn(v, `${path}[${i}]`)));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (COST_KEYS.has(k)) found.push(`${path}.${k}`);
      found.push(...costKeysIn(v, `${path}.${k}`));
    }
  }
  return found;
}

const obj = v => (v && typeof v === "object" ? v : {});
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
const activity = async (cookie, query = "") => (await as(cookie).get(`/api/activity?limit=200${query}`)).data?.entries ?? [];

// ── Owner login, and the test-database guard ──
const ownerLogin = await login(EMAIL, PASSWORD, "10.20.0.1");
check("the .env owner can log in", ownerLogin.ok, ownerLogin.error);
const owner = as(ownerLogin.cookie);
if ((await owner.get("/api/settings")).data?.business_name !== "Test Traders") {
  console.error("\nRun tests/e2e.mjs first: this suite only runs on the test database it sets up. Nothing was changed.");
  process.exit(2);
}

// ── Creating logins ──
const created = {};
{
  const r = await owner.post("/api/users", { name: "Ravi", username: " Ravi ", role: "STAFF", password: "Counter#2026" });
  check("owner creates a staff login (201)", r.status === 201, [r.status, r.data]);
  check("username is saved trimmed and in lowercase", r.data?.username === "ravi", r.data?.username);
  check("the reply never contains the password hash", r.status === 201 && !JSON.stringify(r.data ?? "").includes("scrypt") && !("password_hash" in obj(r.data)));
  created.ravi = r.data;
  for (const [key, body] of [
    ["meena", { name: "Meena", username: "meena", role: "MANAGER", password: "Manager#2026" }],
    ["sunil", { name: "Sunil", username: "sunil", role: "OWNER", password: "Partner#2026" }],
    ["anil", { name: "Anil", username: "anil", role: "STAFF", password: "Helper#2026" }],
  ]) {
    const c = await owner.post("/api/users", body);
    check(`owner creates the ${body.role.toLowerCase()} login "${key}"`, c.status === 201, [c.status, c.data]);
    created[key] = c.data;
  }
  const dup = await owner.post("/api/users", { name: "Ravi again", username: " RAVI", role: "STAFF", password: "Another#2026" });
  check("the same username in another case or with spaces gives 409", dup.status === 409, [dup.status, dup.data]);
  const weak = await owner.post("/api/users", { name: "Kiran", username: "kiran", role: "STAFF", password: "kiran2026" });
  check("a password containing the username gives 400", weak.status === 400 && /username/i.test(weak.data?.error ?? ""), [weak.status, weak.data]);
  for (const username of ["ab", "ravi@shop", "has space", "x".repeat(31)]) {
    const bad = await owner.post("/api/users", { name: "Bad", username, role: "STAFF", password: "Counter#2026" });
    check(`username "${username.length > 12 ? username.slice(0, 12) + "…" : username}" is refused (400)`, bad.status === 400, [bad.status, bad.data]);
  }
  const badRole = await owner.post("/api/users", { name: "Bad", username: "badrole", role: "ADMIN", password: "Counter#2026" });
  check("an unknown role is refused (400)", badRole.status === 400, badRole.status);
  const list = await owner.get("/api/users");
  check("the user list shows the .env owner and the new logins", list.status === 200 && list.data?.envOwner?.email === EMAIL && ["ravi", "meena", "sunil", "anil"].every(u => list.data.users?.some(x => x.username === u)), list.data);
  check("the user list never contains password hashes", list.status === 200 && !JSON.stringify(list.data ?? "").includes("scrypt") && !JSON.stringify(list.data ?? "").includes("password_hash"));
}

// ── Logging in with a username ──
let ravi, meena, sunil, anil;
{
  const l = await login("RAVI", "Counter#2026", "10.20.0.2");
  check("staff logs in with the username in any case", l.ok, l.error);
  ravi = as(l.cookie, "10.20.0.2");
  const wrong = await login("ravi", "Counter#2025", "10.20.0.2");
  check("a wrong password for a username is refused", !wrong.ok);
  const unknown = await login("nobody", "Counter#2026", "10.20.0.6");
  check("an unknown username is refused", !unknown.ok);
  const m = await login("meena", "Manager#2026", "10.20.0.3");
  const s = await login("sunil", "Partner#2026", "10.20.0.4");
  const a = await login("anil", "Helper#2026", "10.20.0.5");
  check("manager, second owner and second staff log in", m.ok && s.ok && a.ok, [m.error, s.error, a.error]);
  meena = as(m.cookie); sunil = as(s.cookie); anil = as(a.cookie);
}

// ── What staff and managers may do ──
let item, sale, booking;
{
  for (const [method, path] of [
    ["get", "/api/summary"], ["post", "/api/purchases"], ["get", "/api/expenses"], ["post", "/api/returns"],
    ["get", "/api/users"], ["get", "/api/activity"], ["put", "/api/settings"], ["get", "/api/export/sales"],
    ["post", "/api/items"], ["post", "/api/damage"], ["get", "/api/workers"], ["post", "/api/companies"],
    ["get", "/api/security"], ["get", "/api/analysis"],
  ]) {
    const r = await ravi[method](path);
    check(`staff gets 403 on ${method.toUpperCase()} ${path}`, r.status === 403, [r.status, r.data]);
  }
  const msg = await ravi.get("/api/summary");
  check("the 403 says what happened in plain words", /can't do this/i.test(msg.data?.error ?? ""), msg.data);

  const it = await owner.post("/api/items", { category: "PERIPHERAL", stock_type: "BULK_QTY", brand: "Test", model_name: "Staff Cable", quantity: 20, cost_price: 100, selling_price: 250 });
  item = it.data;
  check("owner adds a test item", it.status === 201, it.data);

  const items = await ravi.get("/api/items");
  check("staff can see the stock list (200)", items.status === 200, items.status);
  const s = await ravi.post("/api/orders", { customer: { name: "Asha Traders", phone: "9811111111" }, payment_type: "CREDIT", paid_now: 100, paid_now_mode: "CASH", due_date: today, lines: [{ itemId: item?.id, quantity: 1, unit_price: 250 }] });
  check("staff can make a sale (201)", s.status === 201, [s.status, s.data]);
  sale = s.data;
  const p = await ravi.post(`/api/orders/${sale?.id}/payments`, { amount: 50, mode: "CASH" });
  check("staff can take a payment on a bill (201)", p.status === 201, [p.status, p.data]);
  const inv = await ravi.get(`/api/orders/${sale?.id}/invoice`);
  check("staff can open the invoice (200)", inv.status === 200, inv.status);
  const b = await ravi.post("/api/bookings", { customer_name: "Kunal", description: "Any i5 laptop", total_price: 20000, advance_amount: 2000, advance_mode: "CASH" });
  check("staff can take an advance booking (201)", b.status === 201, [b.status, b.data]);
  booking = b.data;
  const cancel = await ravi.patch(`/api/bookings/${booking?.id}`, { action: "cancel", refund_amount: 0 });
  check("staff cannot cancel a booking (403)", cancel.status === 403, [cancel.status, cancel.data]);
  const pay = await ravi.patch(`/api/bookings/${booking?.id}`, { action: "payment", amount: 1000, mode: "CASH" });
  check("staff can take a booking payment (200)", pay.status === 200, [pay.status, pay.data]);
  const settings = await ravi.get("/api/settings");
  check("staff can read the business settings (200)", settings.status === 200, settings.status);
  const comp = await ravi.get("/api/companies");
  check("staff can search companies for a sale (200)", comp.status === 200, comp.status);

  const page = await ravi.get("/purchase");
  check("staff opening /purchase is sent to /dashboard", page.status === 307 && new URL(page.headers.get("location") ?? "", BASE).pathname === "/dashboard", [page.status, page.headers.get("location")]);
  const dash = await ravi.get("/dashboard");
  check("staff can open the dashboard page", dash.status === 200, dash.status);
  const acct = await ravi.get("/account");
  check("staff can open their account page", acct.status === 200, acct.status);

  for (const [method, path] of [["get", "/api/users"], ["get", "/api/activity"], ["put", "/api/settings"], ["get", "/api/security"]]) {
    const r = await meena[method](path);
    check(`manager gets 403 on ${method.toUpperCase()} ${path}`, r.status === 403, [r.status, r.data]);
  }
  for (const path of ["/api/summary", "/api/expenses", "/api/purchases", "/api/analysis"]) {
    const r = await meena.get(path);
    check(`manager can use ${path} (200)`, r.status === 200, [r.status, typeof r.data === "string" ? r.data.slice(0, 80) : r.data]);
  }
  const mUsers = await meena.get("/users");
  check("manager opening /users is sent to /dashboard", mUsers.status === 307 && new URL(mUsers.headers.get("location") ?? "", BASE).pathname === "/dashboard", mUsers.status);
  const mPurchase = await meena.get("/purchase");
  check("manager can open /purchase", mPurchase.status === 200, mPurchase.status);
  const sUsers = await sunil.get("/api/users");
  const sAct = await sunil.get("/api/activity");
  check("an owner-role database login can manage logins and read the log", sUsers.status === 200 && sAct.status === 200, [sUsers.status, sAct.status]);
}

// ── Staff never receive cost figures ──
{
  for (const path of ["/api/dashboard", "/api/items", `/api/items/${item?.id}`, "/api/items/counts", "/api/orders", "/api/orders?status=due", "/api/bookings", `/api/bookings/${booking?.id}`]) {
    const r = await ravi.get(path);
    const found = costKeysIn(r.data);
    check(`no cost figures in the staff reply of ${path.replace(/[a-z0-9]{20,}/, ":id")}`, r.status === 200 && found.length === 0, [r.status, found.slice(0, 5)]);
  }
  // Where stock came from (supplier, buyback seller and phone, purchase notes) is for purchases logins only.
  const sourceKeys = v => JSON.stringify(v ?? null).match(/"(bulk_purchase|bought_from)":/g) ?? [];
  const ownerItems = (await owner.get("/api/items?status=all")).data;
  const sourced = (Array.isArray(ownerItems) ? ownerItems : []).find(i => i.bulk_purchase || i.bought_from);
  const staffList = await ravi.get("/api/items?status=all");
  const staffOne = sourced ? await ravi.get(`/api/items/${sourced.id}`) : null;
  check("staff item replies don't say where stock came from (supplier, buyback seller, purchase notes)",
    !!sourced && staffList.status === 200 && staffOne?.status === 200 && sourceKeys(staffList.data).length === 0 && sourceKeys(staffOne.data).length === 0,
    [sourced?.sku, staffList.status, sourceKeys(staffList.data).length, staffOne?.status, sourceKeys(staffOne?.data).length]);
  const managerOne = sourced ? obj((await meena.get(`/api/items/${sourced.id}`)).data) : {};
  check("managers still see where stock came from", !!(managerOne.bulk_purchase || managerOne.bought_from), Object.keys(managerOne));
  const dr = await ravi.get("/api/dashboard");
  const d = obj(dr.data);
  check("the staff dashboard has no month result, supplier dues or stock value", dr.status === 200 && !("month" in d) && !("payables" in d) && !("costValue" in obj(d.stock)) && !("sellValue" in obj(d.stock)), Object.keys(d));
  check("the staff dashboard still has today's sales and the customer dues", typeof d.today?.sales === "number" && typeof d.dues?.total === "number", d.today);
  const od = obj((await owner.get("/api/dashboard")).data);
  check("the owner dashboard still has profit, month, supplier dues and stock value", typeof od.today?.profit === "number" && "month" in od && "payables" in od && typeof od.stock?.costValue === "number", Object.keys(od));
  const oi = obj((await owner.get(`/api/items/${item?.id}`)).data);
  check("the owner still sees the cost price", Number(oi.cost_price) === 100, oi.cost_price);
  const mi = obj((await meena.get(`/api/items/${item?.id}`)).data);
  check("the manager still sees the cost price", Number(mi.cost_price) === 100, mi.cost_price);
}

// ── The activity log ──
{
  const m = await meena.patch(`/api/items/${item?.id}`, { selling_price: 240 });
  check("manager edits the selling price", m.status === 200, [m.status, m.data]);
  const exp = await owner.get(`/api/export/expenses?from=${today}&to=${today}`);
  check("owner downloads the expenses CSV", exp.status === 200, exp.status);

  const sales = await activity(ownerLogin.cookie, "&group=sales");
  const saleEntry = sales.find(e => e.action === "sale.create" && e.entity_id === sale?.id);
  check("the log shows the sale by Ravi, naming the invoice", saleEntry?.actor_name === "Ravi" && saleEntry?.actor_role === "STAFF" && saleEntry.summary.includes(sale?.invoice_no), saleEntry ?? sales.slice(0, 3));
  check("the log shows the payment and the booking by Ravi", sales.some(e => e.action === "payment.receive" && e.actor_name === "Ravi") && sales.some(e => e.action === "booking.create" && e.actor_name === "Ravi") && sales.some(e => e.action === "booking.payment" && e.actor_name === "Ravi"), sales.map(e => e.action));
  check("sales entries record the device address", saleEntry?.ip === "10.20.0.2", saleEntry?.ip);
  const stock = await activity(ownerLogin.cookie, "&group=stock");
  const edit = stock.find(e => e.action === "item.update" && e.entity_id === item?.id);
  check("the log shows the manager's price edit with before and after", edit?.actor_name === "Meena" && Number(edit?.details?.selling_price?.from) === 250 && Number(edit?.details?.selling_price?.to) === 240, edit ?? stock.slice(0, 3));
  check("the price edit summary is in plain words", /selling price/i.test(edit?.summary ?? "") && edit.summary.includes(item?.sku), edit?.summary);
  const money = await activity(ownerLogin.cookie, "&group=money");
  check("the log shows the CSV download", money.some(e => e.action === "export.download" && /expenses/i.test(e.summary)), money.map(e => e.action));
  const added = await activity(ownerLogin.cookie, "&group=stock");
  check("the log shows the item added by the owner", added.some(e => e.action === "item.create" && e.entity_id === item?.id && e.actor_name === "Owner"), added.map(e => `${e.action} ${e.actor_name}`).slice(0, 5));
  const setup = await activity(ownerLogin.cookie, "&group=setup");
  check("the log shows the logins created", setup.filter(e => e.action === "user.create").length >= 4, setup.map(e => e.action));

  const everything = await activity(ownerLogin.cookie);
  const garbled = everything.filter(e => /\b(null|undefined|NaN)\b|\[object Object\]|\ba owner\b/.test(e.summary));
  check("log summaries never show null, undefined, NaN or broken grammar", everything.length > 20 && garbled.length === 0, garbled.map(e => e.summary).slice(0, 3));
  const byRavi = await activity(ownerLogin.cookie, `&actor=${created.ravi?.id}`);
  check("filtering by person shows only that person", byRavi.length > 0 && byRavi.every(e => e.actor_id === created.ravi?.id), byRavi.map(e => e.actor_name));
  const q = await activity(ownerLogin.cookie, `&q=${encodeURIComponent(sale?.invoice_no ?? "none")}`);
  check("searching the log by invoice number finds the sale", q.some(e => e.entity_id === sale?.id), q.length);
  const future = await owner.get("/api/activity?from=2099-01-01");
  check("a date range with no activity returns nothing", future.status === 200 && future.data?.entries?.length === 0, future.status);

  const all = (await owner.get("/api/activity?limit=200")).data?.entries ?? [];
  const seen = [];
  let cursor = null, pages = 0;
  do {
    const r = await owner.get(`/api/activity?limit=2${cursor ? `&before=${encodeURIComponent(cursor)}` : ""}`);
    seen.push(...(r.data?.entries ?? []).map(e => e.id));
    cursor = r.data?.next ?? null;
    pages++;
  } while (cursor && pages < 300);
  check("the log is newest first", all.length > 5 && all.every((e, i) => i === 0 || e.at <= all[i - 1].at), all.length);
  check("paging two at a time gives every entry once, with no gaps", all.length > 5 && seen.length === all.length && new Set(seen).size === seen.length && seen.every((id, i) => id === all[i]?.id), [seen.length, all.length]);
  const big = await owner.get("/api/activity?limit=100000");
  check("the page size is capped at 200", big.status === 200 && Array.isArray(big.data?.entries) && big.data.entries.length <= 200, big.status);
}

// ── Changing a login logs it out everywhere ──
{
  const before = await ravi.get("/api/items");
  const r = await owner.patch(`/api/users/${created.ravi?.id}`, { role: "MANAGER" });
  check("owner changes Ravi's role", r.status === 200 && r.data?.role === "MANAGER", [r.status, r.data]);
  const old = await ravi.get("/api/items");
  check("after a role change, the old login gets 401", before.status === 200 && old.status === 401, [before.status, old.status]);
  check("the 401 says to log in again", /log in again/i.test(old.data?.error ?? ""), old.data);
  const l = await login("ravi", "Counter#2026", "10.20.0.2");
  const summary = await as(l.cookie).get("/api/summary");
  check("after logging in again, the new role applies", l.ok && summary.status === 200, [l.error, summary.status]);
  await owner.patch(`/api/users/${created.ravi?.id}`, { role: "STAFF" });

  const reset = await owner.patch(`/api/users/${created.ravi?.id}`, { password: "ravi1234" });
  check("a reset password containing the username gives 400", reset.status === 400, [reset.status, reset.data]);
  const ok = await owner.patch(`/api/users/${created.ravi?.id}`, { password: "Shop-counter-77" });
  check("owner resets Ravi's password", ok.status === 200, [ok.status, ok.data]);
  const oldPass = await login("ravi", "Counter#2026", "10.20.0.2");
  const newPass = await login("ravi", "Shop-counter-77", "10.20.0.2");
  check("after a reset the old password is refused and the new one works", !oldPass.ok && newPass.ok, [oldPass.ok, newPass.error]);
  ravi = as(newPass.cookie, "10.20.0.2");

  const wrongCurrent = await ravi.post("/api/account/password", { current: "not-my-password", next: "Blue-mango-42" });
  check("changing your own password with a wrong current password gives 400", wrongCurrent.status === 400, [wrongCurrent.status, wrongCurrent.data]);
  const weakNext = await ravi.post("/api/account/password", { current: "Shop-counter-77", next: "12345678" });
  check("a weak new password gives 400", weakNext.status === 400, [weakNext.status, weakNext.data]);
  const changed = await ravi.post("/api/account/password", { current: "Shop-counter-77", next: "Blue-mango-42" });
  check("Ravi changes his own password", changed.status === 200, [changed.status, changed.data]);
  const after = await ravi.get("/api/items");
  const relog = await login("ravi", "Blue-mango-42", "10.20.0.2");
  check("after changing it, the old login gets 401 and the new password works", after.status === 401 && relog.ok, [after.status, relog.error]);
  ravi = as(relog.cookie, "10.20.0.2");
  const envOwner = await owner.post("/api/account/password", { current: PASSWORD, next: "Blue-mango-42" });
  check("the .env owner is told to use npm run hash-password", envOwner.status === 400 && /hash-password/.test(envOwner.data?.error ?? ""), [envOwner.status, envOwner.data]);

  const anilBefore = await anil.get("/api/items");
  const off = await owner.patch(`/api/users/${created.anil?.id}`, { active: false });
  check("owner switches off Anil's login", off.status === 200 && off.data?.active === false, [off.status, off.data]);
  const anilOld = await anil.get("/api/items");
  check("a switched-off login gets 401 at once", anilBefore.status === 200 && anilOld.status === 401, [anilBefore.status, anilOld.status]);
  const anilNew = await login("anil", "Helper#2026", "10.20.0.5");
  check("a switched-off login cannot log in again", !anilNew.ok, anilNew.error);
  check("it is told the login is switched off", /switched off/i.test(anilNew.error), anilNew.error);
  await owner.patch(`/api/users/${created.anil?.id}`, { active: true });
  const anilBack = await login("anil", "Helper#2026", "10.20.0.5");
  check("switched back on, the login works again", anilBack.ok, anilBack.error);

  const selfOff = await sunil.patch(`/api/users/${created.sunil?.id}`, { active: false });
  check("an owner cannot switch off their own login (400)", selfOff.status === 400 && /your own/i.test(selfOff.data?.error ?? ""), [selfOff.status, selfOff.data]);
  const selfRole = await sunil.patch(`/api/users/${created.sunil?.id}`, { role: "STAFF" });
  check("an owner cannot change their own role (400)", selfRole.status === 400, [selfRole.status, selfRole.data]);
  const rename = await sunil.patch(`/api/users/${created.sunil?.id}`, { name: "Sunil Mehta" });
  const stillIn = await sunil.get("/api/users");
  check("renaming yourself is allowed and keeps you logged in", rename.status === 200 && stillIn.status === 200, [rename.status, stillIn.status]);
  const missing = await owner.patch("/api/users/owner", { active: false });
  check("the .env owner cannot be changed from the app (404)", missing.status === 404 && /not found/i.test(missing.data?.error ?? ""), [missing.status, missing.data?.error]);
}

// ── Wrong passwords (last: these pause logins for "ravi" and one faked address) ──
{
  for (let i = 1; i <= 5; i++) await login("ravi", `guess-${i}`, `10.30.0.${i}`);
  const right = await login("ravi", "Blue-mango-42", "10.30.0.9");
  check("after 5 wrong passwords for ravi, even the right one is paused, from any address", !right.ok && /Too many wrong attempts/.test(right.error), right.error);
  const other = await login("meena", "Manager#2026", "10.30.0.10");
  check("other logins still work while ravi is paused", other.ok, other.error);
  const logins = await activity(ownerLogin.cookie, "&group=logins");
  check("the log shows the failed logins for ravi", logins.some(e => e.action === "login.failed" && e.actor_name === "ravi"), logins.slice(0, 3));
  check("the log shows Ravi's successful login", logins.some(e => e.action === "login.success" && e.actor_name === "Ravi"), logins.map(e => e.action).slice(0, 8));
  check("the log shows the pause", logins.some(e => e.action === "login.locked" && /ravi/.test(e.summary)), logins.map(e => e.action).slice(0, 8));
  check("the log names an unknown login name", logins.some(e => e.action === "login.failed" && /nobody/.test(e.summary)), logins.map(e => e.summary).slice(0, 8));
  check("the logins filter shows only login entries", logins.length > 0 && logins.every(e => /^(login\.|logout|account\.)/.test(e.action)), [...new Set(logins.map(e => e.action))]);

  for (let i = 0; i < 10; i++) await login(`ghost${i}`, "guess", "10.40.0.1");
  const sameDevice = await login("meena", "Manager#2026", "10.40.0.1");
  const otherDevice = await login("meena", "Manager#2026", "10.40.0.2");
  check("after 10 wrong logins from one address, that address is paused", !sameDevice.ok && /Too many wrong attempts/.test(sameDevice.error), sameDevice.error);
  check("other addresses still work", otherDevice.ok, otherDevice.error);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
