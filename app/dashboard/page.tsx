"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import SalesTrend from "@/components/SalesTrend";
import { EmptyState, Loading, ModeBadge, PageHeader, Panel, PayStatus, SkuTag, Stat, cx, fmtDate, rs, useUI } from "@/components/ui";
import { IconAlert, IconPlus } from "@/components/icons";
import { api, errorText } from "@/lib/api-client";
import { MODE_LABEL } from "@/lib/money";
import { useAccess } from "@/components/useAccess";

type ModeMap = { CASH: number; GPAY: number; BANK: number };
// Staff logins get no profit, month result, supplier dues or stock value (those fields are missing).
type Dash = {
  today: { sales: number; orders: number; received: ModeMap; profit?: number };
  month?: { sales: number; orders: number; profit: number; expenses: number };
  stock: { units: number; costValue?: number; sellValue?: number; byCategory: { category: string; label: string; units: number; reserved: number; value?: number }[] };
  payables?: { total: number; count: number };
  dues: { total: number; count: number; top: { id: string; invoice_no: string; customer: string; phone: string | null; due_date: string | null; createdAt: string; balance: number }[] };
  attention: { damaged: number; openBookings: number; lowStock: { id: string; sku: string; name: string; quantity: number; min: number }[] };
  trend: { date: string; sales: number; orders: number }[];
  recentOrders: { id: string; invoice_no: string; customer: string; total: number; payment_type: string; status: "PAID" | "PARTIAL" | "DUE"; createdAt: string }[];
};

