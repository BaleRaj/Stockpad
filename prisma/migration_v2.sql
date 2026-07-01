-- Migration: add_expenses_workers_attendance
-- Run this in pgAdmin Query Tool

-- 1. Expenses table
CREATE TABLE IF NOT EXISTS "Expense" (
  "id"           TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "date"         DATE NOT NULL DEFAULT CURRENT_DATE,
  "description"  TEXT NOT NULL,
  "amount"       DECIMAL(10,2) NOT NULL,
  "payment_type" "PaymentType" NOT NULL DEFAULT 'CASH',
  "category"     TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- 2. Workers table
CREATE TABLE IF NOT EXISTS "Worker" (
  "id"          TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "name"        TEXT NOT NULL,
  "phone"       TEXT,
  "role"        TEXT,
  "daily_wage"  DECIMAL(10,2),
  "active"      BOOLEAN NOT NULL DEFAULT true,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Worker_pkey" PRIMARY KEY ("id")
);

-- 3. Worker attendance table
CREATE TABLE IF NOT EXISTS "WorkerAttendance" (
  "id"        TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "workerId"  TEXT NOT NULL,
  "date"      DATE NOT NULL DEFAULT CURRENT_DATE,
  "present"   BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkerAttendance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkerAttendance_workerId_date_key" UNIQUE ("workerId", "date"),
  CONSTRAINT "WorkerAttendance_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE
);

-- 4. Worker advances table
CREATE TABLE IF NOT EXISTS "WorkerAdvance" (
  "id"        TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "workerId"  TEXT NOT NULL,
  "amount"    DECIMAL(10,2) NOT NULL,
  "note"      TEXT,
  "date"      DATE NOT NULL DEFAULT CURRENT_DATE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkerAdvance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkerAdvance_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE
);
