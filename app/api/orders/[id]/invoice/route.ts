// app/api/orders/[id]/invoice/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await db.order.findUnique({
    where: { id },
    include: {
      customer:    true,
      company:     true,
      order_items: { include: { item: true } },
    },
  });

  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const subtotal   = order.order_items.reduce((a, li) => a + Number(li.line_total), 0);
  const gstAmount  = Number(order.gst_amount) || 0;
  const grandTotal = Number(order.total);
  const isGst      = order.is_gst;

  const lines = order.order_items.map(li => `
    <tr>
      <td>${li.item.brand} ${li.item.model_name}
        ${li.item.specs_summary ? `<br><small style="color:#888">${li.item.specs_summary}</small>` : ""}
        ${li.item.serial_number ? `<br><small style="color:#aaa">S/N: ${li.item.serial_number}</small>` : ""}
      </td>
      <td style="text-align:center">${li.quantity}</td>
      <td style="text-align:right">₹${Number(li.unit_price).toLocaleString("en-IN")}</td>
      <td style="text-align:right">₹${Number(li.line_total).toLocaleString("en-IN")}</td>
    </tr>
  `).join("");

  const paymentBadge = () => {
    const colors: any = { CASH: "#2e7d32", GPAY: "#1565c0", CREDIT: "#c62828" };
    return `<span style="background:${colors[order.payment_type]}20;color:${colors[order.payment_type]};padding:2px 10px;border-radius:20px;font-size:11px;font-weight:600">${order.payment_type}${order.payment_ref ? ` — ${order.payment_ref}` : ""}</span>`;
  };

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>${order.invoice_no}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:Arial,sans-serif;font-size:13px;color:#222;padding:40px}
    .header{display:flex;justify-content:space-between;align-items:start;margin-bottom:28px;padding-bottom:20px;border-bottom:2px solid #000}
    .biz-name{font-size:24px;font-weight:bold}
    .biz-sub{font-size:12px;color:#888;margin-top:2px}
    .inv-box{text-align:right}
    .inv-type{font-size:11px;font-weight:600;color:#fff;padding:3px 10px;border-radius:4px;display:inline-block;margin-bottom:6px;background:${isGst ? "#1565c0" : "#222"}}
    .inv-no{font-size:18px;font-weight:bold}
    .inv-date{font-size:12px;color:#888;margin-top:4px}
    .parties{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:24px}
    .party-box{background:#f9f9f9;border-radius:8px;padding:12px}
    .party-label{font-size:11px;color:#888;font-weight:600;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.5px}
    .party-name{font-size:15px;font-weight:bold;margin-bottom:2px}
    .party-gst{font-size:11px;color:#1565c0;font-family:monospace;margin-top:4px}
    table{width:100%;border-collapse:collapse;margin-bottom:16px}
    thead tr{background:#222;color:#fff}
    th{padding:10px 12px;text-align:left;font-size:12px;font-weight:600}
    td{padding:10px 12px;border-bottom:1px solid #f0f0f0;vertical-align:top}
    td small{font-size:11px;color:#888}
    .totals{display:flex;justify-content:flex-end}
    .totals-box{min-width:220px}
    .total-row{display:flex;justify-content:space-between;padding:4px 0;font-size:13px}
    .grand-row{display:flex;justify-content:space-between;padding:8px 0;font-size:16px;font-weight:bold;border-top:2px solid #222;margin-top:4px}
    .payment-section{margin-top:20px;padding:12px;background:#f9f9f9;border-radius:8px;display:flex;gap:12px;align-items:center}
    .footer{margin-top:40px;padding-top:16px;border-top:1px solid #eee;font-size:11px;color:#aaa;text-align:center}
    .gst-note{font-size:11px;color:#1565c0;margin-top:4px}
    @media print{.no-print{display:none}}
  </style>
</head>
<body>
  <!-- Header -->
  <div class="header">
    <div>
      <div class="biz-name">${process.env.BUSINESS_NAME || "StockPad"}</div>
      <div class="biz-sub">Refurbished Electronics</div>
    </div>
    <div class="inv-box">
      <div class="inv-type">${isGst ? "GST TAX INVOICE" : "INVOICE"}</div>
      <div class="inv-no">${order.invoice_no}</div>
      <div class="inv-date">${new Date(order.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</div>
    </div>
  </div>

  <!-- Parties -->
  <div class="parties">
    <div class="party-box">
      <div class="party-label">From (Seller)</div>
      <div class="party-name">${process.env.BUSINESS_NAME || "StockPad"}</div>
      ${process.env.SELLER_GST ? `<div class="party-gst">GST: ${process.env.SELLER_GST}</div>` : ""}
    </div>
    <div class="party-box">
      <div class="party-label">Bill to (Buyer)</div>
      <div class="party-name">${order.company?.name || order.customer.name}</div>
      ${order.customer.phone ? `<div style="font-size:12px;color:#555;margin-top:2px">${order.customer.phone}</div>` : ""}
      ${order.buyer_gst ? `<div class="party-gst">GST: ${order.buyer_gst}</div>` : ""}
      ${order.company?.location ? `<div style="font-size:12px;color:#888;margin-top:2px">${order.company.location}</div>` : ""}
    </div>
  </div>

  <!-- Items table -->
  <table>
    <thead>
      <tr>
        <th>Item description</th>
        <th style="text-align:center">Qty</th>
        <th style="text-align:right">Unit price</th>
        <th style="text-align:right">Amount</th>
      </tr>
    </thead>
    <tbody>${lines}</tbody>
  </table>

  <!-- Totals -->
  <div class="totals">
    <div class="totals-box">
      <div class="total-row"><span>Subtotal</span><span>₹${subtotal.toLocaleString("en-IN")}</span></div>
      ${isGst ? `
        <div class="total-row"><span style="color:#1565c0">CGST 9%</span><span style="color:#1565c0">₹${(gstAmount / 2).toLocaleString("en-IN")}</span></div>
        <div class="total-row"><span style="color:#1565c0">SGST 9%</span><span style="color:#1565c0">₹${(gstAmount / 2).toLocaleString("en-IN")}</span></div>
        <div class="gst-note">Total GST (18%): ₹${gstAmount.toLocaleString("en-IN")}</div>
      ` : ""}
      <div class="grand-row"><span>Grand Total</span><span>₹${grandTotal.toLocaleString("en-IN")}</span></div>
    </div>
  </div>

  <!-- Payment -->
  <div class="payment-section">
    <span style="font-size:12px;color:#555;font-weight:600">Payment:</span>
    ${paymentBadge()}
    ${order.payment_type === "CREDIT" ? `<span style="font-size:12px;color:#c62828;font-weight:600">⚠ Payment due</span>` : ""}
  </div>

  <div class="footer">
    Thank you for your business. All refurbished goods are tested and verified.
    ${isGst ? "<br>This is a computer-generated GST invoice." : ""}
  </div>

  <div class="no-print" style="margin-top:32px;text-align:center">
    <button onclick="window.print()" style="padding:10px 28px;background:#000;color:#fff;border:none;border-radius:8px;font-size:14px;cursor:pointer;margin-right:8px">
      🖨️ Print / Save PDF
    </button>
    <button onclick="window.close()" style="padding:10px 20px;background:#f5f5f5;border:1px solid #ddd;border-radius:8px;font-size:14px;cursor:pointer">
      Close
    </button>
  </div>
  <script>window.onload = () => window.print();</script>
</body>
</html>`;

  return new NextResponse(html, { headers: { "Content-Type": "text/html" } });
}
