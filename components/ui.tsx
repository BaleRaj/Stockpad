"use client";
// components/ui.tsx — shared building blocks for every page

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { IconAlert, IconCheck, IconX } from "./icons";
import { CATEGORY_LABEL, STATUS_LABEL } from "@/lib/catalog";
import { MODE_LABEL } from "@/lib/money";

export { rupees as rs } from "@/lib/money";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

// ── Layout ───────────────────────────────────────────────

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[26px] font-semibold leading-tight text-ink">{title}</h1>
        {description && <p className="mt-1 text-[13.5px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, actions, children, className, flush, footer }: {
  title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; flush?: boolean; footer?: React.ReactNode;
}) {
  return (
    <section className={cx("panel", className)}>
      {(title || actions) && (
        <div className="panel-head">
          {title && <h2 className="panel-title">{title}</h2>}
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={flush ? "" : "panel-body"}>{children}</div>
      {footer && <div className="border-t border-line-soft px-4 py-3">{footer}</div>}
    </section>
  );
}

export function Field({ label, hint, children, className, required }: {
  label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string; required?: boolean;
}) {
  return (
    <label className={cx("block", className)}>
      <span className="label">{label}{required && <span className="text-danger"> *</span>}</span>
      {children}
      {hint && <span className="hint block">{hint}</span>}
    </label>
  );
}

export function TableWrap({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto">{children}</div>;
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="font-display text-[16px] font-semibold text-ink">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-[13.5px] text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <p className="px-4 py-10 text-center text-[13.5px] text-muted">{label}</p>;
}

// ── Figures ──────────────────────────────────────────────

export function Stat({ label, value, sub, tone = "default", className }: {
  label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "default" | "good" | "bad" | "warn" | "upi" | "bank"; className?: string;
}) {
  const color = { default: "text-ink", good: "text-leaf", bad: "text-danger", warn: "text-warn", upi: "text-upi", bank: "text-bank" }[tone];
  return (
    <div className={cx("panel px-4 py-3.5", className)}>
      <p className="text-[12.5px] font-medium text-muted">{label}</p>
      <p className={cx("num mt-1 text-[24px] font-semibold leading-none", color)}>{value}</p>
      {sub && <p className="mt-1.5 text-[12px] text-muted">{sub}</p>}
    </div>
  );
}

// ── Badges ───────────────────────────────────────────────

type Tone = "green" | "red" | "amber" | "blue" | "purple" | "gray" | "yellow" | "dark";
const TONES: Record<Tone, string> = {
  green:  "bg-leaf-tint text-leaf-dark",
  red:    "bg-danger-tint text-danger",
  amber:  "bg-warn-tint text-warn",
  blue:   "bg-upi-tint text-upi",
  purple: "bg-bank-tint text-bank",
  gray:   "bg-line-soft text-ink-soft",
  yellow: "bg-tag-tint text-[#7a5a00]",
  dark:   "bg-ink text-white",
};

export function Badge({ tone = "gray", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <span className={cx("badge", TONES[tone], className)}>{children}</span>;
}

export function SkuTag({ sku }: { sku: string }) {
  return <span className="sku-tag">{sku}</span>;
}

export function Grade({ g }: { g?: string | null }) {
  if (!g) return <span className="text-muted">—</span>;
  return <span className={`grade grade-${g}`} title={`Grade ${g}`}>{g}</span>;
}

const STATUS_TONE: Record<string, Tone> = {
  IN_STOCK: "green", RESERVED: "yellow", SOLD: "gray", DAMAGED: "red", UNDER_REPAIR: "amber", RETURNED: "purple",
};
export function StatusBadge({ status, quantity, bulk }: { status: string; quantity?: number; bulk?: boolean }) {
  if (bulk && status === "IN_STOCK" && quantity === 0) return <Badge tone="red">Out of stock</Badge>;
  return <Badge tone={STATUS_TONE[status] ?? "gray"}>{STATUS_LABEL[status] ?? status}</Badge>;
}

const MODE_TONE: Record<string, Tone> = { CASH: "green", GPAY: "blue", BANK: "purple", CREDIT: "amber" };
export function ModeBadge({ mode }: { mode: string | null | undefined }) {
  if (!mode) return null;
  return <Badge tone={MODE_TONE[mode] ?? "gray"}>{MODE_LABEL[mode] ?? mode}</Badge>;
}

export function PayStatus({ status }: { status: "PAID" | "PARTIAL" | "DUE" }) {
  return status === "PAID" ? <Badge tone="green">Paid</Badge>
    : status === "PARTIAL" ? <Badge tone="amber">Part paid</Badge>
    : <Badge tone="red">Due</Badge>;
}

export function CategoryLabel({ c }: { c: string }) {
  return <span className="text-ink-soft">{CATEGORY_LABEL[c] ?? c}</span>;
}

// ── Inputs ───────────────────────────────────────────────

export function Segmented<T extends string>({ value, onChange, options, ariaLabel }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; ariaLabel?: string;
}) {
  return (
    <div className="seg" role="group" aria-label={ariaLabel}>
      {options.map(o => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export const MODE_OPTIONS = [
  { value: "CASH" as const, label: "Cash" },
  { value: "GPAY" as const, label: "UPI / GPay" },
  { value: "BANK" as const, label: "Bank" },
];

/** Number input that keeps the raw text while typing. */
export function MoneyInput({ value, onChange, placeholder, className, autoFocus, ...rest }: {
  value: string; onChange: (v: string) => void; placeholder?: string; className?: string; autoFocus?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <div className={cx("relative", className)}>
      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-muted">₹</span>
      <input {...rest} type="number" inputMode="decimal" min={0} step="any" className="input num pl-6" value={value}
        autoFocus={autoFocus} placeholder={placeholder ?? "0"} onChange={e => onChange(e.target.value)} />
    </div>
  );
}

// ── Modal ────────────────────────────────────────────────

export function Modal({ open, onClose, title, children, footer, width = 520 }: {
  open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const first = ref.current?.querySelector<HTMLElement>("input, select, textarea, button");
    first?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[300] flex items-start justify-center overflow-y-auto bg-[rgba(18,30,26,.45)] p-4 pt-[8vh]"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title}
        className="w-full rounded-[12px] bg-white shadow-[0_20px_60px_rgba(18,30,26,.25)]" style={{ maxWidth: width }}>
        <div className="flex items-center justify-between border-b border-line-soft px-5 py-4">
          <h2 className="font-display text-[17px] font-semibold">{title}</h2>
          <button className="btn btn-ghost btn-sm -mr-2" onClick={onClose} aria-label="Close"><IconX size={16} /></button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line-soft px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

// ── Toasts and confirm dialogs ───────────────────────────

type ToastItem = { id: number; text: string; tone: "ok" | "error" };
type ConfirmOpts = { title: string; body?: React.ReactNode; confirmLabel?: string; danger?: boolean };

const UICtx = createContext<{
  toast: (text: string, tone?: "ok" | "error") => void;
  confirm: (o: ConfirmOpts) => Promise<boolean>;
} | null>(null);

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pending, setPending] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);

  const toast = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, text, tone }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), tone === "error" ? 6000 : 3200);
  }, []);

  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>(resolve => setPending({ ...o, resolve })), []);
  const close = (v: boolean) => { pending?.resolve(v); setPending(null); };

  return (
    <UICtx.Provider value={{ toast, confirm }}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[400] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={cx(
            "pointer-events-auto flex items-start gap-2.5 rounded-[8px] px-3.5 py-3 text-[13.5px] shadow-[0_8px_24px_rgba(18,30,26,.18)]",
            t.tone === "ok" ? "bg-pcb text-white" : "bg-danger text-white")}>
            <span className="mt-px">{t.tone === "ok" ? <IconCheck size={16} /> : <IconAlert size={16} />}</span>
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      <Modal open={!!pending} onClose={() => close(false)} title={pending?.title ?? ""} width={440}
        footer={<>
          <button className="btn btn-outline" onClick={() => close(false)}>Cancel</button>
          <button className={cx("btn", pending?.danger ? "bg-danger text-white hover:bg-[#912018]" : "btn-primary")} onClick={() => close(true)}>
            {pending?.confirmLabel ?? "Confirm"}
          </button>
        </>}>
        <div className="text-[14px] text-ink-soft">{pending?.body}</div>
      </Modal>
    </UICtx.Provider>
  );
}

export function useUI() {
  const ctx = useContext(UICtx);
  if (!ctx) throw new Error("useUI must be used inside UIProvider");
  return ctx;
}

// ── Formatting ───────────────────────────────────────────

export function fmtDate(d: string | Date | null | undefined, withTime = false) {
  if (!d) return "—";
  const date = new Date(d);
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) });
}
