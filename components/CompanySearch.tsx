"use client";
// components/CompanySearch.tsx — type-ahead company picker backed by Masters

import { useEffect, useId, useRef, useState } from "react";
import { Badge } from "./ui";
import { IconX } from "./icons";
import { useAccess } from "./useAccess";

export interface Company {
  id:         string;
  name:       string;
  short_name: string | null;
  gst_number: string | null;
  phone:      string | null;
  location:   string | null;
  type:       string;
}

interface Props {
  type?:        "SELLER" | "BUYER";
  value:        string;                       // selected company id ("" = none)
  onChange:     (company: Company | null) => void;
  placeholder?: string;
}

export default function CompanySearch({ type, value, onChange, placeholder }: Props) {
  const canAdd = useAccess().can("companies");
  const [query, setQuery]       = useState("");
  const [results, setResults]   = useState<Company[]>([]);
  const [open, setOpen]         = useState(false);
  const [active, setActive]     = useState(0);
  const [selected, setSelected] = useState<Company | null>(null);
  const [prevValue, setPrevValue] = useState(value);
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();

  // Parent cleared the selection (e.g. after saving): reset the box
  if (value !== prevValue) {
    setPrevValue(value);
    if (!value) { setSelected(null); setQuery(""); setResults([]); }
  }

  useEffect(() => {
    if (!query.trim() || selected) return;
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ q: query.trim() });
      if (type) params.set("type", type);
      const res = await fetch("/api/companies?" + params.toString());
      if (!res.ok) return;
      setResults(await res.json());
      setActive(0);
      setOpen(true);
    }, 150);
    return () => clearTimeout(timer);
  }, [query, selected, type]);

  useEffect(() => {
    function handle(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, []);

  function select(c: Company) {
    setSelected(c); setQuery(c.name); setResults([]); setOpen(false); onChange(c);
  }
  function clear() {
    setSelected(null); setQuery(""); setResults([]); onChange(null);
  }

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <input
          className="input pr-8"
          value={query}
          role="combobox"
          aria-expanded={open && !selected && query.trim().length > 0}
          aria-controls={listId}
          aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          placeholder={placeholder || "Type company name or short name…"}
          style={selected ? { background: "var(--color-leaf-tint)", borderColor: "var(--color-leaf)" } : undefined}
          onChange={e => { setQuery(e.target.value); if (selected) { setSelected(null); onChange(null); } }}
          onFocus={() => { if (results.length) setOpen(true); }}
          onKeyDown={e => {
            if (!open || !results.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
            if (e.key === "Enter") { e.preventDefault(); select(results[active]); }
            if (e.key === "Escape") setOpen(false);
          }}
        />
        {(query || selected) && (
          <button type="button" onClick={clear} aria-label="Clear company"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink"><IconX size={14} /></button>
        )}
      </div>

      {selected && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-soft">
          {selected.short_name && <Badge tone="dark">{selected.short_name}</Badge>}
          {selected.gst_number && <span>GSTIN {selected.gst_number}</span>}
          {selected.location && <span>{selected.location}</span>}
        </div>
      )}

      {open && !selected && query.trim().length > 0 && (
        <div id={listId} role="listbox" className="absolute left-0 right-0 top-full z-[150] mt-1 overflow-hidden rounded-[8px] border border-line bg-white shadow-[0_12px_32px_rgba(18,30,26,.16)]">
          {results.length === 0 && (
            <p className="px-3 py-2.5 text-[13px] text-muted">No company matches “{query}”.</p>
          )}
          {results.map((c, i) => (
            <button type="button" key={c.id} id={`${listId}-${i}`} role="option" aria-selected={i === active} onMouseDown={e => e.preventDefault()} onClick={() => select(c)}
              className={`flex w-full items-center gap-3 border-b border-line-soft px-3 py-2.5 text-left last:border-0 ${i === active ? "bg-paper" : "bg-white"}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold">
                  {c.name}{c.short_name && <span className="ml-1.5 font-normal text-muted">({c.short_name})</span>}
                </span>
                <span className="block truncate text-[12px] text-muted">{[c.gst_number, c.location].filter(Boolean).join(", ") || "No GSTIN or location saved"}</span>
              </span>
              <Badge tone={c.type === "BUYER" ? "blue" : c.type === "SELLER" ? "green" : "gray"}>
                {c.type === "BUYER" ? "Buyer" : c.type === "SELLER" ? "Seller" : "Both"}
              </Badge>
            </button>
          ))}
          {canAdd && (
            <a href="/masters" target="_blank" rel="noreferrer" className="block bg-paper px-3 py-2 text-center text-[12.5px] font-medium text-leaf hover:underline">
              Add a new company in Companies
            </a>
          )}
        </div>
      )}
    </div>
  );
}
