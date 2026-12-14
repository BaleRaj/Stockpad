// lib/activity.ts — writes the activity log (who did what, and when). Server only.
// Entries are only ever added: the app has no way to change or delete them.
import type { Prisma } from "@prisma/client";
import { db } from "./db";

export type ActivityEntry = {
  action: string;      // a dotted name, e.g. sale.create, item.update, login.failed
  summary: string;     // plain words, shown in the log
  entityType?: string; // the record it is about, e.g. order, item
  entityId?: string;
  details?: unknown;   // JSON, e.g. { selling_price: { from: 250, to: 240 } }
};

type Who = { id: string; name: string; role: string };

const MAX_DETAILS = 8000; // characters of JSON

/** Records one entry. Never throws: a failed write is printed to the server log and the request carries on. */
export async function writeActivity(actor: Who, entry: ActivityEntry, ip?: string): Promise<void> {
  try {
    let details: Prisma.InputJsonValue | undefined;
    if (entry.details !== undefined) {
      const json = JSON.stringify(entry.details);
      details = json.length > MAX_DETAILS ? { note: "Too large to keep" } : JSON.parse(json);
    }
    await db.activityLog.create({
      data: {
        actor_id: actor.id.slice(0, 64),
        actor_name: actor.name.slice(0, 100),
        actor_role: actor.role.slice(0, 20),
        action: entry.action.slice(0, 60),
        summary: entry.summary.slice(0, 1000),
        entity_type: entry.entityType?.slice(0, 40),
        entity_id: entry.entityId?.slice(0, 64),
        details,
        ip: ip?.slice(0, 64),
      },
    });
  } catch (e) {
    console.error(`[activity] could not record ${entry.action}:`, e instanceof Error ? e.message : e);
  }
}

/** "ITEM-104, 2 × ITEM-7" for the activity log; long lists are cut after six. */
export function skuList(lines: { quantity: number; item: { sku: string } }[]): string {
  const parts = lines.map(l => (l.quantity > 1 ? `${l.quantity} × ${l.item.sku}` : l.item.sku));
  return parts.length > 6 ? `${parts.slice(0, 6).join(", ")} and ${parts.length - 6} more` : parts.join(", ");
}

/** The caller's address from x-forwarded-for (set by Next.js from the connection when absent). */
export function clientIp(forwarded: string | string[] | null | undefined): string {
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : "local";
}
