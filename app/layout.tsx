"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { SessionProvider } from "next-auth/react";

const NAV = [
  { href: "/dashboard", label: "Dashboard"    },
  { href: "/masters",   label: "Masters"      },
  { href: "/inventory", label: "Inventory"    },
  { href: "/purchase",  label: "New purchase" },
  { href: "/sale",      label: "New sale"     },
  { href: "/orders",    label: "Orders"       },
  { href: "/returns",   label: "Returns"      },
  { href: "/expenses",  label: "Expenses"     },
  { href: "/summary",   label: "Day summary"  },
  { href: "/analysis",  label: "Analysis"     },
];

function NavBar() {
  const path = usePathname();
  const { data: session } = useSession();
  if (path === "/login") return null;
  return (
    <nav style={{
      background: "#fff",
      borderBottom: "1px solid #e5e5e5",
      padding: "0 1rem",
      display: "flex",
      alignItems: "center",
      gap: 0,
      position: "sticky",
      top: 0,
      zIndex: 100,
      overflowX: "auto",
    }}>
      <span style={{ fontWeight: 700, fontSize: 15, marginRight: 8, padding: "1rem 0", whiteSpace: "nowrap", flexShrink: 0 }}>
        StockPad
      </span>
      {NAV.map(n => (
        <Link key={n.href} href={n.href} style={{
          padding: "1rem 0.6rem",
          fontSize: 12,
          textDecoration: "none",
          color: path === n.href ? "#000" : "#666",
          fontWeight: path === n.href ? 600 : 400,
          borderBottom: path === n.href ? "2px solid #000" : "2px solid transparent",
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}>
          {n.label}
        </Link>
      ))}
      {session && (
        <button onClick={() => signOut({ callbackUrl: "/login" })}
          style={{
            marginLeft: "auto",
            fontSize: 12,
            padding: "6px 12px",
            border: "1px solid #ddd",
            borderRadius: 8,
            cursor: "pointer",
            background: "#fff",
            color: "#666",
            whiteSpace: "nowrap",
            flexShrink: 0,
          }}>
          Logout
        </button>
      )}
    </nav>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f9f9f9" }}>
        <SessionProvider>
          <NavBar />
          <main style={{ padding: "1.5rem", maxWidth: 1200, margin: "0 auto" }}>
            {children}
          </main>
        </SessionProvider>
      </body>
    </html>
  );
}
