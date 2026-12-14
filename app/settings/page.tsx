"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Badge, Field, Loading, PageHeader, Panel, useUI } from "@/components/ui";
import { useApi } from "@/components/useApi";
import type { SecurityCheck } from "@/lib/security-check";
import { api, errorText } from "@/lib/api-client";
import { STATE_BY_CODE, isValidGstin } from "@/lib/gst";
import type { BusinessSettings, WarrantyDefaults } from "@/lib/settings";
import { CATEGORIES } from "@/lib/catalog";
import { WARRANTY_OPTIONS } from "@/lib/item-text";

type TextKey = Exclude<keyof BusinessSettings, "warranty_defaults">;
type Form = Record<TextKey, string>;

const KEYS: TextKey[] = [
  "business_name", "tagline", "address", "city", "state", "state_code", "pincode", "phone", "email", "gst_number",
  "bank_name", "bank_account", "bank_ifsc", "upi_id", "invoice_terms",
];

const DEFAULT_TERMS = "Goods once sold will not be taken back without a valid reason.\nWarranty as mentioned against each item. Physical damage, liquid damage and burnt parts are not covered.\nSubject to Mumbai jurisdiction.";

export default function SettingsPage() {
  const { toast } = useUI();
  const { data: session } = useSession();
  const [form, setForm] = useState<Form | null>(null);
  const [warranty, setWarranty] = useState<WarrantyDefaults>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<BusinessSettings>("/api/settings")
      .then(s => {
        setForm(Object.fromEntries(KEYS.map(k => [k, s[k] ?? ""])) as Form);
        setWarranty(s.warranty_defaults ?? {});
      })
      .catch(e => toast(errorText(e), "error"));
  }, [toast]);

  if (!form) return <><PageHeader title="Settings" /><Loading /></>;

  const sf = (k: TextKey, v: string) => setForm(f => f && ({ ...f, [k]: v }));
  const gstOk = !form.gst_number || isValidGstin(form.gst_number.toUpperCase());

  function setGstin(v: string) {
    const g = v.toUpperCase().replace(/\s/g, "");
    setForm(f => {
      if (!f) return f;
      const code = g.slice(0, 2);
      return isValidGstin(g) && STATE_BY_CODE[code] ? { ...f, gst_number: g, state_code: code, state: STATE_BY_CODE[code] } : { ...f, gst_number: g };
    });
  }

  async function save() {
    if (!form) return;
    if (!form.business_name.trim()) return toast("Enter the business name", "error");
    if (!gstOk) return toast("GSTIN looks wrong. It should be 15 characters, like 27ABCDE1234F1Z5", "error");
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) return toast("Email address looks wrong", "error");
    setSaving(true);
    try {
      await api("/api/settings", { method: "PUT", body: { ...form, warranty_defaults: warranty } });
      toast("Settings saved. New invoices will use these details.");
    } catch (e) { toast(errorText(e), "error"); }
    setSaving(false);
  }

  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings" description="Your business details. These print on every invoice."
        actions={<button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save settings"}</button>} />

      <div className="space-y-5">
        <Panel title="Business">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Business name" required><input className="input" value={form.business_name} onChange={e => sf("business_name", e.target.value)} /></Field>
            <Field label="Tagline" hint="Printed under the name"><input className="input" value={form.tagline} onChange={e => sf("tagline", e.target.value)} placeholder="Refurbished laptops and parts" /></Field>
            <Field label="Phone"><input className="input" value={form.phone} onChange={e => sf("phone", e.target.value)} /></Field>
            <Field label="Email"><input type="email" className="input" value={form.email} onChange={e => sf("email", e.target.value)} /></Field>
          </div>
        </Panel>

        <Panel title="Address and GST">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Address" className="sm:col-span-3"><textarea className="input" rows={2} value={form.address} onChange={e => sf("address", e.target.value)} placeholder="Shop no, building, street" /></Field>
            <Field label="City"><input className="input" value={form.city} onChange={e => sf("city", e.target.value)} placeholder="Mumbai" /></Field>
            <Field label="State">
              <select className="input" value={form.state_code} onChange={e => setForm(f => f && ({ ...f, state_code: e.target.value, state: STATE_BY_CODE[e.target.value] ?? "" }))}>
                <option value="">Choose…</option>
                {Object.entries(STATE_BY_CODE).sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
              </select>
            </Field>
            <Field label="PIN code"><input className="input num" inputMode="numeric" maxLength={6} value={form.pincode} onChange={e => sf("pincode", e.target.value.replace(/\D/g, ""))} /></Field>
            <Field label="GSTIN" className="sm:col-span-2" hint={gstOk ? "Your state is set from the first two digits. Sales to buyers in other states are billed with IGST." : undefined}>
              <input className={`input num uppercase ${gstOk ? "" : "input-invalid"}`} maxLength={15} value={form.gst_number} onChange={e => setGstin(e.target.value)} placeholder="27ABCDE1234F1Z5" />
              {!gstOk && <span className="hint block text-danger">15 characters: 2-digit state code, PAN, entity number, Z, check digit.</span>}
            </Field>
          </div>
        </Panel>

        <Panel title="Bank and UPI">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Bank name"><input className="input" value={form.bank_name} onChange={e => sf("bank_name", e.target.value)} /></Field>
            <Field label="Account number"><input className="input num" value={form.bank_account} onChange={e => sf("bank_account", e.target.value)} /></Field>
            <Field label="IFSC"><input className="input num uppercase" maxLength={11} value={form.bank_ifsc} onChange={e => sf("bank_ifsc", e.target.value.toUpperCase())} /></Field>
            <Field label="UPI ID"><input className="input" value={form.upi_id} onChange={e => sf("upi_id", e.target.value)} placeholder="shopname@okhdfcbank" /></Field>
          </div>
        </Panel>

        <Panel title="Invoice terms" actions={!form.invoice_terms && <button className="btn btn-ghost btn-sm" onClick={() => sf("invoice_terms", DEFAULT_TERMS)}>Use standard terms</button>}>
          <textarea className="input" rows={4} value={form.invoice_terms} onChange={e => sf("invoice_terms", e.target.value)} placeholder="One term per line" />
          <p className="hint">One per line. Printed at the bottom of every invoice.</p>
        </Panel>

        <Panel title="Warranty">
          <div className="grid gap-4 sm:grid-cols-3">
            {CATEGORIES.map(c => (
              <Field key={c.value} label={c.label}>
                <select className="input" value={warranty[c.value] ?? ""}
                  onChange={e => {
                    const v = e.target.value;
                    setWarranty(w => {
                      const next = { ...w };
                      if (v) next[c.value] = v as (typeof WARRANTY_OPTIONS)[number]["value"]; else delete next[c.value];
                      return next;
                    });
                  }}>
                  <option value="">Ask at each sale</option>
                  {WARRANTY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            ))}
          </div>
          <p className="hint">Filled in on each sale, where it can be changed, and printed on the bill against the item with its end date.</p>
        </Panel>

        <SecurityPanel />

        <Panel title="Account and data">
          <div className="space-y-2 text-[13.5px] text-ink-soft">
            <p>Signed in as <strong className="text-ink">{session?.user?.email ?? session?.user?.name ?? "—"}</strong>. The owner master login is set in the server&apos;s <code>.env</code> file (ADMIN_EMAIL and ADMIN_PASSWORD_HASH). Logins for staff and managers are on the <Link href="/users" className="font-semibold text-leaf underline">Users</Link> page. A login lasts 12 hours after the last use on each device.</p>
            <p>Download your records for the accountant from <Link href="/reports" className="text-leaf underline">Reports &amp; export</Link>.</p>
            <p>Back up the database every day with <code>scripts\backup.ps1</code>. See the README for how to schedule it.</p>
          </div>
        </Panel>

        <div className="flex justify-end">
          <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save settings"}</button>
        </div>
      </div>
    </div>
  );
}

function SecurityPanel() {
  const { data } = useApi<SecurityCheck[]>("/api/security");
  if (!data) return null;
  const critical = data.filter(c => !c.ok && c.severity === "critical").length;
  const advised = data.filter(c => !c.ok && c.severity === "warning").length;
  return (
    <section id="security" className="scroll-mt-6">
      <Panel title="Security" actions={critical
        ? <Badge tone="red">{critical} to fix</Badge>
        : advised ? <Badge tone="amber">{advised} advised</Badge> : <Badge tone="green">All good</Badge>}>
        <ul className="divide-y divide-line-soft">
          {data.map(c => (
            <li key={c.id} className="flex gap-3 py-2.5 first:pt-0 last:pb-0">
              <Badge tone={c.ok ? "green" : c.severity === "critical" ? "red" : "amber"} className="mt-0.5 w-[66px] shrink-0 justify-center">
                {c.ok ? "OK" : c.severity === "critical" ? "Fix now" : "Advised"}
              </Badge>
              <div className="text-[13.5px]">
                <div className="font-medium text-ink">{c.title}</div>
                <div className="text-ink-soft">{c.detail}</div>
              </div>
            </li>
          ))}
        </ul>
      </Panel>
    </section>
  );
}
