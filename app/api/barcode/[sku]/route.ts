import { NextRequest, NextResponse } from "next/server";
import { generateBarcodeSvg } from "@/lib/barcode";
import { withAuth } from "@/lib/require-auth";

async function handleGET(_: NextRequest, { params }: { params: Promise<{ sku: string }> }) {
  const { sku } = await params;
  if (!/^[A-Za-z0-9-]{1,40}$/.test(sku)) return NextResponse.json({ error: "Invalid SKU" }, { status: 400 });
  try {
    return new NextResponse(generateBarcodeSvg(sku), {
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "private, max-age=86400",
      },
    });
  } catch {
    return NextResponse.json({ error: "Barcode generation failed" }, { status: 500 });
  }
}

export const GET = withAuth(handleGET, "view_stock");
