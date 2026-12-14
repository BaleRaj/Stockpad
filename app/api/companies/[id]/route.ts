// app/api/companies/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isValidGstin } from "@/lib/gst";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const text = z.string().trim().nullish().transform(v => v || null);

const CompanyUpdate = z.object({
  name:       z.string().trim().min(1, "Company name is required"),
  short_name: text,
  gst_number: text.transform(v => v?.toUpperCase() ?? null),
  phone:      text,
  location:   text,
  type:       z.enum(["BUYER", "SELLER", "BOTH"]),
}).partial();

async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }, auth: AuthContext) {
  try {
    const { id } = await params;
    const parsed = CompanyUpdate.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    if (parsed.data.gst_number && !isValidGstin(parsed.data.gst_number)) {
      throw new HttpError(400, "GSTIN looks wrong. It should be 15 characters, like 27ABCDE1234F1Z5");
    }
    const company = await db.company.update({ where: { id }, data: parsed.data });
    auth.log({ action: "company.update", summary: `Edited company ${company.name}`, entityType: "company", entityId: id, details: parsed.data });
    return NextResponse.json(company);
  } catch (e) {
    return jsonError(e);
  }
}

// Companies with purchases or sales are kept, so company-wise history is never lost.
async function handleDELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }, auth: AuthContext) {
  try {
    const { id } = await params;
    const [purchases, orders] = await Promise.all([
      db.bulkPurchase.count({ where: { companyId: id } }),
      db.order.count({ where: { companyId: id } }),
    ]);
    if (purchases || orders) {
      throw new HttpError(409, `This company has ${purchases} purchase(s) and ${orders} sale(s), so it can't be deleted. Edit it instead.`);
    }
    const gone = await db.company.delete({ where: { id } });
    auth.log({ action: "company.delete", summary: `Deleted company ${gone.name}`, entityType: "company", entityId: id });
    return NextResponse.json({ success: true });
  } catch (e) {
    return jsonError(e);
  }
}

export const PATCH = withAuth(handlePATCH, "companies");
export const DELETE = withAuth(handleDELETE, "companies");
