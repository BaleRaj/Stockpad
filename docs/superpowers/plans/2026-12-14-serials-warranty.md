# Serial numbers, warranty and cheat-proof bills: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every unit that leaves the shop is tied to its serial number, configuration, condition and warranty on a bill that never changes, and every return is checked against it.

**Architecture:** One import-free rules module (`lib/item-text.ts`) holds serial normalisation, the description text and all warranty arithmetic, so pages, API routes and tests share one rule. A server helper (`lib/serials.ts`) enforces "one serial, one unit in the shop". Sold lines (`OrderItem`) store a copy of the unit's serial, description and warranty at the moment of sale; the bill and the returns check read that copy.

**Tech Stack:** Next.js 16.5 App Router, Prisma 5.22 + PostgreSQL, zod 4, React 19, bwip-js 4.9 (`toSVG`), Node 24 test runner.

**Spec:** `docs/superpowers/specs/2026-12-14-serials-warranty-design.md`

## Global Constraints

- Database changes are appended to `prisma/migration_v3.sql` as idempotent SQL (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`); never `prisma migrate dev`. Then `npx prisma generate`.
- Serial-required stock: `stock_type = INDIVIDUAL` and category in LAPTOP, DESKTOP, MONITOR, SERVER.
- Serial format: all whitespace removed, upper case; empty means none.
- Duplicate rule: refused if another unit with that serial has any status but SOLD, or the same serial appears twice in one request.
- Warranty codes and labels: NONE "No warranty", 7D "7 days", 15D "15 days", 1M "1 month", 2M "2 months", 3M "3 months", 6M "6 months", 12M "1 year". Calendar months from the IST sale day, clamped to month end; end day included.
- Bill text: `Warranty 3 months, until 13 Mar 2027` / `No warranty`; nothing for bills made before this change.
- No default and no choice: 400 `Choose the warranty for ITEM-0012`.
- Returns are owner/manager only (existing `returns` permission); a mismatch or missing bill serial needs a written reason, stored and logged.
- Staff must never receive costs or suppliers: no cost field enters the new snapshot.
- Messages in plain words, sentence case. No commits (see ledger ruling).
- Server suites run once, in order, on a fresh database and server: `bash <scratchpad>/run_all.sh <tag> [build|nobuild] [suites]`.

## Review Focus

1. Serials typed with spaces or lower case on any entry path (purchase, buyback, add/edit item, sale, return, replacement) must match the stored form. Tests: Task 3 (purchase/edit), Task 4 (sale), Task 6 (return).
2. Month-end and leap-year warranty ends. Tests: Task 1 unit tests.
3. Bills made before this change (no copy, no warranty) still print and can still be returned. Test: Task 5/6 e2e clears the copy through psql and checks the invoice and the return lookup.
4. A unit returned, restocked, edited and resold keeps the old bill unchanged. Test: Task 5 e2e.
5. Saving Settings without the warranty field keeps the defaults. Test: Task 2 e2e.

---

### Task 1: Shared rules module

**Files:**
- Create: `lib/item-text.ts` (no runtime imports)
- Test: `tests/unit/item-text.test.mjs`

**Interfaces — Produces:**
- `SERIAL_CATEGORIES: readonly string[]`
- `normalizeSerial(s: string | null | undefined): string | null`
- `serialRequired(item: { category: string; stock_type: string }): boolean`
- `type ItemDetails = { brand: string; model_name: string; specs_summary?: string | null; processor?: string | null; ram_size?: string | null; storage?: string | null; display_size?: string | null; grade?: string | null; condition_notes?: string | null }`
- `itemDetails(item: ItemDetails): ItemDetails` — copies exactly those keys (nulls kept), nothing else (no cost fields)
- `configText(d: Partial<ItemDetails>): string` — non-empty processor, ram_size, storage, display_size joined with " · "; if none, specs_summary; else ""
- `type WarrantyCode`, `WARRANTY_CODES`, `WARRANTY_OPTIONS: readonly { value: WarrantyCode; label: string }[]`, `isWarrantyCode(v: unknown): v is WarrantyCode`
- `warrantyUntil(saleDay: string, code: WarrantyCode): string | null` (YYYY-MM-DD)
- `shortDate(day: string): string` ("13 Mar 2027", no locale dependency)
- `warrantyText(code: string | null | undefined, until: string | null | undefined): string`
- `type WarrantyState = { kind: "unknown" } | { kind: "none" } | { kind: "active"; until: string; daysLeft: number } | { kind: "ended"; until: string; daysAgo: number }`
- `warrantyState(code, until, today: string): WarrantyState`

- [ ] **Step 1: Write the failing tests** (`tests/unit/item-text.test.mjs`)
  - normalizeSerial: `" 5cd 12\t3ab "` → `"5CD123AB"`; `"  "` → null; null → null.
  - serialRequired: LAPTOP/INDIVIDUAL true; MONITOR/INDIVIDUAL true; COMPONENT/INDIVIDUAL false; LAPTOP/BULK_QTY false.
  - itemDetails drops `cost_price`, `sku`, `id`; keeps the nine keys.
  - configText: `{processor:"i5-8350U", ram_size:"8GB", storage:"256GB SSD", display_size:"14 inch"}` → `"i5-8350U · 8GB · 256GB SSD · 14 inch"`; only specs_summary → that; nothing → `""`.
  - warrantyUntil: (2026-12-13, 3M) → 2027-03-13; (2027-01-31, 1M) → 2027-02-28; (2028-01-31, 1M) → 2028-02-29; (2026-08-31, 6M) → 2027-02-28; (2026-12-14, 12M) → 2027-12-14; (2026-12-14, 7D) → 2026-12-21; (2026-12-30, 15D) → 2027-01-14; NONE → null.
  - warrantyText: (3M, 2027-03-13) → "Warranty 3 months, until 13 Mar 2027"; (12M, 2027-12-14) → "Warranty 1 year, until 14 Dec 2027"; (NONE, null) → "No warranty"; (null, null) → "".
  - warrantyState: (3M, 2027-03-13, 2026-12-14) → active 89; same until, today 2027-03-13 → active 0; today 2027-03-14 → ended 1; NONE → none; null → unknown.
- [ ] **Step 2: Run** `npm run --silent test:unit` — Expected: FAIL, module `lib/item-text.ts` not found.
- [ ] **Step 3: Implement** `lib/item-text.ts` per the interfaces (date arithmetic on UTC calendar parts).
- [ ] **Step 4: Run** `npm run --silent test:unit` — Expected: all pass.

### Task 2: Database fields and warranty defaults in Settings

**Files:**
- Modify: `prisma/schema.prisma`, `prisma/migration_v3.sql`, `lib/settings.ts`, `app/api/settings/route.ts`, `app/settings/page.tsx`
- Test: `tests/e2e.mjs` (settings section)

**Interfaces — Produces:**
- Columns: `OrderItem.serial_number TEXT`, `OrderItem.warranty_period TEXT`, `OrderItem.warranty_until DATE`, `OrderItem.item_details JSONB`, `Setting.warranty_defaults JSONB`, `Return.serial_note TEXT`, `Return.replacement_serial TEXT`, `ReturnItem.serial_received TEXT`, `ReturnItem.serial_matched BOOLEAN`; index `Item_serial_number_idx`; existing `Item.serial_number` normalised (whitespace removed, upper case, blank → NULL).
- `getSettings()` result gains `warranty_defaults: Partial<Record<string, WarrantyCode>>` (always an object; invalid entries dropped).
- `PUT /api/settings` accepts optional `warranty_defaults` (`z.partialRecord(z.enum(CATEGORY_VALUES), z.enum(WARRANTY_CODES))`); omitted keeps the saved value; logged as "warranty defaults".

- [ ] **Step 1: Write the failing e2e checks** in the settings section; keep the settings body in a `settingsBody` const for reuse:
  - "warranty defaults saved": PUT with `{ LAPTOP:"3M", DESKTOP:"3M", MONITOR:"3M", SERVER:"3M", COMPONENT:"7D", PERIPHERAL:"7D" }` → 200 and GET returns them.
  - "unknown warranty code refused": `{ LAPTOP: "5Y" }` → 400.
  - "saving settings without warranty keeps the defaults": PUT `settingsBody` alone → GET still has LAPTOP 3M.
- [ ] **Step 2: Run** `bash run_all.sh t2red nobuild e2e` — Expected: the three new checks FAIL.
- [ ] **Step 3: Schema + migration.** Append the idempotent section to `migration_v3.sql`; add the fields and `@@index([serial_number])` to the schema; `npx prisma generate`. Verify on a scratch test database: v3 applied twice without error, and `prisma migrate diff` from that database to the schema shows no difference for these tables.
- [ ] **Step 4: Settings.** `lib/settings.ts`, the PUT schema and log, and a "Warranty" panel on the Settings page: one select per category with the eight options plus "Ask at each sale" (empty).
- [ ] **Step 5: Run** `bash run_all.sh t2 build e2e` — Expected: e2e all pass.

### Task 3: Serial numbers at purchase and on items

**Files:**
- Create: `lib/serials.ts`
- Modify: `app/api/purchases/route.ts`, `app/api/items/route.ts`, `app/api/items/[id]/route.ts`, `app/purchase/page.tsx`
- Test: `tests/e2e.mjs`

**Interfaces:**
- Consumes: `normalizeSerial` (Task 1).
- Produces: `assertSerialsFree(tx: Prisma.TransactionClient | PrismaClient, serials: string[], exceptItemIds?: string[]): Promise<void>` — 400 `Serial number X is entered twice`; 409 `Serial number X is already on ITEM-0007`.
- Purchase line gains `serial_numbers?: string[]` (max 500 entries, each max 100 chars); entry *c* goes to unit *c* of an INDIVIDUAL line; blanks allowed; more entries than units → 400; non-blank serials on a quantity (BULK_QTY) line → 400. `serial_number` still works and means entry 0.

- [ ] **Step 1: Failing e2e checks.** The first bulk purchase sends laptop `serial_numbers: ["dl 5490 a1", "DL5490A2", ""]`:
  - "each laptop unit gets its own serial, normalised" → DL5490A1, DL5490A2, null.
  - "serial entered twice in one purchase is refused" (`["ab 12", "AB12"]`) → 400.
  - "serial already on a unit in stock is refused at purchase" → 409 naming the SKU.
  - "more serials than units is refused" → 400.
  - "buyback with the serial of a unit in stock is refused" → 409; "buyback with the serial of a sold unit is allowed" → 201 (in the end-of-suite section, after a sale).
  - "editing an item to another unit's serial is refused" → 409; "adding an item with another unit's serial is refused" → 409.
- [ ] **Step 2: Run** `bash run_all.sh t3red nobuild e2e` — Expected: new checks FAIL.
- [ ] **Step 3: Implement** `lib/serials.ts`; purchases (normalise, assign per unit, `assertSerialsFree` inside the transaction); items POST/PATCH (normalise, check excluding the item itself).
- [ ] **Step 4: Purchase page.** For an INDIVIDUAL draft line show one serial box per unit ("Serial numbers, one per unit"); Enter in a box moves to the next; the added line shows how many serials it carries; payload sends `serial_numbers`.
- [ ] **Step 5: Run** `bash run_all.sh t3 build e2e` — Expected: all pass.

### Task 4: Sale records serial, description and warranty

**Files:**
- Modify: `app/api/orders/route.ts`, `app/sale/page.tsx`
- Test: `tests/e2e.mjs`

**Interfaces:**
- Consumes: `serialRequired`, `normalizeSerial`, `itemDetails`, `warrantyUntil`, `WARRANTY_CODES` (Task 1); `getSettings().warranty_defaults` (Task 2); `assertSerialsFree` (Task 3).
- Produces: sale line accepts `serial_number?: string` (used only when the item has none) and `warranty?: WarrantyCode`. Each created `OrderItem` stores `serial_number`, `warranty_period`, `warranty_until`, `item_details`. Errors: 400 `Scan or type the serial number of ITEM-0012`; 400 `Choose the warranty for ITEM-0012`; 409 from `assertSerialsFree`.

- [ ] **Step 1: Failing e2e checks** (existing sales keep working: the booking sale and the "sneak" sale send a serial for the buyback laptop):
  - "laptop without a serial can't be sold" → 400 naming the SKU.
  - "serial typed at the sale is saved on the unit and the bill line" (typed `"sw-b 002"` → SW-B002).
  - "default warranty applied" (laptop 3M: `warranty_until` = `warrantyUntil(today,"3M")`), "chosen warranty wins" (6M), "No warranty can be chosen".
  - "sale line keeps a copy of the unit's description" (item_details.processor, condition_notes).
  - "no default and no choice is refused" (PUT defaults with LAPTOP only, sell RAM without warranty → 400 "Choose the warranty"; then restore all defaults).
  - "serial already on another unit in stock is refused at sale" → 409.
- [ ] **Step 2: Run** `bash run_all.sh t4red nobuild e2e` — Expected: new checks FAIL.
- [ ] **Step 3: Implement the API** (validate after loading the items, save captured serials inside the transaction, build the order items with the copy and warranty).
- [ ] **Step 4: Sale page.** Load `/api/settings`; each cart row gets a warranty select (filled from the category default, "Choose warranty" when none) and, for a unit needing a serial that has none, a serial box that takes focus when the unit is added; checkout refuses with the same messages before posting.
- [ ] **Step 5: Run** `bash run_all.sh t4 build e2e` — Expected: all pass.

### Task 5: The bill prints the unit and its warranty

**Files:**
- Modify: `app/api/orders/[id]/invoice/route.ts`
- Test: `tests/e2e.mjs`

**Interfaces — Consumes:** `configText`, `warrantyText`, `ItemDetails` (Task 1); the OrderItem copy (Task 4).

- [ ] **Step 1: Failing e2e checks:**
  - "bill shows serial, configuration, grade and condition" (S/N SW-B002, the configText, Grade A, "Condition: Small dent on lid").
  - "bill shows the warranty and its end date" (`Warranty 6 months, until …`) and "bill says No warranty".
  - "bill keeps the unit as sold after a return, restock and edit" (return with serial, restore, PATCH processor and serial; invoice still shows the old processor and S/N).
  - "bill made before this change still prints" (clear the copy columns of one line via psql; invoice 200 with the live item's S/N and no warranty text).
- [ ] **Step 2: Run** `bash run_all.sh t5red nobuild e2e` — Expected: FAIL.
- [ ] **Step 3: Implement**: render from `li.item_details ?? li.item`, serial from `li.serial_number ?? li.item.serial_number`; lines: configuration, "SKU · S/N · Grade", "Condition: …", warranty text.
- [ ] **Step 4: Run** `bash run_all.sh t5 build e2e` — Expected: all pass.

### Task 6: Returns check the serial and show the warranty

**Files:**
- Modify: `app/api/returns/route.ts`, `app/returns/page.tsx`
- Test: `tests/e2e.mjs`

**Interfaces:**
- Consumes: Task 1 helpers, `assertSerialsFree`, the OrderItem copy.
- Produces: `GET /api/returns?sku=` bills gain `serial: string | null`, `needsSerial: boolean`, `warranty: { period: string | null; until: string | null; text: string; state: WarrantyState }`. `POST` accepts `items[].serial?`, `serial_note?`, `replacementSerial?`; stores `ReturnItem.serial_received`, `serial_matched`, `Return.serial_note`, `Return.replacement_serial`; updates the unit to the serial received; the activity summary states the serial result, the reason and an ended warranty.

- [ ] **Step 1: Failing e2e checks** (existing returns send the right serials; the replacement laptop has none):
  - "return lookup shows the bill's serial and warranty" (serial, state active, text).
  - "return without the machine's serial is refused" → 400.
  - "matching serial accepted, typed in lower case with spaces" → 201, `serial_matched` true.
  - "wrong serial without a reason is refused" → 400 naming the bill's serial; "wrong serial with a reason is accepted and logged" → 201, activity summary contains the reason, unit now carries the received serial.
  - "replacement without a serial needs one" → 400 then 201 with `replacementSerial`, stored on the return.
  - "No warranty bill shows state none"; "bill made before this change: lookup works, warranty unknown, return needs a reason".
- [ ] **Step 2: Run** `bash run_all.sh t6red nobuild e2e` — Expected: FAIL.
- [ ] **Step 3: Implement the API.**
- [ ] **Step 4: Returns page.** The bill table shows the warranty line per bill (red when ended or none); the details panel shows "Sold with serial number …", a "Serial number on the machine" box (required when `needsSerial`), a live match line, a "Why are you accepting it?" box when it doesn't match or the bill has none, and a replacement serial box for replacements.
- [ ] **Step 5: Run** `bash run_all.sh t6 build e2e` — Expected: all pass.

### Task 7: Labels with serial, shop name and a sharp barcode

**Files:**
- Modify: `lib/barcode.ts`, `app/api/barcode/[sku]/route.ts`, `lib/labels.ts`, `package.json` (test:unit loads the resolver)
- Create: `tests/unit/resolve-ts.mjs` (lets unit tests load modules whose relative imports omit `.ts`), `tests/unit/labels.test.mjs`
- Test: `tests/e2e.mjs` (barcode)

**Interfaces:**
- Produces: `generateBarcodeSvg(sku: string): string`; `labelSheetHtml(items: LabelItem[], opts: { showPrice: boolean; shopName: string }): string`; `LabelItem` gains `serial_number`, `processor`, `ram_size`, `storage`, `display_size` (optional). `printLabels(items, opts)` keeps its signature and fetches the shop name itself.

- [ ] **Step 1: Failing tests.** Unit: the sheet has the shop name, `S/N 5CD123`, a grade element `Grade A`, the configText, the barcode `img` for the SKU, escapes `<script>`, hides the price when `showPrice` is false. E2E: "barcode is a sharp SVG" (content type `image/svg+xml`, body starts with `<svg`, no `<script`).
- [ ] **Step 2: Run** `npm run --silent test:unit` and `bash run_all.sh t7red nobuild e2e` — Expected: FAIL.
- [ ] **Step 3: Implement** (SVG without the repeated SKU text; label lines: shop, SKU, name, grade, configuration, S/N, barcode, price).
- [ ] **Step 4: Run** `npm run --silent test:unit && bash run_all.sh t7 build e2e` — Expected: all pass; render a sample sheet in Edge and look at it.

### Task 8: Documentation and full verification

**Files:**
- Modify: `README.md`; other suites only if they need it.

- [ ] **Step 1:** README: what the serial, warranty, bill, returns and label features do; the upgrade note (set warranty defaults in Settings; existing serials are tidied); updated test counts.
- [ ] **Step 2: Run** type check, lint, audit, unit tests, and `bash run_all.sh final build` (all four suites). Expected: 0 errors, 0 problems, 0 vulnerabilities, every suite "N passed, 0 failed".
- [ ] **Step 3:** Screenshots of the sale row, returns panel, purchase serial boxes, Settings warranty panel, bill and label; fix anything that looks wrong.
