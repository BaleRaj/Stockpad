// lib/password.ts — scrypt password hashes, so .env never has to hold the real password.
// Format: scrypt:<N>:<r>:<p>:<salt>:<hash>, salt and hash in base64url.
// No "$" in it, because Next.js expands $NAME inside .env values.
// Create one with:  npm run hash-password

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const N = 16384, R = 8, P = 1, KEYLEN = 32;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64url"), hash.toString("base64url")].join(":");
}

export function isPasswordHash(value: string): boolean {
  return /^scrypt:\d+:\d+:\d+:[\w-]+:[\w-]+$/.test(value);
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [n, r, p] = parts.slice(1, 4).map(Number);
  if (![n, r, p].every(Number.isInteger) || n > 1 << 20 || r > 32 || p > 16) return false;
  const salt = Buffer.from(parts[4], "base64url");
  const expected = Buffer.from(parts[5], "base64url");
  if (!salt.length || !expected.length) return false;
  const actual = scryptSync(password, salt, expected.length, { N: n, r, p, maxmem: 256 * n * r + 1024 * 1024 });
  return timingSafeEqual(actual, expected);
}

/**
 * Weaknesses of a staff or manager password, in words; empty when it is acceptable.
 * Shorter than the owner's rule (people type it at the counter), but never trivially guessable.
 */
export function userPasswordProblems(password: string, username: string): string[] {
  const problems: string[] = [];
  const lower = password.toLowerCase();
  if (password.length < 8) problems.push("is shorter than 8 characters");
  if (username && lower.includes(username.toLowerCase())) problems.push("contains the username");
  if (password.length > 0 && new Set(password).size === 1) problems.push("is one character repeated");
  if (password.length >= 4 && isRun(lower)) problems.push("is a run like 12345678 or abcdefgh");
  if (lower.includes("password")) problems.push("contains the word password");
  return problems;
}

/** userPasswordProblems as one sentence for the screen, or null when the password is acceptable. */
export function userPasswordError(password: string, username: string): string | null {
  const p = userPasswordProblems(password, username);
  if (!p.length) return null;
  return `Password ${p.length > 1 ? `${p.slice(0, -1).join(", ")} and ${p[p.length - 1]}` : p[0]}.`;
}

/** True for "12345678", "abcdefgh", "87654321": each character one step from the last. */
function isRun(s: string): boolean {
  const step = s.charCodeAt(1) - s.charCodeAt(0);
  if (Math.abs(step) !== 1) return false;
  for (let i = 2; i < s.length; i++) if (s.charCodeAt(i) - s.charCodeAt(i - 1) !== step) return false;
  return true;
}

/** Weaknesses of a password, in words; empty when it is strong enough. */
export function passwordProblems(password: string): string[] {
  const problems: string[] = [];
  if (password.length < 12) problems.push("shorter than 12 characters");
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(password)).length;
  if (kinds < 3) problems.push("uses fewer than 3 of: small letters, capitals, digits, symbols");
  if (/^(admin|password|stockpad|welcome|qwerty|123|abc)/i.test(password)) problems.push("starts with a common word");
  return problems;
}
