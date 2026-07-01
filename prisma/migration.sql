-- Migration: add_masters_and_payment_fields
-- Run this in pgAdmin Query Tool or psql

-- 1. Create CompanyType enum
DO $$ BEGIN
  CREATE TYPE "CompanyType" AS ENUM ('BUYER', 'SELLER', 'BOTH');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 2. Create PaymentType enum
DO $$ BEGIN
  CREATE TYPE "PaymentType" AS ENUM ('CASH', 'GPAY', 'CREDIT');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 3. Create Company table
CREATE TABLE IF NOT EXISTS "Company" (
  "id"         TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "name"       TEXT NOT NULL,
  "short_name" TEXT,
  "gst_number" TEXT,
  "phone"      TEXT,
  "location"   TEXT,
  "type"       "CompanyType" NOT NULL DEFAULT 'BOTH',
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- 4. Add companyId to BulkPurchase
ALTER TABLE "BulkPurchase"
  ADD COLUMN IF NOT EXISTS "companyId"     TEXT,
  ADD COLUMN IF NOT EXISTS "supplier_name" TEXT,
  ADD COLUMN IF NOT EXISTS "location"      TEXT;

-- 5. Add companyId + payment fields to Order
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "companyId"    TEXT,
  ADD COLUMN IF NOT EXISTS "payment_type" "PaymentType" NOT NULL DEFAULT 'CASH',
  ADD COLUMN IF NOT EXISTS "payment_ref"  TEXT,
  ADD COLUMN IF NOT EXISTS "is_gst"       BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "buyer_gst"    TEXT,
  ADD COLUMN IF NOT EXISTS "gst_amount"   DECIMAL(10,2);

-- 6. Add gst_number to Customer
ALTER TABLE "Customer"
  ADD COLUMN IF NOT EXISTS "gst_number" TEXT;

-- 7. Foreign key constraints
ALTER TABLE "BulkPurchase"
  DROP CONSTRAINT IF EXISTS "BulkPurchase_companyId_fkey";
ALTER TABLE "BulkPurchase"
  ADD CONSTRAINT "BulkPurchase_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL;

ALTER TABLE "Order"
  DROP CONSTRAINT IF EXISTS "Order_companyId_fkey";
ALTER TABLE "Order"
  ADD CONSTRAINT "Order_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL;
