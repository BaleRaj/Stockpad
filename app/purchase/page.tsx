"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import CompanySearch, { type Company } from "@/components/CompanySearch";
import { EmptyState, Field, Grade, Loading, Modal, ModeBadge, MoneyInput, PageHeader, Panel, Segmented, SkuTag, Stat, MODE_OPTIONS, cx, fmtDate, rs, useUI } from "@/components/ui";
import { useApi } from "@/components/useApi";
import { MODE_LABEL } from "@/lib/money";
import { IconPlus, IconPrinter, IconTrash } from "@/components/icons";
import { api, errorText } from "@/lib/api-client";
import { CATEGORIES, CATEGORY_LABEL, defaultStockType } from "@/lib/catalog";
import { localDateString } from "@/lib/dates";
import { printLabels, type LabelItem } from "@/lib/labels";
import { normalizeSerial } from "@/lib/item-text";

type Mode = "SUPPLIER" | "BUYBACK";
type Pay = "CASH" | "GPAY" | "BANK" | "CREDIT";

const BLANK_LINE = {
  category: "LAPTOP", brand: "", model_name: "", specs_summary: "", serial_number: "", processor: "", ram_size: "",
  storage: "", display_size: "", grade: "A", condition_notes: "", quantity: "1", min_quantity: "5", cost_price: "", selling_price: "",
  serial_numbers: [] as string[], // one per unit, for items tracked one unit per SKU
};
type LineForm = typeof BLANK_LINE;
type TextKey = Exclude<keyof LineForm, "serial_numbers">;

const unitCount = (l: LineForm) => Math.min(500, Math.max(1, Math.floor(Number(l.quantity) || 1)));
/** The serials typed for a line's units, in order, cut to its quantity. */
const lineSerials = (l: LineForm) => l.serial_numbers.slice(0, unitCount(l)).map(v => v.trim());
type Line = LineForm & { key: number };

type Created = { purchase: { id: string; total_cost: string }; items: (LabelItem & { id: string; quantity: number })[] };

const PAY_OPTIONS: { value: Pay; label: string }[] = [
  { value: "CASH", label: "Cash" }, { value: "GPAY", label: "UPI / GPay" }, { value: "BANK", label: "Bank" }, { value: "CREDIT", label: "On credit" },
];

function toPayload(l: LineForm) {
  const individual = defaultStockType(l.category) === "INDIVIDUAL";
  const serials = lineSerials(l);
  return {
    category: l.category,
    stock_type: individual ? "INDIVIDUAL" : "BULK_QTY",
    brand: l.brand, model_name: l.model_name, specs_summary: l.specs_summary, condition_notes: l.condition_notes,
    processor: individual ? l.processor : undefined,
    ram_size: individual ? l.ram_size : undefined,
    storage: individual ? l.storage : undefined,
    display_size: individual ? l.display_size : undefined,
    serial_number: individual ? l.serial_number.trim() || undefined : undefined,
    serial_numbers: individual && serials.some(Boolean) ? serials : undefined,
    grade: individual ? l.grade : undefined,
    quantity: Math.max(1, Math.floor(Number(l.quantity) || 1)),
    min_quantity: individual ? 1 : Math.max(0, Math.floor(Number(l.min_quantity) || 0)),
    cost_price: Number(l.cost_price),
    selling_price: Number(l.selling_price),
  };
}

function lineProblem(l: LineForm): string | null {
  if (!l.brand.trim()) return "Enter the brand";
  if (!l.model_name.trim()) return "Enter the model";
  if (!(Number(l.quantity) >= 1)) return "Quantity must be at least 1";
  if (Number(l.quantity) > 500) return "Up to 500 units per line";
  if (!(Number(l.cost_price) > 0)) return "Enter the cost per unit";
  if (!(Number(l.selling_price) > 0)) return "Enter the selling price per unit";
  const seen = new Set<string>();
  for (const s of lineSerials(l).map(normalizeSerial)) {
    if (!s) continue;
    if (seen.has(s)) return `Serial number ${s} is entered twice`;
    seen.add(s);
  }
  return null;
}

