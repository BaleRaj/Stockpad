"use client";
import { useEffect, useState } from "react";

const inp: React.CSSProperties = { padding: "7px 10px", border: "1px solid #ddd", borderRadius: 7, fontSize: 13, width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { fontSize: 12, color: "#666", display: "block", marginBottom: 4 };

const TYPE_COLORS: any = {
  BUYER:  { bg: "#e3f2fd", color: "#1565c0" },
  SELLER: { bg: "#e8f5e9", color: "#2e7d32" },
  BOTH:   { bg: "#f3e5f5", color: "#6a1b9a" },
};

const BLANK = { name: "", short_name: "", gst_number: "", phone: "", location: "", type: "BOTH" };

export default function Masters() {
  const [companies, setCompanies] = useState<any[]>([]);
  const [loading, setLoading]     = useState(true);
  const [showForm, setShowForm]   = useState(false);
  const [editId, setEditId]       = useState<string | null>(null);
  const [form, setForm]           = useState<any>(BLANK);
  const [search, setSearch]       = useState("");
  const [filterType, setFilter]   = useState("ALL");
  const [saving, setSaving]       = useState(false);
  const [msg, setMsg]             = useState("");

  function notify(m: string) { setMsg(m); setTimeout(() => setMsg(""), 3000); }
  function sf(k: string, v: any) { setForm((p: any) => ({ ...p, [k]: v })); }

  async function load() {
    setLoading(true);
    const params = new URLSearchParams();
    if (filterType !== "ALL") params.set("type", filterType);
    if (search) params.set("q", search);
    const res = await fetch("/api/companies?" + params.toString());
    setCompanies(await res.json());
    setLoading(false);
  }

  useEffect(() => { load(); }, [filterType, search]);

  async function save() {
    if (!form.name) { alert("Company name is required"); return; }
    setSaving(true);
    if (editId) {
      await fetch(`/api/companies/${editId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      notify("Company updated");
    } else {
      await fetch("/api/companies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      notify("Company added to masters");
    }
    setSaving(false);
    setShowForm(false);
    setEditId(null);
    setForm(BLANK);
    load();
  }

  async function del(id: string, name: string) {
    if (!confirm(`Delete "${name}"?`)) return;
    await fetch(`/api/companies/${id}`, { method: "DELETE" });
    notify("Company deleted");
    load();
  }

  function startEdit(c: any) {
    setForm({ name: c.name, short_name: c.short_name || "", gst_number: c.gst_number || "", phone: c.phone || "", location: c.location || "", type: c.type });
    setEditId(c.id);
    setShowForm(true);
  }

  const th: React.CSSProperties = { padding: "8px 12px", fontSize: 12, fontWeight: 600, color: "#555", borderBottom: "1px solid #eee", background: "#fafafa", textAlign: "left" };
  const td: React.CSSProperties = { padding: "10px 12px", fontSize: 13, borderBottom: "1px solid #f5f5f5", verticalAlign: "middle" };

  return (
    <div>
      {msg && <div style={{ position: "fixed", top: 16, right: 16, background: "#000", color: "#fff", padding: "10px 20px", borderRadius: 8, fontSize: 13, zIndex: 999 }}>{msg}</div>}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Masters</h1>
          <p style={{ fontSize: 13, color: "#888", margin: "4px 0 0" }}>Save company names, GST numbers and locations for quick entry</p>
        </div>
        <button onClick={() => { setShowForm(s => !s); setEditId(null); setForm(BLANK); }}
          style={{ padding: "8px 16px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
          {showForm ? "Cancel" : "+ Add company"}
        </button>
      </div>

      {/* Add / Edit form */}
      {showForm && (
        <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.5rem", marginBottom: "1.5rem" }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "1rem" }}>{editId ? "Edit company" : "Add new company"}</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px,1fr))", gap: 12 }}>
            <div>
              <label style={lbl}>Company name *</label>
              <input value={form.name} onChange={e => sf("name", e.target.value)} placeholder="Raju Electronics" style={inp} />
            </div>
            <div>
              <label style={lbl}>Short name</label>
              <input value={form.short_name} onChange={e => sf("short_name", e.target.value)} placeholder="RJE" style={inp} />
            </div>
            <div>
              <label style={lbl}>GST number</label>
              <input value={form.gst_number} onChange={e => sf("gst_number", e.target.value)} placeholder="27XXXXX1234X1ZX" style={inp} />
            </div>
            <div>
              <label style={lbl}>Phone</label>
              <input value={form.phone} onChange={e => sf("phone", e.target.value)} placeholder="98XXXXXXXX" style={inp} />
            </div>
            <div>
              <label style={lbl}>Location / City</label>
              <input value={form.location} onChange={e => sf("location", e.target.value)} placeholder="Delhi, Mumbai..." style={inp} />
            </div>
            <div>
              <label style={lbl}>Type</label>
              <select value={form.type} onChange={e => sf("type", e.target.value)} style={inp}>
                <option value="SELLER">Seller — you buy from them</option>
                <option value="BUYER">Buyer — they buy from you</option>
                <option value="BOTH">Both</option>
              </select>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: "1.25rem" }}>
            <button onClick={save} disabled={saving}
              style={{ padding: "9px 20px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
              {saving ? "Saving..." : editId ? "Save changes" : "Add company"}
            </button>
            <button onClick={() => { setShowForm(false); setEditId(null); setForm(BLANK); }}
              style={{ padding: "9px 16px", background: "#f5f5f5", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13 }}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div style={{ display: "flex", gap: 8, marginBottom: "1rem", alignItems: "center" }}>
        <div style={{ display: "flex", gap: 4 }}>
          {["ALL", "SELLER", "BUYER", "BOTH"].map(t => (
            <button key={t} onClick={() => setFilter(t)}
              style={{ fontSize: 12, padding: "4px 12px", borderRadius: 20, border: "1px solid #ddd", background: filterType === t ? "#000" : "#fff", color: filterType === t ? "#fff" : "#333", cursor: "pointer", fontWeight: filterType === t ? 600 : 400 }}>
              {t === "ALL" ? "All" : t === "SELLER" ? "Sellers" : t === "BUYER" ? "Buyers" : "Both"}
            </button>
          ))}
        </div>
        <input placeholder="Search company, GST, location..." value={search} onChange={e => setSearch(e.target.value)}
          style={{ ...inp, flex: 1, maxWidth: 320 }} />
      </div>

      {/* Table */}
      <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, overflow: "hidden" }}>
        {loading
          ? <p style={{ padding: "2rem", color: "#888" }}>Loading...</p>
          : <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>{["Company", "Short name", "GST number", "Phone", "Location", "Type", "Actions"].map(h => <th key={h} style={th}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {!companies.length && (
                <tr><td colSpan={7} style={{ ...td, textAlign: "center", padding: "2rem", color: "#888" }}>
                  No companies yet — add your first supplier or buyer
                </td></tr>
              )}
              {companies.map(c => {
                const tc = TYPE_COLORS[c.type] || TYPE_COLORS.BOTH;
                return (
                  <tr key={c.id}>
                    <td style={{ ...td, fontWeight: 600 }}>{c.name}</td>
                    <td style={{ ...td, fontFamily: "monospace", fontSize: 12 }}>{c.short_name || "—"}</td>
                    <td style={{ ...td, fontFamily: "monospace", fontSize: 12 }}>{c.gst_number || "—"}</td>
                    <td style={td}>{c.phone || "—"}</td>
                    <td style={td}>{c.location || "—"}</td>
                    <td style={td}>
                      <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 600, background: tc.bg, color: tc.color }}>
                        {c.type}
                      </span>
                    </td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      <button onClick={() => startEdit(c)}
                        style={{ fontSize: 12, padding: "3px 10px", marginRight: 6, border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fff" }}>
                        Edit
                      </button>
                      <button onClick={() => del(c.id, c.name)}
                        style={{ fontSize: 12, padding: "3px 10px", border: "1px solid #ffcdd2", borderRadius: 6, cursor: "pointer", background: "#fff", color: "#c62828" }}>
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        }
      </div>
    </div>
  );
}
