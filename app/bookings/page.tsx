"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Badge, EmptyState, Field, Loading, Modal, MoneyInput, PageHeader, Panel, Segmented, SkuTag, Stat, MODE_OPTIONS, cx, fmtDate, rs, useUI,
} from "@/components/ui";
import { IconPlus } from "@/components/icons";
import { api, errorText } from "@/lib/api-client";
import { useApi } from "@/components/useApi";
import { localDateString } from "@/lib/dates";
import { MODE_LABEL } from "@/lib/money";
import { useAccess } from "@/components/useAccess";

type Mode = "CASH" | "GPAY" | "BANK";
type Booking = {
  id: string; booking_no: string; customer_name: string; phone: string | null; description: string; total_price: string;
  due_date: string | null; status: "OPEN" | "DELIVERED" | "CANCELLED"; notes: string | null; createdAt: string;
  item: { sku: string; brand: string; model_name: string } | null;
  payments: { id: string; amount: string; mode: string; reference: string | null; date: string }[];
  order: { id: string; invoice_no: string } | null;
  advance: number; balance: number;
};
type Filter = "OPEN" | "DELIVERED" | "CANCELLED" | "ALL";

const BLANK = { customer_name: "", phone: "", description: "", itemSku: "", total_price: "", due_date: "", advance_amount: "", advance_mode: "CASH" as Mode, reference: "", notes: "" };

