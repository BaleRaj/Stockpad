// lib/settings.ts
// Business profile used on invoices and in the app header.
// Falls back to the old BUSINESS_NAME / SELLER_GST environment variables until Settings is saved.

import { db } from "./db";
import { isWarrantyCode, type WarrantyCode } from "./item-text";

/** Default warranty per item category, e.g. { LAPTOP: "3M", COMPONENT: "7D" }. A missing category
 *  means the warranty is chosen at each sale. */
export type WarrantyDefaults = Partial<Record<string, WarrantyCode>>;

/** Keeps only valid entries of the stored JSON. */
export function cleanWarrantyDefaults(json: unknown): WarrantyDefaults {
  if (!json || typeof json !== "object" || Array.isArray(json)) return {};
  return Object.fromEntries(Object.entries(json).filter(([, v]) => isWarrantyCode(v)));
}

export type BusinessSettings = {
  business_name: string;
  tagline: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  gst_number: string | null;
  bank_name: string | null;
  bank_account: string | null;
  bank_ifsc: string | null;
  upi_id: string | null;
  invoice_terms: string | null;
  warranty_defaults: WarrantyDefaults;
};

export async function getSettings(): Promise<BusinessSettings> {
  const row = await db.setting.findUnique({ where: { id: "default" } });
  if (row) {
    return {
      business_name: row.business_name, tagline: row.tagline, address: row.address, city: row.city, state: row.state,
      state_code: row.state_code, pincode: row.pincode, phone: row.phone, email: row.email, gst_number: row.gst_number,
      bank_name: row.bank_name, bank_account: row.bank_account, bank_ifsc: row.bank_ifsc, upi_id: row.upi_id,
      invoice_terms: row.invoice_terms, warranty_defaults: cleanWarrantyDefaults(row.warranty_defaults),
    };
  }
  return {
    business_name: process.env.BUSINESS_NAME || "StockPad",
    tagline: "Refurbished Electronics",
    address: null, city: null, state: null, state_code: null, pincode: null,
    phone: null, email: null,
    gst_number: process.env.SELLER_GST || null,
    bank_name: null, bank_account: null, bank_ifsc: null, upi_id: null,
    invoice_terms: null, warranty_defaults: {},
  };
}
