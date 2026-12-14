"use client";
import { useState } from "react";
import { Loading, PageHeader, Panel, Segmented, cx, rs } from "@/components/ui";
import { IconDownload } from "@/components/icons";
import { useApi } from "@/components/useApi";
import { localDateString } from "@/lib/dates";

type Preset = "month" | "last" | "fy" | "custom";
type OrderLite = { total: string; is_gst: boolean; gst_amount: string | null; money: { total: number; paid: number; refunds: number; balance: number }; profit: number; payment_type: string };
type ExpenseLite = { amount: string; category: string | null };

function range(p: Preset): [string, string] {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  if (p === "month") return [localDateString(new Date(y, m, 1)), localDateString(now)];
  if (p === "last") return [localDateString(new Date(y, m - 1, 1)), localDateString(new Date(y, m, 0))];
  // Indian financial year: 1 April to 31 March
  const fyStart = m >= 3 ? y : y - 1;
  return [localDateString(new Date(fyStart, 3, 1)), localDateString(now)];
}

const REPORTS = [
  { kind: "sales", title: "Sales register", body: "Every bill with customer, GSTIN, taxable value, GST, payment, balance due and profit." },
  { kind: "gst", title: "GST sales (item-wise)", body: "One row per item sold with HSN, quantity, taxable value and GST. Give this to your accountant for GSTR-1." },
  { kind: "payments", title: "Money received", body: "Every payment received: at sale, credit collections and booking advances, with mode and reference." },
  { kind: "expenses", title: "Expenses", body: "Expense name, nature, rate × quantity, amount, mode, paid through and remark." },
  { kind: "purchases", title: "Purchases", body: "Stock bought from suppliers and customers, with units, cost and how it was paid." },
  { kind: "stock", title: "Current stock", body: "Everything in stock right now with cost and selling price. Not limited by the dates above." },
];

export default function Reports() {
  const [preset, setPreset] = useState<Preset>("month");
  const [[from, to], setRange] = useState<[string, string]>(range("month"));

  function choose(p: Preset) { setPreset(p); if (p !== "custom") setRange(range(p)); }

  const ordersQ = useApi<OrderLite[]>(`/api/orders?from=${from}&to=${to}`);
  const expensesQ = useApi<ExpenseLite[]>(`/api/expenses?from=${from}&to=${to}`);
  const pl = ordersQ.loading || expensesQ.loading || !ordersQ.data || !expensesQ.data ? null : { orders: ordersQ.data, expenses: expensesQ.data };

  const f = pl && (() => {
    const gross = pl.orders.reduce((a, o) => a + o.money.total, 0);
    const refunds = pl.orders.reduce((a, o) => a + o.money.refunds, 0);
    const gst = pl.orders.reduce((a, o) => a + Number(o.gst_amount ?? 0), 0);
    const margin = pl.orders.reduce((a, o) => a + o.profit, 0);
    const expenses = pl.expenses.reduce((a, e) => a + Number(e.amount), 0);
    const due = pl.orders.reduce((a, o) => a + o.money.balance, 0);
    const gstBills = pl.orders.filter(o => o.is_gst).length;
    return { gross, refunds, gst, margin, expenses, due, gstBills, net: margin - expenses };
  })();

  return (
    <div>
      <PageHeader title="Reports & export" description="Profit for any period, and spreadsheet downloads for your accountant." />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented value={preset} onChange={choose} ariaLabel="Period"
          options={[{ value: "month", label: "This month" }, { value: "last", label: "Last month" }, { value: "fy", label: "This financial year" }, { value: "custom", label: "Custom" }]} />
        <div className="flex items-center gap-2">
          <input type="date" className="input w-[150px]" aria-label="From" value={from} max={to} onChange={e => { setPreset("custom"); setRange([e.target.value, to]); }} />
          <span className="text-muted">to</span>
          <input type="date" className="input w-[150px]" aria-label="To" value={to} min={from} onChange={e => { setPreset("custom"); setRange([from, e.target.value]); }} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Panel title="Profit and loss">
          {!f ? <Loading /> : (
            <dl className="space-y-2.5 text-[13.5px]">
              <div className="flex justify-between"><dt className="text-muted">Sales ({pl!.orders.length} bills, incl. GST)</dt><dd className="num">{rs(f.gross)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Less returns and refunds</dt><dd className="num text-danger">− {rs(f.refunds)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">GST collected ({f.gstBills} GST bills)</dt><dd className="num">{rs(f.gst)}</dd></div>
              <div className="flex justify-between border-t border-line-soft pt-2.5"><dt>Margin on goods sold</dt><dd className="num font-semibold">{rs(f.margin)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Less expenses ({pl!.expenses.length})</dt><dd className="num text-danger">− {rs(f.expenses)}</dd></div>
              <div className="flex items-baseline justify-between border-t border-line pt-2.5">
                <dt className="font-display text-[15px] font-semibold">Net profit</dt>
                <dd className={cx("num text-[24px] font-semibold", f.net < 0 ? "text-danger" : "text-leaf")}>{rs(f.net)}</dd>
              </div>
              <div className="flex justify-between pt-1 text-[12.5px]"><dt className="text-muted">Still owed on these bills</dt><dd className="num">{rs(f.due)}</dd></div>
              <p className="hint">Margin is selling price (before GST) minus purchase cost, adjusted for returns. Staff salary counts once it is recorded as an expense.</p>
            </dl>
          )}
        </Panel>

        <Panel flush title="Downloads (CSV, opens in Excel)">
          <ul>
            {REPORTS.map((r, i) => (
              <li key={r.kind} className={cx("flex items-center justify-between gap-4 px-4 py-3.5", i > 0 && "border-t border-line-soft")}>
                <div className="min-w-0">
                  <p className="font-semibold">{r.title}</p>
                  <p className="text-[12.5px] text-muted">{r.body}</p>
                </div>
                <a className="btn btn-outline btn-sm flex-none" href={r.kind === "stock" ? "/api/export/stock" : `/api/export/${r.kind}?from=${from}&to=${to}`}>
                  <IconDownload size={15} /> Download
                </a>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
