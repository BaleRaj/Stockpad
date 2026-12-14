"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";

// Where to go after logging in. Only a page of StockPad itself: browsers read "/\evil.com" and
// "//evil.com" as other websites, so the path is resolved and its origin compared.
function safeNext(next: string | null): string {
  if (!next) return "/dashboard";
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return "/dashboard";
    return url.pathname + url.search;
  } catch {
    return "/dashboard";
  }
}

export default function Login() {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!login.trim() || !password) { setError("Enter your email or username, and your password"); return; }
    setLoading(true);
    setError("");
    // The owner types the email from .env; everyone else types their username.
    const res = await signIn("credentials", { email: login.trim(), password, redirect: false });
    setLoading(false);
    if (res?.ok) {
      router.push(safeNext(new URLSearchParams(window.location.search).get("next")));
      router.refresh();
    } else {
      // A lockout or setup problem comes back as its own message; a wrong password as "CredentialsSignin"
      setError(res?.error && res.error !== "CredentialsSignin"
        ? res.error
        : "That login and password don't match. Check them and try again.");
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-pcb px-4">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 text-center">
          <div aria-hidden className="mx-auto mb-3 h-7 w-24"
            style={{ background: "repeating-linear-gradient(90deg,#f5c518 0 3px,transparent 3px 5px,#f5c518 5px 6px,transparent 6px 9px,#f5c518 9px 13px,transparent 13px 15px)" }} />
          <h1 className="font-display text-[30px] font-bold text-white">StockPad</h1>
          <p className="mt-1 text-[13.5px] text-[#9fc2b4]">Stock, billing and accounts</p>
        </div>
        <form onSubmit={handleLogin} className="rounded-[12px] bg-white p-7 shadow-[0_20px_60px_rgba(0,0,0,.25)]">
          <h2 className="mb-5 font-display text-[19px] font-semibold">Log in</h2>
          <label className="mb-4 block">
            <span className="label">Email or username</span>
            <input type="text" className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus
              value={login} onChange={e => setLogin(e.target.value)} />
          </label>
          <label className="mb-5 block">
            <span className="label">Password</span>
            <input type="password" className="input" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
          </label>
          {error && <p role="alert" className="mb-4 rounded-[6px] bg-danger-tint px-3 py-2 text-[13px] text-danger">{error}</p>}
          <button type="submit" disabled={loading} className="btn btn-primary btn-lg w-full">
            {loading ? "Logging in…" : "Log in"}
          </button>
        </form>
      </div>
    </div>
  );
}
