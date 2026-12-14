"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  EmptyState, Field, Grade, Loading, Modal, MoneyInput, PageHeader, Panel, Segmented, SkuTag, StatusBadge, fmtDate, rs, useUI, cx,
} from "@/components/ui";
import { IconDownload, IconPlus, IconPrinter, IconWrench } from "@/components/icons";
import { api, errorText } from "@/lib/api-client";
import { useApi } from "@/components/useApi";
import { CATEGORIES, CATEGORY_LABEL, defaultStockType } from "@/lib/catalog";
import { DEFAULT_HSN } from "@/lib/gst";
import { printLabels } from "@/lib/labels";
import { useAccess } from "@/components/useAccess";

type Item = {
  id: string; sku: string; category: string; stock_type: "INDIVIDUAL" | "BULK_QTY"; brand: string; model_name: string;
  serial_number: string | null; processor: string | null; ram_size: string | null; storage: string | null;
  display_size: string | null; operating_system: string | null; specs_summary: string | null; hsn_code: string | null;
  grade: string | null; condition_notes: string | null; quantity: number; min_quantity: number;
  cost_price: string; selling_price: string; status: string; source_type: string; createdAt: string;
  bulk_purchase: { date: string; supplier_name: string | null; company: { name: string } | null; supplier: { name: string } | null } | null;
  bought_from: { name: string; phone: string | null } | null;
};

const STATUS_FILTERS = [
  { value: "IN_STOCK", label: "In stock" },
  { value: "RESERVED", label: "Reserved" },
  { value: "SOLD", label: "Sold" },
  { value: "DAMAGED", label: "Damaged" },
  { value: "ALL", label: "All" },
];

const BLANK = {
  category: "LAPTOP", brand: "", model_name: "", specs_summary: "", serial_number: "", processor: "", ram_size: "",
  storage: "", display_size: "", operating_system: "", hsn_code: "", grade: "A", condition_notes: "",
  quantity: "1", min_quantity: "5", cost_price: "", selling_price: "",
};
type Form = typeof BLANK;

