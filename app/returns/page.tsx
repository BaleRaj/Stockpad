"use client";
import { useState, useEffect } from "react";

const rs = (n: number) => "₹" + Number(n).toLocaleString("en-IN");
const inp: React.CSSProperties = { padding: "7px 10px", border: "1px solid #ddd", borderRadius: 7, fontSize: 13, width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { fontSize: 12, color: "#666", display: "block", marginBottom: 4 };

export default function Returns() {
  const [tab, setTab] = useState<"return" | "damage" | "stock">("return");
  const [msg, setMsg] = useState("");

  // Return state
  const [retSku, setRetSku] = useState("");
  const [retItem, setRetItem] = useState<any>(null);
  const [retReason, setRetReason] = useState("");
  const [retRes, setRetRes] = useState("REPLACED");
  const [retOrders, setRetOrders] = useState<any[]>([]);
  const [selOrder, setSelOrder] = useState("");
  const [saving, setSaving] = useState(false);

  // Damage state
  const [dmgSku, setDmgSku] = useState("");
  const [dmgItem, setDmgItem] = useState<any>(null);
  const [dmgReason, setDmgReason] = useState("");
  const [dmgDisp, setDmgDisp] = useState("DAMAGED");

  // Damaged stock
  const [damagedItems, setDamagedItems] = useState<any[]>([]);

  function notify(m: string) { setMsg(m); setTimeout(() => setMsg(""), 3000); }

  useEffect(() => {
    if (tab === "stock") {
      fetch("/api/items?status=DAMAGED").then(r => r.json()).then(setDamagedItems);
      fetch("/api/items?status=UNDER_REPAIR").then(r => r.json()).then(d => setDamagedItems(p => [...p, ...d]));
    }
  }, [tab]);

  async function lookupReturn() {
    const sku = retSku.trim().toUpperCase();
    const res = await fetch(`/api/items?q=${sku}`);
    const items = await res.json();
    const found = items.find((i: any) => i.sku === sku && i.status === "SOLD");
    if (!found) { alert("No sold item found with that SKU. Check the barcode label."); return; }
    setRetItem(found);
    // Load orders for this item
    const oRes = await fetch("/api/orders");
    const allOrders = await oRes.json();
    const related = allOrders.filter((o: any) => o.order_items?.some((li: any) => li.item?.sku === sku));
    setRetOrders(related);
    if (related.length === 1) setSelOrder(related[0].id);
  }

  async function commitReturn() {
    if (!retItem || !retReason || !selOrder) { alert("Fill all fields"); return; }
    setSaving(true);
    await fetch("/api/returns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderId: selOrder,
        reason: retReason,
        resolution: retRes,
        items: [{ itemId: retItem.id, quantity: 1 }],
      }),
    });
    setSaving(false);
    notify(`Return processed — ${retItem.sku} marked as ${retRes.toLowerCase()}`);
    setRetSku(""); setRetItem(null); setRetReason(""); setRetRes("REPLACED"); setSelOrder(""); setRetOrders([]);
  }

  async function lookupDamage() {
    const sku = dmgSku.trim().toUpperCase();
    const res = await fetch(`/api/items?q=${sku}`);
    const items = await res.json();
    const found = items.find((i: any) => i.sku === sku && i.status === "IN_STOCK");
    if (!found) { alert("No in-stock item found with that SKU."); return; }
    setDmgItem(found);
  }

  async function commitDamage() {
    if (!dmgItem || !dmgReason) { alert("Fill damage reason"); return; }
    setSaving(true);
    const status = dmgDisp === "REPAIR" ? "UNDER_REPAIR" : "DAMAGED";
    await fetch(`/api/items/${dmgItem.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, condition_notes: dmgReason }),
    });
    setSaving(false);
    notify(`${dmgItem.sku} marked as ${status.replace("_", " ").toLowerCase()}`);
    setDmgSku(""); setDmgItem(null); setDmgReason(""); setDmgDisp("DAMAGED");
  }

  async function restoreItem(id: string, sku: string) {
    await fetch(`/api/items/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "IN_STOCK" }),
    });
    notify(`${sku} restored to stock`);
    setDamagedItems(p => p.filter(i => i.id !== id));
  }

  const card: React.CSSProperties = { background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.5rem" };
  const th = { padding: "8px 12px", fontSize: 12, fontWeight: 600, color: "#555", borderBottom: "1px solid #eee", background: "#fafafa", textAlign: "left" as const };
  const td = { padding: "10px 12px", fontSize: 13, borderBottom: "1px solid #f5f5f5" };

  return (
    <div>
      {msg && (
        <div style={{ position: "fixed", top: 16, right: 16, background: "#000", color: "#fff", padding: "10px 20px", borderRadius: 8, fontSize: 13, zIndex: 999 }}>
          {msg}
        </div>
      )}

      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: "1.25rem" }}>Returns & damage</h1>

      {/* Tab switcher */}
      <div style={{ display: "flex", gap: 8, marginBottom: "1.5rem" }}>
        {([
          { id: "return", label: "Customer return"   },
          { id: "damage", label: "Log damage"        },
          { id: "stock",  label: "Damaged stock"     },
        ] as const).map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            style={{ padding: "8px 18px", border: "1px solid #ddd", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: tab === t.id ? 700 : 400, background: tab === t.id ? "#000" : "#fff", color: tab === t.id ? "#fff" : "#333" }}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Customer return */}
      {tab === "return" && (
        <div style={card}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Log a customer return</h2>

          {!retItem ? (
            <div style={{ display: "flex", gap: 8 }}>
              <input
                value={retSku}
                onChange={e => setRetSku(e.target.value)}
                onKeyDown={e => e.key === "Enter" && lookupReturn()}
                placeholder="Scan or type the SKU on the item label (e.g. ITEM-003)..."
                style={{ ...inp, flex: 1 }}
              />
              <button onClick={lookupReturn}
                style={{ padding: "8px 16px", border: "1px solid #ddd", borderRadius: 8, cursor: "pointer", fontSize: 13, background: "#f5f5f5", whiteSpace: "nowrap" }}>
                Look up
              </button>
            </div>
          ) : (
            <>
              {/* Item found card */}
              <div style={{ background: "#f5f5f5", borderRadius: 8, padding: "0.75rem 1rem", marginBottom: "1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start" }}>
                  <div>
                    <p style={{ fontWeight: 600, margin: "0 0 2px" }}>{retItem.brand} {retItem.model_name}</p>
                    <p style={{ fontSize: 12, color: "#666", margin: 0 }}>
                      {retItem.sku} · Sold price: {rs(Number(retItem.selling_price))}
                      {retItem.specs_summary && ` · ${retItem.specs_summary}`}
                    </p>
                  </div>
                  <button onClick={() => { setRetItem(null); setRetSku(""); setRetOrders([]); }}
                    style={{ fontSize: 12, border: "1px solid #ddd", borderRadius: 6, padding: "3px 8px", cursor: "pointer", background: "#fff" }}>
                    Change
                  </button>
                </div>
              </div>

              {/* Order selection */}
              {retOrders.length > 0 && (
                <div style={{ marginBottom: "1rem" }}>
                  <label style={lbl}>Invoice</label>
                  <select value={selOrder} onChange={e => setSelOrder(e.target.value)} style={inp}>
                    {retOrders.map(o => (
                      <option key={o.id} value={o.id}>{o.invoice_no} — {o.customer?.name} — {new Date(o.createdAt).toLocaleDateString("en-IN")}</option>
                    ))}
                  </select>
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: "1rem" }}>
                <div>
                  <label style={lbl}>Return reason *</label>
                  <input value={retReason} onChange={e => setRetReason(e.target.value)} placeholder="SSD failed, screen cracked, not turning on..." style={inp} />
                </div>
                <div>
                  <label style={lbl}>Resolution</label>
                  <select value={retRes} onChange={e => setRetRes(e.target.value)} style={inp}>
                    <option value="REPLACED">Replace — give new item, put this back in stock</option>
                    <option value="REFUNDED">Refund — give money back</option>
                    <option value="DAMAGED">Damaged — send to damage log</option>
                  </select>
                </div>
              </div>

              <div style={{ background: "#e8f5e9", border: "1px solid #c8e6c9", borderRadius: 8, padding: "0.75rem 1rem", marginBottom: "1rem", fontSize: 13 }}>
                {retRes === "REPLACED" && "✅ Item status will change back to IN STOCK — available for resale."}
                {retRes === "REFUNDED" && "💸 Item will be marked as RETURNED — removed from active stock."}
                {retRes === "DAMAGED" && "⚠️ Item will be sent to Damaged Stock — you can scrap or repair it later."}
              </div>

              <button onClick={commitReturn} disabled={saving}
                style={{ padding: "9px 20px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                {saving ? "Processing..." : "Confirm return"}
              </button>
            </>
          )}
        </div>
      )}

      {/* Log damage */}
      {tab === "damage" && (
        <div style={card}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Log damaged stock</h2>
          <p style={{ fontSize: 13, color: "#888", marginBottom: "1rem" }}>Use this when you find a damaged item during testing or restocking — not a customer return.</p>

          {!dmgItem ? (
            <div style={{ display: "flex", gap: 8 }}>
              <input
                value={dmgSku}
                onChange={e => setDmgSku(e.target.value)}
                onKeyDown={e => e.key === "Enter" && lookupDamage()}
                placeholder="Scan or type the SKU of the damaged item..."
                style={{ ...inp, flex: 1 }}
              />
              <button onClick={lookupDamage}
                style={{ padding: "8px 16px", border: "1px solid #ddd", borderRadius: 8, cursor: "pointer", fontSize: 13, background: "#f5f5f5", whiteSpace: "nowrap" }}>
                Look up
              </button>
            </div>
          ) : (
            <>
              <div style={{ background: "#f5f5f5", borderRadius: 8, padding: "0.75rem 1rem", marginBottom: "1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <div>
                    <p style={{ fontWeight: 600, margin: "0 0 2px" }}>{dmgItem.brand} {dmgItem.model_name}</p>
                    <p style={{ fontSize: 12, color: "#666", margin: 0 }}>{dmgItem.sku} · Cost: {rs(Number(dmgItem.cost_price))}</p>
                  </div>
                  <button onClick={() => { setDmgItem(null); setDmgSku(""); }}
                    style={{ fontSize: 12, border: "1px solid #ddd", borderRadius: 6, padding: "3px 8px", cursor: "pointer", background: "#fff" }}>
                    Change
                  </button>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: "1rem" }}>
                <div>
                  <label style={lbl}>Damage reason *</label>
                  <input value={dmgReason} onChange={e => setDmgReason(e.target.value)} placeholder="Dead on arrival, cracked screen..." style={inp} />
                </div>
                <div>
                  <label style={lbl}>What will you do with it?</label>
                  <select value={dmgDisp} onChange={e => setDmgDisp(e.target.value)} style={inp}>
                    <option value="DAMAGED">Scrap — write off the loss ({rs(Number(dmgItem.cost_price))})</option>
                    <option value="REPAIR">Send for repair</option>
                  </select>
                </div>
              </div>

              <div style={{ background: "#fff8e1", border: "1px solid #ffe082", borderRadius: 8, padding: "0.75rem 1rem", marginBottom: "1rem", fontSize: 13 }}>
                {dmgDisp === "DAMAGED" && `Loss recorded: ${rs(Number(dmgItem.cost_price))} (your purchase cost)`}
                {dmgDisp === "REPAIR" && "Item marked Under Repair. Restore it to stock once fixed — update the sell price to cover repair cost."}
              </div>

              <button onClick={commitDamage} disabled={saving}
                style={{ padding: "9px 20px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                {saving ? "Saving..." : "Confirm"}
              </button>
            </>
          )}
        </div>
      )}

      {/* Damaged stock list */}
      {tab === "stock" && (
        <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, overflow: "hidden" }}>
          {!damagedItems.length
            ? <p style={{ padding: "2rem", color: "#888", fontSize: 13, textAlign: "center" }}>No damaged or under-repair items — all clear! ✅</p>
            : <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>{["SKU", "Item", "Status", "Notes", "Cost", "Action"].map(h => <th key={h} style={th}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {damagedItems.map(i => (
                  <tr key={i.id}>
                    <td style={{ ...td, fontFamily: "monospace", fontWeight: 600 }}>{i.sku}</td>
                    <td style={td}>{i.brand} {i.model_name}</td>
                    <td style={td}>
                      <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 20, background: i.status === "UNDER_REPAIR" ? "#fff8e1" : "#fdecea", color: i.status === "UNDER_REPAIR" ? "#f57f17" : "#c62828", fontWeight: 600 }}>
                        {i.status.replace("_", " ")}
                      </span>
                    </td>
                    <td style={{ ...td, fontSize: 12, color: "#666" }}>{i.condition_notes || "—"}</td>
                    <td style={td}>{rs(Number(i.cost_price))}</td>
                    <td style={td}>
                      <button onClick={() => restoreItem(i.id, i.sku)}
                        style={{ fontSize: 12, padding: "3px 10px", border: "1px solid #c8e6c9", borderRadius: 6, cursor: "pointer", background: "#fff", color: "#2e7d32" }}>
                        Restore to stock
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        </div>
      )}
    </div>
  );
}