type Tab = "new" | "history" | "due";

export default function PurchasesPage() {
  return <Suspense fallback={<Loading />}><Purchases /></Suspense>;
}

function Purchases() {
  // Linked from the dashboard: /purchase?tab=due
  const initial = useSearchParams().get("tab");
  const [tab, setTab] = useState<Tab>(initial === "due" || initial === "history" ? initial : "new");
  return (
    <div>
      <PageHeader title="Purchases" description="Stock coming in, who you bought it from, and what you still owe suppliers. Each laptop, desktop or monitor gets its own SKU." />
      <div className="mb-5">
        <Segmented value={tab} onChange={setTab} ariaLabel="Section"
          options={[{ value: "new", label: "New purchase" }, { value: "history", label: "Purchase history" }, { value: "due", label: "Supplier dues" }]} />
      </div>
      {tab === "new" ? <NewPurchase /> : <History dueOnly={tab === "due"} />}
    </div>
  );
}

function NewPurchase() {
  const { toast } = useUI();
  const [mode, setMode] = useState<Mode>("SUPPLIER");
  const [date, setDate] = useState(localDateString());
  const [pay, setPay] = useState<Pay>("CASH");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<Created | null>(null);

  // Supplier purchase
  const [company, setCompany] = useState<Company | null>(null);
  const [supplierName, setSupplierName] = useState("");
  const [location, setLocation] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState<LineForm>(BLANK_LINE);

  // Buyback
  const [seller, setSeller] = useState({ name: "", phone: "" });
  const [bb, setBb] = useState<LineForm>(BLANK_LINE);

  const sd = (k: TextKey, v: string) => setDraft(d => ({ ...d, [k]: v }));
  const sb = (k: TextKey, v: string) => setBb(d => ({ ...d, [k]: v }));

  function addLine() {
    const p = lineProblem(draft);
    if (p) return toast(p, "error");
    const earlier = new Set(lines.flatMap(l => lineSerials(l).map(normalizeSerial)).filter(Boolean));
    const clash = lineSerials(draft).map(normalizeSerial).find(s => s && earlier.has(s));
    if (clash) return toast(`Serial number ${clash} is already in this purchase`, "error");
    setLines(ls => [...ls, { ...draft, key: Date.now() }]);
    // Keep category, brand and prices: refurbishers often buy several of the same model
    setDraft(d => ({ ...BLANK_LINE, category: d.category, brand: d.brand, cost_price: "", selling_price: "", grade: d.grade }));
  }

  const units = lines.reduce((a, l) => a + Number(l.quantity), 0);
  const totalCost = lines.reduce((a, l) => a + Number(l.cost_price) * Number(l.quantity), 0);

  function reset() {
    setDone(null); setLines([]); setDraft(BLANK_LINE); setBb(BLANK_LINE); setSeller({ name: "", phone: "" });
    setCompany(null); setSupplierName(""); setLocation(""); setNotes(""); setPay("CASH"); setDate(localDateString());
  }

  async function save() {
    setSaving(true);
    try {
      let res: Created;
      if (mode === "SUPPLIER") {
        if (!company && !supplierName.trim()) throw new Error("Choose the supplier company, or type the supplier's name");
        if (!lines.length) throw new Error("Add at least one item line");
        res = await api<Created>("/api/purchases", {
          body: {
            kind: "BULK", companyId: company?.id, supplier_name: company ? company.name : supplierName,
            location, date, payment_type: pay, notes, lines: lines.map(toPayload),
          },
        });
      } else {
        if (!seller.name.trim()) throw new Error("Enter the seller's name");
        if (seller.phone && !/^\d{10}$/.test(seller.phone)) throw new Error("Phone number must be 10 digits");
        const p = lineProblem({ ...bb, quantity: "1" });
        if (p) throw new Error(p);
        res = await api<Created>("/api/purchases", {
          body: {
            kind: "BUYBACK", seller, date, payment_type: pay === "CREDIT" ? "CASH" : pay, notes,
            item: toPayload({ ...bb, quantity: "1" }),
          },
        });
      }
      setDone(res);
      toast(`Purchase saved. ${res.items.length} SKU${res.items.length === 1 ? "" : "s"} created.`);
    } catch (e) { toast(errorText(e), "error"); }
    setSaving(false);
  }

  if (done) {
    return (
      <div className="max-w-3xl">
        <div className="mb-4 rounded-[10px] border border-leaf/30 bg-leaf-tint px-4 py-3">
          <p className="font-display text-[16px] font-semibold text-leaf-dark">Purchase saved. Total cost {rs(Number(done.purchase.total_cost))}.</p>
          <p className="text-[13px] text-ink-soft">Stick a label on each unit before it goes on the shelf.</p>
        </div>
        <Panel flush title={`${done.items.length} new SKU${done.items.length === 1 ? "" : "s"}`}
          actions={<button className="btn btn-dark btn-sm" onClick={() => printLabels(done.items)}><IconPrinter size={15} /> Print all labels</button>}>
          <table className="table">
            <thead><tr><th>SKU</th><th>Item</th><th className="r">Qty</th><th className="r">Price</th><th /></tr></thead>
            <tbody>
              {done.items.map(i => (
                <tr key={i.id}>
                  <td><SkuTag sku={i.sku} /></td>
                  <td>{i.brand} {i.model_name} {i.grade && <Grade g={i.grade} />}</td>
                  <td className="r num">{i.quantity}</td>
                  <td className="r num">{rs(Number(i.selling_price))}</td>
                  <td className="r"><button className="btn btn-ghost btn-sm" onClick={() => printLabels([i])}><IconPrinter size={15} /> Label</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <div className="mt-4 flex gap-2">
          <button className="btn btn-primary" onClick={reset}>Record another purchase</button>
          <Link className="btn btn-outline" href="/inventory">Go to inventory</Link>
        </div>
      </div>
    );
  }

  const draftIndividual = defaultStockType(draft.category) === "INDIVIDUAL";

  return (
    <div>
      <div className="mb-5">
        <Segmented value={mode} onChange={m => { setMode(m); if (m === "BUYBACK" && pay === "CREDIT") setPay("CASH"); }} ariaLabel="Purchase type"
          options={[{ value: "SUPPLIER", label: "From a supplier" }, { value: "BUYBACK", label: "Bought back from a customer" }]} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          {mode === "SUPPLIER" ? <>
            <Panel title="Supplier">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Supplier company" hint={company ? company.location ?? undefined : <>Not listed? Add it in <Link href="/masters" className="text-leaf underline">Companies</Link>, or type a name on the right.</>}>
                  <CompanySearch type="SELLER" value={company?.id ?? ""} onChange={setCompany} placeholder="Search suppliers" />
                </Field>
                <Field label="Or supplier name">
                  <input className="input" value={company ? company.name : supplierName} disabled={!!company} onChange={e => setSupplierName(e.target.value)} placeholder="For one-off suppliers" />
                </Field>
                <Field label="Pickup location"><input className="input" value={location} onChange={e => setLocation(e.target.value)} placeholder="Lamington Road" /></Field>
                <Field label="Purchase date"><input type="date" className="input" value={date} max={localDateString()} onChange={e => setDate(e.target.value)} /></Field>
              </div>
            </Panel>

            <Panel title="Add items">
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Category">
                  <select className="input" value={draft.category} onChange={e => sd("category", e.target.value)}>
                    {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </Field>
                <Field label="Brand" required><input className="input" value={draft.brand} onChange={e => sd("brand", e.target.value)} placeholder="Dell" /></Field>
                <Field label="Model" required className="sm:col-span-2"><input className="input" value={draft.model_name} onChange={e => sd("model_name", e.target.value)} placeholder="Latitude 7490" /></Field>
                {draftIndividual && <>
                  <Field label="Processor"><input className="input" value={draft.processor} onChange={e => sd("processor", e.target.value)} placeholder="i5 8th gen" /></Field>
                  <Field label="RAM"><input className="input" value={draft.ram_size} onChange={e => sd("ram_size", e.target.value)} placeholder="8 GB" /></Field>
                  <Field label="Storage"><input className="input" value={draft.storage} onChange={e => sd("storage", e.target.value)} placeholder="256 GB SSD" /></Field>
                  <Field label="Screen"><input className="input" value={draft.display_size} onChange={e => sd("display_size", e.target.value)} placeholder="14 inch" /></Field>
                  <Field label="Grade">
                    <select className="input" value={draft.grade} onChange={e => sd("grade", e.target.value)}>
                      <option value="A">A: Excellent</option><option value="B">B: Good</option><option value="C">C: Fair</option>
                    </select>
                  </Field>
                </>}
                <Field label={draftIndividual ? "Specs / notes" : "Description"} className="sm:col-span-2">
                  <input className="input" value={draft.specs_summary} onChange={e => sd("specs_summary", e.target.value)} placeholder={draftIndividual ? "Backlit keyboard, Win 11" : "8 GB DDR4 2666 laptop RAM"} />
                </Field>
                <Field label="Quantity" required hint={draftIndividual && Number(draft.quantity) > 1 ? `${draft.quantity} SKUs will be created` : undefined}>
                  <input type="number" min={1} max={500} className="input num" value={draft.quantity} onChange={e => sd("quantity", e.target.value)} />
                </Field>
                {!draftIndividual && <Field label="Low-stock alert at"><input type="number" min={0} className="input num" value={draft.min_quantity} onChange={e => sd("min_quantity", e.target.value)} /></Field>}
                <Field label="Cost per unit" required><MoneyInput value={draft.cost_price} onChange={v => sd("cost_price", v)} /></Field>
                <Field label="Selling price per unit" required><MoneyInput value={draft.selling_price} onChange={v => sd("selling_price", v)} /></Field>
                <Field label="Condition notes" className="sm:col-span-2"><input className="input" value={draft.condition_notes} onChange={e => sd("condition_notes", e.target.value)} placeholder="Battery weak, small dent" /></Field>
                {draftIndividual && <SerialBoxes count={unitCount(draft)} values={draft.serial_numbers} onChange={v => setDraft(d => ({ ...d, serial_numbers: v }))} />}
              </div>
              <div className="mt-4 flex justify-end">
                <button className="btn btn-dark" onClick={addLine}><IconPlus size={16} /> Add line</button>
              </div>
            </Panel>

            <Panel flush title="Items in this purchase">
              {!lines.length ? (
                <EmptyState title="No items yet">Fill in the form above and press Add line for each model you bought.</EmptyState>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table min-w-[640px]">
                    <thead><tr><th>Item</th><th>Category</th><th className="r">Qty</th><th className="r">Cost / unit</th><th className="r">Sell / unit</th><th className="r">Line cost</th><th /></tr></thead>
                    <tbody>
                      {lines.map(l => (
                        <tr key={l.key}>
                          <td>
                            <div className="font-semibold">{l.brand} {l.model_name} {defaultStockType(l.category) === "INDIVIDUAL" && <Grade g={l.grade} />}</div>
                            <div className="text-[12.5px] text-muted">{[l.processor, l.ram_size, l.storage, l.display_size, l.specs_summary].filter(Boolean).join(", ")}</div>
                            {defaultStockType(l.category) === "INDIVIDUAL" && <div className="text-[12.5px] text-muted">{serialSummary(l)}</div>}
                          </td>
                          <td className="text-ink-soft">{CATEGORY_LABEL[l.category]}</td>
                          <td className="r num">{l.quantity}</td>
                          <td className="r num">{rs(Number(l.cost_price))}</td>
                          <td className="r num">{rs(Number(l.selling_price))}</td>
                          <td className="r num font-semibold">{rs(Number(l.cost_price) * Number(l.quantity))}</td>
                          <td className="r"><button className="btn btn-ghost btn-sm text-danger" aria-label="Remove line" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}><IconTrash size={15} /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </> : (
            <Panel title="Customer selling to you">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Seller name" required><input className="input" value={seller.name} onChange={e => setSeller(s => ({ ...s, name: e.target.value }))} /></Field>
                <Field label="Phone" hint="Kept on record in case the device is reported stolen"><input className="input num" inputMode="numeric" maxLength={10} value={seller.phone} onChange={e => setSeller(s => ({ ...s, phone: e.target.value.replace(/\D/g, "") }))} /></Field>
                <Field label="Date"><input type="date" className="input" value={date} max={localDateString()} onChange={e => setDate(e.target.value)} /></Field>
                <Field label="Category">
                  <select className="input" value={bb.category} onChange={e => sb("category", e.target.value)}>
                    {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </Field>
                <Field label="Brand" required><input className="input" value={bb.brand} onChange={e => sb("brand", e.target.value)} /></Field>
                <Field label="Model" required><input className="input" value={bb.model_name} onChange={e => sb("model_name", e.target.value)} /></Field>
                <Field label="Serial number"><input className="input" value={bb.serial_number} onChange={e => sb("serial_number", e.target.value)} /></Field>
                <Field label="Processor"><input className="input" value={bb.processor} onChange={e => sb("processor", e.target.value)} /></Field>
                <Field label="RAM"><input className="input" value={bb.ram_size} onChange={e => sb("ram_size", e.target.value)} /></Field>
                <Field label="Storage"><input className="input" value={bb.storage} onChange={e => sb("storage", e.target.value)} /></Field>
                <Field label="Screen"><input className="input" value={bb.display_size} onChange={e => sb("display_size", e.target.value)} /></Field>
                <Field label="Grade">
                  <select className="input" value={bb.grade} onChange={e => sb("grade", e.target.value)}>
                    <option value="A">A: Excellent</option><option value="B">B: Good</option><option value="C">C: Fair</option>
                  </select>
                </Field>
                <Field label="Condition notes"><input className="input" value={bb.condition_notes} onChange={e => sb("condition_notes", e.target.value)} /></Field>
                <Field label="Price paid" required><MoneyInput value={bb.cost_price} onChange={v => sb("cost_price", v)} /></Field>
                <Field label="Selling price" required><MoneyInput value={bb.selling_price} onChange={v => sb("selling_price", v)} /></Field>
              </div>
            </Panel>
          )}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-5 lg:self-start">
          <Panel title="Payment">
            <div className="space-y-3">
              <Segmented value={pay} onChange={setPay} ariaLabel="Paid by" options={mode === "BUYBACK" ? PAY_OPTIONS.filter(o => o.value !== "CREDIT") : PAY_OPTIONS} />
              {pay === "CREDIT" && <p className="text-[12.5px] text-warn">Recorded as owed to the supplier. It will not reduce today&apos;s cash.</p>}
              <Field label="Notes"><textarea className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Bill number, terms" /></Field>
            </div>
          </Panel>
          <Panel>
            <dl className="space-y-2 text-[13.5px]">
              {mode === "SUPPLIER" && <div className="flex justify-between"><dt className="text-muted">Units</dt><dd className="num">{units}</dd></div>}
              <div className="flex items-baseline justify-between">
                <dt className="font-semibold">Total cost</dt>
                <dd className="num text-[24px] font-semibold">{rs(mode === "SUPPLIER" ? totalCost : Number(bb.cost_price) || 0)}</dd>
              </div>
            </dl>
            <button className="btn btn-primary btn-lg mt-4 w-full" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save purchase"}</button>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

// ── Purchase history and supplier dues ───────────────────

type PurchaseRow = {
  id: string; date: string; supplier_name: string | null; location: string | null; payment_type: string; notes: string | null;
  company: { name: string } | null;
  items: { id: string; sku: string; brand: string; model_name: string; quantity: number; source_type: string; bought_from: { name: string; phone: string | null } | null }[];
  payments: { id: string; amount: string; mode: string; reference: string | null; date: string }[];
  total: number; paid: number; due: number;
};

function monthStart() { const d = new Date(); return localDateString(new Date(d.getFullYear(), d.getMonth(), 1)); }

function History({ dueOnly }: { dueOnly: boolean }) {
  const { toast } = useUI();
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(localDateString());
  const [paying, setPaying] = useState<PurchaseRow | null>(null);
  const [pay, setPay] = useState({ amount: "", mode: "CASH" as "CASH" | "GPAY" | "BANK", reference: "", date: localDateString() });
  const { data, loading, reload } = useApi<PurchaseRow[]>(dueOnly ? "/api/purchases?due=1" : `/api/purchases?from=${from}&to=${to}`);
  const rows = data ?? [];
  const who = (p: PurchaseRow) => p.company?.name ?? p.supplier_name ?? "Supplier";
  const totals = rows.reduce((a, p) => ({ cost: a.cost + p.total, due: a.due + p.due, units: a.units + p.items.reduce((b, i) => b + i.quantity, 0) }), { cost: 0, due: 0, units: 0 });

  async function submit() {
    if (!paying) return;
    const amount = Number(pay.amount);
    if (!(amount > 0)) return toast("Enter the amount paid", "error");
    if (amount > paying.due) return toast(`That is more than the ${rs(paying.due)} due`, "error");
    try {
      await api(`/api/purchases/${paying.id}/payments`, { body: { amount, mode: pay.mode, reference: pay.reference, date: pay.date } });
      toast(`${rs(amount)} paid to ${who(paying)}`);
      setPaying(null); reload();
    } catch (e) { toast(errorText(e), "error"); }
  }

  return (
    <div className="space-y-4">
      {!dueOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" className="input w-[150px]" aria-label="From" value={from} max={to} onChange={e => setFrom(e.target.value)} />
          <span className="text-muted">to</span>
          <input type="date" className="input w-[150px]" aria-label="To" value={to} min={from} onChange={e => setTo(e.target.value)} />
          <a className="btn btn-outline ml-auto" href={`/api/export/purchases?from=${from}&to=${to}`} download>Export</a>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {dueOnly
          ? <Stat label="You owe suppliers" value={rs(totals.due)} tone={totals.due > 0 ? "bad" : "good"} sub={`${rows.length} purchase${rows.length === 1 ? "" : "s"} on credit`} />
          : <Stat label="Bought in this period" value={rs(totals.cost)} sub={`${rows.length} purchases, ${totals.units} units`} />}
        {!dueOnly && <Stat label="Still owed on these" value={rs(totals.due)} tone={totals.due > 0 ? "warn" : "default"} />}
      </div>

      <Panel flush className={loading && data ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {!data ? <Loading /> : !rows.length ? (
          <EmptyState title={dueOnly ? "Nothing owed to suppliers" : "No purchases in this period"}>
            {dueOnly ? "Purchases saved as On credit appear here until you pay them off." : "Change the dates, or record a purchase."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table min-w-[860px]">
              <thead><tr><th>Date</th><th>From</th><th>Items</th><th className="r">Cost</th><th>Paid by</th><th className="r">Still owed</th><th /></tr></thead>
              <tbody>
                {rows.map(p => {
                  const buyback = p.items.some(i => i.source_type === "BUYBACK");
                  const units = p.items.reduce((a, i) => a + i.quantity, 0);
                  return (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap text-ink-soft">{fmtDate(p.date)}</td>
                      <td>
                        <div className="font-medium">{buyback ? p.items[0]?.bought_from?.name ?? who(p) : who(p)}</div>
                        <div className="text-[12px] text-muted">{buyback ? `Buyback${p.items[0]?.bought_from?.phone ? `, ${p.items[0].bought_from.phone}` : ""}` : p.location || "Supplier"}</div>
                      </td>
                      <td className="max-w-[280px]">
                        <div className="truncate">{p.items.map(i => `${i.brand} ${i.model_name}`).filter((v, i, a) => a.indexOf(v) === i).join(", ")}</div>
                        <div className="text-[12px] text-muted">{units} unit{units === 1 ? "" : "s"}, {p.items[0]?.sku}{p.items.length > 1 ? ` to ${p.items[p.items.length - 1].sku}` : ""}</div>
                      </td>
                      <td className="r num font-semibold">{rs(p.total)}</td>
                      <td>
                        <ModeBadge mode={p.payment_type} />
                        {p.payments.length > 0 && <div className="mt-1 text-[12px] text-muted" title={p.payments.map(x => `${fmtDate(x.date)}: ${rs(x.amount)} ${MODE_LABEL[x.mode]}`).join("\n")}>{rs(p.paid)} paid since</div>}
                      </td>
                      <td className={cx("r num", p.due > 0 ? "font-semibold text-danger" : "text-muted")}>{p.due > 0 ? rs(p.due) : "—"}</td>
                      <td className="r">{p.due > 0 && <button className="btn btn-primary btn-sm" onClick={() => { setPaying(p); setPay({ amount: String(p.due), mode: "CASH", reference: "", date: localDateString() }); }}>Pay supplier</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal open={!!paying} onClose={() => setPaying(null)} title={`Pay ${paying ? who(paying) : ""}`}
        footer={<><button className="btn btn-outline" onClick={() => setPaying(null)}>Cancel</button><button className="btn btn-primary" onClick={submit}>Record payment</button></>}>
        {paying && (
          <div className="space-y-3">
            <p className="text-[13.5px]">Purchase of {fmtDate(paying.date)}: <span className="num">{rs(paying.total)}</span>. Still owed <strong className="num">{rs(paying.due)}</strong>.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount paid" required><MoneyInput value={pay.amount} onChange={v => setPay(x => ({ ...x, amount: v }))} autoFocus /></Field>
              <Field label="Date"><input type="date" className="input" value={pay.date} max={localDateString()} onChange={e => setPay(x => ({ ...x, date: e.target.value }))} /></Field>
            </div>
            <Field label="Paid by"><Segmented value={pay.mode} onChange={m => setPay(x => ({ ...x, mode: m }))} options={MODE_OPTIONS} /></Field>
            {pay.mode !== "CASH" && <Field label="Reference"><input className="input" value={pay.reference} onChange={e => setPay(x => ({ ...x, reference: e.target.value }))} /></Field>}
            <p className="text-[12.5px] text-muted">This is deducted in the day closing for the date you pick.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

/** "S/N DL5490A1, DL5490A2, 1 without" for the list of added lines. */
function serialSummary(l: LineForm): string {
  const all = lineSerials(l);
  const given = all.filter(Boolean);
  const missing = unitCount(l) - given.length;
  if (!given.length) return missing === 1 ? "No serial number yet" : "No serial numbers yet";
  const shown = given.slice(0, 3).join(", ") + (given.length > 3 ? ` and ${given.length - 3} more` : "");
  return `S/N ${shown}${missing > 0 ? `, ${missing} without` : ""}`;
}

/** One serial box per unit. A barcode scanner ends each scan with Enter, which moves to the next box. */
function SerialBoxes({ count, values, onChange }: { count: number; values: string[]; onChange: (v: string[]) => void }) {
  function set(i: number, v: string) {
    const next = Array.from({ length: count }, (_, k) => values[k] ?? "");
    next[i] = v;
    onChange(next);
  }
  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>, i: number) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    document.getElementById(`unit-serial-${i + 1}`)?.focus();
  }
  return (
    <fieldset className="sm:col-span-4">
      <legend className="label">{count === 1 ? "Serial number" : `Serial numbers, one per unit (${count})`}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {Array.from({ length: count }, (_, i) => (
          <input key={i} id={`unit-serial-${i}`} className="input num uppercase" value={values[i] ?? ""}
            placeholder={count === 1 ? "Scan or type" : `Unit ${i + 1}`} aria-label={`Serial number, unit ${i + 1}`}
            onChange={e => set(i, e.target.value)} onKeyDown={e => onKeyDown(e, i)} />
        ))}
      </div>
      <span className="hint block">
        Scan the sticker under each unit. {count > 1 && "Label 1 prints with the first serial number, label 2 with the second, and so on. "}
        A box left empty must be filled in at the sale.
      </span>
    </fieldset>
  );
}
