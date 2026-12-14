"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  EmptyState, Field, Grade, Loading, MoneyInput, PageHeader, Panel, Segmented, SkuTag, StatusBadge, cx, fmtDate, rs, useUI,
} from "@/components/ui";
import { api, errorText } from "@/lib/api-client";
import { useApi } from "@/components/useApi";
import { CATEGORY_LABEL } from "@/lib/catalog";
import { MODE_LABEL } from "@/lib/money";
import { WARRANTY_OPTIONS, normalizeSerial, shortDate, type WarrantyState } from "@/lib/item-text";
import { IconPrinter } from "@/components/icons";

type Item = { id: string; sku: string; brand: string; model_name: string; category: string; stock_type: string; grade: string | null; status: string; quantity: number; cost_price: string; selling_price: string };
type Warranty = { period: string | null; until: string | null; text: string; state: WarrantyState };
type Bill = {
  orderId: string; invoice_no: string; customer: string; phone: string | null; createdAt: string; sold: number; returned: number; returnable: number; paidPerUnit: number; balanceDue: number;
  serial: string | null; needsSerial: boolean; warranty: Warranty | null;
};
type DamageRow = { kind: "item" | "log"; id: string; item: Item; quantity: number; status: string; reason: string | null; since: string };
type ReturnRow = {
  id: string; createdAt: string; reason: string; resolution: string; refund_amount: string | null; refund_mode: string | null;
  order: { invoice_no: string; customer: { name: string } }; replacement: { sku: string } | null; serial_note: string | null;
  items: { quantity: number; serial_received: string | null; serial_matched: boolean | null; item: { sku: string; brand: string; model_name: string } }[];
};
type Tab = "return" | "damage" | "history";
type Resolution = "REPLACED" | "REFUNDED" | "DAMAGED";
type RefundMode = "CASH" | "GPAY" | "BANK" | "CREDIT";

const RES_LABEL: Record<string, string> = { REPLACED: "Replaced", REFUNDED: "Refunded", DAMAGED: "Faulty, refunded" };

/** The end date a replacement can keep: the bill's warranty end date, unless it was sold with none. */
const carriedEnd = (b: Bill) => (b.warranty?.until && b.warranty.period !== "NONE" ? b.warranty.until : null);
/** The replacement's warranty unless the counter picks another: the rest of the original warranty,
 *  No warranty when the unit was sold with none, else "" (the Settings default for its category). */
const replacementDefault = (b: Bill) => (carriedEnd(b) ? "REST" : b.warranty?.period === "NONE" ? "NONE" : "");

export default function ReturnsPage() {
  const [tab, setTab] = useState<Tab>("return");
  return (
    <div>
      <PageHeader title="Returns & damage" description="Take back a sold item, swap it, or refund it. Track faulty and under-repair stock." />
      <div className="mb-5">
        <Segmented value={tab} onChange={setTab} ariaLabel="Section"
          options={[{ value: "return", label: "Return an item" }, { value: "damage", label: "Damaged & repair" }, { value: "history", label: "Past returns" }]} />
      </div>
      {tab === "return" && <Suspense fallback={<Loading />}><ReturnTab onDone={() => setTab("history")} /></Suspense>}
      {tab === "damage" && <DamageTab />}
      {tab === "history" && <HistoryTab />}
    </div>
  );
}

