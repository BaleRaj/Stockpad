import { randomBytes, timingSafeEqual } from "node:crypto";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { db } from "./db";
import { clientIp, writeActivity } from "./activity";
import { hashPassword, isPasswordHash, verifyPassword } from "./password";
import { ENV_OWNER_ID, looksLikeLoginName, normalizeUsername } from "./users";

// Two kinds of login:
// - The owner in .env (ADMIN_EMAIL + ADMIN_PASSWORD_HASH): the master key, typed as an email.
//   It is never stored in the database, so nobody can switch it off from the app.
// - Database logins made on the Users page, typed as a username (never contains @).

// Wrong-password limits, kept in memory (enough for one shop server; they reset on restart).
// Within 15 minutes:
// - 5 wrong passwords for one login name pause that name, from every device;
// - 10 wrong passwords from one address pause that address;
// - 30 wrong passwords in total pause every new login.
// The address comes from x-forwarded-for, which a caller can fake, so the per-name and total limits
// are the real protection. Devices that are already logged in are not affected.
const WINDOW_MS = 15 * 60 * 1000;
const LIMITS = { name: 5, ip: 10, all: 30 };
const fails = new Map<string, { count: number; first: number }>();

function failCount(key: string, now: number) {
  const rec = fails.get(key);
  if (rec && now - rec.first > WINDOW_MS) { fails.delete(key); return undefined; }
  return rec;
}
function addFail(key: string, now: number): number {
  const rec = failCount(key, now);
  const count = (rec?.count ?? 0) + 1;
  fails.set(key, { count, first: rec?.first ?? now });
  if (fails.size > 10_000) fails.clear(); // a flood of fake names or addresses cannot fill the memory
  return count;
}

function sameText(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function ownerPasswordMatches(password: string): boolean {
  const hash = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (hash) {
    if (!isPasswordHash(hash)) throw new Error("ADMIN_PASSWORD_HASH in .env is not valid. Create it again with: npm run hash-password");
    return verifyPassword(password, hash);
  }
  return sameText(password, process.env.ADMIN_PASSWORD ?? "");
}

// Checked against when a username does not exist, so the reply takes as long as for a real one.
let dummyHash: string | undefined;
const dummy = () => (dummyHash ??= hashPassword(randomBytes(12).toString("hex")));

type Who = { id: string; name: string; role: string };

async function recordFailure(name: string, ip: string, now: number, who: Who, summary: string) {
  await writeActivity(who, { action: "login.failed", summary }, ip);
  const reached: string[] = [];
  if (addFail(`name:${name}`, now) === LIMITS.name) reached.push(`Logins for "${who.name}" paused for 15 minutes after ${LIMITS.name} wrong passwords`);
  if (addFail(`ip:${ip}`, now) === LIMITS.ip) reached.push(`Logins from ${ip} paused for 15 minutes after ${LIMITS.ip} wrong passwords`);
  if (addFail("all", now) === LIMITS.all) reached.push(`All new logins paused for 15 minutes after ${LIMITS.all} wrong passwords`);
  for (const text of reached) await writeActivity(who, { action: "login.locked", summary: text }, ip);
  console.warn(`[login] ${summary} from ${ip} at ${new Date(now).toISOString()}`);
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email:    { label: "Email or username", type: "text" },
        password: { label: "Password",          type: "password" },
      },
      async authorize(credentials, req) {
        const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
        if (!adminEmail || !(process.env.ADMIN_PASSWORD_HASH || process.env.ADMIN_PASSWORD)) {
          throw new Error("Login is not set up. Add ADMIN_EMAIL and ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD) to the .env file.");
        }

        const ip = clientIp(req?.headers?.["x-forwarded-for"]);
        const now = Date.now();
        const name = normalizeUsername(String(credentials?.email ?? "")).slice(0, 200);
        const password = String(credentials?.password ?? "").slice(0, 200);

        for (const [key, limit] of [[`name:${name}`, LIMITS.name], [`ip:${ip}`, LIMITS.ip], ["all", LIMITS.all]] as const) {
          const rec = failCount(key, now);
          if (rec && rec.count >= limit) {
            const mins = Math.ceil((rec.first + WINDOW_MS - now) / 60000);
            throw new Error(`Too many wrong attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
          }
        }
        const shown = looksLikeLoginName(name) ? name : "(hidden: it may have been a password)";
        const succeed = () => { fails.delete(`name:${name}`); fails.delete(`ip:${ip}`); };

        if (name.includes("@")) {
          // The .env owner. The password is checked even when the email is wrong, so the reply
          // time does not reveal the email.
          const passwordOk = ownerPasswordMatches(password);
          const emailOk = sameText(name, adminEmail);
          if (emailOk && passwordOk) {
            succeed();
            await writeActivity({ id: ENV_OWNER_ID, name: "Owner", role: "OWNER" }, { action: "login.success", summary: "Owner logged in" }, ip);
            return { id: ENV_OWNER_ID, name: "Owner", email: process.env.ADMIN_EMAIL!.trim(), role: "OWNER", sv: 0 };
          }
          await recordFailure(name, ip, now,
            emailOk ? { id: ENV_OWNER_ID, name: shown, role: "OWNER" } : { id: "", name: shown, role: "" },
            emailOk ? `Wrong password for "${shown}"` : `Unknown login name "${shown}"`);
          return null;
        }

        const user = name ? await db.user.findUnique({ where: { username: name } }) : null;
        const passwordOk = verifyPassword(password, user?.password_hash ?? dummy());
        if (user && passwordOk && user.active) {
          succeed();
          await db.user.update({ where: { id: user.id }, data: { last_login_at: new Date() } });
          await writeActivity({ id: user.id, name: user.name, role: user.role }, { action: "login.success", summary: `${user.name} logged in` }, ip);
          return { id: user.id, name: user.name, role: user.role, sv: user.session_version, username: user.username };
        }
        await recordFailure(name, ip, now,
          { id: user?.id ?? "", name: shown, role: user?.role ?? "" },
          !user ? `Unknown login name "${shown}"`
            : !passwordOk ? `Wrong password for "${shown}"`
            : `Switched-off login "${shown}" tried to log in`);
        // Only someone who knows the password learns that the login is switched off.
        if (user && passwordOk) throw new Error("This login is switched off. Ask the owner.");
        return null;
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.uid = user.id;
        token.role = user.role;
        token.sv = user.sv;
        token.username = user.username;
      }
      return token;
    },
    session({ session, token }) {
      session.user = { id: token.uid ?? "", name: token.name ?? "", email: token.email ?? null, role: token.role, username: token.username };
      return session;
    },
  },
  events: {
    async signOut({ token }) {
      if (token?.uid && token.role) {
        await writeActivity({ id: token.uid, name: token.name ?? "", role: token.role }, { action: "logout", summary: `${token.name || "Someone"} logged out` });
      }
    },
  },
  // A login lasts 12 hours from the last time StockPad was used on that device, so a lost or
  // shared phone does not stay logged in for weeks. Changing a login's role or password, or
  // switching it off, logs it out everywhere at once. To log out every device, including the
  // owner's, change NEXTAUTH_SECRET (npm run new-secret) and restart.
  session: { strategy: "jwt", maxAge: 12 * 60 * 60 },
  jwt: { maxAge: 12 * 60 * 60 },
  pages: { signIn: "/login" },
  secret: process.env.NEXTAUTH_SECRET,
};