export default function Inventory() {
  const { toast } = useUI();
  const access = useAccess();
  const canEdit = access.can("manage_stock");
  const seeCost = access.can("see_costs");
  const [category, setCategory] = useState("ALL");
  const [status, setStatus] = useState("IN_STOCK");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [limit, setLimit] = useState(200);

  const [editing, setEditing] = useState<Item | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<Form>(BLANK);
  const [saving, setSaving] = useState(false);

  const [damageItem, setDamageItem] = useState<Item | null>(null);
  const [historyOf, setHistoryOf] = useState<Item | null>(null);
  const [dmg, setDmg] = useState({ reason: "", qty: "1", disposition: "SCRAP" as "SCRAP" | "REPAIR" });

  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 250); return () => clearTimeout(t); }, [search]);

  const params = new URLSearchParams();
  if (category !== "ALL") params.set("category", category);
  if (status !== "ALL") params.set("status", status);
  if (debounced) params.set("q", debounced);
  const { data: itemData, loading, reload: load } = useApi<Item[]>("/api/items?" + params.toString());
  const items = itemData ?? [];
  const { data: countData, reload: loadCounts } = useApi<Record<string, number>>("/api/items/counts");
  const unitsByCat = countData ?? {};

  const individual = defaultStockType(form.category) === "INDIVIDUAL";
  const editIndividual = editing ? editing.stock_type === "INDIVIDUAL" : individual;
  const sf = (k: keyof Form, v: string) => setForm(f => ({ ...f, [k]: v }));

  function openAdd() {
    setEditing(null); setForm(BLANK); setFormOpen(true);
  }
  function openEdit(i: Item) {
    setEditing(i);
    setForm({
      category: i.category, brand: i.brand, model_name: i.model_name, specs_summary: i.specs_summary ?? "",
      serial_number: i.serial_number ?? "", processor: i.processor ?? "", ram_size: i.ram_size ?? "", storage: i.storage ?? "",
      display_size: i.display_size ?? "", operating_system: i.operating_system ?? "", hsn_code: i.hsn_code ?? "",
      grade: i.grade ?? "A", condition_notes: i.condition_notes ?? "", quantity: String(i.quantity),
      min_quantity: String(i.min_quantity), cost_price: String(Number(i.cost_price)), selling_price: String(Number(i.selling_price)),
    });
    setFormOpen(true);
  }

  async function save() {
    if (!form.brand.trim() || !form.model_name.trim()) return toast("Enter the brand and model", "error");
    if (!(Number(form.cost_price) > 0) || !(Number(form.selling_price) > 0)) return toast("Enter the cost and selling price", "error");
    setSaving(true);
    const common = {
      category: form.category, brand: form.brand, model_name: form.model_name, specs_summary: form.specs_summary,
      condition_notes: form.condition_notes, hsn_code: form.hsn_code,
      cost_price: Number(form.cost_price), selling_price: Number(form.selling_price),
    };
    const unitFields = { serial_number: form.serial_number, processor: form.processor, ram_size: form.ram_size, storage: form.storage, display_size: form.display_size, operating_system: form.operating_system, grade: form.grade || undefined };
    try {
      if (editing) {
        await api(`/api/items/${editing.id}`, {
          method: "PATCH",
          body: editIndividual ? { ...common, ...unitFields } : { ...common, quantity: Number(form.quantity), min_quantity: Number(form.min_quantity) },
        });
        toast(`${editing.sku} updated`);
      } else {
        const created = await api<Item>("/api/items", {
          body: individual
            ? { ...common, ...unitFields, stock_type: "INDIVIDUAL" }
            : { ...common, stock_type: "BULK_QTY", quantity: Number(form.quantity) || 1, min_quantity: Number(form.min_quantity) || 0 },
        });
        toast(`${created.sku} added to stock`);
      }
      setFormOpen(false);
      load(); loadCounts();
    } catch (e) { toast(errorText(e), "error"); }
    setSaving(false);
  }

  async function submitDamage() {
    if (!damageItem) return;
    if (!dmg.reason.trim()) return toast("Enter what is wrong with it", "error");
    try {
      await api("/api/damage", { body: { itemId: damageItem.id, quantity: Number(dmg.qty) || 1, reason: dmg.reason, disposition: dmg.disposition } });
      toast(`${damageItem.sku} moved to ${dmg.disposition === "REPAIR" ? "repair" : "damaged stock"}`);
      setDamageItem(null);
      load(); loadCounts();
    } catch (e) { toast(errorText(e), "error"); }
  }

  const sourceText = (i: Item) => {
    if (i.bought_from) return `Bought back from ${i.bought_from.name}${i.bought_from.phone ? ` (${i.bought_from.phone})` : ""}`;
    const bp = i.bulk_purchase;
    if (bp) return `Purchased from ${bp.company?.name ?? bp.supplier_name ?? bp.supplier?.name ?? "supplier"} on ${new Date(bp.date).toLocaleDateString("en-IN")}`;
    return "Added directly to inventory";
  };

  const shown = items.slice(0, limit);
  const totalUnits = Object.values(unitsByCat).reduce((a, n) => a + n, 0);

  return (
    <div>
      <PageHeader title="Inventory" description={`${totalUnits} units in stock`}
        actions={<>
          {access.can("money") && <a className="btn btn-outline" href="/api/export/stock" download><IconDownload size={16} /> Export stock</a>}
          {access.can("purchases") && <Link className="btn btn-outline" href="/purchase">Record a purchase</Link>}
          {canEdit && <button className="btn btn-primary" onClick={openAdd}><IconPlus size={16} /> Add item</button>}
        </>} />

      <div className="mb-4 flex flex-wrap gap-2">
        <button className="chip" aria-pressed={category === "ALL"} onClick={() => setCategory("ALL")}>All categories</button>
        {CATEGORIES.map(c => (
          <button key={c.value} className="chip" aria-pressed={category === c.value} onClick={() => setCategory(c.value)}>
            {c.label} <span className="num ml-1 opacity-70">{unitsByCat[c.value] ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented value={status} onChange={setStatus} options={STATUS_FILTERS} ariaLabel="Status" />
        <input className="input max-w-[340px] flex-1" placeholder="Search or scan: SKU, brand, model, serial" value={search}
          onChange={e => setSearch(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && /^ITEM-\d+$/i.test(search.trim())) { setStatus("ALL"); setCategory("ALL"); } }} />
      </div>

      <Panel flush className={loading && itemData ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {!itemData ? <Loading /> : !items.length ? (
          <EmptyState title={debounced ? "Nothing matches that search" : "No items here yet"} action={!debounced && canEdit && <button className="btn btn-primary" onClick={openAdd}>Add item</button>}>
            {debounced ? "Try a shorter search, or switch the status filter to All." : canEdit ? "Record a purchase to add stock with its supplier, or add an item directly." : "Stock appears here once the owner or a manager adds it."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table min-w-[960px]">
              <thead><tr>
                <th>SKU</th><th>Item</th><th>Category</th><th className="c">Grade</th><th>Serial</th>
                {seeCost && <th className="r">Cost</th>}<th className="r">Price</th><th className="r">Qty</th><th>Status</th><th />
              </tr></thead>
              <tbody>
                {shown.map(i => (
                  <tr key={i.id} className={i.status === "SOLD" ? "opacity-60" : ""}>
                    <td><SkuTag sku={i.sku} /></td>
                    <td className="max-w-[300px]">
                      <button className="text-left font-semibold hover:text-leaf hover:underline" onClick={() => setHistoryOf(i)} title="Show history">{i.brand} {i.model_name}</button>
                      {i.specs_summary && <div className="truncate text-[12.5px] text-muted">{i.specs_summary}</div>}
                      {i.condition_notes && <div className="truncate text-[12.5px] text-warn">{i.condition_notes}</div>}
                    </td>
                    <td className="text-ink-soft">{CATEGORY_LABEL[i.category]}</td>
                    <td className="c"><Grade g={i.grade} /></td>
                    <td className="text-[12.5px] text-ink-soft">{i.serial_number || "—"}</td>
                    {seeCost && <td className="r num text-ink-soft">{rs(Number(i.cost_price))}</td>}
                    <td className="r num font-semibold">{rs(Number(i.selling_price))}</td>
                    <td className={cx("r num", i.stock_type === "BULK_QTY" && i.quantity <= i.min_quantity && "font-semibold text-danger")}>{i.quantity}</td>
                    <td><StatusBadge status={i.status} quantity={i.quantity} bulk={i.stock_type === "BULK_QTY"} /></td>
                    <td className="r whitespace-nowrap">
                      {canEdit && i.status !== "SOLD" && <button className="btn btn-ghost btn-sm" onClick={() => openEdit(i)}>Edit</button>}
                      <button className="btn btn-ghost btn-sm" onClick={() => printLabels([i])} aria-label={`Print label for ${i.sku}`}><IconPrinter size={15} /></button>
                      {canEdit && i.status === "IN_STOCK" && (i.stock_type === "INDIVIDUAL" || i.quantity > 0) && (
                        <button className="btn btn-ghost btn-sm text-danger" onClick={() => { setDamageItem(i); setDmg({ reason: "", qty: "1", disposition: "SCRAP" }); }}
                          aria-label={`Report damage on ${i.sku}`}><IconWrench size={15} /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {items.length > limit && (
              <div className="border-t border-line-soft p-3 text-center">
                <button className="btn btn-outline btn-sm" onClick={() => setLimit(l => l + 200)}>Show more ({items.length - limit} left)</button>
              </div>
            )}
          </div>
        )}
      </Panel>

      <Modal open={formOpen} onClose={() => setFormOpen(false)} width={760}
        title={editing ? `Edit ${editing.sku}` : "Add item to stock"}
        footer={<>
          <button className="btn btn-outline" onClick={() => setFormOpen(false)}>Cancel</button>
          <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : editing ? "Save changes" : "Add to stock"}</button>
        </>}>
        {editing && <p className="mb-4 rounded-[6px] bg-paper px-3 py-2 text-[13px] text-ink-soft">{sourceText(editing)}</p>}
        {!editing && <p className="mb-4 text-[13px] text-muted">Use this for opening stock or corrections. To record what you paid a supplier or customer, use <Link className="text-leaf underline" href="/purchase">New purchase</Link>.</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Category">
            <select className="input" value={form.category} onChange={e => sf("category", e.target.value)}>
              {CATEGORIES.filter(c => !editing || c.individual === editIndividual).map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Brand" required><input className="input" value={form.brand} onChange={e => sf("brand", e.target.value)} placeholder="Dell, HP, Lenovo" /></Field>
          <Field label="Model" required><input className="input" value={form.model_name} onChange={e => sf("model_name", e.target.value)} placeholder="Latitude 5490" /></Field>
          <Field label="Specs summary" className="sm:col-span-2"><input className="input" value={form.specs_summary} onChange={e => sf("specs_summary", e.target.value)} placeholder="i5 8th gen, 8 GB, 256 GB SSD" /></Field>
          <Field label="HSN code" hint={`Default ${DEFAULT_HSN[form.category]}`}><input className="input" value={form.hsn_code} onChange={e => sf("hsn_code", e.target.value)} /></Field>

          {editIndividual ? <>
            <Field label="Serial number"><input className="input" value={form.serial_number} onChange={e => sf("serial_number", e.target.value)} /></Field>
            <Field label="Grade">
              <select className="input" value={form.grade} onChange={e => sf("grade", e.target.value)}>
                <option value="A">A: Excellent</option><option value="B">B: Good</option><option value="C">C: Fair</option>
              </select>
            </Field>
            <Field label="Processor"><input className="input" value={form.processor} onChange={e => sf("processor", e.target.value)} /></Field>
            <Field label="RAM"><input className="input" value={form.ram_size} onChange={e => sf("ram_size", e.target.value)} /></Field>
            <Field label="Storage"><input className="input" value={form.storage} onChange={e => sf("storage", e.target.value)} /></Field>
            <Field label="Screen"><input className="input" value={form.display_size} onChange={e => sf("display_size", e.target.value)} /></Field>
            <Field label="Operating system"><input className="input" value={form.operating_system} onChange={e => sf("operating_system", e.target.value)} /></Field>
          </> : <>
            <Field label="Quantity" required><input type="number" min={0} className="input num" value={form.quantity} onChange={e => sf("quantity", e.target.value)} /></Field>
            <Field label="Low-stock alert at"><input type="number" min={0} className="input num" value={form.min_quantity} onChange={e => sf("min_quantity", e.target.value)} /></Field>
          </>}

          <Field label="Cost price" required><MoneyInput value={form.cost_price} onChange={v => sf("cost_price", v)} /></Field>
          <Field label="Selling price" required><MoneyInput value={form.selling_price} onChange={v => sf("selling_price", v)} /></Field>
          <div className="flex items-end pb-2 text-[13px]">
            {Number(form.cost_price) > 0 && Number(form.selling_price) > 0 && (
              <span className={Number(form.selling_price) >= Number(form.cost_price) ? "text-leaf" : "text-danger"}>
                Margin <span className="num font-semibold">{rs(Number(form.selling_price) - Number(form.cost_price))}</span>
              </span>
            )}
          </div>
          <Field label="Condition notes" className="sm:col-span-3"><input className="input" value={form.condition_notes} onChange={e => sf("condition_notes", e.target.value)} placeholder="Minor scratches on lid, battery 80%" /></Field>
        </div>
      </Modal>

      <Modal open={!!historyOf} onClose={() => setHistoryOf(null)} title={`History: ${historyOf?.sku ?? ""}`} width={640}>
        {historyOf && <ItemHistory id={historyOf.id} seeCost={seeCost} />}
      </Modal>

      <Modal open={!!damageItem} onClose={() => setDamageItem(null)} title={`Report damage: ${damageItem?.sku ?? ""}`}
        footer={<>
          <button className="btn btn-outline" onClick={() => setDamageItem(null)}>Cancel</button>
          <button className="btn btn-danger" onClick={submitDamage}>Move out of stock</button>
        </>}>
        {damageItem && (
          <div className="space-y-3">
            <p className="text-[13.5px]"><strong>{damageItem.brand} {damageItem.model_name}</strong> <span className="text-muted">({CATEGORY_LABEL[damageItem.category]})</span></p>
            {damageItem.stock_type === "BULK_QTY" && (
              <Field label="How many units" hint={`${damageItem.quantity} in stock. Only these units leave stock.`}>
                <input type="number" min={1} max={damageItem.quantity} className="input num w-32" value={dmg.qty} onChange={e => setDmg(d => ({ ...d, qty: e.target.value }))} />
              </Field>
            )}
            <Field label="What is wrong" required><input className="input" value={dmg.reason} onChange={e => setDmg(d => ({ ...d, reason: e.target.value }))} placeholder="Dead on arrival, cracked screen" /></Field>
            <Field label="What happens next">
              <Segmented value={dmg.disposition} onChange={v => setDmg(d => ({ ...d, disposition: v }))}
                options={[{ value: "SCRAP", label: "Write off" }, { value: "REPAIR", label: "Send for repair" }]} />
            </Field>
            <p className="text-[12.5px] text-muted">
              {dmg.disposition === "SCRAP"
                ? <>Loss at cost: <span className="num">{rs(Number(damageItem.cost_price) * (damageItem.stock_type === "BULK_QTY" ? Number(dmg.qty) || 1 : 1))}</span>. You can still restore it from Returns &amp; damage.</>
                : "It will show under Returns & damage until you restore it to stock."}
            </p>
          </div>
        )}
      </Modal>
      {status === "RESERVED" && items.length > 0 && <p className="mt-3 text-[12.5px] text-muted">Reserved units are held for advance bookings. <Link href="/bookings" className="text-leaf underline">See bookings</Link></p>}
    </div>
  );
}

// ── Item history: where it came from and everything that happened to it ──

type History = Item & {
  order_items: {
    id: string; quantity: number; line_total: string; fromReturn: { createdAt: string } | null;
    order: { id: string; invoice_no: string; createdAt: string; customer: { name: string; phone: string | null } };
  }[];
  damage_logs: { id: string; quantity: number; reason: string; disposition: string; resolved_at: string | null; createdAt: string }[];
  return_items: { id: string; quantity: number; return: { createdAt: string; resolution: string; reason: string } }[];
};

const RESOLUTION: Record<string, string> = { REPLACED: "Returned and replaced", REFUNDED: "Returned and refunded", DAMAGED: "Returned faulty, refunded" };

function ItemHistory({ id, seeCost }: { id: string; seeCost: boolean }) {
  const { data: h } = useApi<History>(`/api/items/${id}`);
  if (!h) return <Loading />;
  const bp = h.bulk_purchase;
  const events: { at: string; title: React.ReactNode; detail?: React.ReactNode; tone?: string }[] = [
    {
      at: bp?.date ?? h.createdAt,
      title: h.bought_from ? <>Bought back from {h.bought_from.name}</> : bp ? <>Purchased from {bp.company?.name ?? bp.supplier_name ?? bp.supplier?.name ?? "supplier"}</> : "Added to stock",
      detail: <>{seeCost && <>Cost <span className="num">{rs(Number(h.cost_price))}</span></>}{h.bought_from?.phone ? `${seeCost ? ", s" : "S"}eller phone ${h.bought_from.phone}` : ""}</>,
    },
    ...h.order_items.map(li => {
      const bill = <a className="num text-leaf underline" href={`/api/orders/${li.order.id}/invoice`} target="_blank" rel="noreferrer">{li.order.invoice_no}</a>;
      return {
        // A replacement unit is added to the original bill on the day it was given
        at: li.fromReturn?.createdAt ?? li.order.createdAt,
        title: li.fromReturn
          ? <>Given as a replacement on {bill} to {li.order.customer.name}</>
          : <>Sold on {bill} to {li.order.customer.name}</>,
        detail: <>
          {li.quantity > 1 ? `${li.quantity} units, ` : ""}
          {li.fromReturn ? (li.quantity > 1 ? "no charge" : "No charge") : <span className="num">{rs(li.line_total)}</span>}
          {li.order.customer.phone ? `, ${li.order.customer.phone}` : ""}
        </>,
        tone: "text-leaf",
      };
    }),
    ...h.return_items.map(r => ({
      at: r.return.createdAt,
      title: RESOLUTION[r.return.resolution] ?? "Returned",
      detail: <>{r.quantity > 1 ? `${r.quantity} units. ` : ""}{r.return.reason}</>,
      tone: "text-bank",
    })),
    ...h.damage_logs.flatMap(d => [
      { at: d.createdAt, title: d.disposition === "REPAIR" ? "Sent for repair" : "Marked damaged", detail: <>{d.quantity > 1 ? `${d.quantity} units. ` : ""}{d.reason}</>, tone: "text-danger" },
      ...(d.resolved_at ? [{ at: d.resolved_at, title: "Back in stock", detail: undefined, tone: "text-leaf" }] : []),
    ]),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[13.5px]">
        <SkuTag sku={h.sku} /><span className="font-semibold">{h.brand} {h.model_name}</span>{h.grade && <Grade g={h.grade} />}
        <StatusBadge status={h.status} quantity={h.quantity} bulk={h.stock_type === "BULK_QTY"} />
        {h.serial_number && <span className="text-muted">Serial {h.serial_number}</span>}
      </div>
      <ol className="relative space-y-4 border-l-2 border-line-soft pl-5">
        {events.map((e, i) => (
          <li key={i} className="relative">
            <span className={cx("absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white bg-current", e.tone ?? "text-ink-soft")} aria-hidden />
            <p className="text-[12px] text-muted">{fmtDate(e.at, true)}</p>
            <p className="font-medium">{e.title}</p>
            {e.detail && <p className="text-[13px] text-ink-soft">{e.detail}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}
