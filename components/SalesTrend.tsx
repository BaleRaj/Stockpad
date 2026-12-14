"use client";
// components/SalesTrend.tsx — 14-day sales columns. One series, so no legend:
// the panel title names it. Hover or focus a day for its figures; a table view is one click away.

import { useState } from "react";
import { rupees } from "@/lib/money";

type Day = { date: string; sales: number; orders: number };

function niceMax(v: number) {
  if (v <= 0) return 1000;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * exp >= v) return m * exp;
  return 10 * exp;
}

/** ₹ axis labels: full under 10,000, then K and L (lakh), one style per axis. */
function tickLabel(v: number, max: number) {
  if (v === 0) return "₹0";
  if (max < 10000) return "₹" + v.toLocaleString("en-IN");
  if (max <= 100000) return "₹" + (v / 1000).toLocaleString("en-IN", { maximumFractionDigits: 1 }) + "K";
  return "₹" + (v / 100000).toLocaleString("en-IN", { maximumFractionDigits: 2 }) + "L";
}

const dayLabel = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(d + "T12:00:00").toLocaleDateString("en-IN", opts);

export default function SalesTrend({ days }: { days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = niceMax(Math.max(...days.map(d => d.sales), 0));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => f * max);
  const total = days.reduce((a, d) => a + d.sales, 0);
  const last = days.length - 1;
  const H = 180;

  if (table) {
    return (
      <div>
        <div className="max-h-[260px] overflow-y-auto">
          <table className="table">
            <thead><tr><th>Day</th><th className="r">Bills</th><th className="r">Sales</th></tr></thead>
            <tbody>
              {days.map(d => (
                <tr key={d.date}><td>{dayLabel(d.date, { weekday: "short", day: "numeric", month: "short" })}</td><td className="r num">{d.orders}</td><td className="r num">{rupees(d.sales)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="btn btn-ghost btn-sm mt-2" onClick={() => setTable(false)}>Show chart</button>
      </div>
    );
  }

  return (
    <div>
      <div className="relative flex gap-2" style={{ height: H + 24 }}>
        {/* y-axis ticks */}
        <div className="relative w-12 flex-none text-right text-[11.5px] text-muted" style={{ height: H }} aria-hidden>
          {ticks.map(t => (
            <span key={t} className="num absolute right-0 -translate-y-1/2 leading-none" style={{ top: H - (t / max) * H }}>{tickLabel(t, max)}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          {/* gridlines: hairline, solid, recessive */}
          {ticks.map(t => (
            <div key={t} className="absolute inset-x-0 h-px bg-line-soft" style={{ top: H - (t / max) * H }} aria-hidden />
          ))}
          <div className="absolute inset-x-0 top-0 flex" style={{ height: H }} role="list" aria-label="Daily sales, last 14 days">
            {days.map((d, i) => {
              const h = d.sales > 0 ? Math.max(3, (d.sales / max) * H) : 0;
              const label = `${dayLabel(d.date, { weekday: "long", day: "numeric", month: "short" })}: ${rupees(d.sales)}, ${d.orders} bill${d.orders === 1 ? "" : "s"}`;
              return (
                <div key={d.date} role="listitem" tabIndex={0} aria-label={label}
                  className="group relative flex h-full flex-1 items-end justify-center px-[1px] outline-none"
                  onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
                  <div className="w-full max-w-[24px] rounded-t-[4px] transition-colors"
                    style={{ height: h, background: hover === null || hover === i ? "var(--color-leaf)" : "#8cc3ab" }} />
                  {i === last && d.sales > 0 && hover === null && (
                    <span className="num absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[11.5px] font-semibold text-ink" style={{ bottom: h + 4 }}>{rupees(d.sales)}</span>
                  )}
                  {hover === i && (
                    <div className="pointer-events-none absolute z-10 w-max rounded-[6px] bg-ink px-2.5 py-1.5 text-[12px] text-white shadow-[0_4px_12px_rgba(0,0,0,.18)]"
                      style={{ bottom: h + 8, ...(i > days.length / 2 ? { right: 0 } : { left: 0 }) }}>
                      <div className="num text-[13px] font-semibold">{rupees(d.sales)}</div>
                      <div className="text-[#c9d6d1]">{d.orders} bill{d.orders === 1 ? "" : "s"}, {dayLabel(d.date, { weekday: "short", day: "numeric", month: "short" })}</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {/* x-axis labels */}
          <div className="absolute inset-x-0 flex text-[11px] text-muted" style={{ top: H + 6 }} aria-hidden>
            {days.map((d, i) => (
              <span key={d.date} className={`num flex-1 text-center ${i === last ? "font-semibold text-ink" : ""}`}>
                {i === last ? "Today" : i % 2 === last % 2 ? dayLabel(d.date, { day: "numeric" }) : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between text-[12.5px] text-muted">
        <span>14-day total <span className="num font-semibold text-ink">{rupees(total)}</span></span>
        <button className="btn btn-ghost btn-sm" onClick={() => setTable(true)}>View as table</button>
      </div>
    </div>
  );
}
