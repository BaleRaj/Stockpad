// app/api/items/counts/route.ts — units in stock per category (for the inventory filter chips)
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { withAuth } from "@/lib/require-auth";

async function handleGET() {
  const rows = await db.item.groupBy({
    by: ["category"],
    where: { status: "IN_STOCK" },
    _sum: { quantity: true },
  });
  return NextResponse.json(Object.fromEntries(rows.map(r => [r.category, r._sum.quantity ?? 0])));
}

export const GET = withAuth(handleGET, "view_stock");