export default function Dashboard() {
  const { toast } = useUI();
  const access = useAccess();
  const [d, setD] = useState<Dash | null>(null);
  const [today] = useState(() => new Date());

  useEffect(() => { api<Dash>("/api/dashboard").then(setD).catch(e => toast(errorText(e), "error")); }, [toast]);

  const received = d ? d.today.received.CASH + d.today.received.GPAY + d.today.received.BANK : 0;
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  return (
    <div>
      <PageHeader title="Dashboard"
        description={today.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        actions={<>
          {access.can("purchases") && <Link className="btn btn-outline" href="/purchase">New purchase</Link>}
          <Link className="btn btn-primary" href="/sale"><IconPlus size={16} /> New sale</Link>
        </>} />

      {!d ? <Loading /> : (
        <div className="space-y-5">
          <div className={cx("grid grid-cols-2 gap-3", d.today.profit !== undefined ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
            <Stat label="Sales today" value={rs(d.today.sales)} sub={`${d.today.orders} bill${d.today.orders === 1 ? "" : "s"}, after returns`} />
            <Stat label="Received today" value={rs(received)} tone="good"
              sub={(["CASH", "GPAY", "BANK"] as const).filter(m => d.today.received[m]).map(m => `${MODE_LABEL[m]} ${rs(d.today.received[m])}`).join(", ") || "Nothing yet"} />
            {d.today.profit !== undefined && <Stat label="Margin today" value={rs(d.today.profit)} tone={d.today.profit >= 0 ? "default" : "bad"} sub="Before expenses" />}
            <Stat label="Owed to you" value={rs(d.dues.total)} tone={d.dues.total > 0 ? "bad" : "default"} sub={`${d.dues.count} bill${d.dues.count === 1 ? "" : "s"} on credit`} />
          </div>

          <Panel title="On the shelf" actions={<Link href="/inventory" className="btn btn-ghost btn-sm">Open inventory</Link>}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {d.stock.byCategory.map(c => (
                <div key={c.category} className={cx("rounded-[8px] border px-3.5 py-3", c.units ? "border-line bg-white" : "border-dashed border-line bg-paper")}>
                  <p className="text-[12.5px] font-medium text-muted">{c.label}</p>
                  <p className={cx("num mt-0.5 text-[28px] font-semibold leading-tight", !c.units && "text-muted")}>{c.units}</p>
                  <p className="text-[12px] text-muted">{!c.units ? "None in stock" : <>
                    {c.value !== undefined ? `${rs(c.value)} at cost` : "In stock"}
                    {c.reserved ? <>, <span className="text-[#7a5a00]">{c.reserved} reserved</span></> : null}
                  </>}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[12.5px] text-muted">
              {d.stock.costValue !== undefined && d.stock.sellValue !== undefined
                ? <><span className="num font-semibold text-ink">{d.stock.units}</span> units worth <span className="num font-semibold text-ink">{rs(d.stock.costValue)}</span> at cost, <span className="num font-semibold text-ink">{rs(d.stock.sellValue)}</span> at selling price.</>
                : <><span className="num font-semibold text-ink">{d.stock.units}</span> units in stock.</>}
            </p>
          </Panel>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <Panel title="Sales, last 14 days">
              <SalesTrend days={d.trend} />
            </Panel>

            <Panel title="Needs attention">
              <ul className="space-y-3 text-[13.5px]">
                {d.dues.top.length > 0 && (
                  <li>
                    <p className="mb-1.5 font-semibold">Oldest dues</p>
                    <ul className="space-y-1.5">
                      {d.dues.top.map(o => {
                        const overdue = o.due_date && new Date(o.due_date) < startOfToday;
                        return (
                          <li key={o.id} className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0 truncate">{o.customer} <span className="num text-[12px] text-muted">{o.invoice_no}</span>
                              {overdue && <span className="ml-1.5 text-[12px] font-semibold text-danger">overdue since {fmtDate(o.due_date)}</span>}</span>
                            <span className="num font-semibold text-danger">{rs(o.balance)}</span>
                          </li>
                        );
                      })}
                    </ul>
                    <Link href="/orders?view=due" className="mt-1.5 inline-block text-[12.5px] text-leaf underline">All dues</Link>
                  </li>
                )}
                {d.attention.lowStock.length > 0 && (
                  <li>
                    <p className="mb-1.5 font-semibold">Running low</p>
                    <ul className="space-y-1.5">
                      {d.attention.lowStock.slice(0, 5).map(i => (
                        <li key={i.id} className="flex items-center justify-between gap-3">
                          <span className="flex min-w-0 items-center gap-2"><SkuTag sku={i.sku} /><span className="truncate">{i.name}</span></span>
                          <span className={cx("num font-semibold", i.quantity === 0 ? "text-danger" : "text-warn")}>{i.quantity} left</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                )}
                {d.payables && d.payables.total > 0 && (
                  <li className="flex items-center justify-between"><span>You owe suppliers ({d.payables.count} purchase{d.payables.count === 1 ? "" : "s"} on credit)</span><Link href="/purchase?tab=due" className="num font-semibold text-danger underline">{rs(d.payables.total)}</Link></li>
                )}
                {d.attention.openBookings > 0 && (
                  <li className="flex items-center justify-between"><span>Advance bookings waiting for delivery</span><Link href="/bookings" className="num font-semibold text-leaf underline">{d.attention.openBookings}</Link></li>
                )}
                {d.attention.damaged > 0 && (
                  <li className="flex items-center justify-between"><span>Units damaged or under repair</span>{access.can("returns")
                    ? <Link href="/returns" className="num font-semibold text-leaf underline">{d.attention.damaged}</Link>
                    : <span className="num font-semibold">{d.attention.damaged}</span>}</li>
                )}
                {!d.dues.top.length && !d.attention.lowStock.length && !d.attention.openBookings && !d.attention.damaged && !d.payables?.total && (
                  <li className="flex items-center gap-2 text-muted"><IconAlert size={16} /> Nothing needs attention right now.</li>
                )}
              </ul>
            </Panel>
          </div>

          <div className={cx("grid gap-5", d.month && "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]")}>
            <Panel flush title="Recent bills" actions={<Link href="/orders" className="btn btn-ghost btn-sm">All bills</Link>}>
              {!d.recentOrders.length ? (
                <EmptyState title="No sales yet" action={<Link className="btn btn-primary" href="/sale">Make the first sale</Link>} />
              ) : (
                <table className="table">
                  <tbody>
                    {d.recentOrders.map(o => (
                      <tr key={o.id}>
                        <td><div className="num font-semibold">{o.invoice_no}</div><div className="text-[12px] text-muted">{fmtDate(o.createdAt, true)}</div></td>
                        <td className="max-w-[200px] truncate">{o.customer}</td>
                        <td><div className="flex gap-1"><ModeBadge mode={o.payment_type} />{o.status !== "PAID" && <PayStatus status={o.status} />}</div></td>
                        <td className="r num font-semibold">{rs(o.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            {d.month && <Panel title={today.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}>
              <dl className="space-y-2.5 text-[13.5px]">
                <div className="flex justify-between"><dt className="text-muted">Sales ({d.month.orders} bills)</dt><dd className="num font-semibold">{rs(d.month.sales)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Margin on sales</dt><dd className="num">{rs(d.month.profit)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Expenses</dt><dd className="num text-danger">− {rs(d.month.expenses)}</dd></div>
                <div className="flex items-baseline justify-between border-t border-line-soft pt-2.5">
                  <dt className="font-semibold">Net profit so far</dt>
                  <dd className={cx("num text-[22px] font-semibold", d.month.profit - d.month.expenses < 0 ? "text-danger" : "text-leaf")}>{rs(d.month.profit - d.month.expenses)}</dd>
                </div>
              </dl>
              <Link href="/analysis" className="mt-3 inline-block text-[12.5px] text-leaf underline">Company-wise analysis</Link>
            </Panel>}
          </div>
        </div>
      )}
    </div>
  );
}
