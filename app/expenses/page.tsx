"use client";
import { useEffect, useState } from "react";

const rs  = (n: number) => "₹" + Number(n).toLocaleString("en-IN");
const inp: React.CSSProperties = { padding: "7px 10px", border: "1px solid #ddd", borderRadius: 7, fontSize: 13, width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { fontSize: 12, color: "#666", display: "block", marginBottom: 4 };
const today = () => new Date().toISOString().slice(0, 10);

export default function Expenses() {
  const [date, setDate]           = useState(today());
  const [expenses, setExpenses]   = useState<any[]>([]);
  const [workers, setWorkers]     = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [msg, setMsg]             = useState("");

  // Expense form
  const [desc, setDesc]       = useState("");
  const [amount, setAmount]   = useState("");
  const [payType, setPayType] = useState<"CASH" | "GPAY">("CASH");
  const [category, setCategory] = useState("");

  // Worker form
  const [showWorkerForm, setShowWorkerForm] = useState(false);
  const [wName, setWName]     = useState("");
  const [wPhone, setWPhone]   = useState("");
  const [wRole, setWRole]     = useState("");
  const [wWage, setWWage]     = useState("");

  // Advance form
  const [advWorkerId, setAdvWorkerId] = useState("");
  const [advAmount, setAdvAmount]     = useState("");
  const [advNote, setAdvNote]         = useState("");
  const [showAdv, setShowAdv]         = useState(false);

  function notify(m: string) { setMsg(m); setTimeout(() => setMsg(""), 3000); }

  async function loadExpenses() {
    const res = await fetch(`/api/expenses?date=${date}`);
    setExpenses(await res.json());
  }

  async function loadAttendance() {
    const res = await fetch(`/api/attendance?date=${date}`);
    setAttendance(await res.json());
  }

  async function loadWorkers() {
    const res = await fetch("/api/workers");
    setWorkers(await res.json());
  }

  useEffect(() => { loadExpenses(); loadAttendance(); }, [date]);
  useEffect(() => { loadWorkers(); }, []);

  async function addExpense() {
    if (!desc || !amount) { alert("Enter description and amount"); return; }
    await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description: desc, amount: Number(amount), payment_type: payType, category, date }),
    });
    setDesc(""); setAmount(""); setCategory("");
    notify("Expense added");
    loadExpenses();
  }

  async function deleteExpense(id: string) {
    await fetch(`/api/expenses?id=${id}`, { method: "DELETE" });
    notify("Expense deleted");
    loadExpenses();
  }

  async function addWorker() {
    if (!wName) { alert("Enter worker name"); return; }
    await fetch("/api/workers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: wName, phone: wPhone, role: wRole, daily_wage: wWage || undefined }),
    });
    setWName(""); setWPhone(""); setWRole(""); setWWage("");
    setShowWorkerForm(false);
    notify("Worker added");
    loadWorkers();
  }

  async function markAttendance(workerId: string, present: boolean) {
    await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workerId, date, present }),
    });
    loadAttendance();
  }

  async function giveAdvance() {
    if (!advWorkerId || !advAmount) { alert("Select worker and enter amount"); return; }
    await fetch(`/api/workers/${advWorkerId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ advance_amount: Number(advAmount), advance_note: advNote }),
    });
    setAdvWorkerId(""); setAdvAmount(""); setAdvNote(""); setShowAdv(false);
    notify("Advance given");
  }

  async function removeWorker(id: string) {
    if (!confirm("Remove this worker?")) return;
    await fetch(`/api/workers/${id}`, { method: "DELETE" });
    loadWorkers();
  }

  // Compute totals
  const cashExp  = expenses.filter(e => e.payment_type === "CASH").reduce((a, e) => a + Number(e.amount), 0);
  const gpayExp  = expenses.filter(e => e.payment_type === "GPAY").reduce((a, e) => a + Number(e.amount), 0);
  const totalExp = cashExp + gpayExp;

  // Attendance helpers
  function getStatus(workerId: string) {
    const rec = attendance.find(a => a.workerId === workerId);
    if (!rec) return "unmarked";
    return rec.present ? "present" : "absent";
  }

  const presentCount  = workers.filter(w => getStatus(w.id) === "present").length;
  const absentCount   = workers.filter(w => getStatus(w.id) === "absent").length;
  const unmarkedCount = workers.filter(w => getStatus(w.id) === "unmarked").length;

  const card: React.CSSProperties = { background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.25rem", marginBottom: "1rem" };
  const th: React.CSSProperties   = { padding: "8px 10px", fontSize: 12, fontWeight: 600, color: "#555", borderBottom: "1px solid #eee", background: "#fafafa", textAlign: "left" };
  const td: React.CSSProperties   = { padding: "8px 10px", fontSize: 13, borderBottom: "1px solid #f5f5f5", verticalAlign: "middle" };

  return (
    <div>
      {msg && <div style={{ position: "fixed", top: 16, right: 16, background: "#000", color: "#fff", padding: "10px 20px", borderRadius: 8, fontSize: 13, zIndex: 999 }}>{msg}</div>}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Expenses & attendance</h1>
        <input type="date" value={date} onChange={e => setDate(e.target.value)}
          style={{ ...inp, width: 160 }} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>

        {/* ── Left: Expenses ── */}
        <div>
          {/* Expense totals */}
          <div style={{ display: "flex", gap: 10, marginBottom: "1rem" }}>
            {[
              { label: "Total expenses", value: rs(totalExp), color: "#c62828", bg: "#fdecea" },
              { label: "Cash", value: rs(cashExp), color: "#2e7d32", bg: "#e8f5e9" },
              { label: "GPay", value: rs(gpayExp), color: "#1565c0", bg: "#e3f2fd" },
            ].map(s => (
              <div key={s.label} style={{ flex: 1, background: s.bg, borderRadius: 10, padding: "0.75rem 1rem" }}>
                <p style={{ fontSize: 11, color: s.color, margin: "0 0 4px", fontWeight: 600 }}>{s.label}</p>
                <p style={{ fontSize: 18, fontWeight: 700, margin: 0, color: s.color }}>{s.value}</p>
              </div>
            ))}
          </div>

          {/* Add expense */}
          <div style={card}>
            <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Add expense</h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
              <div style={{ gridColumn: "1/-1" }}>
                <label style={lbl}>Description *</label>
                <input value={desc} onChange={e => setDesc(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && addExpense()}
                  placeholder="Petrol, food, repair parts, transport..." style={inp} />
              </div>
              <div>
                <label style={lbl}>Amount (₹) *</label>
                <input type="number" value={amount} onChange={e => setAmount(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && addExpense()}
                  placeholder="0" style={inp} />
              </div>
              <div>
                <label style={lbl}>Category (optional)</label>
                <input value={category} onChange={e => setCategory(e.target.value)} placeholder="Transport, Food..." style={inp} />
              </div>
            </div>
            {/* Payment type */}
            <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
              {(["CASH", "GPAY"] as const).map(t => (
                <button key={t} onClick={() => setPayType(t)}
                  style={{
                    flex: 1, padding: "8px", border: "1px solid",
                    borderColor: payType === t ? (t === "CASH" ? "#2e7d32" : "#1565c0") : "#ddd",
                    borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: payType === t ? 700 : 400,
                    background: payType === t ? (t === "CASH" ? "#e8f5e9" : "#e3f2fd") : "#fff",
                    color: payType === t ? (t === "CASH" ? "#2e7d32" : "#1565c0") : "#555",
                  }}>
                  {t === "CASH" ? "💵 Cash" : "📱 GPay"}
                </button>
              ))}
            </div>
            <button onClick={addExpense}
              style={{ padding: "8px 20px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
              + Add expense
            </button>
          </div>

          {/* Expenses list */}
          <div style={{ ...card, padding: 0 }}>
            {!expenses.length
              ? <p style={{ padding: "1.5rem", color: "#888", fontSize: 13, textAlign: "center" }}>No expenses for {date}</p>
              : <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Description</th><th style={th}>Category</th><th style={th}>Type</th><th style={{ ...th, textAlign: "right" }}>Amount</th><th style={th}></th></tr></thead>
                <tbody>
                  {expenses.map(e => (
                    <tr key={e.id}>
                      <td style={td}>{e.description}</td>
                      <td style={{ ...td, fontSize: 12, color: "#888" }}>{e.category || "—"}</td>
                      <td style={td}>
                        <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 600, background: e.payment_type === "CASH" ? "#e8f5e9" : "#e3f2fd", color: e.payment_type === "CASH" ? "#2e7d32" : "#1565c0" }}>
                          {e.payment_type}
                        </span>
                      </td>
                      <td style={{ ...td, textAlign: "right", fontWeight: 600, color: "#c62828" }}>{rs(Number(e.amount))}</td>
                      <td style={td}>
                        <button onClick={() => deleteExpense(e.id)}
                          style={{ fontSize: 12, color: "#c62828", border: "none", background: "none", cursor: "pointer" }}>✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          </div>
        </div>

        {/* ── Right: Worker attendance ── */}
        <div>
          {/* Attendance summary */}
          <div style={{ display: "flex", gap: 10, marginBottom: "1rem" }}>
            {[
              { label: "Present", value: presentCount, color: "#2e7d32", bg: "#e8f5e9" },
              { label: "Absent",  value: absentCount,  color: "#c62828", bg: "#fdecea" },
              { label: "Unmarked", value: unmarkedCount, color: "#888",  bg: "#f5f5f5" },
            ].map(s => (
              <div key={s.label} style={{ flex: 1, background: s.bg, borderRadius: 10, padding: "0.75rem 1rem" }}>
                <p style={{ fontSize: 11, color: s.color, margin: "0 0 4px", fontWeight: 600 }}>{s.label}</p>
                <p style={{ fontSize: 22, fontWeight: 700, margin: 0, color: s.color }}>{s.value}</p>
              </div>
            ))}
          </div>

          {/* Workers attendance */}
          <div style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
              <h2 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Worker attendance — {date}</h2>
              <button onClick={() => setShowWorkerForm(s => !s)}
                style={{ fontSize: 12, padding: "4px 12px", border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fff" }}>
                {showWorkerForm ? "Cancel" : "+ Add worker"}
              </button>
            </div>

            {/* Add worker form */}
            {showWorkerForm && (
              <div style={{ background: "#f9f9f9", borderRadius: 8, padding: "0.75rem", marginBottom: "0.75rem" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
                  <div><label style={lbl}>Name *</label><input value={wName} onChange={e => setWName(e.target.value)} placeholder="Worker name" style={inp} /></div>
                  <div><label style={lbl}>Phone</label><input value={wPhone} onChange={e => setWPhone(e.target.value)} placeholder="98XXXXXXXX" style={inp} /></div>
                  <div><label style={lbl}>Role</label><input value={wRole} onChange={e => setWRole(e.target.value)} placeholder="Helper, Technician..." style={inp} /></div>
                  <div><label style={lbl}>Daily wage (₹)</label><input type="number" value={wWage} onChange={e => setWWage(e.target.value)} placeholder="500" style={inp} /></div>
                </div>
                <button onClick={addWorker}
                  style={{ padding: "7px 16px", background: "#000", color: "#fff", border: "none", borderRadius: 7, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                  Add worker
                </button>
              </div>
            )}

            {/* Workers list with attendance toggle */}
            {!workers.length
              ? <p style={{ color: "#888", fontSize: 13, textAlign: "center", padding: "1rem 0" }}>No workers added yet</p>
              : workers.map(w => {
                const status = getStatus(w.id);
                return (
                  <div key={w.id} style={{
                    display: "flex", alignItems: "center", gap: 10,
                    padding: "10px 0", borderBottom: "1px solid #f5f5f5",
                  }}>
                    <div style={{ flex: 1 }}>
                      <p style={{ fontWeight: 600, fontSize: 13, margin: 0 }}>{w.name}</p>
                      <p style={{ fontSize: 11, color: "#888", margin: 0 }}>
                        {w.role || "Worker"}{w.daily_wage ? ` · ₹${Number(w.daily_wage).toLocaleString("en-IN")}/day` : ""}
                      </p>
                    </div>
                    {/* Present / Absent toggle */}
                    <div style={{ display: "flex", gap: 6 }}>
                      <button onClick={() => markAttendance(w.id, true)}
                        style={{
                          padding: "5px 12px", borderRadius: 20, border: "1px solid",
                          fontSize: 12, fontWeight: 600, cursor: "pointer",
                          borderColor: status === "present" ? "#2e7d32" : "#ddd",
                          background: status === "present" ? "#e8f5e9" : "#fff",
                          color: status === "present" ? "#2e7d32" : "#555",
                        }}>
                        ✓ Present
                      </button>
                      <button onClick={() => markAttendance(w.id, false)}
                        style={{
                          padding: "5px 12px", borderRadius: 20, border: "1px solid",
                          fontSize: 12, fontWeight: 600, cursor: "pointer",
                          borderColor: status === "absent" ? "#c62828" : "#ddd",
                          background: status === "absent" ? "#fdecea" : "#fff",
                          color: status === "absent" ? "#c62828" : "#555",
                        }}>
                        ✗ Absent
                      </button>
                      <button onClick={() => removeWorker(w.id)}
                        style={{ fontSize: 12, color: "#aaa", border: "none", background: "none", cursor: "pointer" }}>✕</button>
                    </div>
                  </div>
                );
              })
            }
          </div>

          {/* Give advance */}
          <div style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: showAdv ? "0.75rem" : 0 }}>
              <h2 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Give advance to worker</h2>
              <button onClick={() => setShowAdv(s => !s)}
                style={{ fontSize: 12, padding: "4px 12px", border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fff" }}>
                {showAdv ? "Cancel" : "+ Give advance"}
              </button>
            </div>
            {showAdv && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={lbl}>Worker *</label>
                  <select value={advWorkerId} onChange={e => setAdvWorkerId(e.target.value)} style={inp}>
                    <option value="">— Select worker —</option>
                    {workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
                <div>
                  <label style={lbl}>Amount (₹) *</label>
                  <input type="number" value={advAmount} onChange={e => setAdvAmount(e.target.value)} placeholder="500" style={inp} />
                </div>
                <div style={{ gridColumn: "1/-1" }}>
                  <label style={lbl}>Note</label>
                  <input value={advNote} onChange={e => setAdvNote(e.target.value)} placeholder="Festival advance, medical..." style={inp} />
                </div>
                <div style={{ gridColumn: "1/-1" }}>
                  <button onClick={giveAdvance}
                    style={{ padding: "8px 20px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                    Confirm advance
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
