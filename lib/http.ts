// lib/http.ts
// Consistent JSON errors from API routes, so pages can show the real reason a save failed.

import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import type { ZodError } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Limits on what any API request may contain. The database stores amounts as Decimal(10, 2),
// so nothing real is ever above 9,99,99,999; the text limit fits the longest field (invoice terms).
const MAX_BODY_BYTES = 256 * 1024;
const MAX_TEXT = 5000;
const MAX_LIST = 500;
const MAX_NUMBER = 99_999_999;

function checkValue(v: unknown, depth = 0): void {
  if (depth > 8) throw new HttpError(400, "Invalid data");
  if (typeof v === "string") {
    if (v.length > MAX_TEXT) throw new HttpError(400, `Text is too long (over ${MAX_TEXT} characters)`);
  } else if (typeof v === "number") {
    if (!Number.isFinite(v) || Math.abs(v) > MAX_NUMBER) throw new HttpError(400, "Number is too large");
  } else if (Array.isArray(v)) {
    if (v.length > MAX_LIST) throw new HttpError(400, `Too many rows (over ${MAX_LIST})`);
    v.forEach(x => checkValue(x, depth + 1));
  } else if (v && typeof v === "object") {
    Object.values(v).forEach(x => checkValue(x, depth + 1));
  }
}

/**
 * Reads a JSON request body safely: only application/json (which a form on another website
 * cannot send without the browser asking this server first), at most 256 KB, and no huge
 * text, number or list anywhere inside. Throws HttpError, which jsonError() turns into a reply.
 */
export async function readJson(req: Request): Promise<unknown> {
  const type = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) throw new HttpError(415, "Send the data as JSON");
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, "Request is too large");
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new HttpError(413, "Request is too large");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Invalid data");
  }
  checkValue(data);
  return data;
}

export function validationError(error: ZodError) {
  const message = error.issues
    .map(i => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
  return NextResponse.json({ error: message || "Invalid data" }, { status: 400 });
}

export function jsonError(e: unknown) {
  if (e instanceof HttpError) {
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2025") return NextResponse.json({ error: "Record not found" }, { status: 404 });
    if (e.code === "P2003") return NextResponse.json({ error: "This record is linked to other records" }, { status: 409 });
    if (e.code === "P2002") return NextResponse.json({ error: "A record with this number already exists, please try again" }, { status: 409 });
  }
  console.error(e);
  return NextResponse.json({ error: "Something went wrong, please try again" }, { status: 500 });
}
