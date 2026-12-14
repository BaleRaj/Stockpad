// lib/security-check.ts — checks the installation's own settings (never shows secret values).
// Shown on Settings > Security; anything "critical" also shows a banner on every page.

import { isPasswordHash, passwordProblems } from "./password";

export type SecurityCheck = {
  id: string;
  ok: boolean;
  severity: "critical" | "warning";
  title: string;
  detail: string;
};

const PLACEHOLDER = /change|secret|your|example|placeholder|stockpad|password|test/i;

export function secretProblem(secret: string | undefined): string | null {
  if (!secret) return "it is missing";
  if (secret.length < 32) return "it is shorter than 32 characters";
  if (PLACEHOLDER.test(secret)) return "it looks like a sample value, not a random one";
  if (new Set(secret).size < 12) return "it repeats too few characters to be random";
  return null;
}

export function securityChecks(env: NodeJS.ProcessEnv = process.env): SecurityCheck[] {
  const checks: SecurityCheck[] = [];

  const secret = secretProblem(env.NEXTAUTH_SECRET);
  checks.push({
    id: "secret",
    ok: !secret,
    severity: "critical",
    title: "Login secret (NEXTAUTH_SECRET)",
    detail: secret
      ? `Weak: ${secret}. Anyone who guesses it can log in without the password. Run "npm run new-secret", put the new line in .env and restart.`
      : "Random and long enough.",
  });

  const hash = env.ADMIN_PASSWORD_HASH?.trim();
  const plain = env.ADMIN_PASSWORD ?? "";
  if (hash && isPasswordHash(hash)) {
    checks.push({ id: "password", ok: true, severity: "critical", title: "Owner password", detail: "Stored as a hash, so the .env file does not reveal it." });
  } else {
    const problems = passwordProblems(plain);
    checks.push(problems.length
      ? { id: "password", ok: false, severity: "critical", title: "Owner password",
          detail: `Weak: ${problems.join("; ")}. Run "npm run hash-password" to set a stronger one.` }
      : { id: "password", ok: false, severity: "warning", title: "Owner password",
          detail: `Strong, but written in .env as plain text. Run "npm run hash-password" and use ADMIN_PASSWORD_HASH instead.` });
  }

  let dbUser = "";
  try { dbUser = decodeURIComponent(new URL(env.DATABASE_URL ?? "").username); } catch { /* unparsable */ }
  checks.push({
    id: "database",
    ok: dbUser !== "" && dbUser !== "postgres",
    severity: "warning",
    title: "Database account",
    detail: dbUser === "postgres"
      ? "StockPad uses the main PostgreSQL account. A separate account that can only read and write StockPad's tables limits the damage if anything goes wrong (see README, Security)."
      : "StockPad uses its own database account.",
  });

  const https = (env.NEXTAUTH_URL ?? "").startsWith("https://");
  checks.push({
    id: "https",
    ok: https,
    severity: "warning",
    title: "Encrypted connection (HTTPS)",
    detail: https
      ? "Phones and other computers connect over HTTPS."
      : "Phones connect over plain HTTP, so someone on the same Wi-Fi could read what is sent. Fine on the shop's own password-protected Wi-Fi; use HTTPS (see README, Security) before using it over any other network.",
  });

  return checks;
}
