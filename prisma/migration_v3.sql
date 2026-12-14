-- Migration v3: purchase records, buyback sellers, payments & credit, advance bookings,
-- returns/damage tracking, expense fields, business settings, new categories,
-- staff logins and the activity log, serial numbers and warranty, and replacement units on the bill.
--
-- Run this in pgAdmin Query Tool (same way as migration.sql and migration_v2.sql),
-- or:  psql -U <user> -d <database> -f prisma/migration_v3.sql
-- Requires PostgreSQL 12 or newer. Safe to run more than once.
-- BACK UP THE DATABASE FIRST (see scripts/backup.ps1).
--
-- DO NOT run `npx prisma migrate dev` against the client database: the earlier
-- migrations were applied by hand, so Prisma sees drift and may offer to reset (wipe) it.

-- ─── 1. New enum values ─────────────────────────────────
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'DESKTOP';
ALTER TYPE "ItemCategory" ADD VALUE IF NOT EXISTS 'MONITOR';
ALTER TYPE "ItemStatus"   ADD VALUE IF NOT EXISTS 'RESERVED';
ALTER TYPE "PaymentType"  ADD VALUE IF NOT EXISTS 'BANK';

DO $$ BEGIN
  CREATE TYPE "BookingStatus" AS ENUM ('OPEN', 'DELIVERED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ─── 2. Purchases: company / free-text supplier, payment mode ───
ALTER TABLE "BulkPurchase" ALTER COLUMN "supplierId" DROP NOT NULL;
ALTER TABLE "BulkPurchase"
  ADD COLUMN IF NOT EXISTS "payment_type" "PaymentType" NOT NULL DEFAULT 'CASH';
CREATE INDEX IF NOT EXISTS "BulkPurchase_date_idx" ON "BulkPurchase"("date");

-- ─── 3. Items: HSN code for GST invoices ────────────────
ALTER TABLE "Item" ADD COLUMN IF NOT EXISTS "hsn_code" TEXT;

-- ─── 4. Orders: due date for credit sales ───────────────
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "due_date" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Order_createdAt_idx" ON "Order"("createdAt");

-- ─── 5. Worker advances: payment mode ───────────────────
ALTER TABLE "WorkerAdvance"
  ADD COLUMN IF NOT EXISTS "payment_type" "PaymentType" NOT NULL DEFAULT 'CASH';

-- ─── 6. Expenses: rate x quantity, paid through, remark ─
ALTER TABLE "Expense"
  ADD COLUMN IF NOT EXISTS "rate"     DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "quantity" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "paid_by"  TEXT,
  ADD COLUMN IF NOT EXISTS "remark"   TEXT;

-- ─── 7. Damage log: number of units ─────────────────────
ALTER TABLE "DamageLog"
  ADD COLUMN IF NOT EXISTS "quantity" INTEGER NOT NULL DEFAULT 1;

-- ─── 8. Returns: refund and replacement ─────────────────
ALTER TABLE "Return"
  ADD COLUMN IF NOT EXISTS "refund_amount"     DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "refund_mode"       "PaymentType",
  ADD COLUMN IF NOT EXISTS "replacementItemId" TEXT;

ALTER TABLE "Return" DROP CONSTRAINT IF EXISTS "Return_replacementItemId_fkey";
ALTER TABLE "Return"
  ADD CONSTRAINT "Return_replacementItemId_fkey"
  FOREIGN KEY ("replacementItemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── 9. Business settings (single row) ──────────────────
CREATE TABLE IF NOT EXISTS "Setting" (
  "id"            TEXT NOT NULL DEFAULT 'default',
  "business_name" TEXT NOT NULL DEFAULT 'My Business',
  "tagline"       TEXT,
  "address"       TEXT,
  "city"          TEXT,
  "state"         TEXT,
  "state_code"    TEXT,
  "pincode"       TEXT,
  "phone"         TEXT,
  "email"         TEXT,
  "gst_number"    TEXT,
  "bank_name"     TEXT,
  "bank_account"  TEXT,
  "bank_ifsc"     TEXT,
  "upi_id"        TEXT,
  "invoice_terms" TEXT,
  "updatedAt"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Setting_pkey" PRIMARY KEY ("id")
);

-- ─── 10. Advance bookings ───────────────────────────────
CREATE TABLE IF NOT EXISTS "Booking" (
  "id"            TEXT NOT NULL,
  "booking_no"    TEXT NOT NULL,
  "customer_name" TEXT NOT NULL,
  "phone"         TEXT,
  "description"   TEXT NOT NULL,
  "itemId"        TEXT,
  "total_price"   DECIMAL(10,2) NOT NULL,
  "due_date"      TIMESTAMP(3),
  "status"        "BookingStatus" NOT NULL DEFAULT 'OPEN',
  "orderId"       TEXT,
  "notes"         TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Booking_booking_no_key" ON "Booking"("booking_no");
CREATE UNIQUE INDEX IF NOT EXISTS "Booking_orderId_key"    ON "Booking"("orderId");
CREATE INDEX        IF NOT EXISTS "Booking_status_idx"     ON "Booking"("status");

ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS "Booking_itemId_fkey";
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS "Booking_orderId_fkey";
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── 11. Payments (all money received) ──────────────────
CREATE TABLE IF NOT EXISTS "Payment" (
  "id"        TEXT NOT NULL,
  "orderId"   TEXT,
  "bookingId" TEXT,
  "amount"    DECIMAL(10,2) NOT NULL,
  "mode"      "PaymentType" NOT NULL,
  "reference" TEXT,
  "note"      TEXT,
  "date"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Payment_orderId_idx"   ON "Payment"("orderId");
CREATE INDEX IF NOT EXISTS "Payment_bookingId_idx" ON "Payment"("bookingId");
CREATE INDEX IF NOT EXISTS "Payment_date_idx"      ON "Payment"("date");

ALTER TABLE "Payment" DROP CONSTRAINT IF EXISTS "Payment_orderId_fkey";
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Payment" DROP CONSTRAINT IF EXISTS "Payment_bookingId_fkey";
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── 12. Backfill: existing cash / GPay sales were paid in full at the time of sale ───
INSERT INTO "Payment" ("id", "orderId", "amount", "mode", "note", "date", "createdAt")
SELECT 'legacy_' || o."id", o."id", o."total", o."payment_type", 'Paid at sale', o."createdAt", o."createdAt"
FROM "Order" o
WHERE o."payment_type" IN ('CASH', 'GPAY')
  AND NOT EXISTS (SELECT 1 FROM "Payment" p WHERE p."orderId" = o."id");

-- ─── 13. Supplier payments (paying off purchases made on credit) ───
CREATE TABLE IF NOT EXISTS "SupplierPayment" (
  "id"         TEXT NOT NULL,
  "purchaseId" TEXT NOT NULL,
  "amount"     DECIMAL(10,2) NOT NULL,
  "mode"       "PaymentType" NOT NULL,
  "reference"  TEXT,
  "note"       TEXT,
  "date"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SupplierPayment_purchaseId_idx" ON "SupplierPayment"("purchaseId");
CREATE INDEX IF NOT EXISTS "SupplierPayment_date_idx"       ON "SupplierPayment"("date");

ALTER TABLE "SupplierPayment" DROP CONSTRAINT IF EXISTS "SupplierPayment_purchaseId_fkey";
ALTER TABLE "SupplierPayment"
  ADD CONSTRAINT "SupplierPayment_purchaseId_fkey"
  FOREIGN KEY ("purchaseId") REFERENCES "BulkPurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── 14. Staff logins ───────────────────────────────────
-- The owner login in .env stays as the master key and is not stored here.
DO $$ BEGIN
  CREATE TYPE "UserRole" AS ENUM ('OWNER', 'MANAGER', 'STAFF');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "User" (
  "id"              TEXT NOT NULL,
  "name"            TEXT NOT NULL,
  "username"        TEXT NOT NULL,
  "password_hash"   TEXT NOT NULL,
  "role"            "UserRole" NOT NULL DEFAULT 'STAFF',
  "active"          BOOLEAN NOT NULL DEFAULT true,
  "session_version" INTEGER NOT NULL DEFAULT 0,
  "last_login_at"   TIMESTAMP(3),
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");

-- ─── 15. Activity log (who did what) ────────────────────
-- Who did it is copied into each row, so the history stays readable after a login changes.
CREATE TABLE IF NOT EXISTS "ActivityLog" (
  "id"          TEXT NOT NULL,
  "at"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor_id"    TEXT NOT NULL,
  "actor_name"  TEXT NOT NULL,
  "actor_role"  TEXT NOT NULL,
  "action"      TEXT NOT NULL,
  "summary"     TEXT NOT NULL,
  "entity_type" TEXT,
  "entity_id"   TEXT,
  "details"     JSONB,
  "ip"          TEXT,
  CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ActivityLog_at_idx"                    ON "ActivityLog"("at");
CREATE INDEX IF NOT EXISTS "ActivityLog_actor_id_at_idx"           ON "ActivityLog"("actor_id", "at");
CREATE INDEX IF NOT EXISTS "ActivityLog_entity_type_entity_id_idx" ON "ActivityLog"("entity_type", "entity_id");

-- If the app's own database account exists (scripts/db-app-role.sql), it may add entries
-- but never change or delete them.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stockpad_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "ActivityLog" FROM stockpad_app;
  END IF;
END $$;

-- ─── 16. Serial numbers, warranty and what each bill line sold ───
-- Serials are kept without spaces and in upper case, so a scanned and a typed serial agree.
UPDATE "Item" SET "serial_number" = NULLIF(UPPER(REGEXP_REPLACE("serial_number", '\s', '', 'g')), '')
  WHERE "serial_number" IS DISTINCT FROM NULLIF(UPPER(REGEXP_REPLACE("serial_number", '\s', '', 'g')), '');
CREATE INDEX IF NOT EXISTS "Item_serial_number_idx" ON "Item"("serial_number");
-- Each sold line keeps the serial, the unit's description and the warranty given at the time of
-- sale, so the bill never changes when the unit is later returned, edited or sold again.
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "serial_number"   TEXT;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "warranty_period" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "warranty_until"  DATE;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "item_details"    JSONB;
-- Default warranty per category, e.g. {"LAPTOP": "3M", "COMPONENT": "7D"}
ALTER TABLE "Setting" ADD COLUMN IF NOT EXISTS "warranty_defaults" JSONB;
-- Returns record the serial on the machine brought back and, when it didn't match, why it was accepted.
ALTER TABLE "Return"     ADD COLUMN IF NOT EXISTS "serial_note"        TEXT;
ALTER TABLE "Return"     ADD COLUMN IF NOT EXISTS "replacement_serial" TEXT;
ALTER TABLE "ReturnItem" ADD COLUMN IF NOT EXISTS "serial_received"    TEXT;
ALTER TABLE "ReturnItem" ADD COLUMN IF NOT EXISTS "serial_matched"     BOOLEAN;

-- ─── 17. Replacement units on the bill ─────────────────
-- A unit given as a replacement goes on the original bill as a no-charge line, linked to the return
-- that gave it, so it prints on the bill with its own serial and warranty and can be returned again.
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "fromReturnId" TEXT;
ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS "OrderItem_fromReturnId_fkey";
ALTER TABLE "OrderItem"
  ADD CONSTRAINT "OrderItem_fromReturnId_fkey"
  FOREIGN KEY ("fromReturnId") REFERENCES "Return"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "OrderItem_fromReturnId_idx" ON "OrderItem"("fromReturnId");
