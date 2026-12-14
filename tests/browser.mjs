// tests/browser.mjs — opens every page in headless Microsoft Edge with the real Content Security
// Policy and checks: no policy violations or script errors, each page's JavaScript runs, the login
// redirect guard, label printing, the invoice, and a staff login (menu, hidden costs, page access).
// Screenshots go to the output folder.
// Run after tests/e2e.mjs, on the same throwaway database. Before tests/security.mjs (which pauses logins).
// Usage: npm run test:browser   (or node tests/browser.mjs http://localhost:3100 <output folder>)
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = process.argv[2] ?? process.env.TEST_BASE_URL ?? "http://localhost:3100";
const outDir = process.argv[3] ?? join(tmpdir(), "stockpad-browser-test");
const EMAIL = process.env.TEST_EMAIL ?? "tester@example.com";
const PASSWORD = process.env.TEST_PASSWORD ?? "test-pass-123";
mkdirSync(outDir, { recursive: true });
// A new, empty browser profile every run: a login cookie left from an earlier run would belong to a
// user the rebuilt test database no longer has.
const profileDir = mkdtempSync(join(tmpdir(), "stockpad-edge-"));
const EDGE = process.env.EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const port = 9334;
const proc = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, "--no-first-run", "--disable-gpu", "about:blank"], { stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ""); } };

let ver;
for (let i = 0; i < 50 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(200); } }
const closeEdge = async () => {
  proc.kill();
  await new Promise(r => (proc.exitCode !== null || proc.signalCode !== null ? r() : proc.once("exit", r)));
  try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  catch (e) { console.log(`(could not remove the browser profile ${profileDir}: ${e.code ?? e.message})`); }
};
if (!ver) { console.error("Edge did not start"); await closeEdge(); process.exit(1); }

const page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r, { once: true }));
let id = 0; const pending = new Map();
const problems = []; const apiCalls = [];
ws.addEventListener("message", e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push("exception: " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") problems.push("console: " + m.params.args.map(a => a.value ?? a.description).join(" ").slice(0, 300));
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error") problems.push(`log(${m.params.entry.source}): ${m.params.entry.text.slice(0, 300)}${m.params.entry.url ? ` [${m.params.entry.url}]` : ""}`);
  if (m.method === "Network.requestWillBeSent" && m.params.request.url.includes("/api/")) apiCalls.push(m.params.request.url);
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const evaluateAsClick = async expr => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, userGesture: true })).result?.result?.value;

await send("Network.enable"); await send("Runtime.enable"); await send("Log.enable"); await send("Page.enable");
await send("Page.addScriptToEvaluateOnNewDocument", { source:
  "document.addEventListener('securitypolicyviolation', e => console.error('CSP VIOLATION', e.violatedDirective, e.blockedURI, e.sourceFile + ':' + e.lineNumber));" });
await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

async function typeInto(selector, value) {
  return evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
}
async function loginInBrowser(next, login = EMAIL, password = PASSWORD) {
  await send("Page.navigate", { url: base + "/login" + (next ? "?next=" + encodeURIComponent(next) : "") });
  await sleep(3000);
  await typeInto('input[autocomplete="username"]', login);
  await typeInto('input[type="password"]', password);
  await evaluate(`document.querySelector('form button[type="submit"], form button').click()`);
  await sleep(4500);
  return evaluate("location.href");
}

// 1. Real login through the form, with a hostile "next" that browsers read as another website
problems.length = 0;
const landed = await loginInBrowser("/\\evil.example");
check("login form works under the policy", typeof landed === "string" && landed.startsWith(base), landed);
check("hostile ?next=/\\evil.example stays on StockPad (lands on dashboard)", landed === base + "/dashboard", landed);
check("login page: no policy violations or script errors", problems.length === 0, problems);

// 2. A normal ?next= still works
await send("Network.clearBrowserCookies");
const nextOk = await loginInBrowser("/inventory?status=IN_STOCK");
check("normal ?next=/inventory?status=IN_STOCK is kept", nextOk === base + "/inventory?status=IN_STOCK", nextOk);

// 3. Every page: no violations, JavaScript runs (fetches its data), screenshot
const pages = ["/dashboard", "/sale", "/bookings", "/orders", "/returns", "/inventory", "/purchase", "/purchase?tab=due",
  "/summary", "/expenses", "/analysis", "/reports", "/masters", "/settings", "/users", "/activity", "/account"];
