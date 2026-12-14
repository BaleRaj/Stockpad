"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Company } from "@/components/CompanySearch";
import { Badge, EmptyState, Field, Loading, Modal, PageHeader, Panel, Segmented, useUI } from "@/components/ui";
import { IconPlus } from "@/components/icons";
import { api, errorText } from "@/lib/api-client";
import { useApi } from "@/components/useApi";
import { isValidGstin, STATE_BY_CODE } from "@/lib/gst";

type Type = "BUYER" | "SELLER" | "BOTH";
type Filter = "ALL" | Type;
const TYPE_LABEL: Record<Type, string> = { BUYER: "Buyer", SELLER: "Supplier", BOTH: "Buyer and supplier" };
const TYPE_TONE: Record<Type, "blue" | "purple" | "gray"> = { BUYER: "blue", SELLER: "purple", BOTH: "gray" };
const BLANK = { name: "", short_name: "", gst_number: "", phone: "", location: "", type: "BOTH" as Type };

export default function Companies() {
  const { toast, confirm } = useUI();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [editing, setEditing] = useState<Company | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);

  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 200); return () => clearTimeout(t); }, [q]);

  const params = new URLSearchParams();
  if (filter !== "ALL") params.set("type", filter);
  if (debounced) params.set("q", debounced);
  const { data: rows, reload: load } = useApi<Company[]>("/api/companies?" + params.toString());

  function openNew() { setEditing(null); setForm(BLANK); setOpen(true); }
  function openEdit(c: Company) {
    setEditing(c);
    setForm({ name: c.name, short_name: c.short_name ?? "", gst_number: c.gst_number ?? "", phone: c.phone ?? "", location: c.location ?? "", type: c.type as Type });
    setOpen(true);
  }
  const sf = <K extends keyof typeof BLANK>(k: K, v: (typeof BLANK)[K]) => setForm(f => ({ ...f, [k]: v }));
  const gstOk = !form.gst_number || isValidGstin(form.gst_number);

  async function save() {
    if (!form.name.trim()) return toast("Enter the company name", "error");
    if (!gstOk) return toast("GSTIN looks wrong. It should be 15 characters, like 27ABCDE1234F1Z5", "error");
    setSaving(true);
    try {
      if (editing) await api(`/api/companies/${editing.id}`, { method: "PATCH", body: form });
      else await api("/api/companies", { body: form });
      toast(editing ? `${form.name} updated` : `${form.name} added`);
      setOpen(false); load();
    } catch (e) { toast(errorText(e), "error"); }
    setSaving(false);
  }

  async function remove(c: Company) {
    const ok = await confirm({ title: `Delete ${c.name}?`, body: "Only companies with no purchases or bills can be deleted.", confirmLabel: "Delete company", danger: true });
    if (!ok) return;
    try { await api(`/api/companies/${c.id}`, { method: "DELETE" }); toast(`${c.name} deleted`); setOpen(false); load(); }
    catch (e) { toast(errorText(e), "error"); }
  }

  return (
    <div>
      <PageHeader title="Companies" description="Suppliers you buy stock from and business customers you sell to."
        actions={<button className="btn btn-primary" onClick={openNew}><IconPlus size={16} /> Add company</button>} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented value={filter} onChange={setFilter} ariaLabel="Type"
          options={[{ value: "ALL", label: "All" }, { value: "SELLER", label: "Suppliers" }, { value: "BUYER", label: "Buyers" }]} />
        <input className="input max-w-[300px] flex-1" placeholder="Search name, short name, GSTIN or location" value={q} onChange={e => setQ(e.target.value)} />
      </div>

      <Panel flush>
        {!rows ? <Loading /> : !rows.length ? (
          <EmptyState title={debounced ? "No company matches" : "No companies yet"} action={<button className="btn btn-primary" onClick={openNew}>Add company</button>}>
            Add suppliers to track what you buy from them, and business buyers to bill them with their GSTIN.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table min-w-[760px]">
              <thead><tr><th>Company</th><th>Type</th><th>GSTIN</th><th>Phone</th><th>Location</th><th /></tr></thead>
              <tbody>
                {rows.map(c => (
                  <tr key={c.id}>
                    <td><div className="font-semibold">{c.name}</div>{c.short_name && <div className="text-[12px] text-muted">{c.short_name}</div>}</td>
                    <td><Badge tone={TYPE_TONE[c.type as Type]}>{TYPE_LABEL[c.type as Type]}</Badge></td>
                    <td className="num text-[13px]">{c.gst_number ? <>{c.gst_number}<div className="text-[11.5px] text-muted">{STATE_BY_CODE[c.gst_number.slice(0, 2)]}</div></> : <span className="text-muted">—</span>}</td>
                    <td className="text-ink-soft">{c.phone || "—"}</td>
                    <td className="text-ink-soft">{c.location || "—"}</td>
                    <td className="r whitespace-nowrap">
                      <Link className="btn btn-ghost btn-sm" href={`/analysis?companyId=${c.id}`}>Analysis</Link>
                      <button className="btn btn-ghost btn-sm" onClick={() => openEdit(c)}>Edit</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Edit ${editing.name}` : "Add company"} width={600}
        footer={<>
          {editing && <button className="btn btn-danger mr-auto" onClick={() => remove(editing)}>Delete</button>}
          <button className="btn btn-outline" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : editing ? "Save changes" : "Add company"}</button>
        </>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Company name" required className="sm:col-span-2"><input className="input" value={form.name} onChange={e => sf("name", e.target.value)} /></Field>
          <Field label="Short name" hint="For quick search, e.g. RJE"><input className="input" value={form.short_name} onChange={e => sf("short_name", e.target.value)} /></Field>
          <Field label="Type">
            <select className="input" value={form.type} onChange={e => sf("type", e.target.value as Type)}>
              <option value="SELLER">Supplier (we buy from them)</option>
              <option value="BUYER">Buyer (we sell to them)</option>
              <option value="BOTH">Both</option>
            </select>
          </Field>
          <Field label="GSTIN" hint={form.gst_number && gstOk ? STATE_BY_CODE[form.gst_number.slice(0, 2)] : undefined}>
            <input className={`input num uppercase ${gstOk ? "" : "input-invalid"}`} maxLength={15} value={form.gst_number} onChange={e => sf("gst_number", e.target.value.toUpperCase().replace(/\s/g, ""))} placeholder="27ABCDE1234F1Z5" />
          </Field>
          <Field label="Phone"><input className="input" value={form.phone} onChange={e => sf("phone", e.target.value)} /></Field>
          <Field label="Location" className="sm:col-span-2"><input className="input" value={form.location} onChange={e => sf("location", e.target.value)} placeholder="Lamington Road, Mumbai" /></Field>
        </div>
      </Modal>
    </div>
  );
}
