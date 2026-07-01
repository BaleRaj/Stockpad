"use client";
import { useEffect, useState } from "react";

const rs    = (n: number) => "₹" + Number(n).toLocaleString("en-IN");
const today = () => new Date().toISOString().slice(0, 10);

export default function Summary() {
  const [date, setDate]         = useState(today());
  const [orders, setOrders]     = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [workers, setWorkers]   = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [loading, setLoading]   = useState(true);

  async function load() {
    setLoading(true);
    const [oRes, eRes, wRes, aRes] = await Promise.all([
      fetch("/api/orders"),
      fetch(`/api/expenses?date=${date}`),
      fetch("/api/workers"),
      fetch(`/api/attendance?date=${date}`),
    ]);
    const [allOrders, exp, w, att] = await Promise.all([oRes.json(), eRes.json(), wRes.json(), aRes.json()]);

    // Filter orders for selected date
    const dayOrders = allOrders.filter((o: any) =>
      new Date(o.createdAt).toISOString().slice(0, 10) === date
    );

    setOrders(dayOrders);
    setExpenses(exp);
    setWorkers(w);
    setAttendance(att);
    setLoading(false);
  }

  useEffect(() => { load(); }, [date]);

  // ── Sales calculations ──────────────────────────────────
  const cashSales   = orders.filter(o => o.payment_type === "CASH").reduce((a, o) => a + Number(o.total), 0);
  const gpaySales   = orders.filter(o => o.payment_type === "GPAY").reduce((a, o) => a + Number(o.total), 0);
  const creditSales = orders.filter(o => o.payment_type === "CREDIT").reduce((a, o) => a + Number(o.total), 0);
  const totalSales  = cashSales + gpaySales + creditSales;
  const totalProfit = orders.reduce((a, o) =>
    a + (o.order_items || []).reduce((b: number, li: any) =>
      b + (Number(li.unit_price) - Number(li.item?.cost_price)) * li.quantity, 0), 0);

  // ── Expense calculations ────────────────────────────────
  const cashExp  = expenses.filter(e => e.payment_type === "CASH").reduce((a, e) => a + Number(e.amount), 0);
  const gpayExp  = expenses.filter(e => e.payment_type === "GPAY").reduce((a, e) => a + Number(e.amount), 0);
  const totalExp = cashExp + gpayExp;

  // ── Cash in hand ────────────────────────────────────────
  const cashInHand = cashSales - cashExp;
  const gpayNet    = gpaySales - gpayExp;

  // ── Attendance ──────────────────────────────────────────
  function getStatus(workerId: string) {
    const rec = attendance.find((a: any) => a.workerId === workerId);
    if (!rec) return "unmarked";
    return rec.present ? "present" : "absent";
  }
  const presentWorkers = workers.filter(w => getStatus(w.id) === "present");
  const absentWorkers  = workers.filter(w => getStatus(w.id) === "absent");

  const card: React.CSSProperties   = { background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.25rem", marginBottom: "1rem" };
  const statCard = (label: string, value: string, sub: string, color: string, bg: string) => (
    <div style={{ background: bg, borderRadius: 10, padding: "1rem", flex: 1, minWidth: 0 }}>
      <p style={{ fontSize: 12, color, margin: "0 0 4px", fontWeight: 600 }}>{label}</p>
      <p style={{ fontSize: 20, fontWeight: 700, margin: "0 0 2px", color }}>{value}</p>
      {sub && <p style={{ fontSize: 11, color, margin: 0, opacity: 0.7 }}>{sub}</p>}
    </div>
  );

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Day summary</h1>
          <p style={{ fontSize: 13, color: "#888", margin: "4px 0 0" }}>Complete overview of your day</p>
        </div>
        <input type="date" value={date} onChange={e => setDate(e.target.value)}
          style={{ padding: "7px 10px", border: "1px solid #ddd", borderRadius: 7, fontSize: 13 }} />
      </div>

      {loading ? <p style={{ color: "#888" }}>Loading...</p> : <>

        {/* ── Cash position ── */}
        <div style={{ display: "flex", gap: 12, marginBottom: "1rem", flexWrap: "wrap" }}>
          {statCard("💵 Cash in hand", rs(cashInHand), `Sales ${rs(cashSales)} − Expenses ${rs(cashExp)}`, cashInHand >= 0 ? "#2e7d32" : "#c62828", cashInHand >= 0 ? "#e8f5e9" : "#fdecea")}
          {statCard("📱 GPay net", rs(gpayNet), `Received ${rs(gpaySales)} − Paid ${rs(gpayExp)}`, "#1565c0", "#e3f2fd")}
          {statCard("🔖 Credit outstanding", rs(creditSales), `${orders.filter(o => o.payment_type === "CREDIT").length} order(s)`, "#e65100", "#fff8e1")}
          {statCard("📈 Profit today", rs(totalProfit), `From ${orders.length} sale(s)`, "#6a1b9a", "#f3e5f5")}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>

          {/* ── Sales breakdown ── */}
          <div style={card}>
            <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Sales — {date}</h2>
            {!orders.length
              ? <p style={{ fontSize: 13, color: "#888" }}>No sales today</p>
              : <>
                <div style={{ display: "flex", gap: 8, marginBottom: "0.75rem" }}>
                  {[
                    { label: "Cash",   value: cashSales,   color: "#2e7d32", bg: "#e8f5e9" },
                    { label: "GPay",   value: gpaySales,   color: "#1565c0", bg: "#e3f2fd" },
                    { label: "Credit", value: creditSales, color: "#e65100", bg: "#fff8e1" },
                  ].map(s => (
                    <div key={s.label} style={{ flex: 1, background: s.bg, borderRadius: 8, padding: "8px 10px" }}>
                      <p style={{ fontSize: 11, color: s.color, fontWeight: 600, margin: "0 0 2px" }}>{s.label}</p>
                      <p style={{ fontSize: 15, fontWeight: 700, margin: 0, color: s.color }}>{rs(s.value)}</p>
                    </div>
                  ))}
                </div>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                  <thead><tr style={{ background: "#fafafa" }}>
                    <th style={{ padding: "6px 8px", textAlign: "left", color: "#555" }}>Invoice</th>
                    <th style={{ padding: "6px 8px", textAlign: "left", color: "#555" }}>Customer</th>
                    <th style={{ padding: "6px 8px", textAlign: "left", color: "#555" }}>Payment</th>
                    <th style={{ padding: "6px 8px", textAlign: "right", color: "#555" }}>Amount</th>
                  </tr></thead>
                  <tbody>
                    {orders.map(o => (
                      <tr key={o.id} style={{ borderBottom: "1px solid #f5f5f5" }}>
                        <td style={{ padding: "6px 8px", fontFamily: "monospace" }}>{o.invoice_no}</td>
                        <td style={{ padding: "6px 8px" }}>{o.customer?.name}</td>
                        <td style={{ padding: "6px 8px" }}>
                          <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 10, fontWeight: 600, background: o.payment_type === "CASH" ? "#e8f5e9" : o.payment_type === "GPAY" ? "#e3f2fd" : "#fff8e1", color: o.payment_type === "CASH" ? "#2e7d32" : o.payment_type === "GPAY" ? "#1565c0" : "#e65100" }}>
                            {o.payment_type}
                          </span>
                        </td>
                        <td style={{ padding: "6px 8px", textAlign: "right", fontWeight: 600 }}>{rs(Number(o.total))}</td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={3} style={{ padding: "8px", textAlign: "right", fontWeight: 700 }}>Total</td>
                      <td style={{ padding: "8px", textAlign: "right", fontWeight: 700, fontSize: 14 }}>{rs(totalSales)}</td>
                    </tr>
                  </tbody>
                </table>
              </>
            }
          </div>

          {/* ── Right column ── */}
          <div>
            {/* Expenses */}
            <div style={card}>
              <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Expenses — {date}</h2>
              {!expenses.length
                ? <p style={{ fontSize: 13, color: "#888" }}>No expenses today</p>
                : <>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, marginBottom: 8 }}>
                    <tbody>
                      {expenses.map(e => (
                        <tr key={e.id} style={{ borderBottom: "1px solid #f5f5f5" }}>
                          <td style={{ padding: "6px 8px" }}>{e.description}</td>
                          <td style={{ padding: "6px 8px" }}>
                            <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 10, fontWeight: 600, background: e.payment_type === "CASH" ? "#e8f5e9" : "#e3f2fd", color: e.payment_type === "CASH" ? "#2e7d32" : "#1565c0" }}>
                              {e.payment_type}
                            </span>
                          </td>
                          <td style={{ padding: "6px 8px", textAlign: "right", color: "#c62828", fontWeight: 600 }}>{rs(Number(e.amount))}</td>
                        </tr>
                      ))}
                      <tr>
                        <td colSpan={2} style={{ padding: "8px", textAlign: "right", fontWeight: 700 }}>Total</td>
                        <td style={{ padding: "8px", textAlign: "right", fontWeight: 700, color: "#c62828" }}>{rs(totalExp)}</td>
                      </tr>
                    </tbody>
                  </table>
                </>
              }
            </div>

            {/* Worker attendance */}
            <div style={card}>
              <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Workers — {date}</h2>
              {!workers.length
                ? <p style={{ fontSize: 13, color: "#888" }}>No workers added</p>
                : <>
                  {presentWorkers.length > 0 && (
                    <div style={{ marginBottom: 8 }}>
                      <p style={{ fontSize: 12, fontWeight: 600, color: "#2e7d32", marginBottom: 4 }}>Present ({presentWorkers.length})</p>
                      {presentWorkers.map(w => (
                        <div key={w.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "4px 0", borderBottom: "1px solid #f5f5f5" }}>
                          <span>{w.name}{w.role ? ` · ${w.role}` : ""}</span>
                          {w.daily_wage && <span style={{ color: "#2e7d32", fontWeight: 600 }}>{rs(Number(w.daily_wage))}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                  {absentWorkers.length > 0 && (
                    <div>
                      <p style={{ fontSize: 12, fontWeight: 600, color: "#c62828", marginBottom: 4 }}>Absent ({absentWorkers.length})</p>
                      {absentWorkers.map(w => (
                        <div key={w.id} style={{ fontSize: 13, padding: "4px 0", color: "#c62828", borderBottom: "1px solid #f5f5f5" }}>
                          {w.name}
                        </div>
                      ))}
                    </div>
                  )}
                  {presentWorkers.length > 0 && (
                    <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #eee", display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 600 }}>
                      <span>Total wages today</span>
                      <span>{rs(presentWorkers.reduce((a, w) => a + Number(w.daily_wage || 0), 0))}</span>
                    </div>
                  )}
                </>
              }
            </div>
          </div>
        </div>

        {/* ── Day closing summary ── */}
        <div style={{ background: "#000", borderRadius: 12, padding: "1.25rem", color: "#fff" }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "1rem", color: "#fff" }}>Day closing — {date}</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px,1fr))", gap: 12 }}>
            {[
              { label: "Total sales",       value: rs(totalSales)  },
              { label: "Total expenses",    value: rs(totalExp)    },
              { label: "Cash in hand",      value: rs(cashInHand)  },
              { label: "GPay received",     value: rs(gpaySales)   },
              { label: "Credit pending",    value: rs(creditSales) },
              { label: "Net profit",        value: rs(totalProfit) },
              { label: "Workers present", value: String(presentWorkers.length) },
              { label: "Total wages",       value: rs(presentWorkers.reduce((a, w) => a + Number(w.daily_wage || 0), 0)) },
            ].map(s => (
              <div key={s.label} style={{ background: "rgba(255,255,255,0.08)", borderRadius: 8, padding: "10px 12px" }}>
                <p style={{ fontSize: 11, color: "rgba(255,255,255,0.6)", margin: "0 0 4px" }}>{s.label}</p>
                <p style={{ fontSize: 16, fontWeight: 700, margin: 0, color: "#fff" }}>{s.value}</p>
              </div>
            ))}
          </div>
        </div>
      </>}
    </div>
  );
}
