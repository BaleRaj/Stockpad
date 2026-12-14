// lib/customers.ts
// Who a sale or a buyback is with. A phone number alone doesn't pick the customer: family members
// share numbers, and a bill must carry the name typed at the counter.

import type { Prisma } from "@prisma/client";

const plain = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** Two names belong to the same customer when they differ only in capitals or spacing. */
export function sameCustomerName(a: string, b: string): boolean {
  return plain(a) === plain(b);
}

/** The customer with this phone number and name, or a new one. Without a phone, always a new one. */
export async function findOrCreateCustomer(tx: Prisma.TransactionClient, name: string, phone?: string) {
  if (phone) {
    const samePhone = await tx.customer.findMany({ where: { phone }, orderBy: { createdAt: "asc" } });
    const match = samePhone.find(c => sameCustomerName(c.name, name));
    if (match) return match;
  }
  return tx.customer.create({ data: { name, phone } });
}
