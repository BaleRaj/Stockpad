"use client";
import { useMemo, useState } from "react";
import {
  EmptyState, Field, Loading, Modal, ModeBadge, MoneyInput, PageHeader, Panel, Segmented, Stat, MODE_OPTIONS, cx, fmtDate, rs, useUI,
} from "@/components/ui";
import { IconDownload, IconPlus, IconTrash } from "@/components/icons";
import { api, errorText } from "@/lib/api-client";
import { useApi } from "@/components/useApi";
import { localDateString } from "@/lib/dates";
import { EXPENSE_NATURES } from "@/lib/expense-natures";
import { SALARY_NATURE } from "@/lib/salary";

type Mode = "CASH" | "GPAY" | "BANK";
type Expense = {
  id: string; date: string; description: string; rate: string | null; quantity: string | null; amount: string;
  payment_type: Mode; category: string | null; paid_by: string | null; remark: string | null;
};
type Worker = { id: string; name: string; phone: string | null; role: string | null; daily_wage: string | null };
type Attendance = { workerId: string; present: boolean };
type SalaryRow = {
  id: string; name: string; role: string | null; active: boolean; wage: number; present: number; absent: number; unmarked: number;
  earned: number; advances: number; advanceRows: { date: string; amount: number; note: string | null }[];
  payable: number; paid: number; label: string;
};

type Tab = "expenses" | "staff" | "salary";

const monthStart = () => localDateString().slice(0, 8) + "01";
const BLANK = { description: "", category: "", rate: "", quantity: "", amount: "", payment_type: "CASH" as Mode, paid_by: "", remark: "", date: localDateString() };

export default function ExpensesPage() {
  const [tab, setTab] = useState<Tab>("expenses");
  const { data: workerData, reload: loadWorkers } = useApi<Worker[]>("/api/workers");
  const workers = workerData ?? [];

  return (
    <div>
      <PageHeader title="Expenses & staff" description="Daily spending, staff attendance, advances and monthly salary." />
      <div className="mb-5">
        <Segmented value={tab} onChange={setTab} ariaLabel="Section"
          options={[{ value: "expenses", label: "Expenses" }, { value: "staff", label: "Staff & attendance" }, { value: "salary", label: "Monthly salary" }]} />
      </div>
      {tab === "expenses" && <ExpensesTab workers={workers} />}
      {tab === "staff" && <StaffTab workers={workers} reload={loadWorkers} />}
      {tab === "salary" && <SalaryTab />}
    </div>
  );
}

// ── Expenses ─────────────────────────────────────────────