for (const p of pages) {
  problems.length = 0; apiCalls.length = 0;
  await send("Page.navigate", { url: base + p });
  await sleep(4000);
  const text = await evaluate("document.querySelector('main')?.innerText.slice(0, 120).replace(/\\n/g, ' / ')");
  check(`${p}: scripts ran (page fetched ${apiCalls.length} API calls), no violations`, apiCalls.length > 0 && problems.length === 0, { problems, text });
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${outDir}/${p.replace(/[^a-z0-9]+/gi, "_")}.png`, Buffer.from(shot.result.data, "base64"));
}

// 4. Settings shows the Security panel
await send("Page.navigate", { url: base + "/settings" });
await sleep(3500);
const sec = await evaluate("document.querySelector('#security')?.innerText ?? ''");
check("Settings has the Security panel with the checklist", /Security/.test(sec) && /Login secret/.test(sec) && /Owner password/.test(sec), sec.slice(0, 300));
const secShot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: await (async () => {
  const r = await evaluate("(() => { const b = document.querySelector('#security').getBoundingClientRect(); return { x: b.x, y: b.y + scrollY, width: b.width, height: b.height }; })()");
  return { ...r, scale: 1 };
})() });
writeFileSync(`${outDir}/settings_security.png`, Buffer.from(secShot.result.data, "base64"));

// 5. Label printing under the policy: the pop-up shows the barcode images
await send("Page.navigate", { url: base + "/inventory" });
await sleep(4000);
problems.length = 0;
await evaluate(`(() => { const open = window.open; window.open = (...a) => { const w = open.apply(window, a); w.print = () => { window.__printed = true; }; return (window.__pop = w); }; })()`);
const clicked = await evaluateAsClick(`(() => { const b = document.querySelector('button[aria-label^="Print label for"]'); if (!b) return false; b.click(); return true; })()`);
await sleep(3000);
const labels = await evaluate(`(() => { const d = window.__pop?.document; if (!d) return null;
  return { printed: window.__printed === true, labels: d.querySelectorAll('.label').length, images: d.images.length, loaded: [...d.images].every(i => i.complete && i.naturalWidth > 0) }; })()`);
check("label pop-up opens with the label and a loaded barcode image", clicked && labels?.labels === 1 && labels.images === 1 && labels.loaded && labels.printed, { clicked, labels });
check("label printing: no policy violations", problems.length === 0, problems);
await evaluate("window.__pop?.close()");

// 6. Invoice opens, its buttons work (script ran under its own nonce policy)
const orders = await evaluate(`fetch('/api/orders').then(r => r.json())`);
const orderId = (Array.isArray(orders) ? orders : orders?.orders ?? [])[0]?.id;
problems.length = 0;
await send("Page.navigate", { url: `${base}/api/orders/${orderId}/invoice` });
await sleep(2500);
const bound = await evaluate(`(() => { let printed = false; window.print = () => { printed = true; }; document.getElementById('print').click(); return printed; })()`);
check("invoice Print button works (its script ran)", bound === true, bound);
check("invoice: no policy violations", problems.length === 0, problems);
const inv = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(`${outDir}/invoice.png`, Buffer.from(inv.result.data, "base64"));

// 7. An injected script without the nonce is blocked (proves the policy is enforced, not just sent)
await send("Page.navigate", { url: base + "/dashboard" });
await sleep(3500);
problems.length = 0;
const injected = await evaluate(`new Promise(done => { window.__ran = false; const s = document.createElement('div');
  s.innerHTML = '<img src=x onerror="window.__ran = true">'; document.body.appendChild(s); setTimeout(() => done(window.__ran), 800); })`);
check("injected HTML cannot run script (onerror handler blocked)", injected === false, injected);
check("…and the browser reports it as a policy violation", problems.some(p => p.includes("CSP VIOLATION")), problems);

// 8. A staff login: only selling pages in the menu, no costs anywhere, other pages send it to the dashboard
const made = await evaluate(`fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'Browser Staff', username: 'browser-staff', role: 'STAFF', password: 'Counter#2026' }) }).then(r => r.status)`);
check("owner creates a staff login from the browser", made === 201 || made === 409, made);
await send("Network.clearBrowserCookies");
problems.length = 0;
const staffLanded = await loginInBrowser(null, "Browser-Staff", "Counter#2026");
check("staff logs in with a username (any case) and lands on the dashboard", staffLanded === base + "/dashboard", staffLanded);
const menu = await evaluate("[...document.querySelectorAll('aside nav a[href]')].map(a => a.getAttribute('href'))");
const allowed = ["/dashboard", "/sale", "/bookings", "/orders", "/inventory", "/account"];
check("staff menu shows only the selling pages and My account", Array.isArray(menu) && allowed.every(h => menu.includes(h)) && menu.every(h => allowed.includes(h)), menu);
const staffDash = await evaluate("document.querySelector('main')?.innerText ?? ''");
check("staff dashboard shows no margin, profit, stock value or supplier dues", staffDash.includes("Sales today") && !/Margin|profit|at cost|owe suppliers/i.test(staffDash), staffDash.slice(0, 400));
check("staff dashboard: no policy violations or script errors", problems.length === 0, problems);
for (const p of ["/sale", "/bookings", "/orders", "/inventory", "/account"]) {
  problems.length = 0; apiCalls.length = 0;
  await send("Page.navigate", { url: base + p });
  await sleep(3500);
  const state = await evaluate(`({ text: document.querySelector('main')?.innerText ?? '', errorToast: document.querySelector('[aria-live="polite"] .bg-danger')?.innerText ?? null,
    costHeader: [...document.querySelectorAll('th')].some(th => th.textContent.trim() === 'Cost'),
    editButtons: [...document.querySelectorAll('main button')].filter(b => /^(Edit|Add item|Cancel)$/.test(b.textContent.trim())).length })`);
  check(`staff ${p}: loads with no errors and no cost figures`, problems.length === 0 && !state.errorToast && !state.costHeader && !/Margin|at cost/i.test(state.text), { problems, toast: state.errorToast, cost: state.costHeader });
  if (p === "/inventory" || p === "/bookings") check(`staff ${p}: no add, edit or cancel buttons`, state.editButtons === 0, state.editButtons);
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${outDir}/staff_${p.replace(/[^a-z0-9]+/gi, "_")}.png`, Buffer.from(shot.result.data, "base64"));
}
for (const p of ["/purchase", "/users", "/settings", "/returns"]) {
  await send("Page.navigate", { url: base + p });
  await sleep(2500);
  const at = await evaluate("location.pathname");
  check(`staff opening ${p} is sent to the dashboard`, at === "/dashboard", at);
}

ws.close();
await closeEdge();
console.log(`\n${pass} passed, ${fail} failed. Screenshots: ${outDir}`);
process.exit(fail ? 1 : 0);
