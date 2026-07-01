"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import CompanySearch from "@/components/CompanySearch";

const rs  = (n: number) => "₹" + Number(n).toLocaleString("en-IN");
const inp: React.CSSProperties = { padding: "7px 10px", border: "1px solid #ddd", borderRadius: 7, fontSize: 13, width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { fontSize: 12, color: "#666", display: "block", marginBottom: 4 };

const BLANK_LINE = { category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "", model_name: "", specs_summary: "", serial_number: "", grade: "A", condition_notes: "", quantity: "1", cost_price: "", selling_price: "", min_quantity: "5" };

export default function Purchase() {
  const [tab, setTab] = useState<"bulk" | "buyback">("bulk");
  const router = useRouter();

  // Bulk state
  const [companyId, setCompanyId]       = useState("");
  const [supplierFree, setSupplierFree] = useState("");
  const [location, setLocation]         = useState("");
  const [date, setDate]                 = useState(new Date().toISOString().slice(0, 10));
  const [lines, setLines]               = useState<any[]>([]);
  const [line, setLine]                 = useState<any>(BLANK_LINE);
  const [saving, setSaving]             = useState(false);
  const [msg, setMsg]                   = useState("");

  // Buyback state
  const [bcName, setBcName]   = useState("");
  const [bcPhone, setBcPhone] = useState("");
  const [bbForm, setBbForm]   = useState<any>({ category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "", model_name: "", specs_summary: "", serial_number: "", grade: "C", condition_notes: "", cost_price: "", selling_price: "" });

  function handleCompanyChange(company: any) {
    setCompanyId(company?.id || "");
    if (company?.location) setLocation(company.location);
    else setLocation("");
  }

  function sl(k: string, v: any) {
    if (k === "category") {
      const isQty = v === "COMPONENT" || v === "PERIPHERAL";
      setLine((p: any) => ({ ...p, category: v, stock_type: isQty ? "BULK_QTY" : "INDIVIDUAL" }));
    } else setLine((p: any) => ({ ...p, [k]: v }));
  }

  function addLine() {
    if (!line.brand || !line.model_name || !line.cost_price || !line.selling_price) {
      alert("Fill brand, model, cost and sell price"); return;
    }
    setLines(p => [...p, { ...line, uid: Date.now() }]);
    setLine(BLANK_LINE);
  }

  function notify(m: string) { setMsg(m); setTimeout(() => setMsg(""), 3000); }

  async function commitBulk() {
    if (!companyId && !supplierFree) { alert("Select a company or enter supplier name"); return; }
    if (!lines.length) { alert("Add at least one item"); return; }
    setSaving(true);
    const selectedCompany = { name: supplierFree };
    for (const li of lines) {
      await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category:      li.category,
          stock_type:    li.stock_type,
          brand:         li.brand,
          model_name:    li.model_name,
          specs_summary: li.specs_summary || undefined,
          serial_number: li.serial_number || undefined,
          grade:         li.grade || undefined,
          condition_notes: li.condition_notes || undefined,
          quantity:      Number(li.quantity) || 1,
          min_quantity:  Number(li.min_quantity) || 1,
          cost_price:    Number(li.cost_price),
          selling_price: Number(li.selling_price),
          source_type:   "BULK",
        }),
      });
    }
    setSaving(false);
    notify(`${lines.length} item(s) added from ${selectedCompany?.name || supplierFree}`);
    setLines([]); setCompanyId(""); setSupplierFree(""); setLocation("");
    setTimeout(() => router.push("/inventory"), 1500);
  }

  async function commitBuyback() {
    if (!bcName || !bbForm.brand || !bbForm.model_name || !bbForm.cost_price || !bbForm.selling_price) {
      alert("Fill all required fields"); return;
    }
    setSaving(true);
    await fetch("/api/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category:      bbForm.category,
        stock_type:    "INDIVIDUAL",
        brand:         bbForm.brand,
        model_name:    bbForm.model_name,
        specs_summary: bbForm.specs_summary || undefined,
        serial_number: bbForm.serial_number || undefined,
        grade:         bbForm.grade,
        condition_notes: bbForm.condition_notes || undefined,
        quantity:      1,
        min_quantity:  1,
        cost_price:    Number(bbForm.cost_price),
        selling_price: Number(bbForm.selling_price),
        source_type:   "BUYBACK",
      }),
    });
    setSaving(false);
    notify(`Buyback added — ${bbForm.brand} ${bbForm.model_name}`);
    setBcName(""); setBcPhone("");
    setBbForm({ category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "", model_name: "", specs_summary: "", serial_number: "", grade: "C", condition_notes: "", cost_price: "", selling_price: "" });
    setTimeout(() => router.push("/inventory"), 1500);
  }

  const card: React.CSSProperties = { background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.5rem", marginBottom: "1rem" };

  return (
    <div>
      {msg && <div style={{ position: "fixed", top: 16, right: 16, background: "#000", color: "#fff", padding: "10px 20px", borderRadius: 8, fontSize: 13, zIndex: 999 }}>{msg}</div>}

      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: "1.25rem" }}>New purchase</h1>

      <div style={{ display: "flex", gap: 8, marginBottom: "1.5rem" }}>
        {(["bulk", "buyback"] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            style={{ padding: "8px 20px", border: "1px solid #ddd", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: tab === t ? 700 : 400, background: tab === t ? "#000" : "#fff", color: tab === t ? "#fff" : "#333" }}>
            {t === "bulk" ? "📦 Bulk purchase (supplier)" : "🔄 Buyback (from customer)"}
          </button>
        ))}
      </div>

      {tab === "bulk" && <>
        {/* Supplier details */}
        <div style={card}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Supplier details</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px,1fr))", gap: 12 }}>
            <div style={{ gridColumn: "1/-1" }}>
              <label style={lbl}>Supplier company</label>
              <CompanySearch
                type="SELLER"
                value={companyId}
                onChange={handleCompanyChange}
                placeholder="Type company name or short form (e.g. RJE)..."
              />
            </div>
            {/* Free text if not in masters */}
            {!companyId && (
              <div>
                <label style={lbl}>Or type supplier name (if not in masters)</label>
                <input value={supplierFree} onChange={e => setSupplierFree(e.target.value)} placeholder="Not in masters? Type here..." style={inp} />
              </div>
            )}
            <div>
              <label style={lbl}>Location / City</label>
              <input value={location} onChange={e => setLocation(e.target.value)} placeholder="Delhi, Mumbai..." style={inp} />
            </div>
            <div>
              <label style={lbl}>Date</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} style={inp} />
            </div>
          </div>
        </div>

        {/* Add items */}
        <div style={card}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Add items</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px,1fr))", gap: 10, marginBottom: 10 }}>
            <div>
              <label style={lbl}>Category</label>
              <select value={line.category} onChange={e => sl("category", e.target.value)} style={inp}>
                {["LAPTOP", "SERVER", "COMPONENT", "PERIPHERAL"].map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div><label style={lbl}>Brand *</label><input value={line.brand} onChange={e => sl("brand", e.target.value)} placeholder="Dell, HP..." style={inp} /></div>
            <div><label style={lbl}>Model *</label><input value={line.model_name} onChange={e => sl("model_name", e.target.value)} placeholder="Latitude 5490..." style={inp} /></div>
            <div><label style={lbl}>Specs</label><input value={line.specs_summary} onChange={e => sl("specs_summary", e.target.value)} placeholder="i5 · 8GB · 256GB..." style={inp} /></div>
            {line.stock_type === "INDIVIDUAL"
              ? <>
                <div><label style={lbl}>Serial (optional)</label><input value={line.serial_number} onChange={e => sl("serial_number", e.target.value)} placeholder="Blank if unknown" style={inp} /></div>
                <div>
                  <label style={lbl}>Grade</label>
                  <select value={line.grade} onChange={e => sl("grade", e.target.value)} style={inp}>
                    <option value="A">A — Excellent</option>
                    <option value="B">B — Good</option>
                    <option value="C">C — Fair</option>
                  </select>
                </div>
              </>
              : <>
                <div><label style={lbl}>Quantity *</label><input type="number" min={1} value={line.quantity} onChange={e => sl("quantity", e.target.value)} style={inp} /></div>
                <div><label style={lbl}>Min stock alert</label><input type="number" min={1} value={line.min_quantity} onChange={e => sl("min_quantity", e.target.value)} style={inp} /></div>
              </>
            }
            <div><label style={lbl}>Cost price (₹) *</label><input type="number" value={line.cost_price} onChange={e => sl("cost_price", e.target.value)} style={inp} /></div>
            <div><label style={lbl}>Sell price (₹) *</label><input type="number" value={line.selling_price} onChange={e => sl("selling_price", e.target.value)} style={inp} /></div>
            {line.cost_price && line.selling_price && (
              <div style={{ display: "flex", alignItems: "center" }}>
                <p style={{ fontSize: 12, color: "#2e7d32", margin: 0 }}>
                  Margin: {rs(Number(line.selling_price) - Number(line.cost_price))}
                </p>
              </div>
            )}
          </div>
          <button onClick={addLine}
            style={{ padding: "8px 18px", border: "1px solid #ddd", borderRadius: 8, cursor: "pointer", fontSize: 13, background: "#f5f5f5" }}>
            + Add to list
          </button>
        </div>

        {/* Confirm */}
        {lines.length > 0 && (
          <div style={card}>
            <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Items to confirm ({lines.length})</h2>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginBottom: "1rem" }}>
              <thead>
                <tr style={{ background: "#fafafa" }}>
                  {["Category", "Item", "Grade / Qty", "Cost", "Sell", ""].map(h => (
                    <th key={h} style={{ padding: "8px 10px", textAlign: "left", borderBottom: "1px solid #eee", fontSize: 12, color: "#555" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map((li, i) => (
                  <tr key={li.uid} style={{ borderBottom: "1px solid #f5f5f5" }}>
                    <td style={{ padding: "8px 10px" }}>{li.category}</td>
                    <td style={{ padding: "8px 10px" }}>
                      <strong>{li.brand} {li.model_name}</strong>
                      {li.specs_summary && <><br /><span style={{ fontSize: 11, color: "#888" }}>{li.specs_summary}</span></>}
                    </td>
                    <td style={{ padding: "8px 10px" }}>{li.stock_type === "INDIVIDUAL" ? (li.grade || "—") : `Qty: ${li.quantity}`}</td>
                    <td style={{ padding: "8px 10px" }}>{rs(Number(li.cost_price))}</td>
                    <td style={{ padding: "8px 10px", fontWeight: 600 }}>{rs(Number(li.selling_price))}</td>
                    <td style={{ padding: "8px 10px" }}>
                      <button onClick={() => setLines(p => p.filter((_, j) => j !== i))}
                        style={{ fontSize: 12, color: "#c62828", border: "none", background: "none", cursor: "pointer" }}>✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <button onClick={commitBulk} disabled={saving}
                style={{ padding: "9px 20px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                {saving ? "Adding..." : "✅ Confirm & add to inventory"}
              </button>
              <span style={{ fontSize: 13, color: "#555" }}>
                Total cost: {rs(lines.reduce((a, l) => a + Number(l.cost_price) * (Number(l.quantity) || 1), 0))}
              </span>
            </div>
          </div>
        )}
      </>}

      {tab === "buyback" && (
        <div style={card}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "1rem" }}>Buy from customer</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: "1.25rem" }}>
            <div><label style={lbl}>Customer name *</label><input value={bcName} onChange={e => setBcName(e.target.value)} placeholder="Suresh Kumar..." style={inp} /></div>
            <div><label style={lbl}>Phone</label><input value={bcPhone} onChange={e => setBcPhone(e.target.value)} placeholder="98XXXXXXXX" style={inp} /></div>
          </div>
          <div style={{ borderTop: "1px solid #eee", paddingTop: "1.25rem" }}>
            <p style={{ fontSize: 13, fontWeight: 600, marginBottom: "0.75rem" }}>Item details</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px,1fr))", gap: 12 }}>
              <div>
                <label style={lbl}>Category</label>
                <select value={bbForm.category} onChange={e => setBbForm((p: any) => ({ ...p, category: e.target.value }))} style={inp}>
                  {["LAPTOP", "SERVER", "COMPONENT", "PERIPHERAL"].map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div><label style={lbl}>Brand *</label><input value={bbForm.brand} onChange={e => setBbForm((p: any) => ({ ...p, brand: e.target.value }))} style={inp} /></div>
              <div><label style={lbl}>Model *</label><input value={bbForm.model_name} onChange={e => setBbForm((p: any) => ({ ...p, model_name: e.target.value }))} style={inp} /></div>
              <div><label style={lbl}>Specs</label><input value={bbForm.specs_summary} onChange={e => setBbForm((p: any) => ({ ...p, specs_summary: e.target.value }))} style={inp} /></div>
              <div><label style={lbl}>Serial (optional)</label><input value={bbForm.serial_number} onChange={e => setBbForm((p: any) => ({ ...p, serial_number: e.target.value }))} placeholder="Blank if unknown" style={inp} /></div>
              <div>
                <label style={lbl}>Grade</label>
                <select value={bbForm.grade} onChange={e => setBbForm((p: any) => ({ ...p, grade: e.target.value }))} style={inp}>
                  <option value="A">A — Excellent</option><option value="B">B — Good</option><option value="C">C — Fair</option>
                </select>
              </div>
              <div><label style={lbl}>You paid (₹) *</label><input type="number" value={bbForm.cost_price} onChange={e => setBbForm((p: any) => ({ ...p, cost_price: e.target.value }))} style={inp} /></div>
              <div><label style={lbl}>Sell price (₹) *</label><input type="number" value={bbForm.selling_price} onChange={e => setBbForm((p: any) => ({ ...p, selling_price: e.target.value }))} style={inp} /></div>
              <div style={{ gridColumn: "1/-1" }}><label style={lbl}>Condition notes</label><input value={bbForm.condition_notes} onChange={e => setBbForm((p: any) => ({ ...p, condition_notes: e.target.value }))} placeholder="Cracked hinge, screen fine..." style={inp} /></div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: "1.25rem" }}>
            <button onClick={commitBuyback} disabled={saving}
              style={{ padding: "9px 20px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
              {saving ? "Adding..." : "✅ Add to inventory"}
            </button>
            {bbForm.cost_price && bbForm.selling_price && (
              <span style={{ fontSize: 13, color: "#555" }}>Margin: {rs(Number(bbForm.selling_price) - Number(bbForm.cost_price))}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
