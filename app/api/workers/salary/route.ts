// app/api/workers/salary/route.ts
// Monthly salary statement: days present × daily wage − advances given that month.
// Paying it is recorded as an expense (nature "Salary / wages"), so it shows in day closing.

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { dateOnly, localDateString } from "@/lib/dates";
import { round2 } from "@/lib/money";
import { SALARY_NATURE, salaryLabel } from "@/lib/salary";
import { withAuth } from "@/lib/require-auth";

function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  const first = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { first, last, days: lastDay };
}

// GET /api/workers/salary?month=2026-12
async function handleGET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("month");
  const month = q && /^\d{4}-(0[1-9]|1[0-2])$/.test(q) ? q : localDateString().slice(0, 7);
  const { first, last, days } = monthBounds(month);
  const range = { gte: dateOnly(first), lte: dateOnly(last) };

  const workers = await db.worker.findMany({
    where: { OR: [{ active: true }, { attendance: { some: { date: range } } }] },
    include: {
      attendance: { where: { date: range } },
      advances:   { where: { date: range }, orderBy: { date: "asc" } },
    },
    orderBy: { name: "asc" },
  });

  const labels = workers.map(w => salaryLabel(w.name, month));
  const paidRows = await db.expense.findMany({
    where: { category: SALARY_NATURE, description: { in: labels } },
    select: { description: true, amount: true, date: true },
  });

  const rows = workers.map((w, i) => {
    const present = w.attendance.filter(a => a.present).length;
    const absent = w.attendance.filter(a => !a.present).length;
    const wage = Number(w.daily_wage ?? 0);
    const earned = round2(present * wage);
    const advances = round2(w.advances.reduce((a, x) => a + Number(x.amount), 0));
    const paid = round2(paidRows.filter(p => p.description === labels[i]).reduce((a, p) => a + Number(p.amount), 0));
    return {
      id: w.id, name: w.name, role: w.role, active: w.active, wage, present, absent,
      unmarked: Math.max(0, days - present - absent), earned, advances,
      advanceRows: w.advances.map(a => ({ date: a.date, amount: Number(a.amount), note: a.note })),
      payable: round2(earned - advances), paid, label: labels[i],
    };
  });

  return NextResponse.json({ month, days, rows });
}

export const GET = withAuth(handleGET, "money");
