// app/api/orders/[id]/invoice/route.ts
// Printable A4 invoice (GST tax invoice when the sale is GST). Print → Save as PDF to share.

import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { ORDER_INCLUDE, type OrderFull } from "@/lib/orders";
import { MODE_LABEL, orderMoney } from "@/lib/money";
import { amountInWords, DEFAULT_HSN, isInterState, STATE_BY_CODE, stateCodeOf } from "@/lib/gst";
import { withAuth } from "@/lib/require-auth";
import { configText, warrantyText, type ItemDetails } from "@/lib/item-text";
import { isReplacementLine } from "@/lib/replacements";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d: Date) => new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

/** What a bill line's unit is, as copied onto the line when it left the shop; bills made before that
 *  copy existed show the unit as it is now. With `replaces`, the line is a replacement for those SKUs. */
function describe(li: OrderFull["order_items"][number], replaces?: string) {
  const unit = (li.item_details as ItemDetails | null) ?? li.item;
  const serial = li.serial_number ?? li.item.serial_number;
  const config = configText({ ...unit, specs_summary: null });
  const warranty = warrantyText(li.warranty_period, li.warranty_until?.toISOString().slice(0, 10));
  const name = `${unit.brand} ${unit.model_name}`;
  const head = replaces === undefined ? name : `${li.quantity > 1 ? `${li.quantity} × ` : ""}${name} replaces ${replaces}`;
  return `
        <div class="item">${esc(head)}</div>
        ${config ? `<div class="sub">${esc(config)}</div>` : ""}
        ${unit.specs_summary ? `<div class="sub">${esc(unit.specs_summary)}</div>` : ""}
        <div class="sub">${esc(li.item.sku)}${serial ? ` · S/N ${esc(serial)}` : ""}${unit.grade ? ` · Grade ${esc(unit.grade)}` : ""}</div>
        ${unit.condition_notes ? `<div class="sub">Condition: ${esc(unit.condition_notes)}</div>` : ""}
        ${warranty ? `<div class="sub warranty">${esc(warranty)}</div>` : ""}`;
}

