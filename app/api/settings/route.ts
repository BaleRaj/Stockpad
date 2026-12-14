// app/api/settings/route.ts — business profile for invoices

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { CATEGORY_VALUES } from "@/lib/catalog";
import { WARRANTY_CODES } from "@/lib/item-text";
import { isValidGstin } from "@/lib/gst";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const text = z.string().trim().nullish().transform(v => v || null);

const SettingsSchema = z.object({
  business_name: z.string().trim().min(1, "Enter the business name"),
  tagline:       text,
  address:       text,
  city:          text,
  state:         text,
  state_code:    text,
  pincode:       text,
  phone:         text,
  email:         text,
  gst_number:    text,
  bank_name:     text,
  bank_account:  text,
  bank_ifsc:     text,
  upi_id:        text,
  invoice_terms: text,
  // Left out: the saved defaults stay as they are.
  warranty_defaults: z.partialRecord(z.enum(CATEGORY_VALUES), z.enum(WARRANTY_CODES, { error: "Choose a warranty from the list" })).optional(),
});

// Setting names in plain words, for the activity log.
const SETTING_LABEL: Record<string, string> = {
  business_name: "business name", gst_number: "GSTIN", state_code: "state code", upi_id: "UPI ID",
  bank_name: "bank name", bank_account: "bank account", bank_ifsc: "IFSC", invoice_terms: "invoice terms",
  warranty_defaults: "warranty defaults",
};

/** Compares setting values; objects (warranty defaults) by their entries, in any key order. */
function sameValue(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => v && typeof v === "object" ? JSON.stringify(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : String(v ?? "");
  return norm(a) === norm(b);
}

async function handleGET() {
  return NextResponse.json(await getSettings());
}

async function handlePUT(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = SettingsSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const d = { ...parsed.data, gst_number: parsed.data.gst_number?.toUpperCase() ?? null };
    if (d.gst_number && !isValidGstin(d.gst_number)) {
      throw new HttpError(400, "GSTIN looks wrong. It should be 15 characters, like 27ABCDE1234F1Z5");
    }
    if (d.gst_number && !d.state_code) d.state_code = d.gst_number.slice(0, 2);

    const before = await getSettings();
    const saved = await db.setting.upsert({ where: { id: "default" }, update: d, create: { id: "default", ...d } });
    const changed = Object.keys(d).filter(k => d[k as keyof typeof d] !== undefined && !sameValue(before[k as keyof typeof before], saved[k as keyof typeof saved]));
    auth.log({
      action: "settings.update",
      summary: changed.length ? `Changed business settings: ${changed.map(k => SETTING_LABEL[k] ?? k.replace(/_/g, " ")).join(", ")}` : "Saved business settings with no changes",
      details: Object.fromEntries(changed.map(k => [k, { from: before[k as keyof typeof before] ?? null, to: saved[k as keyof typeof saved] ?? null }])),
    });
    return NextResponse.json(saved);
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "signed_in");
export const PUT = withAuth(handlePUT, "settings");
