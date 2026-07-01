// src/lib/ids.ts
// Auto-generate sequential SKUs and invoice numbers from the DB

import { db } from "./db";

export async function generateSKU(): Promise<string> {
  // Find the highest existing SKU number
  const last = await db.item.findFirst({
    orderBy: { sku: "desc" },
    select: { sku: true },
  });

  let next = 1;
  if (last?.sku) {
    const num = parseInt(last.sku.replace("ITEM-", ""), 10);
    if (!isNaN(num)) next = num + 1;
  }

  return `ITEM-${String(next).padStart(3, "0")}`;
}

export async function generateInvoiceNo(): Promise<string> {
  const last = await db.order.findFirst({
    orderBy: { invoice_no: "desc" },
    select: { invoice_no: true },
  });

  let next = 1;
  if (last?.invoice_no) {
    const num = parseInt(last.invoice_no.replace("INV-", ""), 10);
    if (!isNaN(num)) next = num + 1;
  }

  return `INV-${String(next).padStart(4, "0")}`;
}
