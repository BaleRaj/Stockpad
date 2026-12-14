"use client";
import { useState } from "react";
import Link from "next/link";
import { EmptyState, Loading, ModeBadge, PageHeader, Panel, Stat, cx, fmtDate, rs } from "@/components/ui";
import { IconPrinter } from "@/components/icons";
import { useApi } from "@/components/useApi";
import { localDateString } from "@/lib/dates";
import { MODE_LABEL } from "@/lib/money";

type ModeMap = { CASH: number; GPAY: number; BANK: number };
type Summary = {
  date: string;
  sales: { count: number; total: number; gst: number; byType: Record<string, number>; creditGivenToday: number;
    orders: { id: string; invoice_no: string; customer: string; payment_type: string; total: number; balance: number; createdAt: string }[] };
  received: { byMode: ModeMap; total: number; rows: { id: string; amount: number; mode: string; note: string | null; reference: string | null; against: string }[] };
  out: { expenses: ModeMap; purchases: ModeMap; advances: ModeMap; refunds: ModeMap };
  expenses: { total: number; byNature: Record<string, number>; rows: { id: string; description: string; amount: string; payment_type: string; category: string | null; paid_by: string | null }[] };
  purchases: { total: number; onCredit: number; rows: { id: string; supplier: string; total: number; payment_type: string; units: number; buyback: boolean }[];
    supplierPayments: { id: string; supplier: string; amount: number; mode: string; purchaseDate: string; reference: string | null }[] };
  advances: { id: string; worker: string; amount: number; payment_type: string; note: string | null }[];
  refunds: { id: string; invoice_no: string; customer: string; amount: number; mode: string | null }[];
  closing: ModeMap;
  profit: { sales: number; afterExpenses: number };
  outstanding: number;
  workers: { present: { id: string; name: string; role: string | null; daily_wage: number }[]; absent: { id: string; name: string }[]; unmarked: number; wagesEarned: number };
};

const MODES = ["CASH", "GPAY", "BANK"] as const;
const sum = (m: ModeMap) => m.CASH + m.GPAY + m.BANK;

function shift(date: string, days: number) {
  const d = new Date(date + "T12:00:00"); d.setDate(d.getDate() + days); return localDateString(d);
}

