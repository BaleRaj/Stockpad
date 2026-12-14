"use client";
// Activity log: who did what, newest first. Nobody can change or delete entries from the app.
import { useEffect, useState } from "react";
import { Badge, EmptyState, Loading, PageHeader, Panel, cx, useUI } from "@/components/ui";
import { useApi } from "@/components/useApi";
import { api, errorText } from "@/lib/api-client";
import { ACTIVITY_GROUPS, actionLabel } from "@/lib/activity-groups";
import { ROLE_LABEL, isRole } from "@/lib/permissions";

type Entry = {
  id: string; at: string; actor_id: string; actor_name: string; actor_role: string; action: string;
  summary: string; entity_type: string | null; entity_id: string | null; details: unknown; ip: string | null;
};
type Page = { entries: Entry[]; next: string | null };
type UsersReply = { users: { id: string; name: string; username: string }[] };

function dayHeading(d: Date) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

// "selling price: 250 to 240" lines for entries that kept before and after values.
function detailLines(details: unknown): string[] {
  if (!details || typeof details !== "object" || Array.isArray(details)) return [];
  return Object.entries(details as Record<string, unknown>).flatMap(([k, v]) => {
    if (v && typeof v === "object" && "from" in v && "to" in v) {
      const { from, to } = v as { from: unknown; to: unknown };
      return [`${k.replace(/_/g, " ")}: ${from ?? "blank"} to ${to ?? "blank"}`];
    }
    return [];
  });
}

export default function Activity() {
  const { toast } = useUI();
  const [actor, setActor] = useState("");
  const [group, setGroup] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [older, setOlder] = useState<{ key: string; entries: Entry[]; next: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);

  const params = new URLSearchParams();
  if (actor) params.set("actor", actor);
  if (group) params.set("group", group);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (debounced) params.set("q", debounced);
  const key = params.toString();
  const { data: first } = useApi<Page>(`/api/activity?${key}`);
  const { data: people } = useApi<UsersReply>("/api/users");

  // Older pages belong to the filters they were loaded with.
  const extra = older?.key === key ? older : null;
  const entries = first ? [...first.entries, ...(extra?.entries ?? [])] : null;
  const next = extra ? extra.next : first?.next ?? null;

  async function loadOlder() {
    if (!next) return;
    setLoadingMore(true);
    try {
      const page = await api<Page>(`/api/activity?${key}${key ? "&" : ""}before=${encodeURIComponent(next)}`);
      setOlder({ key, entries: [...(extra?.entries ?? []), ...page.entries], next: page.next });
    } catch (e) { toast(errorText(e), "error"); }
    setLoadingMore(false);
  }

  const filtered = !!(actor || group || from || to || debounced);
  const days = entries?.map(e => dayHeading(new Date(e.at))) ?? [];

  return (
    <div>
      <PageHeader title="Activity log" description="Who did what, newest first. Entries are kept for good: nobody can change or delete them, including you." />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="label">Person</span>
          <select className="input min-w-[170px]" value={actor} onChange={e => setActor(e.target.value)}>
            <option value="">Everyone</option>
            <option value="owner">Owner (master login)</option>
            {people?.users.map(u => <option key={u.id} value={u.id}>{u.name} ({u.username})</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Type</span>
          <select className="input min-w-[190px]" value={group} onChange={e => setGroup(e.target.value)}>
            <option value="">Everything</option>
            {ACTIVITY_GROUPS.map(g => <option key={g.key} value={g.key}>{g.label}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">From</span><input type="date" className="input" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="block"><span className="label">To</span><input type="date" className="input" value={to} onChange={e => setTo(e.target.value)} /></label>
        <label className="block min-w-[220px] flex-1">
          <span className="label">Search</span>
          <input className="input" placeholder="Invoice, SKU, customer, name…" value={q} onChange={e => setQ(e.target.value)} />
        </label>
        {filtered && <button className="btn btn-ghost" onClick={() => { setActor(""); setGroup(""); setFrom(""); setTo(""); setQ(""); }}>Clear filters</button>}
      </div>

      <Panel flush>
        {!entries ? <Loading /> : !entries.length ? (
          <EmptyState title={filtered ? "Nothing matches these filters" : "Nothing recorded yet"}>
            {filtered ? "Try a wider date range or another person." : "Sales, payments, stock changes and logins appear here as they happen."}
          </EmptyState>
        ) : (
          <ul>
            {entries.map((e, i) => {
              const at = new Date(e.at);
              const day = days[i];
              const showDay = i === 0 || day !== days[i - 1];
              const type = actionLabel(e.action);
              const lines = detailLines(e.details);
              return (
                <li key={e.id}>
                  {showDay && <h2 className="border-b border-line bg-paper px-4 py-2 text-[12.5px] font-semibold text-ink-soft">{day}</h2>}
                  <div className={cx("grid gap-x-4 gap-y-1 border-b border-line-soft px-4 py-3 sm:grid-cols-[74px_180px_1fr]", type.alert && "bg-danger-tint/40")}>
                    <time dateTime={e.at} className="num text-[13px] text-ink-soft">{at.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</time>
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-semibold">{e.actor_name || "Unknown"}</div>
                      <div className="text-[12px] text-muted">{isRole(e.actor_role) ? ROLE_LABEL[e.actor_role] : "Not logged in"}</div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[14px]">
                        <Badge tone={type.alert ? "red" : "gray"} className="mr-2 align-[1px]">{type.label}</Badge>
                        {e.summary}
                      </div>
                      <div className="mt-0.5 text-[12px] text-muted">
                        {e.ip && <span>From {e.ip}</span>}
                        {lines.length > 0 && (
                          <button className="ml-3 underline-offset-2 hover:underline" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>
                            {open === e.id ? "Hide details" : "Show details"}
                          </button>
                        )}
                      </div>
                      {open === e.id && <ul className="mt-1.5 rounded-[6px] bg-paper px-3 py-2 text-[12.5px] text-ink-soft">{lines.map(l => <li key={l}>{l}</li>)}</ul>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {next && (
          <div className="px-4 py-3 text-center">
            <button className="btn btn-outline" disabled={loadingMore} onClick={loadOlder}>{loadingMore ? "Loading…" : "Load older entries"}</button>
          </div>
        )}
      </Panel>
    </div>
  );
}
