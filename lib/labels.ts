// lib/labels.ts — prints 62 × 40 mm barcode stickers (one per unit) in a new window.
// Works with any thermal label printer set to that paper size, or on A4 for testing.
// The serial number on the label lets staff check each sticker went on the right machine.

import { configText } from "./item-text";

export type LabelItem = {
  sku: string;
  brand: string;
  model_name: string;
  grade?: string | null;
  serial_number?: string | null;
  processor?: string | null;
  ram_size?: string | null;
  storage?: string | null;
  display_size?: string | null;
  specs_summary?: string | null;
  selling_price: string | number;
};

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** The whole printable page: one label per unit, in the order given. */
export function labelSheetHtml(items: LabelItem[], opts: { showPrice: boolean; shopName: string }): string {
  const labels = items.map(i => {
    const config = configText(i);
    return `
    <div class="label">
      ${opts.shopName ? `<div class="shop">${esc(opts.shopName)}</div>` : ""}
      <div class="sku">${esc(i.sku)}</div>
      <div class="name">${esc(i.brand)} ${esc(i.model_name)}</div>
      ${i.grade ? `<div class="grade">Grade ${esc(i.grade)}</div>` : ""}
      ${config ? `<div class="config">${esc(config)}</div>` : ""}
      ${i.serial_number ? `<div class="sn">S/N ${esc(i.serial_number)}</div>` : ""}
      <img src="/api/barcode/${encodeURIComponent(i.sku)}" alt="${esc(i.sku)}"/>
      ${opts.showPrice ? `<div class="price">₹${Number(i.selling_price).toLocaleString("en-IN")}</div>` : ""}
    </div>`;
  }).join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Labels (${items.length})</title><style>
    @page { size: 62mm 40mm; margin: 0; }
    body { margin: 0; font-family: Bahnschrift, Arial, sans-serif; color: #000; }
    .label { width: 62mm; height: 40mm; padding: 2mm 3mm; box-sizing: border-box; display: flex; flex-direction: column;
             justify-content: space-between; page-break-after: always; overflow: hidden; }
    .label > div { line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .shop { font-size: 6.5pt; font-weight: 600; }
    .sku { font-size: 12pt; font-weight: 700; letter-spacing: 0.5px; }
    .name { font-size: 8pt; }
    .grade { font-size: 7.5pt; font-weight: 700; }
    .config { font-size: 6.5pt; }
    .sn { font-size: 7.5pt; font-weight: 700; font-family: Consolas, "Courier New", monospace; }
    .price { font-size: 9pt; font-weight: 700; }
    img { display: block; width: 100%; height: 11mm; object-fit: contain; }
  </style></head><body>${labels}</body></html>`;
}

export function printLabels(items: LabelItem[], opts: { showPrice?: boolean } = {}) {
  if (!items.length) return;
  const w = window.open("", "_blank");
  if (!w) {
    alert("Allow pop-ups for this site to print labels.");
    return;
  }
  w.document.write(`<!DOCTYPE html><title>Labels</title><p style="font-family: Arial, sans-serif">Preparing labels…</p>`);
  w.document.close();
  // The shop name comes from Settings; labels still print without it if that fails.
  fetch("/api/settings")
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((s: { business_name?: string } | null) => {
      w.document.open();
      w.document.write(labelSheetHtml(items, { showPrice: opts.showPrice ?? true, shopName: s?.business_name ?? "" }));
      w.document.close();
      // Print once every barcode image has loaded. Done from this page, because the pop-up shares
      // StockPad's Content Security Policy, which blocks scripts written into it.
      const images = Array.from(w.document.images);
      return Promise.all(images.map(img => (img.complete ? 0 : new Promise(done => { img.onload = img.onerror = done; }))));
    })
    .then(() => { w.focus(); w.print(); });
}
