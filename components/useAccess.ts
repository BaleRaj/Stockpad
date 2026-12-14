"use client";
// components/useAccess.ts — the logged-in person and what their role may do, for showing or hiding
// parts of a page. The server enforces the same rules (lib/permissions.ts); this only keeps buttons
// a login cannot use off the screen.

import { useSession } from "next-auth/react";
import { can, type Access } from "@/lib/permissions";

export function useAccess() {
  const { data, status } = useSession();
  const role = data?.user?.role;
  return {
    ready: status !== "loading",
    user: data?.user,
    role,
    can: (access: Access) => can(role, access),
  };
}
