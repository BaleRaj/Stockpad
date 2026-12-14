# Replacement Units on the Bill: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A replacement unit goes onto the original bill as a no-charge line. It carries its own serial, details and warranty, so it can be returned again and is printed on the bill.

**Architecture:** `OrderItem.fromReturnId` marks a line as a replacement and links it to the return that gave it. Pure helpers in `lib/replacements.ts` decide:
- which line is a unit's current one;
- what a replacement line is worth, following the chain back to the sale line;
- that a replacement line's cost is skipped in profit, because `returnImpact` already counts it.

The returns API creates the line, and the printed bill, the reports and three screens read it.

**Tech Stack:** Next.js 16 App Router, Prisma 5 with PostgreSQL, zod 4, React 19, Tailwind 4. Tests use `node --test` for units and the `tests/*.mjs` suites against a test server.

**Spec:** `docs/superpowers/specs/2026-12-14-replacements-on-bill-design.md`

## Global Constraints

- Change the schema only by adding idempotent SQL to `prisma/migration_v3.sql` (IF NOT EXISTS / DROP ... IF EXISTS) and the matching `prisma/schema.prisma`. Never run `prisma migrate dev`.
- Run tests only against the throwaway cluster on port 54329, with database names containing "test". Never use the `.env` database.
- Make no commits until the user asks. Work stays on branch `replacements-on-bill`.
- Replacement lines have `unit_price` 0, `discount` 0 and `line_total` 0. They never change a bill's total, GST, payments or balance.
- Store the carried-over warranty code as the literal `"REST"`. It is not one of `WARRANTY_CODES`, so it is never offered at a sale or in Settings.
- Screen text is plain, in sentence case, and names things as the shop does: bill, replacement, warranty.
- Next.js: read `node_modules/next/dist/docs/` before using any Next API not already used in this codebase.

## Review Focus

1. A quantity item (RAM) replaced by another quantity item: the line takes the returned quantity and no serial, and its value is the per-unit price paid. Task 3 tests this.
2. A replaced line with no warranty recorded: "REST" is refused; with no choice, the Settings default for the category applies; with no default either, the server asks for a choice. Task 3 tests this.
3. A chain (A replaced by B, B replaced by C): C is valued at what was paid for A, has its own warranty, and only C can still be returned. Task 3 tests this.
4. Refunding a replacement on a credit bill with refund mode CREDIT reduces that same bill's balance. Task 3 tests this.
5. A unit that is returned and later given back as a replacement on the same bill has two lines; its current line is the replacement one. Task 1 tests this with a unit test.

---

### Task 1: Helpers for replacement lines and the carried-over warranty

**Files:**
- Create: `lib/replacements.ts`
- Modify: `lib/item-text.ts`, `lib/orders.ts`
- Test: `tests/unit/replacements.test.mjs` (new), `tests/unit/item-text.test.mjs`

