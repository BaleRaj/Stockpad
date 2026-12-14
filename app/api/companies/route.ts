// app/api/companies/route.ts

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isValidGstin } from "@/lib/gst";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { withAuth, type AuthContext } from "@/lib/require-auth";

const text = z.string().trim().nullish().transform(v => v || null);

const CompanySchema = z.object({
  name:       z.string().trim().min(1, "Company name is required"),
  short_name: text,
  gst_number: text.transform(v => v?.toUpperCase() ?? null),
  phone:      text,
  location:   text,
  type:       z.enum(["BUYER", "SELLER", "BOTH"]).default("BOTH"),
});

// GET /api/companies?type=SELLER&q=raj
async function handleGET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const type = sp.get("type");
  const q = sp.get("q")?.trim();

  const and: Prisma.CompanyWhereInput[] = [];
  if (type === "BUYER" || type === "SELLER") and.push({ OR: [{ type }, { type: "BOTH" }] });
  if (type === "BOTH") and.push({ type: "BOTH" });
  if (q) {
    and.push({
      OR: [
        { name:       { contains: q, mode: "insensitive" } },
        { short_name: { contains: q, mode: "insensitive" } },
        { gst_number: { contains: q, mode: "insensitive" } },
        { location:   { contains: q, mode: "insensitive" } },
      ],
    });
  }

  const companies = await db.company.findMany({ where: { AND: and }, orderBy: { name: "asc" } });
  return NextResponse.json(companies);
}

// POST /api/companies
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = CompanySchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    if (parsed.data.gst_number && !isValidGstin(parsed.data.gst_number)) {
      throw new HttpError(400, "GSTIN looks wrong. It should be 15 characters, like 27ABCDE1234F1Z5");
    }
    const company = await db.company.create({ data: parsed.data });
    auth.log({ action: "company.create", summary: `Added company ${company.name}`, entityType: "company", entityId: company.id });
    return NextResponse.json(company, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "sell");
export const POST = withAuth(handlePOST, "companies");
