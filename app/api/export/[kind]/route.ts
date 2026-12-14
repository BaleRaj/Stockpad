// app/api/export/[kind]/route.ts
// CSV downloads (open in Excel) for the accountant: sales, expenses, purchases, payments, stock.
// /api/export/sales?from=2026-04-01&to=2026-04-30

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { dateOnly, isDateString, localDateString, localDayRange } from "@/lib/dates";
import { MODE_LABEL, orderMoney } from "@/lib/money";
import { ORDER_INCLUDE, orderProfit, orderSubtotal } from "@/lib/orders";
import { CATEGORY_LABEL, STATUS_LABEL } from "@/lib/catalog";
import { DEFAULT_HSN } from "@/lib/gst";
import { purchaseDue } from "@/lib/purchases";
import { isReplacementLine } from "@/lib/replacements";
import { withAuth, type AuthContext } from "@/lib/require-auth";

type Cell = string | number | null | undefined;

function csv(rows: Cell[][]): string {
  const esc = (v: Cell) => {
    if (v === null || v === undefined) return "";
    let s = String(v);
    // Excel runs text starting with = + - @ as a formula (a customer named "=HYPERLINK(...)" could
    // send data away when the accountant opens the file). A leading ' makes it plain text.
    // Real numbers and number-like text such as "+91 98200 12345" are left alone.
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s.,]+$/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map(r => r.map(esc).join(",")).join("\r\n"); // BOM so Excel reads ₹ and Hindi names
}

const d = (x: Date | null | undefined) => (x ? localDateString(new Date(x)) : "");

