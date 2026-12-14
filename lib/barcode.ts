// lib/barcode.ts
// Code 128 barcode as SVG: drawn as vectors, so it prints sharp on any label printer.
// Labels are printed by lib/labels.ts.   Usage: const svg = generateBarcodeSvg("ITEM-001")

import bwipjs from "bwip-js/node"; // the server build; it declares its own types

export function generateBarcodeSvg(sku: string): string {
  const svg = bwipjs.toSVG({
    bcid: "code128",      // Code 128: every USB scanner reads it
    text: sku,
    scale: 2,
    height: 10,           // bar height in mm
    includetext: false,   // the label prints the SKU in large type above the bars
    paddingwidth: 10,     // blank margin of 10 bar widths on each side, which scanners need
  });
  // Give the image a size, so the label page can lay it out before printing.
  const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  return box ? svg.replace("<svg ", `<svg width="${box[1]}" height="${box[2]}" `) : svg;
}
