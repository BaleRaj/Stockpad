"use client";
import { useEffect, useState, useRef } from "react";

const rs = (n: number) => "₹" + Number(n).toLocaleString("en-IN");
const CATS = ["LAPTOP", "SERVER", "COMPONENT", "PERIPHERAL"];
const STATUSES = ["IN_STOCK", "SOLD", "DAMAGED", "UNDER_REPAIR", "RETURNED"];

const STATUS_COLORS: any = {
  IN_STOCK:     { bg: "#e8f5e9", color: "#2e7d32" },
  SOLD:         { bg: "#f3f3f3", color: "#666"    },
  DAMAGED:      { bg: "#fdecea", color: "#c62828" },
  UNDER_REPAIR: { bg: "#fff8e1", color: "#f57f17" },
  RETURNED:     { bg: "#fdecea", color: "#c62828" },
};

const CAT_COLORS: any = {
  LAPTOP:     { bg: "#e3f2fd", color: "#1565c0" },
  SERVER:     { bg: "#f3e5f5", color: "#6a1b9a" },
  COMPONENT:  { bg: "#fff8e1", color: "#f57f17" },
  PERIPHERAL: { bg: "#e8f5e9", color: "#2e7d32" },
};

function Pill({ text, map }: { text: string; map: any }) {
  const c = map[text] || { bg: "#eee", color: "#333" };
  return (
    <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 600, background: c.bg, color: c.color, whiteSpace: "nowrap" }}>
      {text.replace("_", " ")}
    </span>
  );
}

const BLANK = {
  category: "LAPTOP", stock_type: "INDIVIDUAL", brand: "", model_name: "",
  serial_number: "", processor: "", ram_size: "", storage: "", display_size: "",
  operating_system: "", specs_summary: "", grade: "A", condition_notes: "",
  quantity: 1, min_quantity: 1, cost_price: "", selling_price: "",
  source_type: "BULK", srcName: "",
};

