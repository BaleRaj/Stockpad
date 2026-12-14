// app/api/activity/route.ts
// The activity log, newest first (owner only). Entries are only ever added; there is no way to
// change or delete them.
// GET /api/activity?actor=<id>&group=<key>&from=YYYY-MM-DD&to=YYYY-MM-DD&q=<text>&before=<iso>_<id>&limit=50

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isDateString, localDayRange } from "@/lib/dates";
import { ACTIVITY_GROUPS } from "@/lib/activity-groups";
import { withAuth } from "@/lib/require-auth";

async function handleGET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const limit = Math.min(200, Math.max(1, Math.floor(Number(sp.get("limit"))) || 50));
  const and: Prisma.ActivityLogWhereInput[] = [];

  const actor = sp.get("actor");
  if (actor) and.push({ actor_id: actor });

  const group = ACTIVITY_GROUPS.find(g => g.key === sp.get("group"));
  if (group) {
    and.push({ OR: group.prefixes.map(p => (p.endsWith(".") ? { action: { startsWith: p } } : { action: p })) });
  }

  const from = sp.get("from"), to = sp.get("to");
  if (isDateString(from)) and.push({ at: { gte: localDayRange(from).gte } });
  if (isDateString(to)) and.push({ at: { lt: localDayRange(to).lt } });

  const q = sp.get("q")?.trim().slice(0, 100);
  if (q) {
    and.push({
      OR: [
        { summary:    { contains: q, mode: "insensitive" } },
        { actor_name: { contains: q, mode: "insensitive" } },
        { action:     { contains: q, mode: "insensitive" } },
        { entity_id:  q },
        { ip:         q },
      ],
    });
  }

  // Paging: everything strictly older than the last entry of the previous page, by (time, id).
  const cursor = sp.get("before")?.match(/^(.+)_([A-Za-z0-9]+)$/);
  if (cursor) {
    const at = new Date(cursor[1]);
    if (!Number.isNaN(at.getTime())) and.push({ OR: [{ at: { lt: at } }, { at, id: { lt: cursor[2] } }] });
  }

  const rows = await db.activityLog.findMany({
    where:   { AND: and },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take:    limit + 1,
  });
  const entries = rows.slice(0, limit);
  const last = entries[entries.length - 1];
  const next = rows.length > limit && last ? `${last.at.toISOString()}_${last.id}` : null;
  return NextResponse.json({ entries, next });
}

export const GET = withAuth(handleGET, "users");
