"use client";
// My account: who you are logged in as, and changing your own password.
import { useState } from "react";
import { signOut } from "next-auth/react";
import { Badge, Field, Loading, PageHeader, Panel, useUI } from "@/components/ui";
import { useAccess } from "@/components/useAccess";
import { api, errorText } from "@/lib/api-client";
import { ROLE_HELP, ROLE_LABEL } from "@/lib/permissions";

export default function Account() {
  const { toast } = useUI();
  const { user, role, ready } = useAccess();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [saving, setSaving] = useState(false);
  const envOwner = user?.id === "owner";

  async function change(e: React.FormEvent) {
    e.preventDefault();
    if (!current || !next) return toast("Enter your current password and the new one", "error");
    if (next !== repeat) return toast("The two new passwords don't match", "error");
    setSaving(true);
    try {
      await api("/api/account/password", { body: { current, next } });
      toast("Password changed. Log in again with the new password.");
      await signOut({ callbackUrl: "/login" });
    } catch (err) { toast(errorText(err), "error"); }
    setSaving(false);
  }

  return (
    <div>
      <PageHeader title="My account" />
      {!ready || !user ? <Loading /> : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Your login">
            <dl className="grid grid-cols-[110px_1fr] gap-y-2.5 text-[14px]">
              <dt className="text-ink-soft">Name</dt><dd className="font-semibold">{user.name}</dd>
              <dt className="text-ink-soft">{envOwner ? "Email" : "Username"}</dt><dd>{envOwner ? user.email : user.username}</dd>
              <dt className="text-ink-soft">Role</dt><dd>{role && <Badge tone={role === "OWNER" ? "dark" : role === "MANAGER" ? "blue" : "gray"}>{ROLE_LABEL[role]}</Badge>}</dd>
            </dl>
            {role && <p className="mt-4 text-[13px] text-ink-soft">{ROLE_HELP[role]}</p>}
            <p className="mt-2 text-[13px] text-ink-soft">A login lasts 12 hours after the last use on each device.</p>
          </Panel>

          <Panel title="Change password">
            {envOwner ? (
              <div className="space-y-2 text-[14px] text-ink-soft">
                <p>The owner password is kept in the server&apos;s <code>.env</code> file, so nobody can change it from the app.</p>
                <p>To change it, run <code>npm run hash-password</code> on the server, put the line it prints in <code>.env</code> in place of the old <code>ADMIN_PASSWORD_HASH</code>, and restart StockPad.</p>
              </div>
            ) : (
              <form onSubmit={change} className="grid gap-3">
                <Field label="Current password"><input className="input" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} /></Field>
                <Field label="New password" hint="At least 8 characters, not containing your username">
                  <input className="input" type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} />
                </Field>
                <Field label="New password again"><input className="input" type="password" autoComplete="new-password" value={repeat} onChange={e => setRepeat(e.target.value)} /></Field>
                <p className="text-[13px] text-ink-soft">Every device logged in as you, this one included, logs out. Log in again with the new password.</p>
                <div><button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Changing…" : "Change password"}</button></div>
              </form>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
