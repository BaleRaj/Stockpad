"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import CompanySearch from "@/components/CompanySearch";
import { Badge, Field, Grade, MODE_OPTIONS, MoneyInput, PageHeader, Panel, Segmented, SkuTag, cx, rs, useUI } from "@/components/ui";
import { IconPrinter, IconTrash, IconCheck } from "@/components/icons";
import { api, errorText } from "@/lib/api-client";
import { useApi } from "@/components/useApi";
import { GST_RATE, isValidGstin } from "@/lib/gst";
import { CATEGORY_LABEL } from "@/lib/catalog";
import { MODE_LABEL, round2 } from "@/lib/money";
import { localDateString } from "@/lib/dates";
import { useAccess } from "@/components/useAccess";
import { WARRANTY_OPTIONS, normalizeSerial, serialRequired, type WarrantyCode } from "@/lib/item-text";
import type { BusinessSettings } from "@/lib/settings";

type Item = {
  id: string; sku: string; brand: string; model_name: string; specs_summary: string | null; serial_number: string | null;
  grade: string | null; category: string; stock_type: "INDIVIDUAL" | "BULK_QTY"; quantity: number;
  selling_price: string; cost_price: string; status: string;
};
// warranty: null until changed on this sale, which means the default for the category from Settings
type Line = { item: Item; qty: number; price: string; discount: string; warranty: WarrantyCode | null; serial: string };

/** A unit that must leave with a serial number but has none on record yet. */
const needsSerial = (i: Item) => serialRequired(i) && !i.serial_number;
type Booking = { id: string; booking_no: string; customer_name: string; phone: string | null; total_price: string; advance: number; item: Item | null; description: string };
type Pay = "CASH" | "GPAY" | "BANK" | "CREDIT";

const lineTotal = (l: Line) => Math.max(0, (Number(l.price) || 0) * l.qty - (Number(l.discount) || 0));

export default function SalePage() {
  return <Suspense fallback={null}><Sale /></Suspense>;
}

