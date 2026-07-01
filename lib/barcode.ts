// src/lib/barcode.ts
// Generates a Code 128 barcode as a PNG Buffer (for printing labels)
// Usage: const png = await generateBarcode("ITEM-001")

import bwipjs from "bwip-js";

export async function generateBarcode(sku: string): Promise<Buffer> {
  return bwipjs.toBuffer({
    bcid: "code128",      // Code 128 — works with all standard scanners
    text: sku,
    scale: 3,
    height: 12,           // Bar height in mm
    includetext: true,    // Print the SKU text below the barcode
    textxalign: "center",
  });
}

// Generate a printable label as HTML (send this to the browser's print dialog)
export function generateLabelHTML(item: {
  sku: string;
  brand: string;
  model_name: string;
  specs_summary?: string | null;
  grade?: string | null;
  selling_price: number | string;
}): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <style>
    @page { size: 62mm 40mm; margin: 0; }
    body { margin: 0; font-family: Arial, sans-serif; }
    .label {
      width: 62mm; height: 40mm;
      padding: 3mm;
      display: flex; flex-direction: column;
      justify-content: space-between;
      box-sizing: border-box;
    }
    .sku   { font-size: 10pt; font-weight: bold; letter-spacing: 1px; }
    .name  { font-size: 8pt; }
    .specs { font-size: 7pt; color: #555; }
    .price { font-size: 9pt; font-weight: bold; }
    img    { width: 100%; }
  </style>
</head>
<body>
  <div class="label">
    <div>
      <div class="sku">${item.sku}</div>
      <div class="name">${item.brand} ${item.model_name}${item.grade ? ` · Grade ${item.grade}` : ""}</div>
      ${item.specs_summary ? `<div class="specs">${item.specs_summary}</div>` : ""}
    </div>
    <img src="/api/barcode/${item.sku}" alt="${item.sku}"/>
    <div class="price">₹${Number(item.selling_price).toLocaleString("en-IN")}</div>
  </div>
  <script>window.onload = () => window.print();</script>
</body>
</html>`;
}
