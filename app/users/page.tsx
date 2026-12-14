"use client";
// Users: a login for each person in the shop, with the role that decides what they can do.
import { useState } from "react";
import { Badge, EmptyState, Field, Loading, Modal, PageHeader, Panel, fmtDate, useUI } from "@/components/ui";
import { IconPlus } from "@/components/icons";
import { useApi } from "@/components/useApi";
import { useAccess } from "@/components/useAccess";
import { api, errorText } from "@/lib/api-client";
import { ROLES, ROLE_HELP, ROLE_LABEL, type Role } from "@/lib/permissions";

type UserRow = { id: string; name: string; username: string; role: Role; active: boolean; last_login_at: string | null; createdAt: string };
type UsersReply = { envOwner: { email: string }; users: UserRow[] };

const ROLE_TONE: Record<Role, "dark" | "blue" | "gray"> = { OWNER: "dark", MANAGER: "blue", STAFF: "gray" };
const BLANK = { name: "", username: "", role: "STAFF" as Role, password: "" };

export default function Users() {
  const { toast, confirm } = useUI();
  const me = useAccess().user;
  const { data, reload } = useApi<UsersReply>("/api/users");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const self = !!editing && editing.id === me?.id;

  function openNew() { setEditing(null); setForm(BLANK); setOpen(true); }
  function openEdit(u: UserRow) { setEditing(u); setForm({ name: u.name, username: u.username, role: u.role, password: "" }); setOpen(true); }
  const sf = <K extends keyof typeof BLANK>(k: K, v: (typeof BLANK)[K]) => setForm(f => ({ ...f, [k]: v }));

  async function save() {
    if (!form.name.trim()) return toast("Enter the person's name", "error");
    if (!editing && !form.username.trim()) return toast("Enter a username", "error");
    if (!editing && !form.password) return toast("Enter a starting password", "error");
    setSaving(true);
    try {
      if (editing) {
        const body: Record<string, unknown> = {};
        if (form.name.trim() !== editing.name) body.name = form.name.trim();
        if (form.role !== editing.role) body.role = form.role;
        if (form.password) body.password = form.password;
        if (!Object.keys(body).length) { setOpen(false); setSaving(false); return; }
        await api(`/api/users/${editing.id}`, { method: "PATCH", body });
        toast(body.role || body.password ? `${form.name} updated and logged out everywhere` : `${form.name} updated`);
      } else {
        const created = await api<UserRow>("/api/users", { body: form });
        toast(`Login "${created.username}" created. Give ${created.name} the username and password.`);
      }
      setOpen(false); reload();
    } catch (e) { toast(errorText(e), "error"); }
    setSaving(false);
  }

  async function setActive(u: UserRow, active: boolean) {
    const ok = await confirm(active
      ? { title: `Switch on ${u.name}'s login?`, body: `${u.name} can log in again with the username "${u.username}".`, confirmLabel: "Switch on" }
      : { title: `Switch off ${u.name}'s login?`, body: `${u.name} is logged out at once and can't log in until you switch it back on. Their history stays in the activity log.`, confirmLabel: "Switch off", danger: true });
    if (!ok) return;
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: { active } });
      toast(active ? `${u.name} can log in again` : `${u.name}'s login is switched off`);
      setOpen(false); reload();
    } catch (e) { toast(errorText(e), "error"); }
  }

  return (
    <div>
      <PageHeader title="Users" description="Everyone in the shop logs in with their own username, so the activity log shows who did what."
        actions={<button className="btn btn-primary" onClick={openNew}><IconPlus size={16} /> Add login</button>} />

      <div className="mb-5 grid gap-3 md:grid-cols-3">
        {ROLES.map(r => (
          <div key={r} className="rounded-[8px] border border-line bg-white px-4 py-3">
            <Badge tone={ROLE_TONE[r]}>{ROLE_LABEL[r]}</Badge>
            <p className="mt-1.5 text-[13px] text-ink-soft">{ROLE_HELP[r]}</p>
          </div>
        ))}
      </div>

      <Panel flush>
        {!data ? <Loading /> : (
          <div className="overflow-x-auto">
            <table className="table min-w-[720px]">
              <thead><tr><th>Person</th><th>Username</th><th>Role</th><th>Status</th><th>Last login</th><th /></tr></thead>
              <tbody>
                <tr>
                  <td><div className="font-semibold">Owner</div><div className="text-[12px] text-muted">Master login, set in the server&apos;s .env file</div></td>
                  <td className="text-ink-soft">{data.envOwner.email}</td>
                  <td><Badge tone="dark">Owner</Badge></td>
                  <td><Badge tone="green">Always on</Badge></td>
                  <td className="text-muted">—</td>
                  <td />
                </tr>
                {data.users.map(u => (
                  <tr key={u.id} className={u.active ? "" : "text-muted"}>
                    <td><div className="font-semibold">{u.name}</div>{u.id === me?.id && <div className="text-[12px] text-muted">You</div>}</td>
                    <td>{u.username}</td>
                    <td><Badge tone={ROLE_TONE[u.role]}>{ROLE_LABEL[u.role]}</Badge></td>
                    <td>{u.active ? <Badge tone="green">On</Badge> : <Badge tone="red">Switched off</Badge>}</td>
                    <td className="text-ink-soft">{u.last_login_at ? fmtDate(u.last_login_at, true) : "Never"}</td>
                    <td className="r whitespace-nowrap"><button className="btn btn-ghost btn-sm" onClick={() => openEdit(u)}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.users.length && (
              <EmptyState title="No staff logins yet" action={<button className="btn btn-primary" onClick={openNew}>Add login</button>}>
                Add a login for each person at the counter. Staff can sell, take payments and print labels, but never see costs or profit.
              </EmptyState>
            )}
          </div>
        )}
      </Panel>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Edit ${editing.name}` : "Add login"} width={560}
        footer={<>
          {editing && !self && (editing.active
            ? <button className="btn btn-danger mr-auto" onClick={() => setActive(editing, false)}>Switch off login</button>
            : <button className="btn btn-outline mr-auto" onClick={() => setActive(editing, true)}>Switch on login</button>)}
          <button className="btn btn-outline" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : editing ? "Save changes" : "Add login"}</button>
        </>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required><input className="input" value={form.name} onChange={e => sf("name", e.target.value)} placeholder="Ravi Kumar" autoFocus /></Field>
          <Field label="Username" required={!editing} hint={editing ? "Usernames can't be changed" : "Small letters, numbers, dots or dashes"}>
            <input className="input" value={form.username} disabled={!!editing} autoCapitalize="none" autoCorrect="off" spellCheck={false}
              onChange={e => sf("username", e.target.value.toLowerCase().replace(/\s/g, ""))} placeholder="ravi" />
          </Field>
          <Field label="Role" className="sm:col-span-2" hint={self ? "You can't change your own role" : ROLE_HELP[form.role]}>
            <select className="input" value={form.role} disabled={self} onChange={e => sf("role", e.target.value as Role)}>
              {ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </Field>
          {self ? (
            <p className="text-[13px] text-ink-soft sm:col-span-2">Change your own password on the My account page.</p>
          ) : (
            <Field label={editing ? "New password" : "Starting password"} required={!editing} className="sm:col-span-2"
              hint={editing ? "Leave blank to keep the current password. A new password logs them out everywhere." : "At least 8 characters, not containing the username. They can change it on My account."}>
              <input className="input" type="text" autoComplete="new-password" value={form.password} onChange={e => sf("password", e.target.value)} />
            </Field>
          )}
          {editing && form.role !== editing.role && (
            <p className="rounded-[6px] bg-warn-tint px-3 py-2 text-[13px] text-warn sm:col-span-2">Changing the role logs {editing.name} out everywhere. They log in again to get the new role.</p>
          )}
        </div>
      </Modal>
    </div>
  );
}