export default function DayClosing() {
  const [date, setDate] = useState(localDateString());
  const today = localDateString();

  const { data: s, loading } = useApi<Summary>(`/api/summary?date=${date}`);

  const ledger: { label: string; values: ModeMap; sign: 1 | -1; href?: string }[] = s ? [
    { label: "Money received", values: s.received.byMode, sign: 1 },
    { label: "Expenses", values: s.out.expenses, sign: -1, href: "/expenses" },
    { label: "Paid to suppliers", values: s.out.purchases, sign: -1, href: "/purchase" },
    { label: "Staff advances", values: s.out.advances, sign: -1, href: "/expenses" },
    { label: "Refunds to customers", values: s.out.refunds, sign: -1, href: "/returns" },
  ] : [];

  return (
    <div>
      <PageHeader title="Day closing" description="Count the cash drawer against this. UPI and bank should match your statement for the day."
        actions={<button className="btn btn-outline print:hidden" onClick={() => window.print()}><IconPrinter size={16} /> Print</button>} />

      <div className="mb-5 flex flex-wrap items-center gap-2 print:hidden">
        <button className="btn btn-outline btn-sm" onClick={() => setDate(d => shift(d, -1))}>Previous day</button>
        <input type="date" className="input w-[160px]" aria-label="Date" value={date} max={today} onChange={e => e.target.value && setDate(e.target.value)} />
        <button className="btn btn-outline btn-sm" disabled={date >= today} onClick={() => setDate(d => shift(d, 1))}>Next day</button>
        {date !== today && <button className="btn btn-ghost btn-sm" onClick={() => setDate(today)}>Today</button>}
      </div>
      <p className="mb-4 hidden font-display text-[16px] print:block">{fmtDate(date)}</p>

      {!s ? <Loading /> : (
        <div className={cx("space-y-5 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Sales billed" value={rs(s.sales.total)} sub={`${s.sales.count} bill${s.sales.count === 1 ? "" : "s"}${s.sales.gst ? `, GST ${rs(s.sales.gst)}` : ""}, before returns`} />
            <Stat label="Margin on sales" value={rs(s.profit.sales)} tone={s.profit.sales >= 0 ? "good" : "bad"} />
            <Stat label="Profit after expenses" value={rs(s.profit.afterExpenses)} tone={s.profit.afterExpenses >= 0 ? "good" : "bad"} sub="Margin minus today's expenses" />
            <Stat label="Credit given today" value={rs(s.sales.creditGivenToday)} tone={s.sales.creditGivenToday > 0 ? "warn" : "default"} sub={<>Total owed to you: <Link className="underline" href="/orders?view=due">{rs(s.outstanding)}</Link></>} />
          </div>

          <Panel flush title="Money in and out">
            <div className="overflow-x-auto">
              <table className="table min-w-[640px]">
                <thead><tr><th />{MODES.map(m => <th key={m} className="r">{MODE_LABEL[m]}</th>)}<th className="r">Total</th></tr></thead>
                <tbody>
                  {ledger.map(row => (
                    <tr key={row.label}>
                      <td className="font-medium">{row.label}</td>
                      {MODES.map(m => (
                        <td key={m} className={cx("r num", row.values[m] === 0 ? "text-muted" : row.sign < 0 ? "text-danger" : "text-leaf")}>
                          {row.values[m] === 0 ? "—" : `${row.sign < 0 ? "− " : "+ "}${rs(row.values[m])}`}
                        </td>
                      ))}
                      <td className="r num font-semibold">{sum(row.values) === 0 ? "—" : `${row.sign < 0 ? "− " : "+ "}${rs(sum(row.values))}`}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-paper">
                    <td className="font-display text-[15px] font-semibold">Net for the day</td>
                    {MODES.map(m => (
                      <td key={m} className={cx("r num text-[17px] font-semibold", s.closing[m] < 0 && "text-danger")}>{rs(s.closing[m])}</td>
                    ))}
                    <td className={cx("r num text-[17px] font-semibold", sum(s.closing) < 0 && "text-danger")}>{rs(sum(s.closing))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="border-t border-line-soft px-4 py-2.5 text-[12.5px] text-muted">
              Cash column: add this to your opening cash to get what should be in the drawer. Purchases on credit ({rs(s.purchases.onCredit)}) and salary not yet paid are not deducted.
            </p>
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel flush title={`Bills (${s.sales.count})`}>
              {!s.sales.orders.length ? <EmptyState title="No sales on this day" /> : (
                <table className="table">
                  <tbody>
                    {s.sales.orders.map(o => (
                      <tr key={o.id}>
                        <td><div className="num font-semibold">{o.invoice_no}</div><div className="text-[12px] text-muted">{o.customer}</div></td>
                        <td><ModeBadge mode={o.payment_type} /></td>
                        <td className="r num font-semibold">{rs(o.total)}{o.balance > 0 && <div className="text-[12px] font-normal text-danger">{rs(o.balance)} due</div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel flush title={`Money received (${s.received.rows.length})`}>
              {!s.received.rows.length ? <EmptyState title="Nothing received on this day" /> : (
                <table className="table">
                  <tbody>
                    {s.received.rows.map(p => (
                      <tr key={p.id}>
                        <td><div>{p.against || "—"}</div><div className="text-[12px] text-muted">{[p.note, p.reference && `ref ${p.reference}`].filter(Boolean).join(", ")}</div></td>
                        <td><ModeBadge mode={p.mode} /></td>
                        <td className={cx("r num font-semibold", p.amount < 0 && "text-danger")}>{rs(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel flush title={`Expenses (${rs(s.expenses.total)})`}>
              {!s.expenses.rows.length ? <EmptyState title="No expenses on this day" /> : (
                <table className="table">
                  <tbody>
                    {s.expenses.rows.map(e => (
                      <tr key={e.id}>
                        <td><div className="font-medium">{e.description}</div><div className="text-[12px] text-muted">{[e.category, e.paid_by && `paid through ${e.paid_by}`].filter(Boolean).join(", ")}</div></td>
                        <td><ModeBadge mode={e.payment_type} /></td>
                        <td className="r num font-semibold">{rs(e.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel flush title={`Purchases (${rs(s.purchases.total)})`}>
              {!s.purchases.rows.length && !s.purchases.supplierPayments.length && !s.advances.length && !s.refunds.length ? <EmptyState title="No purchases, advances or refunds" /> : (
                <table className="table">
                  <tbody>
                    {s.purchases.rows.map(p => (
                      <tr key={p.id}>
                        <td><div className="font-medium">{p.supplier}</div><div className="text-[12px] text-muted">{p.buyback ? "Buyback" : "Stock purchase"}, {p.units} unit{p.units === 1 ? "" : "s"}</div></td>
                        <td><ModeBadge mode={p.payment_type} /></td>
                        <td className="r num font-semibold">{rs(p.total)}</td>
                      </tr>
                    ))}
                    {s.purchases.supplierPayments.map(p => (
                      <tr key={p.id}>
                        <td><div className="font-medium">Paid to {p.supplier}</div><div className="text-[12px] text-muted">For the credit purchase of {fmtDate(p.purchaseDate)}{p.reference ? `, ref ${p.reference}` : ""}</div></td>
                        <td><ModeBadge mode={p.mode} /></td>
                        <td className="r num font-semibold">{rs(p.amount)}</td>
                      </tr>
                    ))}
                    {s.advances.map(a => (
                      <tr key={a.id}>
                        <td><div className="font-medium">Advance to {a.worker}</div>{a.note && <div className="text-[12px] text-muted">{a.note}</div>}</td>
                        <td><ModeBadge mode={a.payment_type} /></td>
                        <td className="r num font-semibold">{rs(a.amount)}</td>
                      </tr>
                    ))}
                    {s.refunds.map(r => (
                      <tr key={r.id}>
                        <td><div className="font-medium">Refund on {r.invoice_no}</div><div className="text-[12px] text-muted">{r.customer}</div></td>
                        <td>{r.mode === "CREDIT" ? <span className="text-[12px] text-muted">Adjusted in dues</span> : <ModeBadge mode={r.mode} />}</td>
                        <td className="r num font-semibold">{rs(r.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          </div>

          <Panel title="Staff">
            <p className="text-[13.5px]">
              <span className="font-semibold text-leaf">{s.workers.present.length} present</span>
              {s.workers.present.length > 0 && <>: {s.workers.present.map(w => w.name).join(", ")}</>}.{" "}
              {s.workers.absent.length > 0 && <><span className="font-semibold text-danger">{s.workers.absent.length} absent</span>: {s.workers.absent.map(w => w.name).join(", ")}. </>}
              {s.workers.unmarked > 0 && <span className="text-warn">{s.workers.unmarked} not marked. </span>}
              Wages earned today: <span className="num font-semibold">{rs(s.workers.wagesEarned)}</span> (paid with the monthly salary).
            </p>
          </Panel>
        </div>
      )}
    </div>
  );
}
