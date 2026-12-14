// lib/api-client.ts
// fetch wrapper for pages: throws an Error with the server's message when a request fails,
// so a failed save is never reported as a success.

type Options = { method?: string; body?: unknown };

export async function api<T = unknown>(url: string, opts: Options = {}): Promise<T> {
  const hasBody = opts.body !== undefined;
  const res = await fetch(url, {
    method: opts.method ?? (hasBody ? "POST" : "GET"),
    headers: hasBody ? { "Content-Type": "application/json" } : undefined,
    body: hasBody ? JSON.stringify(opts.body) : undefined,
  });

  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }

  if (!res.ok) {
    // Logged out, or the owner changed or switched off this login: go to the login page and come
    // back here afterwards. A full page load (not a client-side route change) also clears anything
    // the previous login had loaded.
    if (res.status === 401 && typeof window !== "undefined" && window.location.pathname !== "/login") {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.assign(new URL(`/login?next=${next}`, window.location.origin).href);
    }
    const err = (data as { error?: unknown } | null)?.error;
    if (typeof err === "string") throw new Error(err);
    if (res.status === 401) throw new Error("Your session has expired. Please log in again.");
    throw new Error(`Request failed (${res.status})`);
  }
  return data as T;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
