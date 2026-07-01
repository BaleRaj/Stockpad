// app/api/companies/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

// GET /api/companies
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type");
  const q    = searchParams.get("q");

const companies = await db.company.findMany({
  where: {
    AND: [
      // Type filter — always include BOTH
      type ? { OR: [{ type: type as any }, { type: "BOTH" }] } : {},
      // Search filter
      q ? {
        OR: [
          { name:       { contains: q, mode: "insensitive" } },
          { short_name: { contains: q, mode: "insensitive" } },
          { gst_number: { contains: q, mode: "insensitive" } },
          { location:   { contains: q, mode: "insensitive" } },
        ],
      } : {},
    ],
  },
  orderBy: { name: "asc" },
});

  return NextResponse.json(companies);
}

// POST /api/companies
export async function POST(req: NextRequest) {
  const body = await req.json();
  if (!body.name) return NextResponse.json({ error: "Name is required" }, { status: 400 });

  const company = await db.company.create({ data: body });
  return NextResponse.json(company, { status: 201 });
}
