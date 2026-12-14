# Serial numbers, warranty and cheat-proof bills: design

Date: 2026-12-14. Status: approved by the owner ("yes build it"). Short design.

## Why

The shop sells refurbished laptops and parts. When a customer comes back, StockPad must be able to
prove that it is the exact unit that was sold, with the configuration and condition it had, and
whether the warranty still covers it. Today it often can't: multi-unit purchases drop serial
numbers, no warranty is recorded, the bill prints only a free-text summary, the returns screen
never asks for the serial, and the label has no serial or shop name.

## Goals (as approved)

- **Serial numbers.** The purchase form has one serial box per unit, filled by scanning the sticker
  under each laptop. A laptop, desktop, monitor or server can't be sold until its serial number is
  recorded; if it is missing, the sale screen asks for it. A serial number already used by another
  unit is refused.
- **Warranty.** Default periods per category in Settings (for example laptops 3 months, parts
  7 days). The sale screen fills them in and they can be changed. The bill prints
  "Warranty 3 months, until 13 Mar 2027" or "No warranty" against each item.
- **Bill.** Under each item: serial number, grade, processor, RAM, storage, screen and condition
  notes.
- **Returns.** After the label is scanned, whoever takes the return types or scans the serial
  number from the machine. If it doesn't match, the return is refused unless the owner or a
  manager writes a reason, which goes into the activity log. A red line shows if the warranty has
  ended.
- **Label.** Adds the serial number and shop name, the grade on its own line, a sharp barcode.
  Keeps the line barcode (Code 128), which every USB scanner reads.

## Non-goals

- No QR code: the record in StockPad is the proof; the label only has to identify the unit.
- No blocking of returns after the warranty ends (shown in red and logged; the owner decides).
- No photos, signatures or ID checks (listed as later improvements).
- Replacement units still don't become lines on the bill (existing behaviour).

## Anti-goals

- A bill that changes after the sale. If a returned unit is restocked and edited, or its serial is
  corrected at a return, the old bill must still show what was sold.
- Slowing the counter for parts: quantity items (RAM, cables) never need a serial.

## Approaches considered

1. **Serial in StockPad, line barcode on the label (chosen).** The label identifies the unit; the
   bill and the database prove what was sold. Works with every scanner the shop has.
2. QR code carrying the full details. Phone-readable, but the details on a sticker prove nothing
   (anyone can print one), most USB scanners in shops read only line barcodes, and 62 x 40 mm
   leaves little room.
3. Rely on the label sticker alone. Stickers can be peeled and moved, so it can't catch a swapped
   unit.

## Decisions (builder's calls, made while writing this down)

- **Which items need a serial:** stock tracked one unit per SKU (INDIVIDUAL) in the categories
  laptop, desktop/CPU, monitor and server. Other individual items may carry one (checked for
  duplicates, printed, verified at return), but don't need one.
- **Serial format:** spaces removed, upper case (scanners and typing then agree). Existing serials
  are normalised by the database update.
- **Duplicates:** refused when another unit with that serial is still with the shop (any status but
  Sold), or when the same serial appears twice in one form. Allowed when the other unit is Sold: a
  machine sold earlier can come back as a buyback. Checked by StockPad, not by a database unique
  index, because existing data may already hold duplicates.
- **The bill keeps its own copy:** each sold line stores the serial and the unit's description
  (brand, model, summary, processor, RAM, storage, screen, grade, condition) at the moment of
  sale. Bills render from that copy; bills made before this change render from the item as today.
- **Warranty choices:** No warranty, 7 days, 15 days, 1 month, 2 months, 3 months, 6 months, 1 year.
  Counted from the sale day in calendar months (31 Jan + 1 month = 28/29 Feb); the end day is
  included. Stored per sold line (period and end date).
- **No default set:** the sale must pick one ("Choose the warranty for ITEM-0012"). StockPad never
  invents a warranty on the client's legal document.
- **Returns check:** the typed serial is compared with the serial on that bill (the bill's copy;
  for older bills, the item's serial). A mismatch, or a sale with no serial recorded, needs a
  written reason; returns are already limited to owners and managers. The reason, the serial
  received and whether it matched are stored with the return and written to the activity log. The
  unit's record is updated to the serial actually received (the bill keeps the old one).
- **Replacement units** without a serial need one before they leave; it is stored on the return.
- **Labels** fetch the shop name from Settings and use a vector (SVG) barcode without the repeated
  SKU text under it.

## Constraints

- Database changes go in `prisma/migration_v3.sql` as idempotent SQL (the client has not run v3
  yet). Never `prisma migrate dev` on the client database.
- Staff (sell-only) must still never receive costs or suppliers; the new fields carry neither.
- Tests first; all suites run once, in order, on a fresh test database and server.

## Left to the builder

Exact wording of messages, layout details of the new fields, and test names.
