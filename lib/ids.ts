// lib/ids.ts
// Sequential SKUs (ITEM-001) and invoice numbers (INV-0001).
//
// The highest number is found numerically in SQL. Sorting the text instead
// ranks "ITEM-999" above "ITEM-1000", which made every SKU after 999 a duplicate.

import { Prisma, PrismaClient } from "@prisma/client";
import { db } from "./db";

type Client = PrismaClient | Prisma.TransactionClient;

export async function nextSkuNumber(client: Client = db): Promise<number> {
  const rows = await client.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(CAST(SUBSTRING("sku" FROM 6) AS INTEGER)) AS max
    FROM "Item"
    WHERE "sku" ~ '^ITEM-[0-9]+$'`;
  return Number(rows[0]?.max ?? 0) + 1;
}

export function formatSku(n: number): string {
  return `ITEM-${String(n).padStart(3, "0")}`;
}

export async function generateSKU(client: Client = db): Promise<string> {
  return formatSku(await nextSkuNumber(client));
}

export async function generateInvoiceNo(client: Client = db): Promise<string> {
  const rows = await client.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(CAST(SUBSTRING("invoice_no" FROM 5) AS INTEGER)) AS max
    FROM "Order"
    WHERE "invoice_no" ~ '^INV-[0-9]+$'`;
  const next = Number(rows[0]?.max ?? 0) + 1;
  return `INV-${String(next).padStart(4, "0")}`;
}

export async function generateBookingNo(client: Client = db): Promise<string> {
  const rows = await client.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(CAST(SUBSTRING("booking_no" FROM 4) AS INTEGER)) AS max
    FROM "Booking"
    WHERE "booking_no" ~ '^BK-[0-9]+$'`;
  const next = Number(rows[0]?.max ?? 0) + 1;
  return `BK-${String(next).padStart(4, "0")}`;
}

// Two saves at the same moment can pick the same number; the unique index
// rejects the second one (P2002). Run the whole save again with a fresh number.
export async function withUniqueRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const isUniqueClash = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
      if (!isUniqueClash || i >= attempts) throw e;
    }
  }
}