function ExpensesTab({ workers }: { workers: Worker[] }) {
  const { toast, confirm } = useUI();
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(localDateString());
  const [nature, setNature] = useState("ALL");

  const sf = <K extends keyof typeof BLANK>(k: K, v: (typeof BLANK)[K]) => setForm(f => ({ ...f, [k]: v }));
  const computed = Number(form.rate) > 0 && Number(form.quantity) > 0 ? Math.round(Number(form.rate) * Number(form.quantity) * 100) / 100 : null;
  const amount = computed ?? Number(form.amount);

  const { data, loading, reload: load } = useApi<Expense[]>(`/api/expenses?from=${from}&to=${to}`);
  const rows = useMemo(() => data ?? [], [data]);

  const names = useMemo(() => [...new Set(rows.map(r => r.description))].slice(0, 30), [rows]);
  const payers = useMemo(() => [...new Set(["Owner", ...workers.map(w => w.name), ...rows.map(r => r.paid_by).filter((x): x is string => !!x)])], [workers, rows]);
  const shown = nature === "ALL" ? rows : rows.filter(r => (r.category || "Other") === nature);
  const total = shown.reduce((a, r) => a + Number(r.amount), 0);

  const byNature = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.category || "Other", (m.get(r.category || "Other") ?? 0) + Number(r.amount));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const grand = byNature.reduce((a, [, v]) => a + v, 0);
  const byMode = useMemo(() => {
    const m: Record<Mode, number> = { CASH: 0, GPAY: 0, BANK: 0 };
    for (const r of rows) m[r.payment_type] += Number(r.amount);
    return m;
  }, [rows]);

  async function save() {
    if (!form.description.trim()) return toast("Enter the expense name", "error");
    if (!form.category) return toast("Choose the nature of expense", "error");
    if (!(amount > 0)) return toast("Enter the amount, or the rate and quantity", "error");
    setSaving(true);
    try {
      await api("/api/expenses", {
        body: {
          description: form.description, category: form.category,
          ...(computed ? { rate: Number(form.rate), quantity: Number(form.quantity) } : { amount: Number(form.amount) }),
          payment_type: form.payment_type, paid_by: form.paid_by, remark: form.remark, date: form.date,
        },
      });
      toast(`Expense saved: ${form.description}, ${rs(amount)}`);
      setForm(f => ({ ...BLANK, date: f.date, payment_type: f.payment_type, paid_by: f.paid_by }));
      if (form.date >= from && form.date <= to) load();
    } catch (e) { toast(errorText(e), "error"); }
    setSaving(false);
  }

  async function remove(r: Expense) {
    const ok = await confirm({ title: "Delete this expense?", body: <>{r.description}, <span className="num">{rs(r.amount)}</span> on {fmtDate(r.date)}. This cannot be undone.</>, confirmLabel: "Delete expense", danger: true });
    if (!ok) return;
    try { await api(`/api/expenses?id=${r.id}`, { method: "DELETE" }); toast("Expense deleted"); load(); } catch (e) { toast(errorText(e), "error"); }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
      <Panel title="Add expense" className="xl:sticky xl:top-5 xl:self-start">
        <div className="space-y-3">
          <Field label="Expense name" required>
            <input className="input" list="expense-names" value={form.description} onChange={e => sf("description", e.target.value)} placeholder="Tempo to Lamington Road" />
            <datalist id="expense-names">{names.map(n => <option key={n} value={n} />)}</datalist>
          </Field>
          <Field label="Nature of expense" required>
            <select className="input" value={form.category} onChange={e => sf("category", e.target.value)}>
              <option value="">Choose…</option>
              {EXPENSE_NATURES.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-[1fr_auto_80px] items-end gap-2">
            <Field label="Rate"><MoneyInput value={form.rate} onChange={v => sf("rate", v)} /></Field>
            <span className="pb-2 text-muted">×</span>
            <Field label="Qty"><input type="number" min={0} step="any" className="input num" value={form.quantity} onChange={e => sf("quantity", e.target.value)} placeholder="1" /></Field>
          </div>
          <Field label="Amount" required hint={computed ? "Worked out from rate × quantity" : "Or fill rate and quantity above"}>
            {computed
              ? <div className="input num flex items-center bg-paper font-semibold">{rs(computed)}</div>
              : <MoneyInput value={form.amount} onChange={v => sf("amount", v)} />}
          </Field>
          <Field label="Paid through" hint="Who paid it: owner, a staff member, or a vendor">
            <input className="input" list="expense-payers" value={form.paid_by} onChange={e => sf("paid_by", e.target.value)} placeholder="Owner" />
            <datalist id="expense-payers">{payers.map(n => <option key={n} value={n} />)}</datalist>
          </Field>
          <Field label="Paid by"><Segmented value={form.payment_type} onChange={v => sf("payment_type", v)} options={MODE_OPTIONS} /></Field>
          <Field label="Date"><input type="date" className="input" value={form.date} max={localDateString()} onChange={e => sf("date", e.target.value)} /></Field>
          <Field label="Remark"><textarea className="input" value={form.remark} onChange={e => sf("remark", e.target.value)} placeholder="Bill no., what it was for" /></Field>
          <button className="btn btn-primary w-full" disabled={saving} onClick={save}>{saving ? "Saving…" : `Save expense${amount > 0 ? ` of ${rs(amount)}` : ""}`}</button>
        </div>
      </Panel>

      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" className="input w-[150px]" aria-label="From" value={from} max={to} onChange={e => setFrom(e.target.value)} />
          <span className="text-muted">to</span>
          <input type="date" className="input w-[150px]" aria-label="To" value={to} min={from} onChange={e => setTo(e.target.value)} />
          <a className="btn btn-outline ml-auto" href={`/api/export/expenses?from=${from}&to=${to}`}><IconDownload size={16} /> Export</a>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Total spent" value={rs(grand)} sub={`${rows.length} entries`} />
          <Stat label="Cash" value={rs(byMode.CASH)} />
          <Stat label="UPI / GPay" value={rs(byMode.GPAY)} />
          <Stat label="Bank" value={rs(byMode.BANK)} />
        </div>

        {byNature.length > 0 && (
          <Panel title="By nature of expense">
            <ul className="space-y-2">
              {byNature.map(([n, v]) => (
                <li key={n}>
                  <button className={cx("grid w-full grid-cols-[150px_minmax(0,1fr)_96px] items-center gap-3 rounded-[4px] text-left text-[13px]", nature === n && "font-semibold")}
                    onClick={() => setNature(nature === n ? "ALL" : n)} aria-pressed={nature === n}>
                    <span className="truncate">{n}</span>
                    <span className="h-2.5 rounded-[2px] bg-line-soft">
                      <span className="block h-full rounded-[2px] bg-leaf" style={{ width: `${grand ? Math.max(2, (v / grand) * 100) : 0}%` }} />
                    </span>
                    <span className="num text-right">{rs(v)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="hint mt-3">Click a nature to filter the list.</p>
          </Panel>
        )}

        <Panel flush title={nature === "ALL" ? "All expenses" : nature}
          actions={nature !== "ALL" && <button className="btn btn-ghost btn-sm" onClick={() => setNature("ALL")}>Show all</button>}>
          {loading ? <Loading /> : !shown.length ? (
            <EmptyState title="No expenses in this period">Add one with the form. Every rupee spent here is deducted in the day closing.</EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="table min-w-[700px]">
                <thead><tr><th>Date</th><th>Expense</th><th>Nature</th><th className="r">Rate × Qty</th><th className="r">Amount</th><th>Paid</th><th>Remark</th><th /></tr></thead>
                <tbody>
                  {shown.map(r => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap text-ink-soft">{fmtDate(r.date)}</td>
                      <td className="font-medium">{r.description}</td>
                      <td className="text-ink-soft">{r.category || "Other"}</td>
                      <td className="r num text-muted">{r.rate && r.quantity ? `${rs(r.rate)} × ${Number(r.quantity)}` : "—"}</td>
                      <td className="r num font-semibold">{rs(r.amount)}</td>
                      <td><div className="flex flex-wrap items-center gap-1.5"><ModeBadge mode={r.payment_type} />{r.paid_by && <span className="text-[12.5px] text-ink-soft">{r.paid_by}</span>}</div></td>
                      <td className="max-w-[160px] truncate text-[12.5px] text-muted" title={r.remark ?? ""}>{r.remark || "—"}</td>
                      <td className="r"><button className="btn btn-ghost btn-sm text-danger" onClick={() => remove(r)} aria-label={`Delete ${r.description}`}><IconTrash size={15} /></button></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={4} className="r font-semibold">Total</td><td className="r num font-semibold">{rs(total)}</td><td colSpan={3} /></tr></tfoot>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

// ── Staff & attendance ───────────────────────────────────

function StaffTab({ workers, reload }: { workers: Worker[]; reload: () => void }) {
  const { toast, confirm } = useUI();
  const [date, setDate] = useState(localDateString());
  const { data: attRows, reload: loadAtt } = useApi<Attendance[]>(`/api/attendance?date=${date}`);
  // Marks made on this screen show at once, before the server confirms them
  const [marks, setMarks] = useState<{ date: string; map: Record<string, boolean> }>({ date, map: {} });
  const att: Record<string, boolean> = {
    ...Object.fromEntries((attRows ?? []).map(r => [r.workerId, r.present])),
    ...(marks.date === date ? marks.map : {}),
  };
  const [adding, setAdding] = useState(false);
  const [nw, setNw] = useState({ name: "", phone: "", role: "", daily_wage: "" });
  const [editing, setEditing] = useState<Worker | null>(null);
  const [adv, setAdv] = useState<Worker | null>(null);
  const [advForm, setAdvForm] = useState({ amount: "", mode: "CASH" as Mode, note: "", date: localDateString() });

  async function mark(w: Worker, present: boolean) {
    setMarks(m => ({ date, map: { ...(m.date === date ? m.map : {}), [w.id]: present } }));
    try { await api("/api/attendance", { body: { workerId: w.id, date, present } }); }
    catch (e) {
      toast(errorText(e), "error");
      setMarks(m => { const map = { ...m.map }; delete map[w.id]; return { ...m, map }; });
      loadAtt();
    }
  }

  async function addWorker() {
    if (!nw.name.trim()) return toast("Enter the name", "error");
    try {
      await api("/api/workers", { body: { name: nw.name, phone: nw.phone, role: nw.role, daily_wage: nw.daily_wage ? Number(nw.daily_wage) : undefined } });
      toast(`${nw.name} added`);
      setNw({ name: "", phone: "", role: "", daily_wage: "" }); setAdding(false); reload();
    } catch (e) { toast(errorText(e), "error"); }
  }

  async function saveEdit() {
    if (!editing) return;
    try {
      await api(`/api/workers/${editing.id}`, { method: "PATCH", body: { name: editing.name, phone: editing.phone, role: editing.role, daily_wage: editing.daily_wage === "" || editing.daily_wage === null ? null : Number(editing.daily_wage) } });
      toast("Details saved"); setEditing(null); reload();
    } catch (e) { toast(errorText(e), "error"); }
  }

  async function deactivate(w: Worker) {
    const ok = await confirm({ title: `Remove ${w.name} from staff?`, body: "Their attendance and advance history is kept for your records.", confirmLabel: "Remove", danger: true });
    if (!ok) return;
    try { await api(`/api/workers/${w.id}`, { method: "DELETE" }); toast(`${w.name} removed`); setEditing(null); reload(); } catch (e) { toast(errorText(e), "error"); }
  }

  async function giveAdvance() {
    if (!adv) return;
    const amount = Number(advForm.amount);
    if (!(amount > 0)) return toast("Enter the advance amount", "error");
    try {
      await api(`/api/workers/${adv.id}`, { method: "PATCH", body: { advance_amount: amount, advance_note: advForm.note, payment_type: advForm.mode, date: advForm.date } });
      toast(`${rs(amount)} advance given to ${adv.name}`); setAdv(null);
    } catch (e) { toast(errorText(e), "error"); }
  }

  const present = workers.filter(w => att[w.id] === true).length;
  const absent = workers.filter(w => att[w.id] === false).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Field label="Attendance for" className="w-[170px]"><input type="date" className="input" value={date} max={localDateString()} onChange={e => setDate(e.target.value)} /></Field>
        <p className="mt-5 text-[13px] text-muted"><span className="num font-semibold text-leaf">{present}</span> present, <span className="num font-semibold text-danger">{absent}</span> absent, <span className="num">{workers.length - present - absent}</span> not marked</p>
        <button className="btn btn-primary ml-auto mt-5" onClick={() => setAdding(true)}><IconPlus size={16} /> Add staff</button>
      </div>

      <Panel flush>
        {!workers.length ? (
          <EmptyState title="No staff added" action={<button className="btn btn-primary" onClick={() => setAdding(true)}>Add staff</button>}>Add your technicians and helpers to mark attendance and track advances.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table min-w-[720px]">
              <thead><tr><th>Name</th><th>Role</th><th className="r">Daily wage</th><th>Attendance</th><th /></tr></thead>
              <tbody>
                {workers.map(w => (
                  <tr key={w.id}>
                    <td><div className="font-medium">{w.name}</div>{w.phone && <div className="text-[12px] text-muted">{w.phone}</div>}</td>
                    <td className="text-ink-soft">{w.role || "—"}</td>
                    <td className="r num">{w.daily_wage ? rs(w.daily_wage) : "—"}</td>
                    <td>
                      <div className="seg" role="group" aria-label={`Attendance for ${w.name}`}>
                        <button type="button" aria-pressed={att[w.id] === true} onClick={() => mark(w, true)} className={att[w.id] === true ? "!text-leaf" : ""}>Present</button>
                        <button type="button" aria-pressed={att[w.id] === false} onClick={() => mark(w, false)} className={att[w.id] === false ? "!text-danger" : ""}>Absent</button>
                      </div>
                    </td>
                    <td className="r whitespace-nowrap">
                      <button className="btn btn-outline btn-sm" onClick={() => { setAdv(w); setAdvForm({ amount: "", mode: "CASH", note: "", date: localDateString() }); }}>Give advance</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setEditing({ ...w, daily_wage: w.daily_wage ? String(Number(w.daily_wage)) : "" })}>Edit</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="text-[12.5px] text-muted">Advances are deducted from the day&apos;s cash in day closing and from the month&apos;s salary.</p>

      <Modal open={adding} onClose={() => setAdding(false)} title="Add staff member"
        footer={<><button className="btn btn-outline" onClick={() => setAdding(false)}>Cancel</button><button className="btn btn-primary" onClick={addWorker}>Add staff</button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required><input className="input" value={nw.name} onChange={e => setNw(s => ({ ...s, name: e.target.value }))} /></Field>
          <Field label="Phone"><input className="input num" inputMode="numeric" maxLength={10} value={nw.phone} onChange={e => setNw(s => ({ ...s, phone: e.target.value.replace(/\D/g, "") }))} /></Field>
          <Field label="Role"><input className="input" value={nw.role} onChange={e => setNw(s => ({ ...s, role: e.target.value }))} placeholder="Technician" /></Field>
          <Field label="Daily wage"><MoneyInput value={nw.daily_wage} onChange={v => setNw(s => ({ ...s, daily_wage: v }))} /></Field>
        </div>
      </Modal>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Edit ${editing?.name ?? ""}`}
        footer={<>
          {editing && <button className="btn btn-danger mr-auto" onClick={() => deactivate(editing)}>Remove from staff</button>}
          <button className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn btn-primary" onClick={saveEdit}>Save details</button>
        </>}>
        {editing && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required><input className="input" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field label="Phone"><input className="input num" value={editing.phone ?? ""} onChange={e => setEditing({ ...editing, phone: e.target.value.replace(/\D/g, "") })} /></Field>
            <Field label="Role"><input className="input" value={editing.role ?? ""} onChange={e => setEditing({ ...editing, role: e.target.value })} /></Field>
            <Field label="Daily wage"><MoneyInput value={editing.daily_wage ?? ""} onChange={v => setEditing({ ...editing, daily_wage: v })} /></Field>
          </div>
        )}
      </Modal>

      <Modal open={!!adv} onClose={() => setAdv(null)} title={`Advance to ${adv?.name ?? ""}`}
        footer={<><button className="btn btn-outline" onClick={() => setAdv(null)}>Cancel</button><button className="btn btn-primary" onClick={giveAdvance}>Give advance</button></>}>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Amount" required><MoneyInput value={advForm.amount} onChange={v => setAdvForm(f => ({ ...f, amount: v }))} autoFocus /></Field>
            <Field label="Date"><input type="date" className="input" value={advForm.date} max={localDateString()} onChange={e => setAdvForm(f => ({ ...f, date: e.target.value }))} /></Field>
          </div>
          <Field label="Paid by"><Segmented value={advForm.mode} onChange={m => setAdvForm(f => ({ ...f, mode: m }))} options={MODE_OPTIONS} /></Field>
          <Field label="Note"><input className="input" value={advForm.note} onChange={e => setAdvForm(f => ({ ...f, note: e.target.value }))} placeholder="Festival advance" /></Field>
        </div>
      </Modal>
    </div>
  );
}

// ── Monthly salary ───────────────────────────────────────

function SalaryTab() {
  const { toast } = useUI();
  const [month, setMonth] = useState(localDateString().slice(0, 7));
  const { data, reload: load } = useApi<{ days: number; rows: SalaryRow[] }>(`/api/workers/salary?month=${month}`);
  const [paying, setPaying] = useState<SalaryRow | null>(null);
  const [payForm, setPayForm] = useState({ amount: "", mode: "CASH" as Mode, date: localDateString(), paid_by: "Owner" });


  async function pay() {
    if (!paying) return;
    const amount = Number(payForm.amount);
    if (!(amount > 0)) return toast("Enter the amount paid", "error");
    try {
      await api("/api/expenses", {
        body: {
          description: paying.label, category: SALARY_NATURE, amount, payment_type: payForm.mode, paid_by: payForm.paid_by, date: payForm.date,
          remark: `${paying.present} days × ${rs(paying.wage)} = ${rs(paying.earned)}, less advances ${rs(paying.advances)}`,
        },
      });
      toast(`Salary of ${rs(amount)} recorded for ${paying.name}`); setPaying(null); load();
    } catch (e) { toast(errorText(e), "error"); }
  }

  const totals = (data?.rows ?? []).reduce((a, r) => ({ earned: a.earned + r.earned, advances: a.advances + r.advances, payable: a.payable + Math.max(0, r.payable - r.paid) }), { earned: 0, advances: 0, payable: 0 });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Month" className="w-[180px]"><input type="month" className="input" value={month} max={localDateString().slice(0, 7)} onChange={e => setMonth(e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Wages earned" value={rs(totals.earned)} />
        <Stat label="Advances given" value={rs(totals.advances)} tone="warn" />
        <Stat label="Still to pay" value={rs(totals.payable)} tone={totals.payable > 0 ? "bad" : "good"} />
      </div>
      <Panel flush>
        {!data ? <Loading /> : !data.rows.length ? <EmptyState title="No staff for this month">Add staff on the Staff & attendance tab first.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className="table min-w-[860px]">
              <thead><tr><th>Name</th><th className="r">Days present</th><th className="r">Daily wage</th><th className="r">Earned</th><th className="r">Advances</th><th className="r">Net payable</th><th className="r">Paid</th><th /></tr></thead>
              <tbody>
                {data.rows.map(r => {
                  const left = Math.max(0, r.payable - r.paid);
                  return (
                    <tr key={r.id}>
                      <td><div className="font-medium">{r.name}{!r.active && <span className="ml-2 text-[12px] text-muted">(left)</span>}</div>
                        <div className="text-[12px] text-muted">{r.absent} absent{r.unmarked ? `, ${r.unmarked} days not marked` : ""}</div></td>
                      <td className="r num">{r.present}</td>
                      <td className="r num">{r.wage ? rs(r.wage) : <span className="text-warn">Not set</span>}</td>
                      <td className="r num">{rs(r.earned)}</td>
                      <td className="r num text-warn" title={r.advanceRows.map(a => `${fmtDate(a.date)}: ${rs(a.amount)}${a.note ? ` (${a.note})` : ""}`).join("\n")}>{r.advances ? `− ${rs(r.advances)}` : "—"}</td>
                      <td className={cx("r num font-semibold", r.payable < 0 && "text-danger")}>{rs(r.payable)}</td>
                      <td className="r num text-leaf">{r.paid ? rs(r.paid) : "—"}</td>
                      <td className="r">
                        {left > 0
                          ? <button className="btn btn-primary btn-sm" onClick={() => { setPaying(r); setPayForm({ amount: String(left), mode: "CASH", date: localDateString(), paid_by: "Owner" }); }}>Pay salary</button>
                          : r.paid > 0 ? <span className="text-[12.5px] font-semibold text-leaf">Paid</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="text-[12.5px] text-muted">A negative net payable means the advances given are more than the wages earned this month. Paying salary adds it to expenses under {SALARY_NATURE}.</p>

      <Modal open={!!paying} onClose={() => setPaying(null)} title={`Pay salary: ${paying?.name ?? ""}`}
        footer={<><button className="btn btn-outline" onClick={() => setPaying(null)}>Cancel</button><button className="btn btn-primary" onClick={pay}>Record salary</button></>}>
        {paying && (
          <div className="space-y-3">
            <p className="text-[13.5px] text-ink-soft"><span className="num">{paying.present}</span> days × <span className="num">{rs(paying.wage)}</span> = <span className="num">{rs(paying.earned)}</span>, less advances <span className="num">{rs(paying.advances)}</span>{paying.paid ? <>, less already paid <span className="num">{rs(paying.paid)}</span></> : null}.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount" required><MoneyInput value={payForm.amount} onChange={v => setPayForm(f => ({ ...f, amount: v }))} /></Field>
              <Field label="Date"><input type="date" className="input" value={payForm.date} max={localDateString()} onChange={e => setPayForm(f => ({ ...f, date: e.target.value }))} /></Field>
            </div>
            <Field label="Paid by"><Segmented value={payForm.mode} onChange={m => setPayForm(f => ({ ...f, mode: m }))} options={MODE_OPTIONS} /></Field>
            <Field label="Paid through"><input className="input" value={payForm.paid_by} onChange={e => setPayForm(f => ({ ...f, paid_by: e.target.value }))} /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