async function handleGET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [order, s] = await Promise.all([
    db.order.findUnique({ where: { id }, include: ORDER_INCLUDE }),
    getSettings(),
  ]);
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const money = orderMoney(order);
  const isGst = order.is_gst;
  // The items, tax and totals are the sale as issued; replacement units given later are listed below them.
  const saleLines = order.order_items.filter(li => !isReplacementLine(li));
  const subtotal = saleLines.reduce((a, li) => a + Number(li.line_total), 0);
  const gstAmount = Number(order.gst_amount ?? 0);
  const inter = isGst && isInterState(s.gst_number, s.state_code, order.buyer_gst);
  const buyerState = stateCodeOf(order.buyer_gst);
  const sellerState = stateCodeOf(s.gst_number) ?? s.state_code;
  const placeCode = buyerState ?? sellerState;
  const placeOfSupply = placeCode ? `${STATE_BY_CODE[placeCode] ?? ""} (${placeCode})` : s.state ?? "";
  const anyDiscount = saleLines.some(li => Number(li.discount) > 0);

  const sellerAddress = [s.address, [s.city, s.pincode].filter(Boolean).join(" - "), s.state].filter(Boolean).join(", ");
  const buyerName = order.company?.name ?? order.customer.name;

  const rows = saleLines.map((li, i) => `
    <tr>
      <td class="c">${i + 1}</td>
      <td>${describe(li)}
      </td>
      <td class="c">${esc(li.item.hsn_code ?? DEFAULT_HSN[li.item.category] ?? "")}</td>
      <td class="c">${li.quantity}</td>
      <td class="r">${inr(Number(li.unit_price))}</td>
      ${anyDiscount ? `<td class="r">${Number(li.discount) ? inr(Number(li.discount)) : "—"}</td>` : ""}
      <td class="r">${inr(Number(li.line_total))}</td>
    </tr>`).join("");

  // Replacement units given against returns, each with the date and the units it replaced
  const replacementRows = order.order_items.filter(isReplacementLine).map(li => {
    const ret = order.returns.find(r => r.id === li.fromReturnId);
    const replaced = (ret?.items ?? []).map(ri => `${ri.item.sku}${ri.quantity > 1 ? ` ×${ri.quantity}` : ""}`).join(", ");
    return `
    <tr>
      <td>${ret ? fmtDate(ret.createdAt) : ""}</td>
      <td>${describe(li, replaced)}
      </td>
      <td class="r">No charge</td>
    </tr>`;
  }).join("");

  const taxRows = !isGst ? "" : inter
    ? `<tr><td>IGST @ 18%</td><td class="r">${inr(gstAmount)}</td></tr>`
    : `<tr><td>CGST @ 9%</td><td class="r">${inr(gstAmount / 2)}</td></tr>
       <tr><td>SGST @ 9%</td><td class="r">${inr(gstAmount / 2)}</td></tr>`;

  const paymentRows = order.payments.map(p => `
    <tr><td>${fmtDate(p.date)}</td><td>${esc(MODE_LABEL[p.mode] ?? p.mode)}${p.reference ? ` · ${esc(p.reference)}` : ""}</td><td>${esc(p.note ?? "")}</td><td class="r">${inr(Number(p.amount))}</td></tr>`).join("");

  const status = money.balance <= 0
    ? `<span class="pill paid">PAID</span>`
    : `<span class="pill due">BALANCE DUE ${inr(money.balance)}</span>`;

  // Only this response's own script may run, and the page can load nothing from elsewhere.
  const nonce = randomBytes(16).toString("base64");
  const csp = [
    "default-src 'none'", "style-src 'unsafe-inline'", "img-src 'self' data:",
    `script-src 'nonce-${nonce}'`, "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join("; ");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${esc(order.invoice_no)} · ${esc(s.business_name)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: "Segoe UI", system-ui, -apple-system, Arial, sans-serif; font-size: 12px; color: #0f172a; background: #f1f5f9; }
  .sheet { background: #fff; max-width: 210mm; margin: 24px auto; padding: 28px 32px; box-shadow: 0 1px 3px rgba(15,23,42,.08), 0 8px 24px rgba(15,23,42,.06); }
  .top { display: flex; justify-content: space-between; gap: 24px; padding-bottom: 18px; border-bottom: 2px solid #0f172a; }
  .biz { font-size: 22px; font-weight: 700; letter-spacing: -0.01em; }
  .muted { color: #64748b; }
  .small { font-size: 11px; line-height: 1.5; }
  .doc { text-align: right; }
  .doc-type { display: inline-block; font-size: 11px; font-weight: 700; letter-spacing: .08em; color: #fff; background: ${isGst ? "#1d4ed8" : "#0f172a"}; padding: 4px 10px; border-radius: 4px; }
  .doc-no { font-size: 18px; font-weight: 700; margin-top: 8px; }
  .meta { margin-top: 6px; border-collapse: collapse; margin-left: auto; }
  .meta td { padding: 1px 0 1px 12px; font-size: 11px; }
  .meta td:first-child { color: #64748b; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 18px 0; }
  .box { border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 12px; }
  .label { font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 4px; }
  .name { font-size: 14px; font-weight: 700; }
  .gst { font-family: Consolas, monospace; font-size: 11px; margin-top: 3px; }
  table.items { width: 100%; border-collapse: collapse; }
  table.items th { background: #0f172a; color: #fff; font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; padding: 8px; text-align: left; }
  table.items td { padding: 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  .item { font-weight: 600; }
  .sub { font-size: 10.5px; color: #64748b; margin-top: 1px; }
  .sub.warranty { color: #1e293b; font-weight: 600; }
  .c { text-align: center; } .r { text-align: right; white-space: nowrap; }
  .totals-wrap { display: flex; justify-content: space-between; gap: 24px; margin-top: 14px; }
  .words { flex: 1; font-size: 11px; }
  table.totals { min-width: 250px; border-collapse: collapse; }
  table.totals td { padding: 4px 0; }
  table.totals .grand td { border-top: 2px solid #0f172a; padding-top: 8px; font-size: 15px; font-weight: 700; }
  .section { margin-top: 18px; }
  table.pay { width: 100%; border-collapse: collapse; font-size: 11px; }
  table.pay td { padding: 4px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
  .pill { display: inline-block; font-size: 11px; font-weight: 700; padding: 3px 10px; border-radius: 999px; }
  .pill.paid { background: #dcfce7; color: #166534; }
  .pill.due { background: #fee2e2; color: #991b1b; }
  .foot { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 22px; padding-top: 14px; border-top: 1px solid #e2e8f0; }
  .sign { text-align: right; display: flex; flex-direction: column; justify-content: space-between; min-height: 80px; }
  .note { text-align: center; color: #94a3b8; font-size: 10px; margin-top: 18px; }
  .actions { text-align: center; margin: 0 auto 32px; }
  .actions button { font: inherit; font-size: 13px; font-weight: 600; padding: 9px 22px; border-radius: 6px; border: 1px solid #cbd5e1; background: #fff; cursor: pointer; margin: 0 4px; }
  .actions button.primary { background: #0f172a; color: #fff; border-color: #0f172a; }
  @media print { body { background: #fff; } .sheet { box-shadow: none; margin: 0; padding: 0; max-width: none; } .actions { display: none; } }
</style>
</head>
<body>
<div class="sheet">
  <div class="top">
    <div>
      <div class="biz">${esc(s.business_name)}</div>
      ${s.tagline ? `<div class="muted small">${esc(s.tagline)}</div>` : ""}
      <div class="small" style="margin-top:6px">
        ${sellerAddress ? `${esc(sellerAddress)}<br>` : ""}
        ${[s.phone && `Ph: ${esc(s.phone)}`, s.email && esc(s.email)].filter(Boolean).join(" · ")}
      </div>
      ${s.gst_number ? `<div class="gst"><strong>GSTIN:</strong> ${esc(s.gst_number)}</div>` : ""}
    </div>
    <div class="doc">
      <span class="doc-type">${isGst ? "TAX INVOICE" : "INVOICE"}</span>
      <div class="doc-no">${esc(order.invoice_no)}</div>
      <table class="meta">
        <tr><td>Date</td><td>${fmtDate(order.createdAt)}</td></tr>
        ${order.due_date ? `<tr><td>Due date</td><td>${fmtDate(order.due_date)}</td></tr>` : ""}
        ${isGst && placeOfSupply ? `<tr><td>Place of supply</td><td>${esc(placeOfSupply)}</td></tr>` : ""}
        ${order.booking ? `<tr><td>Booking</td><td>${esc(order.booking.booking_no)}</td></tr>` : ""}
      </table>
    </div>
  </div>

  <div class="parties">
    <div class="box">
      <div class="label">Bill to</div>
      <div class="name">${esc(buyerName)}</div>
      ${order.company && order.customer.name !== order.company.name ? `<div class="small">Attn: ${esc(order.customer.name)}</div>` : ""}
      <div class="small muted">
        ${order.company?.location ? `${esc(order.company.location)}<br>` : ""}
        ${order.customer.phone ? `Ph: ${esc(order.customer.phone)}` : ""}
      </div>
      ${order.buyer_gst ? `<div class="gst"><strong>GSTIN:</strong> ${esc(order.buyer_gst)}</div>` : ""}
    </div>
    <div class="box">
      <div class="label">Payment</div>
      <div style="margin-bottom:6px">${status}</div>
      <div class="small">Terms: <strong>${esc(MODE_LABEL[order.payment_type] ?? order.payment_type)}</strong>${order.payment_ref ? ` · Ref ${esc(order.payment_ref)}` : ""}</div>
      <div class="small muted">Paid ${inr(money.paid)}${money.refunds ? ` · Refunded ${inr(money.refunds)}` : ""}</div>
    </div>
  </div>

  <table class="items">
    <thead><tr>
      <th class="c" style="width:28px">#</th><th>Item</th><th class="c">HSN</th><th class="c">Qty</th>
      <th class="r">Rate</th>${anyDiscount ? `<th class="r">Discount</th>` : ""}<th class="r">${isGst ? "Taxable value" : "Amount"}</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="totals-wrap">
    <div class="words">
      <div class="label">Amount in words</div>
      <div><strong>${esc(amountInWords(Number(order.total)))}</strong></div>
      ${order.notes ? `<div class="section"><div class="label">Notes</div><div>${esc(order.notes)}</div></div>` : ""}
    </div>
    <table class="totals">
      ${isGst ? `<tr><td>Taxable value</td><td class="r">${inr(subtotal)}</td></tr>` : `<tr><td>Subtotal</td><td class="r">${inr(subtotal)}</td></tr>`}
      ${taxRows}
      <tr class="grand"><td>Grand total</td><td class="r">${inr(Number(order.total))}</td></tr>
      ${money.balance > 0 ? `<tr><td class="muted">Balance due</td><td class="r" style="color:#991b1b;font-weight:700">${inr(money.balance)}</td></tr>` : ""}
    </table>
  </div>

  ${replacementRows ? `
  <div class="section">
    <div class="label">Replacements</div>
    <table class="pay"><tbody>${replacementRows}</tbody></table>
  </div>` : ""}

  ${order.payments.length ? `
  <div class="section">
    <div class="label">Payments received</div>
    <table class="pay"><tbody>${paymentRows}</tbody></table>
  </div>` : ""}

  <div class="foot">
    <div class="small">
      ${s.bank_name || s.bank_account ? `<div class="label">Bank details</div>
        ${s.bank_name ? `${esc(s.bank_name)}<br>` : ""}${s.bank_account ? `A/c ${esc(s.bank_account)}<br>` : ""}${s.bank_ifsc ? `IFSC ${esc(s.bank_ifsc)}<br>` : ""}` : ""}
      ${s.upi_id ? `UPI: <strong>${esc(s.upi_id)}</strong><br>` : ""}
      <div class="label" style="margin-top:8px">Terms</div>
      <div class="muted">${esc(s.invoice_terms ?? "All refurbished goods are tested before sale. Warranty as agreed at the time of sale. Goods once sold are subject to the returns policy.")}</div>
    </div>
    <div class="sign small">
      <div>For <strong>${esc(s.business_name)}</strong></div>
      <div class="muted">Authorised signatory</div>
    </div>
  </div>
  <div class="note">This is a computer-generated ${isGst ? "tax invoice" : "invoice"}.</div>
</div>
<div class="actions">
  <button class="primary" id="print">Print / Save as PDF</button>
  <button id="close">Close</button>
</div>
<script nonce="${nonce}">
  document.getElementById("print").addEventListener("click", () => window.print());
  document.getElementById("close").addEventListener("click", () => window.close());
</script>
</body>
</html>`;

  return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": csp } });
}

export const GET = withAuth(handleGET, "sell");