function Sale() {
  const { toast } = useUI();
  const access = useAccess();
  // Delivering an advance booking: /sale?booking=<id>
  const bookingId = useSearchParams().get("booking");
  const [cart, setCart] = useState<Line[]>([]);
  const [scan, setScan] = useState("");
  const [scanErr, setScanErr] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [pay, setPay] = useState<Pay>("CASH");
  const [payRef, setPayRef] = useState("");
  const [paidNow, setPaidNow] = useState("");
  const [paidNowMode, setPaidNowMode] = useState<"CASH" | "GPAY" | "BANK">("CASH");
  const [dueDate, setDueDate] = useState("");
  const [isGst, setIsGst] = useState(false);
  const [buyerGst, setBuyerGst] = useState("");
  const [notes, setNotes] = useState("");
  const [booking, setBooking] = useState<Booking | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<null | { id: string; invoice_no: string; total: number; balance: number; phone: string; name: string; pay: Pay }>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  const { data: stock, reload: loadItems } = useApi<Item[]>("/api/items?status=IN_STOCK");
  const { data: settings } = useApi<BusinessSettings>("/api/settings");
  const warrantyOf = (l: Line): WarrantyCode | "" => l.warranty ?? settings?.warranty_defaults[l.item.category] ?? "";
  // After a unit without a serial is added, its serial box takes the next scan.
  const focusSerialFor = useRef<string | null>(null);
  useEffect(() => {
    if (!focusSerialFor.current) return;
    document.getElementById(`serial-${focusSerialFor.current}`)?.focus();
    focusSerialFor.current = null;
  }, [cart]);
  const items = useMemo(() => (stock ?? []).filter(i => i.stock_type === "INDIVIDUAL" || i.quantity > 0), [stock]);

  useEffect(() => {
    if (!bookingId) return;
    api<Booking>(`/api/bookings/${bookingId}`).then(b => {
      setBooking(b);
      setCustName(b.customer_name);
      setCustPhone(b.phone ?? "");
      setNotes(`Booking ${b.booking_no}: ${b.description}`);
      if (b.item) setCart([{ item: b.item, qty: 1, price: String(Number(b.total_price)), discount: "", warranty: null, serial: "" }]);
    }).catch(e => toast(errorText(e), "error"));
  }, [bookingId, toast]);

  const suggestions = useMemo(() => {
    const q = scan.trim().toLowerCase();
    if (q.length < 2) return [];
    return items.filter(i =>
      `${i.sku} ${i.brand} ${i.model_name} ${i.serial_number ?? ""} ${i.specs_summary ?? ""}`.toLowerCase().includes(q),
    ).slice(0, 8);
  }, [scan, items]);

  function add(item: Item) {
    setScanErr("");
    const existing = cart.find(l => l.item.id === item.id);
    if (existing) {
      if (item.stock_type === "INDIVIDUAL") { setScanErr(`${item.sku} is already in the cart`); return; }
      if (existing.qty >= item.quantity) { setScanErr(`Only ${item.quantity} of ${item.sku} in stock`); return; }
      setCart(c => c.map(l => l.item.id === item.id ? { ...l, qty: l.qty + 1 } : l));
    } else {
      setCart(c => [...c, { item, qty: 1, price: String(Number(item.selling_price)), discount: "", warranty: null, serial: "" }]);
      if (needsSerial(item)) focusSerialFor.current = item.id;
    }
    setScan("");
    scanRef.current?.focus();
  }

  function onScanKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const code = scan.trim().toUpperCase();
    if (!code) return;
    const exact = items.find(i => i.sku === code || (i.serial_number && i.serial_number.toUpperCase() === code));
    if (exact) return add(exact);
    if (suggestions.length === 1) return add(suggestions[0]);
    setScanErr(suggestions.length ? "Several items match. Pick one from the list." : `Nothing in stock matches “${scan.trim()}”`);
  }

  const update = (id: string, patch: Partial<Line>) => setCart(c => c.map(l => l.item.id === id ? { ...l, ...patch } : l));

  const subtotal = round2(cart.reduce((a, l) => a + lineTotal(l), 0));
  const gst = isGst ? round2(subtotal * GST_RATE) : 0;
  const total = round2(subtotal + gst);
  const advance = booking?.advance ?? 0;
  const toCollect = round2(Math.max(0, total - advance));
  const margin = round2(cart.reduce((a, l) => a + lineTotal(l) - Number(l.item.cost_price) * l.qty, 0));

  function pickCompany(c: { id: string; name: string; gst_number: string | null; phone: string | null } | null) {
    setCompanyId(c?.id ?? "");
    if (c) {
      setCustName(c.name);
      if (c.phone && !custPhone) setCustPhone(c.phone);
      if (c.gst_number) { setBuyerGst(c.gst_number); setIsGst(true); }
    }
  }

  async function checkout() {
    if (!custName.trim()) return toast("Enter the customer's name", "error");
    if (!cart.length) return toast("Scan at least one item", "error");
    if (pay === "GPAY" && !payRef.trim()) return toast("Enter the UPI transaction ID", "error");
    if (isGst && buyerGst.trim() && !isValidGstin(buyerGst.trim().toUpperCase())) return toast("Buyer GSTIN looks wrong. It should be 15 characters, like 27ABCDE1234F1Z5", "error");
    if (cart.some(l => !(Number(l.price) > 0))) return toast("Every item needs a price", "error");
    const noSerial = cart.find(l => needsSerial(l.item) && !normalizeSerial(l.serial));
    if (noSerial) return toast(`Scan or type the serial number of ${noSerial.item.sku}`, "error");
    const noWarranty = cart.find(l => !warrantyOf(l));
    if (noWarranty) return toast(`Choose the warranty for ${noWarranty.item.sku}`, "error");

    setSaving(true);
    try {
      const order = await api<{ id: string; invoice_no: string; total: string; money: { balance: number } }>("/api/orders", {
        body: {
          customer:      { name: custName.trim(), phone: custPhone.trim() || undefined },
          companyId:     companyId || undefined,
          payment_type:  pay,
          payment_ref:   payRef.trim() || undefined,
          paid_now:      pay === "CREDIT" && Number(paidNow) > 0 ? Number(paidNow) : undefined,
          paid_now_mode: pay === "CREDIT" ? paidNowMode : undefined,
          due_date:      pay === "CREDIT" && dueDate ? dueDate : undefined,
          is_gst:        isGst,
          buyer_gst:     isGst && buyerGst.trim() ? buyerGst.trim().toUpperCase() : undefined,
          bookingId:     booking?.id,
          notes:         notes.trim() || undefined,
          lines: cart.map(l => ({
            itemId: l.item.id, quantity: l.qty, unit_price: Number(l.price), discount: Number(l.discount) || 0,
            warranty: warrantyOf(l) || undefined,
            serial_number: needsSerial(l.item) ? l.serial.trim() : undefined,
          })),
        },
      });
      setDone({ id: order.id, invoice_no: order.invoice_no, total: Number(order.total), balance: order.money.balance, phone: custPhone.trim(), name: custName.trim(), pay });
      setCart([]); setCompanyId(""); setCustName(""); setCustPhone(""); setPay("CASH"); setPayRef("");
      setPaidNow(""); setDueDate(""); setIsGst(false); setBuyerGst(""); setNotes(""); setBooking(null);
      if (booking) window.history.replaceState(null, "", "/sale");
      loadItems();
    } catch (e) {
      toast(errorText(e), "error");
      loadItems(); // stock may have changed
    } finally {
      setSaving(false);
    }
  }

  if (done) {
    const waText = encodeURIComponent(`Thank you for your purchase. Invoice ${done.invoice_no}, total ${rs(done.total)}${done.balance > 0 ? `, balance due ${rs(done.balance)}` : ""}.`);
    const waPhone = done.phone.replace(/\D/g, "");
    return (
      <div className="mx-auto max-w-[520px] pt-6">
        <Panel>
          <div className="py-4 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-leaf-tint text-leaf"><IconCheck size={24} /></div>
            <h1 className="font-display text-[24px] font-semibold">Sale saved</h1>
            <p className="mt-1 text-muted">{done.invoice_no} for {done.name}</p>
            <p className="num mt-4 text-[34px] font-semibold">{rs(done.total)}</p>
            <p className="mt-1 text-[13.5px]">
              {done.balance > 0
                ? <span className="font-semibold text-danger">Balance due {rs(done.balance)}</span>
                : <span className="text-leaf">Paid by {MODE_LABEL[done.pay]}</span>}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <a className="btn btn-dark" href={`/api/orders/${done.id}/invoice`} target="_blank" rel="noreferrer"><IconPrinter size={16} /> Print invoice</a>
              {waPhone.length >= 10 && (
                <a className="btn btn-outline" href={`https://wa.me/${waPhone.length === 10 ? "91" + waPhone : waPhone}?text=${waText}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>
              )}
              <button className="btn btn-primary" onClick={() => { setDone(null); setTimeout(() => scanRef.current?.focus(), 0); }}>Start next sale</button>
            </div>
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="New sale" description="Scan the barcode on each item, or type a SKU, serial number or model." />
      {booking && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[8px] border border-tag bg-tag-tint px-4 py-3 text-[13.5px]">
          <Badge tone="dark">{booking.booking_no}</Badge>
          <span>Delivering booking for <strong>{booking.customer_name}</strong>. Advance received <strong className="num">{rs(booking.advance)}</strong> is taken off this bill.</span>
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <Panel>
            <div className="relative">
              <input ref={scanRef} className="scan" value={scan} autoFocus
                onChange={e => { setScan(e.target.value); setScanErr(""); }} onKeyDown={onScanKey}
                placeholder="Scan barcode or type SKU, serial or model" aria-label="Scan or search item" />
              {suggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-[50] mt-1 overflow-hidden rounded-[8px] border border-line bg-white shadow-[0_12px_32px_rgba(18,30,26,.16)]">
                  {suggestions.map(i => (
                    <button key={i.id} type="button" onClick={() => add(i)}
                      className="flex w-full items-center gap-3 border-b border-line-soft px-3 py-2 text-left last:border-0 hover:bg-paper">
                      <SkuTag sku={i.sku} />
                      <span className="min-w-0 flex-1 truncate text-[13.5px]"><strong>{i.brand} {i.model_name}</strong> <span className="text-muted">{i.specs_summary}</span></span>
                      {i.stock_type === "BULK_QTY" ? <span className="text-[12.5px] text-muted">{i.quantity} in stock</span> : <Grade g={i.grade} />}
                      <span className="num w-20 text-right font-semibold">{rs(Number(i.selling_price))}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {scanErr && <p className="mt-2 text-[13px] text-danger" role="alert">{scanErr}</p>}
          </Panel>

          <Panel title={`Cart${cart.length ? ` (${cart.length})` : ""}`} flush>
            {!cart.length ? (
              <p className="px-4 py-10 text-center text-[13.5px] text-muted">Scanned items appear here. A USB scanner types the code and presses Enter for you.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead><tr><th>Item</th><th className="c">Qty</th><th className="r">Price</th><th className="r">Discount</th><th className="r">Amount</th><th /></tr></thead>
                  <tbody>
                    {cart.map(l => (
                      <tr key={l.item.id}>
                        <td className="min-w-[220px]">
                          <div className="flex items-center gap-2"><SkuTag sku={l.item.sku} /><Grade g={l.item.grade} /></div>
                          <div className="mt-1 font-semibold">{l.item.brand} {l.item.model_name}</div>
                          <div className="text-[12px] text-muted">{[CATEGORY_LABEL[l.item.category], l.item.specs_summary, l.item.serial_number && `S/N ${l.item.serial_number}`].filter(Boolean).join(", ")}</div>
                          {needsSerial(l.item) && (
                            <label className="mt-2 flex items-center gap-2">
                              <span className={cx("w-[86px] shrink-0 text-[12px] font-semibold", normalizeSerial(l.serial) ? "text-ink-soft" : "text-danger")}>Serial no.</span>
                              <input id={`serial-${l.item.id}`} className="input num h-8 w-[180px] uppercase" value={l.serial}
                                placeholder="Scan the sticker" aria-label={`Serial number of ${l.item.sku}`}
                                onChange={e => update(l.item.id, { serial: e.target.value })}
                                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); scanRef.current?.focus(); } }} />
                            </label>
                          )}
                          <label className="mt-1.5 flex items-center gap-2">
                            <span className={cx("w-[86px] shrink-0 text-[12px] font-semibold", warrantyOf(l) ? "text-ink-soft" : "text-danger")}>Warranty</span>
                            <select className="input h-8 w-[180px] py-0" value={warrantyOf(l)} aria-label={`Warranty for ${l.item.sku}`}
                              onChange={e => update(l.item.id, { warranty: (e.target.value || null) as WarrantyCode | null })}>
                              {!warrantyOf(l) && <option value="">Choose warranty</option>}
                              {WARRANTY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </label>
                        </td>
                        <td className="c">
                          {l.item.stock_type === "BULK_QTY" ? (
                            <div className="inline-flex items-center rounded-[6px] border border-line">
                              <button className="h-8 w-8 text-[16px]" aria-label="Less" onClick={() => l.qty > 1 && update(l.item.id, { qty: l.qty - 1 })}>−</button>
                              <span className="num w-8 text-center">{l.qty}</span>
                              <button className="h-8 w-8 text-[16px]" aria-label="More" onClick={() => l.qty < l.item.quantity ? update(l.item.id, { qty: l.qty + 1 }) : setScanErr(`Only ${l.item.quantity} in stock`)}>+</button>
                            </div>
                          ) : <span className="num">1</span>}
                        </td>
                        <td className="r"><MoneyInput className="ml-auto w-[110px]" value={l.price} onChange={v => update(l.item.id, { price: v })} aria-label="Price" /></td>
                        <td className="r"><MoneyInput className="ml-auto w-[90px]" value={l.discount} onChange={v => update(l.item.id, { discount: v })} aria-label="Discount" /></td>
                        <td className="r num font-semibold">{rs(lineTotal(l))}</td>
                        <td className="r">
                          {!(booking?.item && booking.item.id === l.item.id) && (
                            <button className="btn btn-ghost btn-sm" aria-label={`Remove ${l.item.sku}`} onClick={() => setCart(c => c.filter(x => x.item.id !== l.item.id))}><IconTrash size={15} /></button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-5 xl:sticky xl:top-6">
          <Panel title="Customer">
            <div className="space-y-3">
              <Field label="Company (optional)">
                <CompanySearch type="BUYER" value={companyId} onChange={pickCompany} placeholder="Search saved buyers…" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Name" required><input className="input" value={custName} onChange={e => setCustName(e.target.value)} /></Field>
                <Field label="Phone"><input className="input" inputMode="tel" value={custPhone} onChange={e => setCustPhone(e.target.value)} /></Field>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[13.5px]">
                <input type="checkbox" className="h-4 w-4 accent-[var(--color-leaf)]" checked={isGst} onChange={e => setIsGst(e.target.checked)} />
                GST tax invoice (18%)
              </label>
              {isGst && (
                <Field label="Buyer GSTIN" hint="Leave blank for a walk-in customer. Fill it for a business buyer so they can claim input credit.">
                  <input className="input uppercase" value={buyerGst} maxLength={15} onChange={e => setBuyerGst(e.target.value.toUpperCase())} placeholder="27ABCDE1234F1Z5" />
                </Field>
              )}
            </div>
          </Panel>

          <Panel title="Payment">
            <div className="space-y-3">
              <Segmented<Pay> value={pay} onChange={setPay} ariaLabel="Payment mode"
                options={[...MODE_OPTIONS, { value: "CREDIT", label: "Credit" }]} />
              {pay === "GPAY" && <Field label="UPI transaction ID" required><input className="input" value={payRef} onChange={e => setPayRef(e.target.value)} /></Field>}
              {pay === "BANK" && <Field label="Cheque / NEFT reference"><input className="input" value={payRef} onChange={e => setPayRef(e.target.value)} /></Field>}
              {pay === "CREDIT" && (
                <div className="space-y-3 rounded-[8px] bg-warn-tint p-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Paid now (optional)"><MoneyInput value={paidNow} onChange={setPaidNow} /></Field>
                    <Field label="Due date"><input type="date" className="input" min={localDateString()} value={dueDate} onChange={e => setDueDate(e.target.value)} /></Field>
                  </div>
                  {Number(paidNow) > 0 && <Segmented value={paidNowMode} onChange={setPaidNowMode} options={MODE_OPTIONS} ariaLabel="Paid now by" />}
                  <Field label="Reference (PO, cheque no.)"><input className="input" value={payRef} onChange={e => setPayRef(e.target.value)} /></Field>
                </div>
              )}
              <Field label="Note on invoice (optional)"><input className="input" value={notes} onChange={e => setNotes(e.target.value)} /></Field>
            </div>
          </Panel>

          <Panel>
            <dl className="space-y-1.5 text-[13.5px]">
              <div className="flex justify-between"><dt className="text-muted">{isGst ? "Taxable value" : "Subtotal"}</dt><dd className="num">{rs(subtotal)}</dd></div>
              {isGst && <div className="flex justify-between"><dt className="text-muted">GST 18%</dt><dd className="num">{rs(gst)}</dd></div>}
              <div className="flex items-baseline justify-between border-t border-line pt-2">
                <dt className="font-semibold">Total</dt><dd className="num text-[26px] font-semibold">{rs(total)}</dd>
              </div>
              {advance > 0 && <div className="flex justify-between"><dt className="text-muted">Advance already paid</dt><dd className="num">− {rs(advance)}</dd></div>}
              {pay === "CREDIT"
                ? <div className="flex justify-between font-semibold text-warn"><dt>Goes on credit</dt><dd className="num">{rs(Math.max(0, toCollect - (Number(paidNow) || 0)))}</dd></div>
                : advance > 0 && <div className="flex justify-between font-semibold"><dt>Collect now</dt><dd className="num">{rs(toCollect)}</dd></div>}
              {cart.length > 0 && access.can("see_costs") && <div className="flex justify-between text-[12.5px]"><dt className="text-muted">Margin on this bill</dt><dd className={`num ${margin < 0 ? "text-danger" : "text-leaf"}`}>{rs(margin)}</dd></div>}
            </dl>
            <button className="btn btn-primary btn-lg mt-4 w-full" disabled={saving || !cart.length} onClick={checkout}>
              {saving ? "Saving…" : "Complete sale"}
            </button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
