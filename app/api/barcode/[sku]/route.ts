import { NextRequest, NextResponse } from "next/server";
import { generateBarcode } from "@/lib/barcode";

export async function GET(_: NextRequest, { params }: { params: Promise<{ sku: string }> }) {
  const { sku } = await params;
  try {
    const png = await generateBarcode(sku);
    return new NextResponse(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch (err) {
    return NextResponse.json({ error: "Barcode generation failed" }, { status: 500 });
  }
}