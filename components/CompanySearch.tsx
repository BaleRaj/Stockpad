"use client";
import { useState, useEffect, useRef } from "react";

interface Company {
  id:         string;
  name:       string;
  short_name: string | null;
  gst_number: string | null;
  location:   string | null;
  type:       string;
}

interface Props {
  type?:        "SELLER" | "BUYER" | "ALL"; // filter by company type
  value:        string;                      // selected company id
  onChange:     (company: Company | null) => void;
  placeholder?: string;
}

export default function CompanySearch({ type, value, onChange, placeholder }: Props) {
  const [query, setQuery]       = useState("");
  const [results, setResults]   = useState<Company[]>([]);
  const [open, setOpen]         = useState(false);
  const [selected, setSelected] = useState<Company | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Load selected company name on mount if value is set
  useEffect(() => {
    if (value && !selected) {
      fetch(`/api/companies?q=`)
        .then(r => r.json())
        .then((all: Company[]) => {
          const found = all.find(c => c.id === value);
          if (found) { setSelected(found); setQuery(found.name); }
        });
    }
    if (!value) { setSelected(null); setQuery(""); }
  }, [value]);

  // Search as user types
  useEffect(() => {
    if (!query || selected) return;
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ q: query });
      if (type && type !== "ALL") {
  params.set("type", type);
}
      const res = await fetch("/api/companies?" + params.toString());
      setResults(await res.json());
      setOpen(true);
    }, 150);
    return () => clearTimeout(timer);
  }, [query]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handle(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, []);

  function select(company: Company) {
    setSelected(company);
    setQuery(company.name);
    setResults([]);
    setOpen(false);
    onChange(company);
  }

  function clear() {
    setSelected(null);
    setQuery("");
    setResults([]);
    onChange(null);
  }

  const TYPE_COLORS: any = {
    BUYER:  { bg: "#e3f2fd", color: "#1565c0" },
    SELLER: { bg: "#e8f5e9", color: "#2e7d32" },
    BOTH:   { bg: "#f3e5f5", color: "#6a1b9a" },
  };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <div style={{ position: "relative" }}>
        <input
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            if (selected) { setSelected(null); onChange(null); }
          }}
          onFocus={() => { if (results.length) setOpen(true); }}
          placeholder={placeholder || "Type company name..."}
          style={{
            padding: "7px 32px 7px 10px",
            border: "1px solid #ddd",
            borderRadius: 7,
            fontSize: 13,
            width: "100%",
            boxSizing: "border-box" as const,
            background: selected ? "#f0fdf4" : "#fff",
          }}
        />
        {/* Clear button */}
        {(query || selected) && (
          <button onClick={clear} style={{
            position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)",
            background: "none", border: "none", cursor: "pointer", fontSize: 14,
            color: "#aaa", padding: 0, lineHeight: 1,
          }}>✕</button>
        )}
      </div>

      {/* Selected company details */}
      {selected && (
        <div style={{
          marginTop: 4, padding: "6px 10px", background: "#f0fdf4",
          border: "1px solid #c8e6c9", borderRadius: 6, fontSize: 12,
          display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap",
        }}>
          {selected.short_name && (
            <span style={{ fontWeight: 700, fontFamily: "monospace" }}>{selected.short_name}</span>
          )}
          {selected.gst_number && (
            <span style={{ color: "#1565c0", fontFamily: "monospace" }}>GST: {selected.gst_number}</span>
          )}
          {selected.location && (
            <span style={{ color: "#555" }}>📍 {selected.location}</span>
          )}
          <span style={{
            fontSize: 10, padding: "1px 6px", borderRadius: 10, fontWeight: 600,
            background: TYPE_COLORS[selected.type]?.bg, color: TYPE_COLORS[selected.type]?.color,
          }}>{selected.type}</span>
        </div>
      )}

      {/* Dropdown suggestions */}
      {open && results.length > 0 && !selected && (
        <div style={{
          position: "absolute", top: "100%", left: 0, right: 0, zIndex: 200,
          background: "#fff", border: "1px solid #ddd", borderRadius: 8,
          boxShadow: "0 4px 16px rgba(0,0,0,0.12)", marginTop: 2, overflow: "hidden",
        }}>
          {results.map(c => (
            <div key={c.id} onClick={() => select(c)}
              style={{
                padding: "10px 12px", cursor: "pointer", borderBottom: "1px solid #f5f5f5",
                display: "flex", alignItems: "center", gap: 10,
              }}
              onMouseEnter={e => (e.currentTarget.style.background = "#f9f9f9")}
              onMouseLeave={e => (e.currentTarget.style.background = "#fff")}
            >
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {c.name}
                  {c.short_name && <span style={{ fontWeight: 400, color: "#888", fontSize: 12, marginLeft: 6 }}>({c.short_name})</span>}
                </div>
                <div style={{ fontSize: 11, color: "#888", marginTop: 2, display: "flex", gap: 8 }}>
                  {c.gst_number && <span style={{ color: "#1565c0" }}>GST: {c.gst_number}</span>}
                  {c.location && <span>📍 {c.location}</span>}
                </div>
              </div>
              <span style={{
                fontSize: 10, padding: "2px 8px", borderRadius: 10, fontWeight: 600, whiteSpace: "nowrap",
                background: TYPE_COLORS[c.type]?.bg, color: TYPE_COLORS[c.type]?.color,
              }}>{c.type}</span>
            </div>
          ))}
          {/* Add new shortcut */}
          <div
            onClick={() => window.open("/masters", "_blank")}
            style={{ padding: "8px 12px", cursor: "pointer", background: "#f9f9f9", fontSize: 12, color: "#555", textAlign: "center" }}
            onMouseEnter={e => (e.currentTarget.style.background = "#f0f0f0")}
            onMouseLeave={e => (e.currentTarget.style.background = "#f9f9f9")}
          >
            + Add "{query}" to Masters →
          </div>
        </div>
      )}

      {/* No results */}
      {open && query.length > 1 && results.length === 0 && !selected && (
        <div style={{
          position: "absolute", top: "100%", left: 0, right: 0, zIndex: 200,
          background: "#fff", border: "1px solid #ddd", borderRadius: 8,
          boxShadow: "0 4px 16px rgba(0,0,0,0.12)", marginTop: 2,
        }}>
          <div style={{ padding: "10px 12px", fontSize: 13, color: "#888" }}>
            No company found for "{query}"
          </div>
          <div
            onClick={() => window.open("/masters", "_blank")}
            style={{ padding: "8px 12px", cursor: "pointer", background: "#f9f9f9", fontSize: 12, color: "#1565c0", textAlign: "center", borderTop: "1px solid #eee" }}
          >
            + Add to Masters →
          </div>
        </div>
      )}
    </div>
  );
}