export default function Bookings() {
  const { toast } = useUI();
  const access = useAccess();
  const [filter, setFilter] = useState<Filter>("OPEN");
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [payFor, setPayFor] = useState<Booking | null>(null);
  const [pay, setPay] = useState({ amount: "", mode: "CASH" as Mode, reference: "" });
  const [cancelFor, setCancelFor] = useState<Booking | null>(null);
  const [refund, setRefund] = useState({ amount: "", mode: "CASH" as Mode });

  const { data, loading, reload: load } = useApi<Booking[]>(`/api/bookings${filter === "ALL" ? "" : `?status=${filter}`}`);
  const rows = loading ? null : data;

  const open = useMemo(() => (rows ?? []).filter(b => b.status === "OPEN"), [rows]);
  const held = open.reduce((a, b) => a + b.advance, 0);
  const toCollect = open.reduce((a, b) => a + b.balance, 0);
  const todayStart = new Date(localDateString() + "T00:00:00");
  const sf = <K extends keyof typeof BLANK>(k: K, v: (typeof BLANK)[K]) => setForm(f => ({ ...f, [k]: v }));

  async function create() {
    if (!form.customer_name.trim()) return toast("Enter the customer's name", "error");
    if (form.phone && !/^\d{10}$/.test(form.phone)) return toast("Phone number must be 10 digits", "error");
    if (!form.description.trim()) return toast("Describe what the customer wants", "error");
    if (!(Number(form.total_price) > 0)) return toast("Enter the agreed price", "error");
    if (Number(form.advance_amount) > Number(form.total_price)) return toast("Advance is more than the agreed price", "error");
    if (form.advance_mode === "GPAY" && Number(form.advance_amount) > 0 && !form.reference.trim()) return toast("Enter the UPI transaction ID", "error");
    setBusy(true);
    try {
      const b = await api<Booking>("/api/bookings", {
        body: {
          customer_name: form.customer_name, phone: form.phone, description: form.description, itemSku: form.itemSku,
          total_price: Number(form.total_price), due_date: form.due_date || undefined,
          advance_amount: Number(form.advance_amount) || 0, advance_mode: form.advance_mode, reference: form.reference, notes: form.notes,
        },
      });
      toast(`Booking ${b.booking_no} saved${Number(form.advance_amount) > 0 ? ` with ${rs(form.advance_amount)} advance` : ""}`);
      setCreating(false); setForm(BLANK); setFilter("OPEN"); load();
    } catch (e) { toast(errorText(e), "error"); }
    setBusy(false);
  }

  async function addPayment() {
    if (!payFor) return;
    const amount = Number(pay.amount);
    if (!(amount > 0)) return toast("Enter the amount", "error");
    if (pay.mode === "GPAY" && !pay.reference.trim()) return toast("Enter the UPI transaction ID", "error");
    try {
      await api(`/api/bookings/${payFor.id}`, { method: "PATCH", body: { action: "payment", amount, mode: pay.mode, reference: pay.reference } });
      toast(`${rs(amount)} added to ${payFor.booking_no}`); setPayFor(null); load();
    } catch (e) { toast(errorText(e), "error"); }
  }

  async function cancel() {
    if (!cancelFor) return;
    try {
      await api(`/api/bookings/${cancelFor.id}`, { method: "PATCH", body: { action: "cancel", refund_amount: Number(refund.amount) || 0, refund_mode: refund.mode } });
      toast(`${cancelFor.booking_no} cancelled${Number(refund.amount) > 0 ? `, ${rs(refund.amount)} refunded` : ""}`); setCancelFor(null); load();
    } catch (e) { toast(errorText(e), "error"); }
  }

  function receiptLink(b: Booking) {
    const phone = (b.phone ?? "").replace(/\D/g, "").slice(-10);
    if (phone.length !== 10) return null;
    const text = `Hello ${b.customer_name}, your booking ${b.booking_no} for ${b.description} is confirmed. Price ${rs(b.total_price)}, advance received ${rs(b.advance)}, balance ${rs(b.balance)}${b.due_date ? `, delivery by ${fmtDate(b.due_date)}` : ""}. Thank you.`;
    return `https://wa.me/91${phone}?text=${encodeURIComponent(text)}`;
  }

  return (
    <div>
      <PageHeader title="Advance bookings" description="Take an advance now, keep the unit aside, and collect the balance on delivery."
        actions={<button className="btn btn-primary" onClick={() => setCreating(true)}><IconPlus size={16} /> New booking</button>} />

      {filter === "OPEN" && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Stat label="Open bookings" value={open.length} />
          <Stat label="Advances held" value={rs(held)} tone="good" />
          <Stat label="Balance to collect" value={rs(toCollect)} tone={toCollect > 0 ? "warn" : "default"} />
        </div>
      )}

      <div className="mb-4">
        <Segmented value={filter} onChange={setFilter} ariaLabel="Show"
          options={[{ value: "OPEN", label: "Open" }, { value: "DELIVERED", label: "Delivered" }, { value: "CANCELLED", label: "Cancelled" }, { value: "ALL", label: "All" }]} />
      </div>

      <Panel flush>
        {!rows ? <Loading /> : !rows.length ? (
          <EmptyState title={filter === "OPEN" ? "No open bookings" : "Nothing here"} action={filter === "OPEN" && <button className="btn btn-primary" onClick={() => setCreating(true)}>New booking</button>}>
            {filter === "OPEN" ? "When a customer pays an advance for a laptop, record it here so the unit is held for them." : undefined}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table min-w-[980px]">
              <thead><tr><th>Booking</th><th>Customer</th><th>For</th><th className="r">Price</th><th className="r">Advance</th><th className="r">Balance</th><th>Delivery</th><th /></tr></thead>
              <tbody>
                {rows.map(b => {
                  const late = b.status === "OPEN" && b.due_date && new Date(b.due_date) < todayStart;
                  return (
                    <tr key={b.id}>
                      <td><div className="num font-semibold">{b.booking_no}</div><div className="text-[12px] text-muted">{fmtDate(b.createdAt)}</div></td>
                      <td><div className="font-medium">{b.customer_name}</div>{b.phone && <div className="text-[12px] text-muted">{b.phone}</div>}</td>
                      <td className="max-w-[260px]">
                        <div className="truncate">{b.description}</div>
                        {b.item && <div className="mt-1 flex items-center gap-1.5 text-[12px] text-muted"><SkuTag sku={b.item.sku} /> held</div>}
                      </td>
                      <td className="r num">{rs(b.total_price)}</td>
                      <td className="r num text-leaf" title={b.payments.map(p => `${fmtDate(p.date)}: ${rs(p.amount)} ${MODE_LABEL[p.mode]}`).join("\n")}>{rs(b.advance)}</td>
                      <td className={cx("r num font-semibold", b.status === "OPEN" && b.balance > 0 && "text-danger")}>{b.status === "OPEN" ? rs(b.balance) : "—"}</td>
                      <td>
                        {b.status === "OPEN"
                          ? <span className={cx(late && "font-semibold text-danger")}>{b.due_date ? fmtDate(b.due_date) : "Not set"}{late && <div className="text-[11.5px]">Late</div>}</span>
                          : b.status === "DELIVERED"
                            ? <Badge tone="green">Delivered{b.order ? `, ${b.order.invoice_no}` : ""}</Badge>
                            : <Badge tone="gray">Cancelled</Badge>}
                      </td>
                      <td className="r whitespace-nowrap">
                        {b.status === "OPEN" && <>
                          <Link className="btn btn-primary btn-sm" href={`/sale?booking=${b.id}`}>Deliver</Link>
                          {b.balance > 0 && <button className="btn btn-ghost btn-sm" onClick={() => { setPayFor(b); setPay({ amount: "", mode: "CASH", reference: "" }); }}>Add payment</button>}
                          {receiptLink(b) && <a className="btn btn-ghost btn-sm" href={receiptLink(b)!} target="_blank" rel="noreferrer">WhatsApp</a>}
                          {access.can("returns") && <button className="btn btn-ghost btn-sm text-danger" onClick={() => { setCancelFor(b); setRefund({ amount: String(b.advance), mode: "CASH" }); }}>Cancel</button>}
                        </>}
                        {b.order && <a className="btn btn-ghost btn-sm" href={`/api/orders/${b.order.id}/invoice`} target="_blank" rel="noreferrer">Invoice</a>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal open={creating} onClose={() => setCreating(false)} title="New advance booking" width={640}
        footer={<><button className="btn btn-outline" onClick={() => setCreating(false)}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={create}>{busy ? "Saving…" : "Save booking"}</button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Customer name" required><input className="input" value={form.customer_name} onChange={e => sf("customer_name", e.target.value)} /></Field>
          <Field label="Phone"><input className="input num" inputMode="numeric" maxLength={10} value={form.phone} onChange={e => sf("phone", e.target.value.replace(/\D/g, ""))} /></Field>
          <Field label="What they want" required className="sm:col-span-2"><input className="input" value={form.description} onChange={e => sf("description", e.target.value)} placeholder="ThinkPad T480, i5, 16 GB, 512 GB SSD" /></Field>
          <Field label="Hold a unit (SKU)" hint="Optional. The unit is marked Reserved and cannot be sold to anyone else.">
            <input className="input num uppercase" value={form.itemSku} onChange={e => sf("itemSku", e.target.value)} placeholder="ITEM-0001" />
          </Field>
          <Field label="Delivery by"><input type="date" className="input" value={form.due_date} min={localDateString()} onChange={e => sf("due_date", e.target.value)} /></Field>
          <Field label="Agreed price" required hint="Including GST, if you will bill with GST"><MoneyInput value={form.total_price} onChange={v => sf("total_price", v)} /></Field>
          <Field label="Advance received"><MoneyInput value={form.advance_amount} onChange={v => sf("advance_amount", v)} /></Field>
          <Field label="Advance paid by"><Segmented value={form.advance_mode} onChange={v => sf("advance_mode", v)} options={MODE_OPTIONS} /></Field>
          <Field label={form.advance_mode === "GPAY" ? "UPI transaction ID" : "Reference"}><input className="input" value={form.reference} onChange={e => sf("reference", e.target.value)} /></Field>
          <Field label="Notes" className="sm:col-span-2"><input className="input" value={form.notes} onChange={e => sf("notes", e.target.value)} /></Field>
        </div>
        {Number(form.total_price) > 0 && (
          <p className="mt-3 text-[13px] text-ink-soft">Balance on delivery: <span className="num font-semibold">{rs(Math.max(0, Number(form.total_price) - (Number(form.advance_amount) || 0)))}</span></p>
        )}
      </Modal>

      <Modal open={!!payFor} onClose={() => setPayFor(null)} title={`Add payment: ${payFor?.booking_no ?? ""}`}
        footer={<><button className="btn btn-outline" onClick={() => setPayFor(null)}>Cancel</button><button className="btn btn-primary" onClick={addPayment}>Record payment</button></>}>
        {payFor && (
          <div className="space-y-3">
            <p className="text-[13.5px]">Balance on this booking: <strong className="num">{rs(payFor.balance)}</strong></p>
            <Field label="Amount" required><MoneyInput value={pay.amount} onChange={v => setPay(p => ({ ...p, amount: v }))} autoFocus /></Field>
            <Field label="Paid by"><Segmented value={pay.mode} onChange={m => setPay(p => ({ ...p, mode: m }))} options={MODE_OPTIONS} /></Field>
            {pay.mode !== "CASH" && <Field label={pay.mode === "GPAY" ? "UPI transaction ID" : "Reference"} required={pay.mode === "GPAY"}><input className="input" value={pay.reference} onChange={e => setPay(p => ({ ...p, reference: e.target.value }))} /></Field>}
          </div>
        )}
      </Modal>

      <Modal open={!!cancelFor} onClose={() => setCancelFor(null)} title={`Cancel ${cancelFor?.booking_no ?? ""}?`}
        footer={<><button className="btn btn-outline" onClick={() => setCancelFor(null)}>Keep booking</button><button className="btn btn-danger" onClick={cancel}>Cancel booking</button></>}>
        {cancelFor && (
          <div className="space-y-3">
            <p className="text-[13.5px] text-ink-soft">{cancelFor.item ? <>The held unit <span className="num">{cancelFor.item.sku}</span> goes back on sale. </> : null}Advance received: <span className="num font-semibold">{rs(cancelFor.advance)}</span>.</p>
            <Field label="Refund to customer" hint="Enter 0 if the advance is forfeited"><MoneyInput value={refund.amount} onChange={v => setRefund(r => ({ ...r, amount: v }))} /></Field>
            {Number(refund.amount) > 0 && <Field label="Refund by"><Segmented value={refund.mode} onChange={m => setRefund(r => ({ ...r, mode: m }))} options={MODE_OPTIONS} /></Field>}
          </div>
        )}
      </Modal>
    </div>
  );
}
