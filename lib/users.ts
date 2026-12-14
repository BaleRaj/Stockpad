// lib/users.ts — who is logged in, and the rules for login names. No runtime imports: used by
// the login check, the API guard, the users API and unit tests.
import type { Role } from "./permissions";

/** The person behind a request. The .env owner has id "owner"; database logins have their User id. */
export type Actor = { id: string; name: string; role: Role; username?: string };

/** The fields of a database login that may be sent to the browser (never the password hash). */
export const USER_SELECT = {
  id: true, name: true, username: true, role: true, active: true, last_login_at: true, createdAt: true,
} as const;

/** The id of the owner login set in .env. It is never stored in the database. */
export const ENV_OWNER_ID = "owner";

export function normalizeUsername(s: string): string {
  return s.trim().toLowerCase();
}

/** What is wrong with a (normalized) username, in words; null when it is fine. */
export function usernameProblem(u: string): string | null {
  if (u.length < 3) return "Username must be at least 3 characters.";
  if (u.length > 30) return "Username can be at most 30 characters.";
  if (!/^[a-z0-9._-]+$/.test(u)) return "Username can only use small letters, numbers, dots, dashes and underscores (no spaces or @).";
  return null;
}

/**
 * Whether a typed login name may be shown in the activity log. People sometimes type their password
 * into the name box; text that could not be a username or an email is left out of the log.
 */
export function looksLikeLoginName(s: string): boolean {
  return usernameProblem(s) === null || (s.length <= 100 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}
