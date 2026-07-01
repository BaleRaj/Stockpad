"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

function rs(n: number) {
  return "₹" + Number(n).toLocaleString("en-IN");
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div style={{ background: "#f3f3f3", borderRadius: 10, padding: "1rem 1.25rem" }}>
      <p style={{ fontSize: 12, color: "#666", margin: "0 0 6px" }}>{label}</p>
      <p style={{ fontSize: 22, fontWeight: 700, margin: "0 0 2px" }}>{value}</p>
      {sub && <p style={{ fontSize: 12, color: "#888", margin: 0 }}>{sub}</p>}
    </div>
  );
}

export default function Dashboard() {
  const [stats, setStats] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/dashboard")
      .then(r => r.json())
      .then(setStats)
      .catch(() => setError("Failed to load dashboard data"));
  }, []);

  if (error) return <p style={{ color: "red" }}>{error}</p>;
  if (!stats) return <p style={{ color: "#888" }}>Loading...</p>;

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: "1.5rem" }}>Dashboard</h1>

      {/* Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px,1fr))", gap: 12, marginBottom: "1.5rem" }}>
        <StatCard label="Stock value (cost)"  value={rs(stats.stockCostValue)}  sub={`${stats.totalUnitsInStock} units in stock`} />
        <StatCard label="Stock value (sell)"  value={rs(stats.stockSellValue)}  sub="Potential revenue" />
        <StatCard label="Total revenue"       value={rs(stats.totalRevenue)}    sub={`${stats.totalOrders} orders`} />
        <StatCard label="Total profit"        value={rs(stats.totalProfit)}     sub="All time" />
      </div>

      {/* Low stock alert */}
      {stats.lowStockItems?.length > 0 && (
        <div style={{ background: "#fff8e1", border: "1px solid #ffe082", borderRadius: 10, padding: "1rem 1.25rem", marginBottom: "1.5rem" }}>
          <p style={{ fontWeight: 700, marginBottom: 8, fontSize: 14 }}>⚠ Low stock — reorder needed</p>
          {stats.lowStockItems.map((i: any) => (
            <p key={i.sku} style={{ fontSize: 13, margin: "4px 0" }}>
              <strong>{i.sku}</strong> · {i.name} — only <strong>{i.quantity}</strong> left (min: {i.min})
            </p>
          ))}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* Recent orders */}
        <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 10, padding: "1rem 1.25rem" }}>
          <p style={{ fontWeight: 600, marginBottom: 12, fontSize: 14 }}>Recent orders</p>
          {!stats.recentOrders?.length && <p style={{ fontSize: 13, color: "#888" }}>No orders yet</p>}
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <tbody>
              {stats.recentOrders?.map((o: any) => (
                <tr key={o.id} style={{ borderBottom: "1px solid #f0f0f0" }}>
                  <td style={{ padding: "6px 0", fontFamily: "monospace" }}>{o.invoice_no}</td>
                  <td style={{ padding: "6px 0", textAlign: "right", fontWeight: 600 }}>{rs(Number(o.total))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Link href="/orders" style={{ fontSize: 12, color: "#666", textDecoration: "none", marginTop: 8, display: "block" }}>
            View all orders →
          </Link>
        </div>

        {/* Quick actions */}
        <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 10, padding: "1rem 1.25rem" }}>
          <p style={{ fontWeight: 600, marginBottom: 12, fontSize: 14 }}>Quick actions</p>
          {[
            { href: "/purchase", label: "+ Add bulk purchase",  bg: "#000",   color: "#fff" },
            { href: "/purchase", label: "+ Log customer buyback", bg: "#f5f5f5", color: "#000" },
            { href: "/sale",     label: "🛒 New sale",           bg: "#f5f5f5", color: "#000" },
            { href: "/inventory",label: "📦 View inventory",     bg: "#f5f5f5", color: "#000" },
          ].map(a => (
            <Link key={a.label} href={a.href} style={{
              display: "block", marginBottom: 8, padding: "10px 14px",
              background: a.bg, color: a.color,
              borderRadius: 8, textDecoration: "none", fontSize: 13, fontWeight: 500,
            }}>
              {a.label}
            </Link>
          ))}
          {stats.damagedCount > 0 && (
            <Link href="/returns" style={{
              display: "block", padding: "10px 14px",
              background: "#fff0f0", color: "#c00",
              borderRadius: 8, textDecoration: "none", fontSize: 13, fontWeight: 500,
            }}>
              ⚠ {stats.damagedCount} damaged item{stats.damagedCount > 1 ? "s" : ""} need attention
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
