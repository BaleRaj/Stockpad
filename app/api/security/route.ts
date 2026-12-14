// app/api/security/route.ts — GET the installation's security checklist (no secret values).

import { NextResponse } from "next/server";
import { securityChecks } from "@/lib/security-check";
import { withAuth } from "@/lib/require-auth";

async function handleGET() {
  return NextResponse.json(securityChecks());
}

export const GET = withAuth(handleGET, "settings");
