"use client";
// components/AppShell.tsx — sidebar navigation and top bar around every page except login

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { cx } from "./ui";
import { useAccess } from "./useAccess";
import { ROLE_LABEL, type Access } from "@/lib/permissions";
import {
  IconBox, IconCalendar, IconCart, IconChart, IconDownload, IconHistory, IconHome, IconKey, IconLogout, IconMenu,
  IconReceipt, IconReturn, IconSettings, IconSun, IconTruck, IconUser, IconUsers, IconWallet, IconX,
} from "./icons";

type NavItem = { href: string; label: string; icon: React.ComponentType<{ size?: number }>; access: Access };

// Each login sees only the pages its role may open (the same rules as proxy.ts and the API).
const NAV: { group?: string; items: NavItem[] }[] = [
  { items: [{ href: "/dashboard", label: "Dashboard", icon: IconHome, access: "sell" }] },
  { group: "Sell", items: [
    { href: "/sale",     label: "New sale",         icon: IconCart,     access: "sell" },
    { href: "/bookings", label: "Bookings",         icon: IconCalendar, access: "sell" },
    { href: "/orders",   label: "Bills & dues",     icon: IconReceipt,  access: "sell" },
    { href: "/returns",  label: "Returns & damage", icon: IconReturn,   access: "returns" },
  ] },
  { group: "Stock", items: [
    { href: "/inventory", label: "Inventory", icon: IconBox,   access: "view_stock" },
    { href: "/purchase",  label: "Purchases", icon: IconTruck, access: "purchases" },
  ] },
  { group: "Money", items: [
    { href: "/summary",  label: "Day closing",      icon: IconSun,      access: "money" },
    { href: "/expenses", label: "Expenses & staff", icon: IconWallet,   access: "money" },
    { href: "/analysis", label: "Company analysis", icon: IconChart,    access: "money" },
    { href: "/reports",  label: "Reports & export", icon: IconDownload, access: "money" },
  ] },
  { group: "Setup", items: [
    { href: "/masters",  label: "Companies",    icon: IconUsers,    access: "companies" },
    { href: "/users",    label: "Users",        icon: IconKey,      access: "users" },
    { href: "/activity", label: "Activity log", icon: IconHistory,  access: "users" },
    { href: "/settings", label: "Settings",     icon: IconSettings, access: "settings" },
  ] },
];

function useBusinessName(signedIn: boolean) {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    fetch("/api/settings").then(r => (r.ok ? r.json() : null)).then(s => { if (alive && s) setName(s.business_name); }).catch(() => {});
    return () => { alive = false; };
  }, [signedIn]);
  return name;
}

// Names of critical security problems in the installation (weak login secret or password).
// Only logins that can fix them (settings permission) ask.
function useSecurityProblems(canFix: boolean) {
  const [problems, setProblems] = useState<string[]>([]);
  useEffect(() => {
    if (!canFix) return;
    let alive = true;
    fetch("/api/security")
      .then(r => (r.ok ? r.json() : []))
      .then((checks: { ok: boolean; severity: string; title: string }[]) => {
        if (alive) setProblems(checks.filter(c => !c.ok && c.severity === "critical").map(c => c.title));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [canFix]);
  return problems;
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { status } = useSession();
  const access = useAccess();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  const business = useBusinessName(status === "authenticated");
  const security = useSecurityProblems(status === "authenticated" && access.can("settings"));
  const groups = NAV.map(g => ({ ...g, items: g.items.filter(i => access.can(i.access)) })).filter(g => g.items.length);

  // Close the mobile menu after navigating
  if (path !== lastPath) { setLastPath(path); setOpen(false); }

  if (path === "/login") return <>{children}</>;

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="px-5 pb-4 pt-5">
        <Link href="/dashboard" className="block">
          <span className="font-display text-[21px] font-bold tracking-[0.01em] text-white">StockPad</span>
          <span className="mt-0.5 block truncate text-[12px] text-[#9fc2b4]">{business ?? "Refurbished electronics"}</span>
        </Link>
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((g, gi) => (
          <div key={gi} className={gi ? "mt-4" : ""}>
            {g.group && <p className="px-2.5 pb-1.5 text-[11.5px] font-semibold text-[#7fa898]">{g.group}</p>}
            {g.items.map(item => {
              const active = path === item.href || path.startsWith(item.href + "/");
              const Icon = item.icon;
              return (
                <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
                  className={cx(
                    "mb-0.5 flex h-9 items-center gap-2.5 rounded-[6px] px-2.5 text-[13.5px] transition-colors",
                    active ? "bg-white font-semibold text-pcb" : "text-[#d3e6de] hover:bg-pcb-2 hover:text-white",
                  )}>
                  <Icon size={17} />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      <div className="border-t border-pcb-2 px-3 py-3">
        {access.user && (
          <Link href="/account" aria-current={path === "/account" ? "page" : undefined}
            className={cx("mb-0.5 flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 transition-colors",
              path === "/account" ? "bg-white text-pcb" : "text-[#d3e6de] hover:bg-pcb-2 hover:text-white")}>
            <IconUser size={17} />
            <span className="min-w-0">
              <span className="block truncate text-[13.5px] font-semibold">{access.user.name || "My account"}</span>
              <span className={cx("block truncate text-[11.5px]", path === "/account" ? "text-ink-soft" : "text-[#9fc2b4]")}>
                {[access.role && ROLE_LABEL[access.role], access.user.username ?? access.user.email].filter(Boolean).join(", ")}
              </span>
            </span>
          </Link>
        )}
        <button onClick={() => signOut({ callbackUrl: "/login" })}
          className="flex h-9 w-full items-center gap-2.5 rounded-[6px] px-2.5 text-[13.5px] text-[#d3e6de] hover:bg-pcb-2 hover:text-white">
          <IconLogout size={17} /> Log out
        </button>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen lg:pl-[236px] print:!pl-0">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-[100] hidden w-[236px] bg-pcb lg:block print:!hidden">{nav}</aside>

      {/* Mobile top bar + drawer */}
      <header className="sticky top-0 z-[90] flex h-14 items-center justify-between bg-pcb px-4 lg:hidden print:!hidden">
        <span className="font-display text-[19px] font-bold text-white">StockPad</span>
        <button className="btn btn-sm bg-pcb-2 text-white" onClick={() => setOpen(true)} aria-label="Open menu"><IconMenu size={18} /></button>
      </header>
      {open && (
        <div className="fixed inset-0 z-[200] lg:hidden">
          <div className="absolute inset-0 bg-[rgba(18,30,26,.5)]" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[260px] bg-pcb">
            <button className="absolute right-3 top-4 text-white" onClick={() => setOpen(false)} aria-label="Close menu"><IconX size={20} /></button>
            {nav}
          </aside>
        </div>
      )}

      <main className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
        {security.length > 0 && path !== "/settings" && (
          <div role="alert" className="mb-5 rounded-[8px] border border-danger/30 bg-danger-tint px-4 py-3 text-[13.5px] text-danger print:hidden">
            <strong>Security setup needs attention:</strong> {security.join(", ")}.{" "}
            <Link href="/settings#security" className="font-semibold underline">See how to fix it</Link>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