async function handleGET(req: NextRequest, { params }: { params: Promise<{ kind: string }> }, auth: AuthContext) {
  const { kind } = await params;
  const sp = req.nextUrl.searchParams;
  const from = sp.get("from"), to = sp.get("to");
  const ts = {
    ...(isDateString(from) ? { gte: localDayRange(from).gte } : {}),
    ...(isDateString(to) ? { lt: localDayRange(to).lt } : {}),
  };
  const hasTs = Object.keys(ts).length > 0;

  let rows: Cell[][];
  switch (kind) {
    case "sales": {
      const orders = await db.order.findMany({ where: hasTs ? { createdAt: ts } : {}, include: ORDER_INCLUDE, orderBy: { createdAt: "asc" } });
      rows = [["Date", "Invoice", "Customer", "Company", "Phone", "Buyer GSTIN", "Items", "Taxable value", "GST", "Total", "Payment", "Paid", "Refunds", "Balance due", "Profit"]];
      for (const o of orders) {
        const m = orderMoney(o);
        rows.push([
          d(o.createdAt), o.invoice_no, o.customer.name, o.company?.name, o.customer.phone, o.buyer_gst,
          o.order_items.map(li => `${li.item.brand} ${li.item.model_name} (${li.item.sku}) x${li.quantity}${isReplacementLine(li) ? " (replacement)" : ""}`).join("; "),
          orderSubtotal(o), Number(o.gst_amount ?? 0), m.total, MODE_LABEL[o.payment_type], m.paid, m.refunds, m.balance, orderProfit(o),
        ]);
      }
      break;
    }
    case "gst": {
      // Line-level register for GST returns (GSTR-1 working)
      const orders = await db.order.findMany({ where: { is_gst: true, ...(hasTs ? { createdAt: ts } : {}) }, include: ORDER_INCLUDE, orderBy: { createdAt: "asc" } });
      rows = [["Date", "Invoice", "Buyer", "Buyer GSTIN", "HSN", "Item", "Qty", "Taxable value", "GST rate %", "GST amount", "Line total"]];
      for (const o of orders) {
        // Replacement units given at no charge against a return are not a supply: no GST line
        for (const li of o.order_items.filter(x => !isReplacementLine(x))) {
          const taxable = Number(li.line_total);
          rows.push([d(o.createdAt), o.invoice_no, o.company?.name ?? o.customer.name, o.buyer_gst,
            li.item.hsn_code ?? DEFAULT_HSN[li.item.category], `${li.item.brand} ${li.item.model_name}`, li.quantity,
            taxable, 18, Math.round(taxable * 18) / 100, Math.round(taxable * 118) / 100]);
        }
      }
      break;
    }
    case "expenses": {
      const expenses = await db.expense.findMany({
        where: isDateString(from) || isDateString(to)
          ? { date: { ...(isDateString(from) ? { gte: dateOnly(from) } : {}), ...(isDateString(to) ? { lte: dateOnly(to) } : {}) } }
          : {},
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      });
      rows = [["Date", "Expense name", "Nature of expense", "Rate", "Quantity", "Amount", "Mode", "Paid through", "Remark"]];
      for (const e of expenses) {
        rows.push([d(e.date), e.description, e.category, e.rate ? Number(e.rate) : "", e.quantity ? Number(e.quantity) : "",
          Number(e.amount), MODE_LABEL[e.payment_type], e.paid_by, e.remark]);
      }
      break;
    }
    case "purchases": {
      const purchases = await db.bulkPurchase.findMany({
        where: hasTs ? { date: ts } : {},
        include: { company: true, items: { include: { bought_from: true } }, payments: true },
        orderBy: { date: "asc" },
      });
      rows = [["Date", "Type", "Supplier / seller", "Phone", "Items", "Units", "Total cost", "Payment", "Paid", "Still owed"]];
      for (const p of purchases) {
        const buyback = p.items.some(i => i.source_type === "BUYBACK");
        rows.push([d(p.date), buyback ? "Buyback" : "Purchase", p.company?.name ?? p.supplier_name,
          buyback ? p.items[0]?.bought_from?.phone : p.company?.phone,
          p.items.map(i => `${i.brand} ${i.model_name} (${i.sku})`).join("; "),
          p.items.reduce((a, i) => a + i.quantity, 0), Number(p.total_cost), MODE_LABEL[p.payment_type],
          purchaseDue(p).paid, purchaseDue(p).due]);
      }
      break;
    }
    case "payments": {
      const payments = await db.payment.findMany({
        where: hasTs ? { date: ts } : {},
        include: { order: { include: { customer: true } }, booking: true },
        orderBy: { date: "asc" },
      });
      rows = [["Date", "Against", "Customer", "Amount", "Mode", "Reference", "Note"]];
      for (const p of payments) {
        rows.push([d(p.date), p.order?.invoice_no ?? p.booking?.booking_no, p.order?.customer.name ?? p.booking?.customer_name,
          Number(p.amount), MODE_LABEL[p.mode], p.reference, p.note]);
      }
      break;
    }
    case "stock": {
      const items = await db.item.findMany({ where: { status: { in: ["IN_STOCK", "RESERVED"] } }, orderBy: [{ category: "asc" }, { sku: "asc" }] });
      rows = [["SKU", "Category", "Brand", "Model", "Specs", "Serial", "Grade", "Qty", "Cost", "Selling price", "Stock value (cost)", "Status"]];
      for (const i of items) {
        rows.push([i.sku, CATEGORY_LABEL[i.category], i.brand, i.model_name, i.specs_summary, i.serial_number, i.grade,
          i.quantity, Number(i.cost_price), Number(i.selling_price), Number(i.cost_price) * i.quantity, STATUS_LABEL[i.status]]);
      }
      break;
    }
    default:
      return NextResponse.json({ error: "Unknown export" }, { status: 404 });
  }

  const name = `stockpad-${kind}-${isDateString(from) ? from : "all"}${isDateString(to) ? `-to-${to}` : ""}.csv`;
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const range = isDateString(from) && isDateString(to) ? `${day(from)} to ${day(to)}`
    : isDateString(from) ? `from ${day(from)}` : isDateString(to) ? `up to ${day(to)}` : "all dates";
  auth.log({ action: "export.download", summary: `Downloaded ${kind} CSV, ${range} (${Math.max(0, rows.length - 1)} rows)` });
  return new NextResponse(csv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
    },
  });
}

export const GET = withAuth(handleGET, "money");
