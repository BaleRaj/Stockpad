"use client";
import { Fragment, Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import CompanySearch, { type Company } from "@/components/CompanySearch";
import { EmptyState, Loading, ModeBadge, PageHeader, Panel, Segmented, Stat, cx, fmtDate, rs } from "@/components/ui";
import { useApi } from "@/components/useApi";
import { localDateString } from "@/lib/dates";

type Row = {
  company: Company;
  purchases: { total: number; credit: number; count: number; items: number; breakdown: { id: string; date: string; cost: number; payment_type: string; items: number; notes: string | null }[] };
  sales: { total: number; count: number; items: number; cash: number; gpay: number; bank: number; credit: number; due: number; refunds: number; profit: number;
    breakdown: { id: string; invoice_no: string; date: string; total: number; balance: number; refunds: number; payment_type: string; payment_ref: string | null }[] };
  net: number;
};
type Preset = "month" | "last" | "fy" | "all";

function range(p: Preset): [string, string] {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  if (p === "month") return [localDateString(new Date(y, m, 1)), localDateString(now)];
  if (p === "last") return [localDateString(new Date(y, m - 1, 1)), localDateString(new Date(y, m, 0))];
  if (p === "fy") return [localDateString(new Date(m >= 3 ? y : y - 1, 3, 1)), localDateString(now)];
  return ["", ""];
}

export default function AnalysisPage() {
  return <Suspense fallback={<Loading />}><Analysis /></Suspense>;
}

function Analysis() {
  // Opened from Companies: /analysis?companyId=...
  const initialId = useSearchParams().get("companyId") ?? "";
  const [preset, setPreset] = useState<Preset>(initialId ? "all" : "month");
  const [company, setCompany] = useState<Company | null>(null);
  const [companyId, setCompanyId] = useState(initialId);
  const [open, setOpen] = useState<string | null>(initialId || null);

  const [from, to] = range(preset);
  const p = new URLSearchParams();
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  if (companyId) p.set("companyId", companyId);
  const { data, loading } = useApi<Row[]>("/api/analysis?" + p.toString());
  const rows = loading ? null : data;

  const totals = useMemo(() => (rows ?? []).reduce((a, r) => ({
    bought: a.bought + r.purchases.total, sold: a.sold + r.sales.total, due: a.due + r.sales.due, owe: a.owe + r.purchases.credit, profit: a.profit + r.sales.profit,
  }), { bought: 0, sold: 0, due: 0, owe: 0, profit: 0 }), [rows]);

  return (
    <div>
      <PageHeader title="Company analysis" description="What you bought from and sold to each company, and who owes whom." />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented value={preset} onChange={setPreset} ariaLabel="Period"
          options={[{ value: "month", label: "This month" }, { value: "last", label: "Last month" }, { value: "fy", label: "This financial year" }, { value: "all", label: "All time" }]} />
        <div className="w-[300px]">
          <CompanySearch value={companyId} onChange={c => { setCompany(c); setCompanyId(c?.id ?? ""); }} placeholder="All companies (search to filter)" />
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Bought" value={rs(totals.bought)} />
        <Stat label="Sold, after returns" value={rs(totals.sold)} />
        <Stat label="Margin on sales" value={rs(totals.profit)} tone="good" />
        <Stat label="They owe you" value={rs(totals.due)} tone={totals.due > 0 ? "bad" : "default"} />
        <Stat label="Bought on credit" value={rs(totals.owe)} tone={totals.owe > 0 ? "warn" : "default"} sub="Purchases marked On credit" />
      </div>

      <Panel flush>
        {!rows ? <Loading /> : !rows.length ? (
          <EmptyState title="No company activity in this period">{company ? `Nothing bought from or sold to ${company.name} in this period.` : "Purchases and sales linked to a company show up here."}</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table min-w-[920px]">
              <thead><tr><th>Company</th><th className="r">Purchases</th><th className="r">Bought</th><th className="r">Bills</th><th className="r">Sold</th><th className="r">Margin</th><th className="r">They owe</th></tr></thead>
              <tbody>
                {rows.map(r => (
                  <Fragment key={r.company.id}>
                    <tr className="cursor-pointer" onClick={() => setOpen(open === r.company.id ? null : r.company.id)} aria-expanded={open === r.company.id}>
                      <td><div className="font-semibold">{r.company.name}</div>{r.company.location && <div className="text-[12px] text-muted">{r.company.location}</div>}</td>
                      <td className="r num text-ink-soft">{r.purchases.count ? `${r.purchases.count} (${r.purchases.items} units)` : "—"}</td>
                      <td className="r num">{r.purchases.total ? rs(r.purchases.total) : "—"}{r.purchases.credit > 0 && <div className="text-[11.5px] text-warn">{rs(r.purchases.credit)} on credit</div>}</td>
                      <td className="r num text-ink-soft">{r.sales.count ? `${r.sales.count} (${r.sales.items} units)` : "—"}</td>
                      <td className="r num">{r.sales.total ? rs(r.sales.total) : "—"}</td>
                      <td className={cx("r num", r.sales.profit < 0 ? "text-danger" : "text-leaf")}>{r.sales.count ? rs(r.sales.profit) : "—"}</td>
                      <td className={cx("r num font-semibold", r.sales.due > 0 ? "text-danger" : "text-muted")}>{r.sales.due > 0 ? rs(r.sales.due) : "—"}</td>
                    </tr>
                    {open === r.company.id && (
                      <tr>
                        <td colSpan={7} className="bg-paper/60 !p-0">
                          <div className="grid gap-4 p-4 lg:grid-cols-2">
                            <div className="rounded-[8px] border border-line bg-white">
                              <p className="border-b border-line-soft px-3 py-2 font-semibold">Purchases</p>
                              {!r.purchases.breakdown.length ? <p className="px-3 py-3 text-muted">None in this period.</p> : (
                                <table className="table"><tbody>
                                  {r.purchases.breakdown.map(p => (
                                    <tr key={p.id}><td>{fmtDate(p.date)}<div className="text-[12px] text-muted">{p.items} units{p.notes ? `, ${p.notes}` : ""}</div></td><td><ModeBadge mode={p.payment_type} /></td><td className="r num">{rs(p.cost)}</td></tr>
                                  ))}
                                </tbody></table>
                              )}
                            </div>
                            <div className="rounded-[8px] border border-line bg-white">
                              <p className="border-b border-line-soft px-3 py-2 font-semibold">Bills</p>
                              {!r.sales.breakdown.length ? <p className="px-3 py-3 text-muted">None in this period.</p> : (
                                <table className="table"><tbody>
                                  {r.sales.breakdown.map(o => (
                                    <tr key={o.id}>
                                      <td><span className="num font-semibold">{o.invoice_no}</span><div className="text-[12px] text-muted">{fmtDate(o.date)}</div></td>
                                      <td><ModeBadge mode={o.payment_type} /></td>
                                      <td className="r num">{rs(o.total)}{o.balance > 0 && <div className="text-[12px] text-danger">{rs(o.balance)} due</div>}{o.refunds > 0 && <div className="text-[12px] text-muted">{rs(o.refunds)} refunded</div>}</td>
                                    </tr>
                                  ))}
                                </tbody></table>
                              )}
                              {r.sales.count > 0 && (
                                <p className="border-t border-line-soft px-3 py-2 text-[12.5px] text-muted">
                                  Cash {rs(r.sales.cash)}, UPI {rs(r.sales.gpay)}, bank {rs(r.sales.bank)}, credit {rs(r.sales.credit)}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
