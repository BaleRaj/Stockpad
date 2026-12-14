// lib/serials.ts — one serial number, one unit with the shop.
// Checked here rather than by a unique index: older data may already hold duplicates, and a unit
// sold earlier can come back as a buyback with the same serial.

import type { Prisma, PrismaClient } from "@prisma/client";
import { HttpError } from "./http";

type Db = Prisma.TransactionClient | PrismaClient;

/** Refuses a serial entered twice in one request (400), or one already on another unit that is
 *  still with the shop, which is any status but Sold (409). Serials must already be normalised. */
export async function assertSerialsFree(tx: Db, serials: string[], exceptItemIds: string[] = []): Promise<void> {
  const seen = new Set<string>();
  for (const s of serials) {
    if (seen.has(s)) throw new HttpError(400, `Serial number ${s} is entered twice`);
    seen.add(s);
  }
  if (!seen.size) return;
  const taken = await tx.item.findFirst({
    where: { serial_number: { in: [...seen] }, status: { not: "SOLD" }, id: { notIn: exceptItemIds } },
    select: { sku: true, serial_number: true },
  });
  if (taken) throw new HttpError(409, `Serial number ${taken.serial_number} is already on ${taken.sku}`);
}

/** Items counted by quantity (RAM, cables) have no serial number. */
export function quantityItemSerialError(name: string): HttpError {
  return new HttpError(400, `${name} is counted by quantity, so it has no serial number`);
}
