"use client";

import { SessionProvider } from "next-auth/react";
import { UIProvider } from "./ui";
import AppShell from "./AppShell";

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <UIProvider>
        <AppShell>{children}</AppShell>
      </UIProvider>
    </SessionProvider>
  );
}