**Interfaces:**
- Produces, in `lib/replacements.ts` (no imports besides types):
  - `type Num = number | string | { toString(): string }`
  - `type BillLine = { itemId: string; quantity: number; line_total: Num; fromReturnId?: string | null }`
  - `type BillForValue = { total: Num; order_items: BillLine[]; returns: { id: string; items: { itemId: string; quantity: number }[] }[] }`. `returns` must be in creation order; `ORDER_INCLUDE` already sorts them by createdAt ascending.
  - `isReplacementLine(li: { fromReturnId?: string | null }): boolean`
  - `lineMargin(li: BillLine & { item: { cost_price: Num } }): number`: `line_total - cost*qty` for sale lines, `0` for replacement lines.
  - `currentLine<T extends BillLine>(order: { order_items: T[]; returns: { id: string }[] }, itemId: string): T | undefined`: the item's replacement line from the latest return, else its first sale line.
  - `paidPerUnitOf(order: BillForValue, itemId: string): number`: rounded to 2 decimals.
    - A sale line is valued as (sum of the item's sale-line totals / sum of their quantities) × (bill total / bill subtotal).
    - A replacement line from return k is the quantity-weighted average of the value of each returned item's line as it stood before return k. That line is the item's newest line among the sale lines and the replacement lines from returns earlier than k.
    - Returns 0 when the item is not on the bill.
- Produces, in `lib/item-text.ts`:
  - `export const REST_OF_ORIGINAL = "REST"`
  - `warrantyText("REST", "2027-03-14")` gives `"Warranty until 14 Mar 2027 (rest of the original warranty)"`.
  - `warrantyState` already handles any code with an end date; this task adds a test for REST.
- Changes, in `lib/orders.ts`: `orderProfit` sums `lineMargin` instead of its inline margin.

- [ ] **Step 1: Write the failing tests**

`tests/unit/replacements.test.mjs` uses one bill fixture: total 27140, subtotal 23000 (GST 18%).
- Line A: itemId "A", qty 1, line_total 20000.
- Line K: itemId "K", qty 2, line_total 3000.
- Line B: itemId "B", qty 1, line_total 0, fromReturnId "r1".
- Line C: itemId "C", qty 1, line_total 0, fromReturnId "r2".
- Line Q: itemId "Q", qty 2, line_total 0, fromReturnId "r3".
- Returns:
  - r1: items [{ itemId "A", quantity 1 }]
  - r2: items [{ itemId "B", quantity 1 }]
  - r3: items [{ itemId "K", quantity 2 }]

Tests:
- `isReplacementLine`: true for `{ fromReturnId: "r1" }`; false for `{ fromReturnId: null }` and `{}`.
- `lineMargin`: a sale line 20000 at cost 12000 gives 8000; a replacement line at cost 15000 gives 0.
- `paidPerUnitOf`:
  - "A" → 23600 (20000 × 27140/23000)
  - "K" → 1770
  - "B" → 23600 (replaced A)
  - "C" → 23600 (a chain through B)
  - "Q" → 1770 (quantity replacement of K)
  - "X" (not on the bill) → 0
- Swap-back case, with a second fixture where A is replaced by B (r1), then B by A (r2):
  - Lines: A sale; B from r1; A from r2.
  - `currentLine(order, "A")` is the A line with fromReturnId "r2".
  - `paidPerUnitOf(order, "A")` gives 23600, terminating with no cycle.

In `tests/unit/item-text.test.mjs`:
- `warrantyText("REST", "2027-03-14") === "Warranty until 14 Mar 2027 (rest of the original warranty)"`
- `warrantyState("REST", "2027-03-14", "2026-12-20")` deep-equals `{ kind: "active", until: "2027-03-14", daysLeft: 84 }`

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npm run --silent test:unit`
Expected: FAIL. `lib/replacements.ts` cannot be found, and the REST text assertion fails.

- [ ] **Step 3: Implement `lib/replacements.ts`, then REST in `warrantyText`, then `orderProfit` using `lineMargin`**

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npm run --silent test:unit`
Expected: PASS, with 0 failures.

- [ ] **Step 5: Record the task** (no commit; see Global Constraints)

---

### Task 2: Link bill lines to the return that gave them

**Files:**
- Modify: `prisma/schema.prisma`, `prisma/migration_v3.sql`

**Interfaces:**
- Produces:
  - `OrderItem.fromReturnId String?` with relation `fromReturn Return? @relation("ReturnReplacementLine", fields: [fromReturnId], references: [id])` and `@@index([fromReturnId])`.
  - `Return.replacementLines OrderItem[] @relation("ReturnReplacementLine")`.
- Adds section 17 to the SQL:
  - `ADD COLUMN IF NOT EXISTS "fromReturnId" TEXT`
  - FK `"OrderItem_fromReturnId_fkey"`: ON DELETE SET NULL, ON UPDATE CASCADE; dropped if it exists, then added.
  - `CREATE INDEX IF NOT EXISTS "OrderItem_fromReturnId_idx"`

- [ ] **Step 1: Measure the drift before the change**

Run, on a scratch database:
- `bash rebuild_db.sh stockpad_migtest normal`
- `npx prisma migrate diff --from-url <stockpad_migtest> --to-schema-datamodel prisma/schema.prisma --script > drift_rep_before.sql`

Expected: identical to the accepted `drift_final.sql`.

- [ ] **Step 2: Add the schema fields, then measure the drift again before adding the SQL (RED)**

Run: the same `migrate diff`.
Expected: it now also lists the new column, FK and index. The schema asks for what the SQL doesn't create yet.

- [ ] **Step 3: Add section 17 to `migration_v3.sql`**

- [ ] **Step 4: Rebuild the scratch database, run `migration_v3.sql` a second time, and diff again (GREEN)**

Expected:
- Both runs exit 0.
- The drift is identical to `drift_final.sql`.
- `npx prisma validate` and `npx prisma generate` succeed.
- `npx tsc --noEmit` reports 0 errors.

- [ ] **Step 5: Drop the scratch database and record the task**

---

### Task 3: Returns put the replacement on the bill

**Files:**
- Modify: `app/api/returns/route.ts`
- Test: `tests/e2e.mjs` (new section "Replacements go on the bill", after "Returns check the serial on the machine" and before "Labels")

**Interfaces:**
- Consumes: Task 1 helpers, Task 2 fields, and `WARRANTY_CODES`, `warrantyUntil`, `warrantyText`, `REST_OF_ORIGINAL`, `itemDetails`.
- Produces: the POST body field `replacementWarranty?: WarrantyCode | "REST"`.
- Rules:
  - The replaced line is `currentLine(order, returnedItemId)`. When several items are returned, the earliest `warranty_until` among their lines is used.
  - **"REST":** the replaced line needs a recorded period other than NONE, and an end date. Otherwise the server returns 400 "The original bill has no warranty to carry over. Choose the warranty for the replacement". The new line stores period "REST" and the replaced line's `warranty_until`.
  - **A code:** the new line stores that code with `warrantyUntil(today, code)`.
  - **Nothing chosen:**
    - REST when the replaced line has an end date;
    - NONE when the replaced line's period is NONE;
    - otherwise the Settings default for the replacement's category;
    - otherwise 400 "Choose the warranty for the replacement".
  - The new line is created inside the same transaction through `replacementLines: { create: … }` on the return. Its fields:
    - `orderId` and `itemId`;
    - `quantity` 1 for a single unit, or the total returned quantity for a quantity item;
    - price fields 0;
    - `serial_number`: the replacement's serial, or null for quantity items;
    - `warranty_period` and `warranty_until`;
    - `item_details: itemDetails(rep)`.
  - The activity log summary for a replacement becomes `replaced with ITEM-x, added to INV-y at no charge, <warranty text in lower case>`.
  - In GET, each bill uses `paidPerUnitOf(o, item.id)`, and `currentLine(o, item.id)` for serial, needsSerial and warranty. POST validation also reads the returned unit's line with `currentLine`.

- [ ] **Step 1: Write the failing e2e checks**

Setup in the new section:
- A buyer company "Replacement Buyers".
- A BULK purchase with these lines:
  - LAPTOP "HP EliteBook 840 G5" units at cost 12000, 15000, 9000, 9000 and 9500, with serials REP-A1, REP-B1, REP-C1, REP-D1 and REP-E1. Each is its own line, so each unit has its own cost.
  - COMPONENT BULK "Kingston 8GB DDR4", qty 10, cost 1000.
  - COMPONENT BULK "Crucial 8GB DDR4", qty 10, cost 1100.
- Snapshots: the dashboard's `today.orders` and the summary's `profit.sales`.
- Sale `rOrder`: CREDIT, GST with no buyer GSTIN, company "Replacement Buyers". Lines: A at 20000 with warranty "3M", and Kingston qty 2 at 1500 each. The total is 27140.

Checks:
1. Replacing A with B, with no warranty chosen, gives 201. The bill gets a B line: `line_total` 0, `fromReturnId` equal to the return id, serial "REP-B1", period "REST", and `warranty_until` equal to `warrantyUntil(today, "3M")`.
2. `GET /api/returns?sku=<B>` on the bill gives `returnable` 1, `serial` "REP-B1", `paidPerUnit` 23600, and a warranty text with "(rest of the original warranty)".
3. The dashboard's `today.orders` went up by exactly 1: the sale, not the replacement.
4. The bill's profit in the `/api/orders?q=<invoice>` list is 6000: (20000 − 12000) + (3000 − 2000) + (12000 − 15000).
5. Replacing B with C with "6M" chosen gives a C line with period "6M" and `warrantyUntil(today, "6M")`. A lookup of C gives `paidPerUnit` 23600, and a lookup of B shows no returnable bill.
6. Replacing 2 Kingston with Crucial, with no warranty chosen, gives a Crucial line with quantity 2, `serial_number` null and period "REST". A lookup of Crucial gives `returnable` 2 and `paidPerUnit` 1770.
7. Refunding C with mode CREDIT and amount 23600 gives 201, and the bill's balance becomes 27140 − 23600 = 3540.
8. Bill `dOrder`: D sold at 11000 for CASH with warranty "3M". Its line's warranty is set to NULL through psql, to look like an old bill.
   - Replacing with E and choosing "REST" gives 400 containing "no warranty to carry over".
   - Saving Settings with `warranty_defaults` lacking LAPTOP, then replacing with nothing chosen, gives 400 "Choose the warranty for the replacement". Then restore the Settings.
   - Replacing with nothing chosen then gives an E line with period "3M" and `warrantyUntil(today, "3M")`.
9. The activity log has a `return.create` entry containing "added to <rOrder invoice> at no charge" and "rest of the original warranty".

- [ ] **Step 2: Run e2e on the current build and watch the new checks fail**

Run: `bash task_test.sh r3 e2e`, which also runs the unit tests.
Expected: FAIL. The new checks fail; for example, there is no B line on the bill, and a lookup of B finds no bill.

- [ ] **Step 3: Implement the returns API changes**

- [ ] **Step 4: Run again and watch everything pass**

Run: `bash task_test.sh r3 e2e`
Expected: `N passed, 0 failed`.

- [ ] **Step 5: Record the task**

---

### Task 4: The printed bill shows replacements in their own section

**Files:**
- Modify: `app/api/orders/[id]/invoice/route.ts`
- Test: `tests/e2e.mjs` (same section)

**Interfaces:**
- Consumes: `isReplacementLine` and `warrantyText`.
- Changes:
  - The items table, `anyDiscount` and the subtotal use sale lines only.
  - A "Replacements" section goes after the totals block and before "Payments received". It is a `table.pay` with one row per replacement line, holding:
    - the return's date (from `order.returns`);
    - `<brand model> replaces <returned SKUs>`;
    - the configuration line;
    - `SKU · S/N … · Grade …`;
    - the condition;
    - the warranty text;
    - "No charge" in the right-hand cell.
  - All text goes through `esc`.

- [ ] **Step 1: Write the failing checks**

On the HTML of `rOrder`'s invoice:
- The `<table class="items">…</table>` part contains A's and Kingston's SKUs, and none of B's, C's or Crucial's.
- The page contains "Replacements", "S/N REP-B1", "replaces " followed by A's SKU, "(rest of the original warranty)", "No charge" and "Warranty 6 months, until".
- It still shows the total "₹27,140.00".

- [ ] **Step 2: Run and watch them fail**

Run: `bash task_test.sh r4 e2e`
Expected: FAIL on the new checks.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run and watch everything pass**

Run: `bash task_test.sh r4 e2e`
Expected: `N passed, 0 failed`.

- [ ] **Step 5: Record the task**

---

### Task 5: Reports count replacements once

**Files:**
- Modify: `app/api/summary/route.ts`, `app/api/analysis/route.ts`, `app/api/export/[kind]/route.ts`
- Test: `tests/e2e.mjs` (same section)

**Interfaces:**
- Consumes: `lineMargin` and `isReplacementLine`.
- Changes:
  - The summary margin uses `lineMargin`.
  - The analysis `items` count sums the quantities of sale lines only.
  - The sales CSV adds " (replacement)" after an item's `x<qty>` when the line is a replacement.
  - The GST CSV skips replacement lines.

- [ ] **Step 1: Write the failing checks**

1. Take a summary snapshot right after Task 3's first replacement. The change in `profit.sales` since the snapshot taken before the sale is 6000. With the replacement line's cost counted twice, it would be −9000.
2. At the end of the section, `GET /api/analysis?companyId=<Replacement Buyers>` gives `sales.items` 3 (A and 2 Kingston).
3. In the sales CSV, `rOrder`'s row contains `(<B sku>) x1 (replacement)`.
4. In the GST CSV, exactly 2 rows contain `rOrder`'s invoice number.

- [ ] **Step 2: Run and watch them fail**

Run: `bash task_test.sh r5 e2e`
Expected: FAIL on the new checks.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run and watch everything pass**

Run: `bash task_test.sh r5 e2e`
Expected: `N passed, 0 failed`.

- [ ] **Step 5: Record the task**

---

### Task 6: The screens show replacements

**Files:**
- Modify: `app/returns/page.tsx`, `app/orders/page.tsx`, `app/inventory/page.tsx`, `app/api/items/[id]/route.ts`
- Test: `tests/e2e.mjs` (same section)

**Interfaces:**
- **Unit history API:** `GET /api/items/[id]` includes `order_items.fromReturn: { select: { createdAt: true } }`.
- **Returns > Replace:**
  - New state `replacementWarranty` (string, with "" meaning the default).
  - A select labelled "Warranty on the replacement" offers:
    - "Rest of the original warranty (until <date>)", value "REST", when the bill's warranty has an end date;
    - "Settings default for its category", value "", when no warranty is recorded;
    - then each `WARRANTY_OPTIONS` entry, labelled "<label> from today", or "No warranty".
  - The default is "REST" when there is an end date, "NONE" when the period is NONE, and "" otherwise.
  - The value is sent as `replacementWarranty`.
  - After a replacement is saved, a notice reads "<old SKU> swapped for <new SKU>. The replacement is on <invoice>." with a "Print bill" link to `/api/orders/<id>/invoice` (new tab). The notice stays until the next lookup.
  - The help text becomes "The returned item goes back into stock. The replacement is added to the same bill at no charge, with its own serial number and warranty."
- **Bills & dues:** a replacement item shows "(replacement)" in the summary line and in the expanded lines.
- **Unit history:** a replacement line reads "Given as a replacement on <INV> to <customer>", dated by `fromReturn.createdAt`.

- [ ] **Step 1: Write the failing check**

`GET /api/items/<B id>` gives `order_items[0].fromReturn.createdAt`, set to a date string, and `order_items[0].order.invoice_no` equal to `rOrder`'s.

- [ ] **Step 2: Run and watch it fail**

Run: `bash task_test.sh r6 e2e`
Expected: FAIL on that check.

- [ ] **Step 3: Implement the API include and the three screens**

- [ ] **Step 4: Run and watch everything pass**

Run: `bash task_test.sh r6 e2e`
Expected: `N passed, 0 failed`.

- [ ] **Step 5: Record the task**

---

### Task 7: README, the full run and screenshots

**Files:**
- Modify: `README.md`, covering:
  - a feature bullet;
  - what `migration_v3.sql` adds (replacement lines);
  - the e2e check count.

- [ ] **Step 1: Update the README**

- [ ] **Step 2: Run the full verification**

Run: `bash verify_sw.sh rep`
Expected:
- tsc, eslint and audit report 0 problems;
- unit tests and all four suites show `0 failed`.

- [ ] **Step 3: Take screenshots and check them**

Screens to capture:
- Returns > Replace with the warranty select;
- the notice with the Print bill link after a replacement;
- the bill's Replacements section;
- the Bills & dues marker;
- the unit history.

Fix anything that looks wrong, then rerun Step 2.

- [ ] **Step 4: Record the task**