function ReturnTab({ onDone }: { onDone: () => void }) {
  const { toast } = useUI();
  // Opened from a bill: /returns?sku=ITEM-0001&invoice=INV-0001
  const sp = useSearchParams();
  const [initial] = useState(() => ({ sku: sp.get("sku") ?? "", invoice: sp.get("invoice") }));
  const [sku, setSku] = useState(initial.sku);
  const [found, setFound] = useState<{ item: Item; bills: Bill[] } | null>(null);
  const [bill, setBill] = useState<Bill | null>(null);
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("");
  const [resolution, setResolution] = useState<Resolution>("REFUNDED");
  const [refund, setRefund] = useState("");
  const [mode, setMode] = useState<RefundMode>("CASH");
  const [replacementSku, setReplacementSku] = useState("");
  const [replacementSerial, setReplacementSerial] = useState("");
  const [replacementWarranty, setReplacementWarranty] = useState(""); // "" = the Settings default
  const [swapped, setSwapped] = useState<{ text: string; orderId: string } | null>(null); // last replacement, to print its bill
  const [serial, setSerial] = useState(""); // read off the machine brought back
  const [serialNote, setSerialNote] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const pickBill = useCallback((b: Bill) => {
    setBill(b); setQty("1"); setRefund(String(b.paidPerUnit)); setMode("CASH"); setSerial(""); setSerialNote("");
    setReplacementWarranty(replacementDefault(b));
  }, []);

  // Is this the unit that was sold on the bill?
  const typedSerial = normalizeSerial(serial);
  const serialMatches = !!typedSerial && typedSerial === bill?.serial;
  const needsReason = !!bill?.needsSerial && !!typedSerial && !serialMatches;

  const fetchItem = useCallback((code: string, invoice?: string | null) => {
    api<{ item: Item; bills: Bill[] }>(`/api/returns?sku=${encodeURIComponent(code)}`).then(res => {
      setFound(res);
      const preferred = res.bills.find(b => b.invoice_no === invoice) ?? (res.bills.length === 1 ? res.bills[0] : null);
      if (preferred) pickBill(preferred);
    }, e => toast(errorText(e), "error"));
  }, [toast, pickBill]);

  function lookup(code: string) {
    const s = code.trim().toUpperCase();
    if (!s) return;
    setFound(null); setBill(null); setSwapped(null);
    fetchItem(s);
  }

  useEffect(() => {
    if (initial.sku) fetchItem(initial.sku.trim().toUpperCase(), initial.invoice);
  }, [initial, fetchItem]);

  const n = Math.max(1, Math.floor(Number(qty) || 1));
  function changeQty(v: string) {
    setQty(v);
    if (bill) setRefund(String(Math.round(bill.paidPerUnit * Math.max(1, Math.floor(Number(v) || 1)) * 100) / 100));
  }

  async function submit() {
    if (!found || !bill) return;
    if (!reason.trim()) return toast("Enter why it is being returned", "error");
    if (n > bill.returnable) return toast(`Only ${bill.returnable} can be returned on this bill`, "error");
    if (bill.needsSerial && !typedSerial) return toast("Scan or type the serial number on the machine", "error");
    if (needsReason && !serialNote.trim()) return toast("The serial number doesn't match the bill. Write why you are accepting it", "error");
    if (resolution === "REPLACED" && !replacementSku.trim()) return toast("Scan the replacement SKU", "error");
    const amount = Number(refund) || 0;
    if (resolution !== "REPLACED" && mode === "CREDIT" && amount > bill.balanceDue) return toast(`Only ${rs(bill.balanceDue)} is due on this bill. Refund the rest in cash.`, "error");
    setBusy(true);
    try {
      await api("/api/returns", {
        body: {
          orderId: bill.orderId, reason, resolution, items: [{ itemId: found.item.id, quantity: n, serial: bill.needsSerial ? serial : undefined }],
          ...(resolution === "REPLACED"
            ? { replacementSku, replacementSerial: replacementSerial.trim() || undefined, replacementWarranty: replacementWarranty || undefined }
            : { refund_amount: amount, refund_mode: mode }),
          serial_note: needsReason ? serialNote : undefined,
          notes,
        },
      });
      setFound(null); setBill(null); setSku(""); setReason(""); setNotes(""); setReplacementSku(""); setReplacementSerial(""); setResolution("REFUNDED");
      if (resolution === "REPLACED") {
        // Stay here so the bill, which now lists the replacement, can be printed for the customer.
        setSwapped({ text: `${found.item.sku} swapped for ${replacementSku.trim().toUpperCase()}. The replacement is on ${bill.invoice_no}.`, orderId: bill.orderId });
      } else {
        toast(`Return saved. ${rs(amount)} ${mode === "CREDIT" ? "adjusted against dues" : "refunded"}.`);
        onDone();
      }
    } catch (e) { toast(errorText(e), "error"); }
    setBusy(false);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-5">
        {swapped && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] bg-leaf-tint px-4 py-3">
            <p className="text-[13.5px] font-semibold text-leaf-dark">{swapped.text}</p>
            <a className="btn btn-dark btn-sm" href={`/api/orders/${swapped.orderId}/invoice`} target="_blank" rel="noreferrer"><IconPrinter size={15} /> Print bill</a>
          </div>
        )}
        <Panel>
          <label className="label" htmlFor="ret-sku">Scan or type the SKU of the item coming back</label>
          <input id="ret-sku" className="scan" value={sku} autoFocus placeholder="ITEM-0001"
            onChange={e => setSku(e.target.value)} onKeyDown={e => { if (e.key === "Enter") lookup(sku); }} />
        </Panel>

        {found && (
          <Panel title="Item">
            <div className="flex flex-wrap items-center gap-3">
              <SkuTag sku={found.item.sku} />
              <span className="font-semibold">{found.item.brand} {found.item.model_name}</span>
              <Grade g={found.item.grade} />
              <span className="text-ink-soft">{CATEGORY_LABEL[found.item.category]}</span>
              <StatusBadge status={found.item.status} quantity={found.item.quantity} bulk={found.item.stock_type === "BULK_QTY"} />
            </div>
          </Panel>
        )}

        {found && (
          <Panel flush title="Which bill is it from?">
            {!found.bills.length ? (
              <EmptyState title="No bill to return against">This item has not been sold, or everything sold has already been returned.</EmptyState>
            ) : (
              <table className="table">
                <thead><tr><th /><th>Invoice</th><th>Customer</th><th className="r">Sold</th><th className="r">Can return</th><th className="r">Paid per unit</th></tr></thead>
                <tbody>
                  {found.bills.map(b => (
                    <tr key={b.orderId} className={cx("cursor-pointer", bill?.orderId === b.orderId && "bg-leaf-tint")} onClick={() => pickBill(b)}>
                      <td><input type="radio" name="bill" checked={bill?.orderId === b.orderId} onChange={() => pickBill(b)} aria-label={b.invoice_no} /></td>
                      <td>
                        <div className="num font-semibold">{b.invoice_no}</div>
                        <div className="text-[12px] text-muted">{fmtDate(b.createdAt)}</div>
                        {b.warranty && <WarrantyShort w={b.warranty} />}
                      </td>
                      <td>{b.customer}{b.phone && <div className="text-[12px] text-muted">{b.phone}</div>}</td>
                      <td className="r num">{b.sold}</td>
                      <td className="r num">{b.returnable}</td>
                      <td className="r num">{rs(b.paidPerUnit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        )}
      </div>

      <aside className="lg:sticky lg:top-5 lg:self-start">
        <Panel title="Return details">
          {!bill ? <p className="text-[13.5px] text-muted">Scan an item and choose its bill to continue.</p> : (
            <div className="space-y-3">
              {bill.warranty && <WarrantyNote w={bill.warranty} />}
              {bill.needsSerial && <>
                <Field label="Serial number on the machine" required
                  hint={bill.serial ? <>Sold with <span className="num font-semibold text-ink">{bill.serial}</span></> : "No serial number was recorded when this was sold."}>
                  <input className="input num uppercase" value={serial} onChange={e => setSerial(e.target.value)} placeholder="Scan the sticker under the machine" />
                </Field>
                {typedSerial && (serialMatches
                  ? <p className="text-[13px] font-semibold text-leaf">Matches the bill.</p>
                  : <p className="rounded-[6px] bg-danger-tint px-3 py-2 text-[13px] font-semibold text-danger">
                      {bill.serial ? `Does not match the bill. It was sold with ${bill.serial}.` : "Can't be checked: the bill has no serial number."}
                    </p>)}
                {needsReason && (
                  <Field label="Why are you accepting it?" required hint="Saved with the return and shown in the activity log.">
                    <textarea className="input" rows={2} value={serialNote} onChange={e => setSerialNote(e.target.value)} placeholder="Motherboard replaced by HP service, serial changed" />
                  </Field>
                )}
              </>}
              {bill.returnable > 1 && (
                <Field label="Quantity returned" hint={`Up to ${bill.returnable}`}>
                  <input type="number" min={1} max={bill.returnable} className="input num w-28" value={qty} onChange={e => changeQty(e.target.value)} />
                </Field>
              )}
              <Field label="Reason" required><input className="input" value={reason} onChange={e => setReason(e.target.value)} placeholder="Display flickering, customer changed mind" /></Field>
              <Field label="What are you doing">
                <Segmented value={resolution} onChange={setResolution}
                  options={[{ value: "REFUNDED", label: "Refund" }, { value: "REPLACED", label: "Replace" }, { value: "DAMAGED", label: "Faulty" }]} />
              </Field>
              <p className="text-[12.5px] text-muted">
                {resolution === "REFUNDED" && (found?.item.stock_type === "BULK_QTY" ? "The units go back into stock." : "The item is kept aside as Returned. Check it, then restore it to stock from Damaged & repair.")}
                {resolution === "REPLACED" && "The returned item goes back into stock. The replacement is added to the same bill at no charge, with its own serial number and warranty."}
                {resolution === "DAMAGED" && "The item is faulty: it moves to damaged stock and the customer is refunded."}
              </p>
              {resolution === "REPLACED" ? (
                <>
                  <Field label="Replacement SKU" required><input className="input num uppercase" value={replacementSku} onChange={e => setReplacementSku(e.target.value)} placeholder="ITEM-0002" /></Field>
                  <Field label="Replacement's serial number" hint="Only if the replacement has no serial number recorded yet.">
                    <input className="input num uppercase" value={replacementSerial} onChange={e => setReplacementSerial(e.target.value)} />
                  </Field>
                  <Field label="Warranty on the replacement">
                    <select className="input" value={replacementWarranty} onChange={e => setReplacementWarranty(e.target.value)}>
                      {carriedEnd(bill)
                        ? <option value="REST">Rest of the original warranty ({bill.warranty?.state.kind === "ended" ? "ended" : "until"} {shortDate(carriedEnd(bill)!)})</option>
                        : bill.warranty?.period !== "NONE" && <option value="">Settings default for its category</option>}
                      {WARRANTY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.value === "NONE" ? "No warranty" : `${o.label} from today`}</option>)}
                    </select>
                  </Field>
                </>
              ) : <>
                <Field label="Refund amount" hint={`Customer paid ${rs(bill.paidPerUnit)} per unit including GST`}>
                  <MoneyInput value={refund} onChange={setRefund} />
                </Field>
                <Field label="Refund by">
                  <Segmented value={mode} onChange={setMode}
                    options={[{ value: "CASH", label: "Cash" }, { value: "GPAY", label: "UPI" }, { value: "BANK", label: "Bank" },
                      ...(bill.balanceDue > 0 ? [{ value: "CREDIT" as const, label: "Adjust dues" }] : [])]} />
                </Field>
                {mode === "CREDIT" && <p className="text-[12.5px] text-muted">Reduces the {rs(bill.balanceDue)} the customer owes on this bill. No money is paid out.</p>}
              </>}
              <Field label="Notes"><input className="input" value={notes} onChange={e => setNotes(e.target.value)} /></Field>
              <button className="btn btn-primary w-full" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save return"}</button>
            </div>
          )}
        </Panel>
      </aside>
    </div>
  );
}

/** One line under the invoice in the list of bills. */
function WarrantyShort({ w }: { w: Warranty }) {
  const s = w.state;
  if (s.kind === "unknown") return null;
  if (s.kind === "none") return <div className="text-[12px] font-semibold text-danger">No warranty</div>;
  if (s.kind === "ended") return <div className="text-[12px] font-semibold text-danger">Warranty ended {shortDate(s.until)}</div>;
  return <div className="text-[12px] text-ink-soft">Warranty until {shortDate(s.until)}</div>;
}

/** The warranty on the chosen bill: red once it has ended or when none was given. */
function WarrantyNote({ w }: { w: Warranty }) {
  const s = w.state;
  if (s.kind === "unknown") return <p className="text-[13px] text-muted">No warranty was recorded on this bill.</p>;
  const bad = s.kind === "none" || s.kind === "ended";
  return (
    <p className={cx("rounded-[6px] px-3 py-2 text-[13px] font-semibold", bad ? "bg-danger-tint text-danger" : "bg-leaf-tint text-leaf-dark")}>
      {s.kind === "none" && "Sold with no warranty."}
      {s.kind === "ended" && `Warranty ended on ${shortDate(s.until)}, ${s.daysAgo} ${s.daysAgo === 1 ? "day" : "days"} ago.`}
      {s.kind === "active" && `${w.text}. ${s.daysLeft === 0 ? "Today is the last day." : `${s.daysLeft} ${s.daysLeft === 1 ? "day" : "days"} left.`}`}
    </p>
  );
}

function DamageTab() {
  const { toast, confirm } = useUI();
  const { data: rows, reload: load } = useApi<DamageRow[]>("/api/damage");

  async function restore(r: DamageRow) {
    const ok = await confirm({
      title: `Put ${r.item.sku} back on sale?`,
      body: <>{r.quantity > 1 || r.kind === "log" ? <><span className="num">{r.quantity}</span> unit{r.quantity === 1 ? "" : "s"} of </> : null}{r.item.brand} {r.item.model_name} will be back in stock. Do this once it is repaired or checked.</>,
      confirmLabel: "Restore to stock",
    });
    if (!ok) return;
    try { await api("/api/damage", { method: "PATCH", body: { kind: r.kind, id: r.id } }); toast(`${r.item.sku} is back in stock`); load(); }
    catch (e) { toast(errorText(e), "error"); }
  }

  const loss = (rows ?? []).filter(r => r.status === "DAMAGED").reduce((a, r) => a + Number(r.item.cost_price) * r.quantity, 0);

  return (
    <div className="space-y-3">
      <Panel flush>
        {!rows ? <Loading /> : !rows.length ? (
          <EmptyState title="Nothing damaged or under repair">Report damage from the Inventory page. Faulty returns also show up here.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table min-w-[760px]">
              <thead><tr><th>SKU</th><th>Item</th><th className="r">Qty</th><th>Status</th><th>Reason</th><th>Since</th><th className="r">Cost</th><th /></tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.kind + r.id}>
                    <td><SkuTag sku={r.item.sku} /></td>
                    <td className="font-medium">{r.item.brand} {r.item.model_name}</td>
                    <td className="r num">{r.quantity}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="max-w-[240px] truncate text-ink-soft" title={r.reason ?? ""}>{r.reason || "—"}</td>
                    <td className="whitespace-nowrap text-ink-soft">{fmtDate(r.since)}</td>
                    <td className="r num">{rs(Number(r.item.cost_price) * r.quantity)}</td>
                    <td className="r"><button className="btn btn-outline btn-sm" onClick={() => restore(r)}>Restore to stock</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {loss > 0 && <p className="text-[12.5px] text-muted">Stock written off as damaged, at cost: <span className="num font-semibold text-danger">{rs(loss)}</span></p>}
    </div>
  );
}

function HistoryTab() {
  const { data: rows } = useApi<ReturnRow[]>("/api/returns");
  return (
    <Panel flush>
      {!rows ? <Loading /> : !rows.length ? <EmptyState title="No returns yet" /> : (
        <div className="overflow-x-auto">
          <table className="table min-w-[820px]">
            <thead><tr><th>Date</th><th>Invoice</th><th>Items</th><th>Outcome</th><th className="r">Refund</th><th>Reason</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap text-ink-soft">{fmtDate(r.createdAt)}</td>
                  <td><div className="num font-semibold">{r.order.invoice_no}</div><div className="text-[12px] text-muted">{r.order.customer.name}</div></td>
                  <td>{r.items.map(i => <div key={i.item.sku}><SkuTag sku={i.item.sku} /> <span className="text-[12.5px]">{i.item.brand} {i.item.model_name}{i.quantity > 1 ? ` ×${i.quantity}` : ""}</span></div>)}</td>
                  <td>{RES_LABEL[r.resolution] ?? r.resolution}{r.replacement && <div className="text-[12px] text-muted">with {r.replacement.sku}</div>}</td>
                  <td className="r num">{Number(r.refund_amount) > 0 ? <>{rs(r.refund_amount)}<div className="text-[12px] text-muted">{r.refund_mode === "CREDIT" ? "Adjusted in dues" : MODE_LABEL[r.refund_mode ?? ""]}</div></> : "—"}</td>
                  <td className="max-w-[260px] text-ink-soft">
                    {r.reason}
                    {r.items.filter(i => i.serial_matched === false).map(i => (
                      <div key={i.item.sku} className="mt-1 text-[12px] font-semibold text-danger">
                        Serial {i.serial_received} did not match the bill{r.serial_note ? `. Accepted because: ${r.serial_note}` : ""}
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
