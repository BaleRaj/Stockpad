"use client";
import { useEffect, useState } from "react";

const rs = (n: number) => "₹" + Number(n).toLocaleString("en-IN");

export default function Orders() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    fetch("/api/orders").then(r => r.json()).then(data => { setOrders(data); setLoading(false); });
  }, []);

  const filtered = orders.filter(o =>
    !search || `${o.invoice_no} ${o.customer?.name} ${o.customer?.phone}`.toLowerCase().includes(search.toLowerCase())
  );

  const totalRevenue = orders.reduce((a, o) => a + Number(o.total), 0);
  const totalProfit = orders.reduce((a, o) => a + o.order_items?.reduce((b: number, li: any) =>
    b + (Number(li.unit_price) - Number(li.item?.cost_price)) * li.quantity, 0), 0);

  const th = { padding: "8px 12px", fontSize: 12, fontWeight: 600, color: "#555", borderBottom: "1px solid #eee", background: "#fafafa", textAlign: "left" as const };
  const td = { padding: "10px 12px", fontSize: 13, borderBottom: "1px solid #f5f5f5" };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: "1.25rem" }}>Orders</h1>

      {/* Summary */}
      <div style={{ display: "flex", gap: 12, marginBottom: "1.5rem" }}>
        {[
          { label: "Total orders", value: String(orders.length) },
          { label: "Total revenue", value: rs(totalRevenue) },
          { label: "Total profit", value: rs(totalProfit) },
        ].map(s => (
          <div key={s.label} style={{ background: "#f3f3f3", borderRadius: 10, padding: "0.75rem 1.25rem", flex: 1 }}>
            <p style={{ fontSize: 12, color: "#666", margin: "0 0 4px" }}>{s.label}</p>
            <p style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Search */}
      <input
        placeholder="Search by invoice no, customer name or phone..."
        value={search}
        onChange={e => setSearch(e.target.value)}
        style={{ padding: "8px 12px", border: "1px solid #ddd", borderRadius: 8, fontSize: 13, width: "100%", marginBottom: "1rem", boxSizing: "border-box" }}
      />

      <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, overflow: "hidden" }}>
        {loading
          ? <p style={{ padding: "2rem", color: "#888" }}>Loading...</p>
          : <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>{["Invoice", "Customer", "Phone", "Date", "Total", "Profit", ""].map(h => <th key={h} style={th}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {!filtered.length && <tr><td colSpan={7} style={{ ...td, textAlign: "center", color: "#888", padding: "2rem" }}>No orders found</td></tr>}
              {filtered.map(o => {
                const profit = o.order_items?.reduce((a: number, li: any) =>
                  a + (Number(li.unit_price) - Number(li.item?.cost_price)) * li.quantity, 0);
                const isOpen = expanded === o.id;
                return (
                  <>
                    <tr key={o.id} style={{ background: isOpen ? "#fafafa" : "#fff" }}>
                      <td style={{ ...td, fontFamily: "monospace", fontWeight: 600 }}>{o.invoice_no}</td>
                      <td style={td}>{o.customer?.name}</td>
                      <td style={{ ...td, fontFamily: "monospace" }}>{o.customer?.phone || "—"}</td>
                      <td style={td}>{new Date(o.createdAt).toLocaleDateString("en-IN")}</td>
                      <td style={{ ...td, fontWeight: 700 }}>{rs(Number(o.total))}</td>
                      <td style={{ ...td, color: "#2e7d32", fontWeight: 600 }}>{rs(profit)}</td>
                      <td style={td}>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button onClick={() => setExpanded(isOpen ? null : o.id)}
                            style={{ fontSize: 12, padding: "3px 10px", border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fff" }}>
                            {isOpen ? "Hide" : "View"}
                          </button>
                          <a href={`/api/orders/${o.id}/invoice`} target="_blank"
                            style={{ fontSize: 12, padding: "3px 10px", border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fff", textDecoration: "none", color: "#000" }}>
                            PDF
                          </a>
                        </div>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr key={o.id + "_detail"}>
                        <td colSpan={7} style={{ padding: 0, background: "#f9f9f9" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                            <thead>
                              <tr style={{ background: "#f0f0f0" }}>
                                {["SKU", "Item", "Qty", "Unit price", "Cost", "Margin", "Line total"].map(h =>
                                  <th key={h} style={{ padding: "6px 12px", textAlign: "left", color: "#555" }}>{h}</th>
                                )}
                              </tr>
                            </thead>
                            <tbody>
                              {o.order_items?.map((li: any) => (
                                <tr key={li.id}>
                                  <td style={{ padding: "6px 12px", fontFamily: "monospace" }}>{li.item?.sku}</td>
                                  <td style={{ padding: "6px 12px" }}>{li.item?.brand} {li.item?.model_name}</td>
                                  <td style={{ padding: "6px 12px" }}>{li.quantity}</td>
                                  <td style={{ padding: "6px 12px", fontWeight: 600 }}>{rs(Number(li.unit_price))}</td>
                                  <td style={{ padding: "6px 12px" }}>{rs(Number(li.item?.cost_price))}</td>
                                  <td style={{ padding: "6px 12px", color: "#2e7d32" }}>{rs(Number(li.unit_price) - Number(li.item?.cost_price))}</td>
                                  <td style={{ padding: "6px 12px", fontWeight: 700 }}>{rs(Number(li.line_total))}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
          </table>
        }
      </div>
    </div>
  );
}