export default function Inventory() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCat, setFilterCat] = useState("ALL");
  const [filterStatus, setFilterStatus] = useState("IN_STOCK");
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<any>(BLANK);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const scanRef = useRef<HTMLInputElement>(null);

  function sf(k: string, v: any) {
    if (k === "category") {
      const isQty = v === "COMPONENT" || v === "PERIPHERAL";
      setForm((p: any) => ({ ...p, category: v, stock_type: isQty ? "BULK_QTY" : "INDIVIDUAL", min_quantity: isQty ? 5 : 1 }));
    } else {
      setForm((p: any) => ({ ...p, [k]: v }));
    }
  }

  function notify(m: string) { setMsg(m); setTimeout(() => setMsg(""), 3000); }

  async function loadItems() {
    setLoading(true);
    const params = new URLSearchParams();
    if (filterCat !== "ALL") params.set("category", filterCat);
    if (filterStatus !== "ALL") params.set("status", filterStatus);
    if (search) params.set("q", search);
    const res = await fetch("/api/items?" + params.toString());
    setItems(await res.json());
    setLoading(false);
  }

  useEffect(() => { loadItems(); }, [filterCat, filterStatus, search]);

  async function save() {
    if (!form.brand || !form.model_name || !form.cost_price || !form.selling_price) {
      alert("Fill in brand, model, cost price and selling price"); return;
    }
    setSaving(true);
    const payload = {
      ...form,
      cost_price: Number(form.cost_price),
      selling_price: Number(form.selling_price),
      quantity: Number(form.quantity),
      min_quantity: Number(form.min_quantity),
      bulkPurchaseId: undefined,
      boughtFromId: undefined,
    };
    if (editId) {
      await fetch(`/api/items/${editId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      notify("Item updated");
    } else {
      await fetch("/api/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      notify("Item added to inventory");
    }
    setSaving(false);
    setShowForm(false);
    setEditId(null);
    setForm(BLANK);
    loadItems();
  }

  function startEdit(item: any) {
    setForm({ ...item, cost_price: String(item.cost_price), selling_price: String(item.selling_price), srcName: item.bulk_purchase?.supplier?.name || item.bought_from?.name || "" });
    setEditId(item.id);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function markDamaged(id: string) {
    await fetch(`/api/items/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "DAMAGED" }) });
    notify("Marked as damaged");
    loadItems();
  }

  function printLabel(item: any) {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`
      <!DOCTYPE html><html><head>
      <style>
        @page { size: 62mm 40mm; margin: 0; }
        body { margin: 0; font-family: Arial, sans-serif; }
        .label { width: 62mm; height: 40mm; padding: 3mm; box-sizing: border-box; display: flex; flex-direction: column; justify-content: space-between; }
        .sku { font-size: 11pt; font-weight: bold; letter-spacing: 1px; }
        .name { font-size: 8pt; }
        .specs { font-size: 7pt; color: #555; }
        .price { font-size: 10pt; font-weight: bold; }
        img { width: 100%; height: 20mm; object-fit: contain; }
      </style></head><body>
      <div class="label">
        <div>
          <div class="sku">${item.sku}</div>
          <div class="name">${item.brand} ${item.model_name}${item.grade ? " · Grade " + item.grade : ""}</div>
          ${item.specs_summary ? `<div class="specs">${item.specs_summary}</div>` : ""}
        </div>
        <img src="/api/barcode/${item.sku}" alt="${item.sku}"/>
        <div class="price">₹${Number(item.selling_price).toLocaleString("en-IN")}</div>
      </div>
      <script>window.onload = () => window.print();<\/script>
      </body></html>
    `);
    w.document.close();
  }

  function handleScan(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    const val = (e.target as HTMLInputElement).value.trim().toUpperCase();
    setSearch(val);
    setFilterStatus("ALL");
    setFilterCat("ALL");
    (e.target as HTMLInputElement).value = "";
  }

  const th = { padding: "8px 10px", fontSize: 12, fontWeight: 600, color: "#555", borderBottom: "1px solid #eee", textAlign: "left" as const, background: "#fafafa", whiteSpace: "nowrap" as const };
  const td = { padding: "8px 10px", fontSize: 13, borderBottom: "1px solid #f5f5f5", verticalAlign: "middle" as const };

  return (
    <div>
      {msg && (
        <div style={{ position: "fixed", top: 16, right: 16, background: "#000", color: "#fff", padding: "10px 20px", borderRadius: 8, fontSize: 13, zIndex: 999 }}>
          {msg}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Inventory</h1>
        <button onClick={() => { setShowForm(s => !s); setEditId(null); setForm(BLANK); }}
          style={{ padding: "8px 16px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
          {showForm ? "Cancel" : "+ Add item"}
        </button>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.5rem", marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: "1rem" }}>{editId ? "Edit item" : "Add new item"}</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px,1fr))", gap: 12 }}>
            {[
              { label: "Category", key: "category", type: "select", opts: CATS },
              { label: "Brand *", key: "brand", placeholder: "Dell, HP, Logitech..." },
              { label: "Model *", key: "model_name", placeholder: "Latitude 5490, 8GB DDR4..." },
              { label: "Specs summary", key: "specs_summary", placeholder: "i5 · 8GB · 256GB SSD" },
            ].map(f => (
              <div key={f.key}>
                <label style={{ fontSize: 12, color: "#666", display: "block", marginBottom: 4 }}>{f.label}</label>
                {f.type === "select"
                  ? <select value={form[f.key]} onChange={e => sf(f.key, e.target.value)} style={inp}>{(f.opts || []).map(o => <option key={o}>{o}</option>)}</select>
                  : <input value={form[f.key]} onChange={e => sf(f.key, e.target.value)} placeholder={f.placeholder} style={inp} />
                }
              </div>
            ))}

            {form.stock_type === "INDIVIDUAL" && <>
              <div>
                <label style={lbl}>Serial number (optional)</label>
                <input value={form.serial_number} onChange={e => sf("serial_number", e.target.value)} placeholder="Leave blank if unknown" style={inp} />
              </div>
              <div>
                <label style={lbl}>Grade</label>
                <select value={form.grade} onChange={e => sf("grade", e.target.value)} style={inp}>
                  <option value="A">A — Excellent</option>
                  <option value="B">B — Good</option>
                  <option value="C">C — Fair</option>
                </select>
              </div>
              <div>
                <label style={lbl}>Processor</label>
                <input value={form.processor} onChange={e => sf("processor", e.target.value)} placeholder="i5 8th Gen" style={inp} />
              </div>
              <div>
                <label style={lbl}>RAM</label>
                <input value={form.ram_size} onChange={e => sf("ram_size", e.target.value)} placeholder="8GB" style={inp} />
              </div>
              <div>
                <label style={lbl}>Storage</label>
                <input value={form.storage} onChange={e => sf("storage", e.target.value)} placeholder="256GB SSD" style={inp} />
              </div>
              <div>
                <label style={lbl}>Display</label>
                <input value={form.display_size} onChange={e => sf("display_size", e.target.value)} placeholder="14 inch" style={inp} />
              </div>
              <div>
                <label style={lbl}>OS</label>
                <input value={form.operating_system} onChange={e => sf("operating_system", e.target.value)} placeholder="Windows 11 / No OS" style={inp} />
              </div>
            </>}

            {form.stock_type === "BULK_QTY" && <>
              <div>
                <label style={lbl}>Quantity *</label>
                <input type="number" min={1} value={form.quantity} onChange={e => sf("quantity", e.target.value)} style={inp} />
              </div>
              <div>
                <label style={lbl}>Low stock alert (min qty)</label>
                <input type="number" min={1} value={form.min_quantity} onChange={e => sf("min_quantity", e.target.value)} style={inp} />
              </div>
            </>}

            <div>
              <label style={lbl}>Cost price (₹) *</label>
              <input type="number" value={form.cost_price} onChange={e => sf("cost_price", e.target.value)} style={inp} />
            </div>
            <div>
              <label style={lbl}>Selling price (₹) *</label>
              <input type="number" value={form.selling_price} onChange={e => sf("selling_price", e.target.value)} style={inp} />
            </div>
            <div>
              <label style={lbl}>Source</label>
              <select value={form.source_type} onChange={e => sf("source_type", e.target.value)} style={inp}>
                <option value="BULK">Bulk purchase</option>
                <option value="BUYBACK">Buyback (from customer)</option>
              </select>
            </div>
            <div>
              <label style={lbl}>{form.source_type === "BULK" ? "Supplier" : "Customer"} name</label>
              <input value={form.srcName} onChange={e => sf("srcName", e.target.value)} placeholder={form.source_type === "BULK" ? "Raju Electronics..." : "Customer name..."} style={inp} />
            </div>
            <div style={{ gridColumn: "1/-1" }}>
              <label style={lbl}>Condition notes</label>
              <input value={form.condition_notes} onChange={e => sf("condition_notes", e.target.value)} placeholder="Cracked hinge, minor keyboard wear..." style={inp} />
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, marginTop: "1.25rem", alignItems: "center" }}>
            <button onClick={save} disabled={saving}
              style={{ padding: "9px 20px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
              {saving ? "Saving..." : editId ? "Save changes" : "Add to inventory"}
            </button>
            <button onClick={() => { setShowForm(false); setEditId(null); setForm(BLANK); }}
              style={{ padding: "9px 16px", background: "#f5f5f5", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13 }}>
              Cancel
            </button>
            {form.cost_price && form.selling_price && (
              <span style={{ fontSize: 13, color: "#555" }}>
                Margin: {rs(Number(form.selling_price) - Number(form.cost_price))}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Filters */}
      <div style={{ display: "flex", gap: 8, marginBottom: "1rem", flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {["ALL", ...CATS].map(c => (
            <button key={c} onClick={() => setFilterCat(c)}
              style={{ fontSize: 12, padding: "4px 12px", borderRadius: 20, border: "1px solid #ddd", background: filterCat === c ? "#000" : "#fff", color: filterCat === c ? "#fff" : "#333", cursor: "pointer", fontWeight: filterCat === c ? 600 : 400 }}>
              {c === "ALL" ? "All" : c.charAt(0) + c.slice(1).toLowerCase()}
            </button>
          ))}
          <div style={{ width: 1, background: "#ddd", margin: "0 4px" }} />
          {["IN_STOCK", "SOLD", "DAMAGED", "ALL"].map(s => (
            <button key={s} onClick={() => setFilterStatus(s)}
              style={{ fontSize: 12, padding: "4px 12px", borderRadius: 20, border: "1px solid #ddd", background: filterStatus === s ? "#000" : "#fff", color: filterStatus === s ? "#fff" : "#333", cursor: "pointer", fontWeight: filterStatus === s ? 600 : 400 }}>
              {s === "ALL" ? "All status" : s.replace("_", " ").charAt(0) + s.replace("_", " ").slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        <input placeholder="Search name, brand, SKU..." value={search} onChange={e => setSearch(e.target.value)}
          style={{ ...inp, flex: 1, minWidth: 150 }} />
        <input ref={scanRef} placeholder="🔫 Scan barcode + Enter" onKeyDown={handleScan}
          style={{ ...inp, width: 200 }} />
      </div>

      {/* Table */}
      <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, overflowX: "auto" }}>
        {loading
          ? <p style={{ padding: "2rem", color: "#888", fontSize: 13 }}>Loading...</p>
          : <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
            <thead>
              <tr>
                {["SKU", "Category", "Item", "Grade", "Serial", "Cost", "Sell", "Qty", "Status", "Actions"].map(h => (
                  <th key={h} style={th}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!items.length && (
                <tr><td colSpan={10} style={{ ...td, textAlign: "center", padding: "2rem", color: "#888" }}>No items found</td></tr>
              )}
              {items.map(item => (
                <tr key={item.id} style={{ opacity: item.status === "SOLD" ? 0.6 : 1 }}>
                  <td style={{ ...td, fontFamily: "monospace", fontSize: 12 }}>{item.sku}</td>
                  <td style={td}><Pill text={item.category} map={CAT_COLORS} /></td>
                  <td style={td}>
                    <span style={{ fontWeight: 600 }}>{item.brand} {item.model_name}</span>
                    {item.specs_summary && <><br /><span style={{ fontSize: 11, color: "#888" }}>{item.specs_summary}</span></>}
                    {item.condition_notes && <><br /><span style={{ fontSize: 11, color: "#e65100" }}>{item.condition_notes}</span></>}
                  </td>
                  <td style={td}>{item.grade || "—"}</td>
                  <td style={{ ...td, fontFamily: "monospace", fontSize: 11 }}>{item.serial_number || "—"}</td>
                  <td style={{ ...td, textAlign: "right" }}>{rs(Number(item.cost_price))}</td>
                  <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{rs(Number(item.selling_price))}</td>
                  <td style={{ ...td, textAlign: "right" }}>{item.quantity}</td>
                  <td style={td}><Pill text={item.status} map={STATUS_COLORS} /></td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    {item.status !== "SOLD" && (
                      <button onClick={() => startEdit(item)}
                        style={{ fontSize: 12, padding: "3px 10px", marginRight: 4, border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fff" }}>
                        Edit
                      </button>
                    )}
                    <button onClick={() => printLabel(item)}
                      style={{ fontSize: 12, padding: "3px 10px", marginRight: 4, border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fff" }}>
                      Label
                    </button>
                    {item.status === "IN_STOCK" && (
                      <button onClick={() => markDamaged(item.id)}
                        style={{ fontSize: 12, padding: "3px 10px", border: "1px solid #ffcdd2", borderRadius: 6, cursor: "pointer", background: "#fff", color: "#c62828" }}>
                        Damage
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        }
      </div>
    </div>
  );
}

const inp: React.CSSProperties = {
  padding: "7px 10px", border: "1px solid #ddd", borderRadius: 7,
  fontSize: 13, width: "100%", outline: "none", boxSizing: "border-box",
};
const lbl: React.CSSProperties = { fontSize: 12, color: "#666", display: "block", marginBottom: 4 };
