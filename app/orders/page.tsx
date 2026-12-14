"use client";
import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  EmptyState, Field, Loading, Modal, ModeBadge, MoneyInput, PageHeader, Panel, PayStatus, Segmented, SkuTag, Stat,
  MODE_OPTIONS, cx, fmtDate, rs, useUI,
} from "@/components/ui";
import { IconDownload, IconPlus, IconPrinter } from "@/components/icons";
import { api, errorText } from "@/lib/api-client";
import { useApi } from "@/components/useApi";
import { localDateString } from "@/lib/dates";
import { MODE_LABEL } from "@/lib/money";
import { useAccess } from "@/components/useAccess";
import { firstReturnableLine } from "@/lib/replacements";

type Money = { total: number; paid: number; refunds: number; creditNotes: number; balance: number; status: "PAID" | "PARTIAL" | "DUE" };
type Order = {
  id: string; invoice_no: string; createdAt: string; total: string; payment_type: string; payment_ref: string | null;
  is_gst: boolean; buyer_gst: string | null; gst_amount: string | null; due_date: string | null; notes: string | null;
  customer: { name: string; phone: string | null };
  company: { name: string } | null;
  order_items: {
    id: string; itemId: string; quantity: number; unit_price: string; discount: string; line_total: string; fromReturnId: string | null; // set on a replacement unit's line
    item: { sku: string; brand: string; model_name: string };
  }[];
  payments: { id: string; amount: string; mode: string; reference: string | null; note: string | null; date: string }[];
  returns: { id: string; createdAt: string; reason: string; resolution: string; refund_amount: string | null; refund_mode: string | null;
    items: { itemId: string; quantity: number; item: { sku: string; brand: string; model_name: string } }[]; replacement: { sku: string } | null }[];
  booking: { id: string; booking_no: string } | null;
  money: Money; profit: number; subtotal: number;
};

type View = "all" | "due" | "paid";

/** Returns, opened on the first unit the customer can still return from this bill (after a
 *  replacement, the replacement rather than the unit it replaced). Null when everything came back. */
function returnHref(o: Order): string | null {
  const li = firstReturnableLine(o);
  return li ? `/returns?invoice=${encodeURIComponent(o.invoice_no)}&sku=${encodeURIComponent(li.item.sku)}` : null;
}

const RESOLUTION: Record<string, string> = { REPLACED: "Replaced", REFUNDED: "Refunded", DAMAGED: "Damaged, refunded" };

function daysAgo(n: number) {
  const d = new Date(); d.setDate(d.getDate() - n); return localDateString(d);
}

export default function OrdersPage() {
  return <Suspense fallback={<Loading />}><Orders /></Suspense>;
}

