"use client";
import { useEffect, useState } from "react";

const rs = (n: number) => "₹" + Number(n).toLocaleString("en-IN");

const TYPE_COLORS: any = {
  BUYER:  { bg: "#e3f2fd", color: "#1565c0" },
  SELLER: { bg: "#e8f5e9", color: "#2e7d32" },
  BOTH:   { bg: "#f3e5f5", color: "#6a1b9a" },
};

export default function Analysis() {
  const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
  const todayStr     = new Date().toISOString().slice(0, 10);

  const [from, setFrom]         = useState(firstOfMonth);
  const [to, setTo]             = useState(todayStr);
  const [companies, setCompanies] = useState<any[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [data, setData]         = useState<any[]>([]);
  const [loading, setLoading]   = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/companies").then(r => r.json()).then(setCompanies);
  }, []);

  async function load() {
    setLoading(true);
    const params = new URLSearchParams({ from, to });
    if (companyId) params.set("companyId", companyId);
    const res = await fetch("/api/analysis?" + params.toString());
    setData(await res.json());
    setLoading(false);
  }

  useEffect(() => { load(); }, [from, to, companyId]);

  // Overall totals
  const totalPurchased = data.reduce((a, d) => a + d.purchases.total, 0);
  const totalSold      = data.reduce((a, d) => a + d.sales.total, 0);
  const totalProfit    = data.reduce((a, d) => a + d.sales.profit, 0);
  const totalCredit    = data.reduce((a, d) => a + d.sales.credit, 0);

  const inp: React.CSSProperties = { padding: "7px 10px", border: "1px solid #ddd", borderRadius: 7, fontSize: 13, boxSizing: "border-box" };
  const card: React.CSSProperties = { background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.25rem", marginBottom: "1rem" };
  const th: React.CSSProperties   = { padding: "8px 12px", fontSize: 12, fontWeight: 600, color: "#555", borderBottom: "1px solid #eee", background: "#fafafa", textAlign: "left" };
  const td: React.CSSProperties   = { padding: "10px 12px", fontSize: 13, borderBottom: "1px solid #f5f5f5", verticalAlign: "middle" };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Company analysis</h1>
          <p style={{ fontSize: 13, color: "#888", margin: "4px 0 0" }}>Purchases and sales per company</p>
        </div>
        {/* Filters */}
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ ...inp, width: 145 }} />
          <span style={{ fontSize: 13, color: "#888" }}>to</span>
          <input type="date" value={to} onChange={e => setTo(e.target.value)} style={{ ...inp, width: 145 }} />
          <select value={companyId} onChange={e => setCompanyId(e.target.value)} style={{ ...inp, minWidth: 180 }}>
            <option value="">All companies</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {/* Overall summary */}
      <div style={{ display: "flex", gap: 12, marginBottom: "1.5rem", flexWrap: "wrap" }}>
        {[
          { label: "Total purchased",  value: rs(totalPurchased), color: "#c62828", bg: "#fdecea" },
          { label: "Total sold",       value: rs(totalSold),      color: "#2e7d32", bg: "#e8f5e9" },
          { label: "Total profit",     value: rs(totalProfit),    color: "#6a1b9a", bg: "#f3e5f5" },
          { label: "Credit pending",   value: rs(totalCredit),    color: "#e65100", bg: "#fff8e1" },
        ].map(s => (
          <div key={s.label} style={{ flex: 1, minWidth: 160, background: s.bg, borderRadius: 10, padding: "1rem" }}>
            <p style={{ fontSize: 12, color: s.color, fontWeight: 600, margin: "0 0 4px" }}>{s.label}</p>
            <p style={{ fontSize: 20, fontWeight: 700, margin: 0, color: s.color }}>{s.value}</p>
          </div>
        ))}
      </div>

      {loading && <p style={{ color: "#888" }}>Loading...</p>}

      {!loading && !data.length && (
        <div style={{ ...card, textAlign: "center", padding: "3rem" }}>
          <p style={{ color: "#888", fontSize: 14 }}>No company activity found for this period.</p>
          <p style={{ color: "#aaa", fontSize: 13, marginTop: 8 }}>Make sure to select companies in Masters and link them when adding purchases or sales.</p>
        </div>
      )}

      {!loading && data.map(d => {
        const tc  = TYPE_COLORS[d.company.type] || TYPE_COLORS.BOTH;
        const isOpen = expanded === d.company.id;

        return (
          <div key={d.company.id} style={card}>
            {/* Company header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", marginBottom: "1rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                  <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>{d.company.name}</h2>
                  {d.company.short_name && (
                    <span style={{ fontSize: 12, fontFamily: "monospace", color: "#888" }}>({d.company.short_name})</span>
                  )}
                  <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 600, background: tc.bg, color: tc.color }}>
                    {d.company.type}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 12, fontSize: 12, color: "#888" }}>
                  {d.company.gst_number && <span>GST: {d.company.gst_number}</span>}
                  {d.company.location   && <span>📍 {d.company.location}</span>}
                  {d.company.phone      && <span>📞 {d.company.phone}</span>}
                </div>
              </div>
              <button onClick={() => setExpanded(isOpen ? null : d.company.id)}
                style={{ fontSize: 12, padding: "5px 14px", border: "1px solid #ddd", borderRadius: 8, cursor: "pointer", background: "#fff" }}>
                {isOpen ? "Hide details" : "View details"}
              </button>
            </div>

            {/* Quick stats */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px,1fr))", gap: 10, marginBottom: isOpen ? "1.25rem" : 0 }}>
              {d.purchases.count > 0 && (
                <div style={{ background: "#fdecea", borderRadius: 8, padding: "10px 12px" }}>
                  <p style={{ fontSize: 11, color: "#c62828", fontWeight: 600, margin: "0 0 2px" }}>Purchased from them</p>
                  <p style={{ fontSize: 16, fontWeight: 700, margin: "0 0 2px", color: "#c62828" }}>{rs(d.purchases.total)}</p>
                  <p style={{ fontSize: 11, color: "#c62828", margin: 0, opacity: 0.7 }}>{d.purchases.count} purchase(s) · {d.purchases.items} items</p>
                </div>
              )}
              {d.sales.count > 0 && (
                <div style={{ background: "#e8f5e9", borderRadius: 8, padding: "10px 12px" }}>
                  <p style={{ fontSize: 11, color: "#2e7d32", fontWeight: 600, margin: "0 0 2px" }}>Sold to them</p>
                  <p style={{ fontSize: 16, fontWeight: 700, margin: "0 0 2px", color: "#2e7d32" }}>{rs(d.sales.total)}</p>
                  <p style={{ fontSize: 11, color: "#2e7d32", margin: 0, opacity: 0.7 }}>{d.sales.count} order(s) · {d.sales.items} items</p>
                </div>
              )}
              {d.sales.count > 0 && (
                <div style={{ background: "#f3e5f5", borderRadius: 8, padding: "10px 12px" }}>
                  <p style={{ fontSize: 11, color: "#6a1b9a", fontWeight: 600, margin: "0 0 2px" }}>Profit from them</p>
                  <p style={{ fontSize: 16, fontWeight: 700, margin: "0 0 2px", color: "#6a1b9a" }}>{rs(d.sales.profit)}</p>
                </div>
              )}
              {d.sales.credit > 0 && (
                <div style={{ background: "#fff8e1", borderRadius: 8, padding: "10px 12px" }}>
                  <p style={{ fontSize: 11, color: "#e65100", fontWeight: 600, margin: "0 0 2px" }}>Credit pending</p>
                  <p style={{ fontSize: 16, fontWeight: 700, margin: "0 0 2px", color: "#e65100" }}>{rs(d.sales.credit)}</p>
                </div>
              )}
              <div style={{ background: d.net >= 0 ? "#e8f5e9" : "#fdecea", borderRadius: 8, padding: "10px 12px" }}>
                <p style={{ fontSize: 11, color: d.net >= 0 ? "#2e7d32" : "#c62828", fontWeight: 600, margin: "0 0 2px" }}>
                  {d.net >= 0 ? "Net received" : "Net you owe"}
                </p>
                <p style={{ fontSize: 16, fontWeight: 700, margin: 0, color: d.net >= 0 ? "#2e7d32" : "#c62828" }}>{rs(Math.abs(d.net))}</p>
              </div>
            </div>

            {/* Expanded details */}
            {isOpen && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                {/* Purchase history */}
                {d.purchases.count > 0 && (
                  <div>
                    <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: "#c62828" }}>Purchase history</p>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                      <thead><tr style={{ background: "#fafafa" }}>
                        <th style={th}>Date</th>
                        <th style={th}>Items</th>
                        <th style={{ ...th, textAlign: "right" }}>Amount</th>
                      </tr></thead>
                      <tbody>
                        {d.purchases.breakdown.map((p: any, i: number) => (
                          <tr key={i}>
                            <td style={td}>{new Date(p.date).toLocaleDateString("en-IN")}</td>
                            <td style={td}>{p.items} item(s)</td>
                            <td style={{ ...td, textAlign: "right", fontWeight: 600, color: "#c62828" }}>{rs(p.cost)}</td>
                          </tr>
                        ))}
                        <tr>
                          <td colSpan={2} style={{ ...td, fontWeight: 700, textAlign: "right" }}>Total</td>
                          <td style={{ ...td, fontWeight: 700, textAlign: "right", color: "#c62828" }}>{rs(d.purchases.total)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Sales history */}
                {d.sales.count > 0 && (
                  <div>
                    <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: "#2e7d32" }}>Sales history</p>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                      <thead><tr style={{ background: "#fafafa" }}>
                        <th style={th}>Invoice</th>
                        <th style={th}>Date</th>
                        <th style={th}>Payment</th>
                        <th style={{ ...th, textAlign: "right" }}>Amount</th>
                      </tr></thead>
                      <tbody>
                        {d.sales.breakdown.map((o: any, i: number) => (
                          <tr key={i}>
                            <td style={{ ...td, fontFamily: "monospace", fontSize: 11 }}>{o.invoice_no}</td>
                            <td style={td}>{new Date(o.date).toLocaleDateString("en-IN")}</td>
                            <td style={td}>
                              <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 10, fontWeight: 600,
                                background: o.payment_type === "CASH" ? "#e8f5e9" : o.payment_type === "GPAY" ? "#e3f2fd" : "#fff8e1",
                                color:      o.payment_type === "CASH" ? "#2e7d32" : o.payment_type === "GPAY" ? "#1565c0" : "#e65100",
                              }}>
                                {o.payment_type}
                              </span>
                            </td>
                            <td style={{ ...td, textAlign: "right", fontWeight: 600, color: "#2e7d32" }}>{rs(o.total)}</td>
                          </tr>
                        ))}
                        <tr>
                          <td colSpan={3} style={{ ...td, fontWeight: 700, textAlign: "right" }}>Total</td>
                          <td style={{ ...td, fontWeight: 700, textAlign: "right", color: "#2e7d32" }}>{rs(d.sales.total)}</td>
                        </tr>
                      </tbody>
                    </table>
                    {/* Payment breakdown */}
                    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                      {[
                        { label: "Cash",   val: d.sales.cash,   color: "#2e7d32", bg: "#e8f5e9" },
                        { label: "GPay",   val: d.sales.gpay,   color: "#1565c0", bg: "#e3f2fd" },
                        { label: "Credit", val: d.sales.credit, color: "#e65100", bg: "#fff8e1" },
                      ].filter(x => x.val > 0).map(x => (
                        <div key={x.label} style={{ flex: 1, background: x.bg, borderRadius: 6, padding: "6px 10px" }}>
                          <p style={{ fontSize: 10, color: x.color, fontWeight: 600, margin: "0 0 2px" }}>{x.label}</p>
                          <p style={{ fontSize: 13, fontWeight: 700, margin: 0, color: x.color }}>{rs(x.val)}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