function Orders() {
  const { toast } = useUI();
  const access = useAccess();
  // Linked from the dashboard and day closing: /orders?view=due
  const initialView = useSearchParams().get("view");
  const [view, setView] = useState<View>(initialView === "due" || initialView === "paid" ? initialView : "all");
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(localDateString());
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const [paying, setPaying] = useState<Order | null>(null);
  const [pay, setPay] = useState({ amount: "", mode: "CASH" as "CASH" | "GPAY" | "BANK", reference: "", date: localDateString() });
  const [savingPay, setSavingPay] = useState(false);

  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const business = useApi<{ business_name: string }>("/api/settings").data?.business_name ?? "";

  const params = new URLSearchParams();
  // Dues are shown across all dates: an old unpaid bill is exactly what you need to see
  if (view !== "due") { if (from) params.set("from", from); if (to) params.set("to", to); }
  if (view !== "all") params.set("status", view);
  if (debounced) params.set("q", debounced);
  const { data, loading, reload: load } = useApi<Order[]>("/api/orders?" + params.toString());
  const orders = useMemo(() => data ?? [], [data]);

  const totals = useMemo(() => orders.reduce((a, o) => ({
    sales: a.sales + o.money.total - o.money.refunds,
    received: a.received + o.money.paid,
    due: a.due + o.money.balance,
    profit: a.profit + o.profit,
  }), { sales: 0, received: 0, due: 0, profit: 0 }), [orders]);

  function openPay(o: Order) {
    setPaying(o);
    setPay({ amount: String(o.money.balance), mode: "CASH", reference: "", date: localDateString() });
  }

  async function receive() {
    if (!paying) return;
    const amount = Number(pay.amount);
    if (!(amount > 0)) return toast("Enter the amount received", "error");
    if (amount > paying.money.balance) return toast(`That is more than the balance of ${rs(paying.money.balance)}`, "error");
    if (pay.mode === "GPAY" && !pay.reference.trim()) return toast("Enter the UPI transaction ID", "error");
    setSavingPay(true);
    try {
      await api(`/api/orders/${paying.id}/payments`, { body: { amount, mode: pay.mode, reference: pay.reference, date: pay.date } });
      toast(`${rs(amount)} received against ${paying.invoice_no}`);
      setPaying(null);
      load();
    } catch (e) { toast(errorText(e), "error"); }
    setSavingPay(false);
  }

  function reminderLink(o: Order) {
    const phone = (o.customer.phone ?? "").replace(/\D/g, "").slice(-10);
    if (phone.length !== 10) return null;
    const text = `Hello ${o.customer.name}, this is a reminder that ${rs(o.money.balance)} is pending on invoice ${o.invoice_no} dated ${fmtDate(o.createdAt)}${o.due_date ? `, due on ${fmtDate(o.due_date)}` : ""}. Thank you${business ? `, ${business}` : ""}.`;
    return `https://wa.me/91${phone}?text=${encodeURIComponent(text)}`;
  }

  const overdue = (o: Order) => o.money.balance > 0 && o.due_date && new Date(o.due_date) < new Date(localDateString() + "T00:00:00");

  return (
    <div>
      <PageHeader title="Bills & dues" description="Every sale, what has been paid, and what customers still owe you."
        actions={<>
          {access.can("money") && <a className="btn btn-outline" href={`/api/export/sales?from=${from}&to=${to}`}><IconDownload size={16} /> Export</a>}
          <Link className="btn btn-primary" href="/sale"><IconPlus size={16} /> New sale</Link>
        </>} />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={view === "due" ? "Bills with dues" : "Bills"} value={orders.length} />
        <Stat label="Sales after returns" value={rs(totals.sales)} />
        <Stat label="Received" value={rs(totals.received)} tone="good" />
        <Stat label="Still owed" value={rs(totals.due)} tone={totals.due > 0 ? "bad" : "default"} />
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Segmented value={view} onChange={setView} ariaLabel="Show"
          options={[{ value: "all", label: "All bills" }, { value: "due", label: "Dues pending" }, { value: "paid", label: "Fully paid" }]} />
        {view !== "due" && (
          <div className="flex items-center gap-2">
            <input type="date" className="input w-[150px]" aria-label="From" value={from} max={to} onChange={e => setFrom(e.target.value)} />
            <span className="text-muted">to</span>
            <input type="date" className="input w-[150px]" aria-label="To" value={to} min={from} onChange={e => setTo(e.target.value)} />
          </div>
        )}
        <input className="input max-w-[300px] flex-1" placeholder="Invoice no, customer, phone or company" value={q} onChange={e => setQ(e.target.value)} />
      </div>

      <Panel flush className={loading && data ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {!data ? <Loading /> : !orders.length ? (
          <EmptyState title={view === "due" ? "No pending dues" : "No bills in this period"}>
            {view === "due" ? "Every credit sale has been paid in full." : "Change the dates, or make a sale to see it here."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table min-w-[980px]">
              <thead><tr>
                <th>Invoice</th><th>Customer</th><th>Items</th><th className="r">Total</th><th className="r">Paid</th>
                <th className="r">Balance</th><th>Payment</th><th />
              </tr></thead>
              <tbody>
                {orders.map(o => (
                  <Fragment key={o.id}>
                    <tr className="cursor-pointer" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id}>
                      <td>
                        <div className="num font-semibold">{o.invoice_no}</div>
                        <div className="text-[12px] text-muted">{fmtDate(o.createdAt, true)}</div>
                      </td>
                      <td>
                        <div className="font-medium">{o.customer.name}</div>
                        <div className="text-[12px] text-muted">{[o.company?.name, o.customer.phone].filter(Boolean).join(", ")}</div>
                      </td>
                      <td className="max-w-[240px] truncate text-ink-soft">
                        {o.order_items.map(li => `${li.item.brand} ${li.item.model_name}${li.quantity > 1 ? ` ×${li.quantity}` : ""}${li.fromReturnId ? " (replacement)" : ""}`).join(", ")}
                      </td>
                      <td className="r num font-semibold">{rs(o.money.total)}</td>
                      <td className="r num text-ink-soft">{rs(o.money.paid)}</td>
                      <td className={cx("r num", o.money.balance > 0 ? "font-semibold text-danger" : "text-muted")}>
                        {o.money.balance > 0 ? rs(o.money.balance) : "—"}
                        {overdue(o) && <div className="text-[11.5px] font-medium">Overdue</div>}
                      </td>
                      <td><div className="flex flex-wrap gap-1"><ModeBadge mode={o.payment_type} /><PayStatus status={o.money.status} /></div></td>
                      <td className="r whitespace-nowrap" onClick={e => e.stopPropagation()}>
                        {o.money.balance > 0 && <button className="btn btn-primary btn-sm" onClick={() => openPay(o)}>Receive</button>}
                        <a className="btn btn-ghost btn-sm" href={`/api/orders/${o.id}/invoice`} target="_blank" rel="noreferrer" aria-label={`Invoice ${o.invoice_no}`}><IconPrinter size={15} /></a>
                      </td>
                    </tr>
                    {open === o.id && (
                      <tr>
                        <td colSpan={8} className="bg-paper/60 !p-0">
                          <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                            <div className="rounded-[8px] border border-line bg-white">
                              <table className="table">
                                <thead><tr><th>SKU</th><th>Item</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Discount</th><th className="r">Amount</th></tr></thead>
                                <tbody>
                                  {o.order_items.map(li => (
                                    <tr key={li.id}>
                                      <td><SkuTag sku={li.item.sku} /></td>
                                      <td>{li.item.brand} {li.item.model_name}{li.fromReturnId && <span className="text-muted"> (replacement)</span>}</td>
                                      <td className="r num">{li.quantity}</td>
                                      <td className="r num">{rs(li.unit_price)}</td>
                                      <td className="r num text-muted">{Number(li.discount) ? rs(li.discount) : "—"}</td>
                                      <td className="r num">{rs(li.line_total)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                              <dl className="space-y-1 border-t border-line-soft px-3 py-2.5 text-[13px]">
                                {o.is_gst && <div className="flex justify-between"><dt className="text-muted">GST{o.buyer_gst ? ` (buyer GSTIN ${o.buyer_gst})` : ""}</dt><dd className="num">{rs(o.gst_amount)}</dd></div>}
                                {access.can("see_costs") && <div className="flex justify-between"><dt className="text-muted">Margin on this bill</dt><dd className={cx("num", o.profit >= 0 ? "text-leaf" : "text-danger")}>{rs(o.profit)}</dd></div>}
                              </dl>
                            </div>
                            <div className="space-y-3 text-[13px]">
                              <div>
                                <p className="mb-1.5 font-semibold">Payments</p>
                                {!o.payments.length ? <p className="text-muted">Nothing received yet.</p> : (
                                  <ul className="space-y-1">
                                    {o.payments.map(p => (
                                      <li key={p.id} className="flex items-baseline justify-between gap-3">
                                        <span>{fmtDate(p.date)} <span className="text-muted">{MODE_LABEL[p.mode]}{p.reference ? `, ref ${p.reference}` : ""}{p.note ? `. ${p.note}` : ""}</span></span>
                                        <span className={cx("num", Number(p.amount) < 0 && "text-danger")}>{rs(p.amount)}</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                              {o.returns.length > 0 && (
                                <div>
                                  <p className="mb-1.5 font-semibold">Returns</p>
                                  <ul className="space-y-1.5">
                                    {o.returns.map(r => (
                                      <li key={r.id}>
                                        {fmtDate(r.createdAt)}: {r.items.map(i => `${i.item.sku}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}{" "}
                                        <span className="text-muted">{RESOLUTION[r.resolution] ?? r.resolution}{r.replacement ? ` with ${r.replacement.sku}` : ""}
                                          {Number(r.refund_amount) > 0 ? `, ${rs(r.refund_amount)} ${r.refund_mode === "CREDIT" ? "adjusted against dues" : `refunded by ${MODE_LABEL[r.refund_mode ?? ""] ?? "cash"}`}` : ""}. {r.reason}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {(o.due_date || o.notes || o.booking || o.payment_ref) && (
                                <dl className="space-y-1">
                                  {o.due_date && <div><dt className="inline text-muted">Due date: </dt><dd className={cx("inline", overdue(o) && "font-semibold text-danger")}>{fmtDate(o.due_date)}</dd></div>}
                                  {o.payment_ref && <div><dt className="inline text-muted">Reference: </dt><dd className="inline">{o.payment_ref}</dd></div>}
                                  {o.booking && <div><dt className="inline text-muted">From booking: </dt><dd className="inline num">{o.booking.booking_no}</dd></div>}
                                  {o.notes && <div><dt className="inline text-muted">Note: </dt><dd className="inline">{o.notes}</dd></div>}
                                </dl>
                              )}
                              <div className="flex flex-wrap gap-2 pt-1">
                                <a className="btn btn-outline btn-sm" href={`/api/orders/${o.id}/invoice`} target="_blank" rel="noreferrer"><IconPrinter size={15} /> Invoice</a>
                                {o.money.balance > 0 && reminderLink(o) && <a className="btn btn-outline btn-sm" href={reminderLink(o)!} target="_blank" rel="noreferrer">Send reminder on WhatsApp</a>}
                                {access.can("returns") && returnHref(o) && <Link className="btn btn-outline btn-sm" href={returnHref(o)!}>Return an item</Link>}
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {access.can("see_costs") && view !== "due" && orders.length > 0 && <p className="mt-3 text-[12.5px] text-muted">Margin for these bills: <span className="num">{rs(totals.profit)}</span>, before expenses.</p>}

      <Modal open={!!paying} onClose={() => setPaying(null)} title={`Receive payment: ${paying?.invoice_no ?? ""}`}
        footer={<>
          <button className="btn btn-outline" onClick={() => setPaying(null)}>Cancel</button>
          <button className="btn btn-primary" disabled={savingPay} onClick={receive}>{savingPay ? "Saving…" : "Record payment"}</button>
        </>}>
        {paying && (
          <div className="space-y-3">
            <p className="text-[13.5px]">{paying.customer.name} owes <strong className="num">{rs(paying.money.balance)}</strong> of <span className="num">{rs(paying.money.total)}</span>.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount received" required><MoneyInput value={pay.amount} onChange={v => setPay(p => ({ ...p, amount: v }))} autoFocus /></Field>
              <Field label="Date"><input type="date" className="input" value={pay.date} max={localDateString()} onChange={e => setPay(p => ({ ...p, date: e.target.value }))} /></Field>
            </div>
            <Field label="Received by"><Segmented value={pay.mode} onChange={m => setPay(p => ({ ...p, mode: m }))} options={MODE_OPTIONS} /></Field>
            {pay.mode !== "CASH" && (
              <Field label={pay.mode === "GPAY" ? "UPI transaction ID" : "Cheque or transfer reference"} required={pay.mode === "GPAY"}>
                <input className="input" value={pay.reference} onChange={e => setPay(p => ({ ...p, reference: e.target.value }))} />
              </Field>
            )}
            {Number(pay.amount) > 0 && Number(pay.amount) < paying.money.balance && (
              <p className="text-[12.5px] text-muted">Part payment. <span className="num">{rs(paying.money.balance - Number(pay.amount))}</span> will still be due.</p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
